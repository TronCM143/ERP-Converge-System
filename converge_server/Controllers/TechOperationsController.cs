using System.ComponentModel.DataAnnotations;
using System.Text.Json;
using converge_server.Data;
using converge_server.Hubs;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;

namespace converge_server.Controllers;

[ApiController]
[Authorize(Roles = "admin")]
[Route("api/admin/tech-operations")]
public sealed class TechOperationsController(AppDbContext db, IHubContext<NotificationHub> hub,
    ILogger<TechOperationsController> logger) : ControllerBase
{
    private static readonly HashSet<string> States = ["Open", "Assigned", "Scheduled", "In progress", "For verification", "Completed"];
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);
    public sealed record CreateItem(Guid Id, [Required, StringLength(160)] string Title, Guid? ProjectId);
    public sealed record ChangeStatus(string Previous, string Status);
    public sealed record Milestone(string Title, string Due, bool Done);
    public sealed record Details(
        string Description = "", string Location = "", string Assignee = "", string Supervisor = "",
        string Priority = "Normal", string Start = "", string Due = "", int Progress = 0,
        string CompletionReport = "", string Materials = "", string SalesReference = "",
        string PurchaseReference = "", string ApprovalReference = "", string Dependency = "",
        Milestone[]? Milestones = null);
    public sealed record EditItem([Required, StringLength(160)] string Title, string Status, int Version, Details Details);
    public sealed record Item(Guid Id, string Title, string Status, Guid? ProjectId, string Details, int Version, DateTime CreatedAt);
    public sealed record Activity(long Id, Guid ItemId, string Kind, string Actor, string Action, DateTime CreatedAt);
    public sealed record Attachment(Guid Id, string Filename, int Size, DateTime CreatedAt);
    public sealed record AttachmentData(string Filename, byte[] Data);

    [HttpGet]
    public async Task<List<Item>> List(CancellationToken ct) =>
        await db.Database.SqlQuery<Item>($"""
            SELECT id AS "Id", title AS "Title", status AS "Status", project_id AS "ProjectId",
                   details AS "Details", version AS "Version", created_at AS "CreatedAt"
            FROM (
                SELECT id, title, status, NULL::uuid AS project_id, details, version, created_at FROM techops_projects
                UNION ALL
                SELECT id, title, status, project_id, details, version, created_at FROM techops_work_orders
            ) records ORDER BY created_at DESC, id
            """).ToListAsync(ct);

    [HttpGet("personnel")]
    public async Task<List<string>> Personnel(CancellationToken ct) =>
        await db.Users.Select(u => u.Username).OrderBy(u => u).ToListAsync(ct);

    [HttpGet("activity")]
    public async Task<List<Activity>> History(CancellationToken ct) =>
        await db.Database.SqlQuery<Activity>($"""
            SELECT id AS "Id", item_id AS "ItemId", kind AS "Kind", actor AS "Actor",
                   action AS "Action", created_at AS "CreatedAt"
            FROM techops_activity ORDER BY created_at DESC, id DESC LIMIT 250
            """).ToListAsync(ct);

    [HttpPost]
    public async Task<IActionResult> Create(CreateItem item, CancellationToken ct)
    {
        var title = item.Title.Trim();
        if (title.Length == 0 || item.Id == Guid.Empty) return BadRequest(new { error = "Enter a title." });
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        int count;
        if (item.ProjectId is Guid project)
            count = await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO techops_work_orders(id, title, project_id)
                SELECT {item.Id}, {title}, id FROM techops_projects WHERE id = {project}
                ON CONFLICT (id) DO NOTHING
                """, ct);
        else
            count = await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO techops_projects(id, title) VALUES ({item.Id}, {title}) ON CONFLICT (id) DO NOTHING
                """, ct);
        if (count == 0) return Conflict(new { error = "Refresh the list to check the project or existing item." });
        await Audit(item.ProjectId.HasValue ? "orders" : "projects", item.Id, "Created: " + title, ct);
        await tx.CommitAsync(ct);
        await Notify();
        return NoContent();
    }

    [HttpPatch("{kind}/{id:guid}")]
    public async Task<IActionResult> Update(string kind, Guid id, ChangeStatus change, CancellationToken ct)
    {
        if (!States.Contains(change.Status)) return BadRequest(new { error = "Unknown status." });
        FormattableString sql;
        if (kind == "projects")
            sql = $"UPDATE techops_projects SET status={change.Status}, version=version+1 WHERE id={id} AND status={change.Previous}";
        else if (kind == "orders")
            sql = $"UPDATE techops_work_orders SET status={change.Status}, version=version+1 WHERE id={id} AND status={change.Previous}";
        else return NotFound();
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        if (await db.Database.ExecuteSqlInterpolatedAsync(sql, ct) == 0)
            return Conflict(new { error = "Another admin changed this item. Check its latest status." });
        await Audit(kind, id, $"Status: {change.Previous} → {change.Status}", ct);
        await tx.CommitAsync(ct);
        await Notify();
        return NoContent();
    }

    [HttpPut("{kind}/{id:guid}")]
    public async Task<IActionResult> Edit(string kind, Guid id, EditItem edit, CancellationToken ct)
    {
        if (kind is not ("projects" or "orders")) return NotFound();
        var d = edit.Details;
        if (string.IsNullOrWhiteSpace(edit.Title) || !States.Contains(edit.Status) || d is null ||
            d.Progress is < 0 or > 100 || d.Priority is not ("Low" or "Normal" or "High" or "Critical"))
            return BadRequest(new { error = "Check the title, status, priority and progress." });
        if (!ValidDate(d.Start) || !ValidDate(d.Due) ||
            (!string.IsNullOrEmpty(d.Start) && !string.IsNullOrEmpty(d.Due) && string.CompareOrdinal(d.Start, d.Due) > 0))
            return BadRequest(new { error = "Check the start and due dates." });
        if (d.Milestones is { Length: > 50 } || (d.Milestones?.Any(m => m is null || string.IsNullOrWhiteSpace(m.Title) || m.Title.Length > 160 || !ValidDate(m.Due)) ?? false))
            return BadRequest(new { error = "Enter valid milestones (maximum 50)." });
        var details = JsonSerializer.Serialize(d, JsonOptions);
        if (details.Length > 32000) return BadRequest(new { error = "Details exceed the allowed size." });
        var title = edit.Title.Trim();
        FormattableString sql;
        if (kind == "projects")
            sql = $"UPDATE techops_projects SET title={title}, status={edit.Status}, details={details}, version=version+1 WHERE id={id} AND version={edit.Version}";
        else
            sql = $"UPDATE techops_work_orders SET title={title}, status={edit.Status}, details={details}, version=version+1 WHERE id={id} AND version={edit.Version}";
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        if (await db.Database.ExecuteSqlInterpolatedAsync(sql, ct) == 0)
            return Conflict(new { error = "This record changed. Reopen it before saving again." });
        await Audit(kind, id, $"Updated: {title} ({edit.Status})", ct);
        await tx.CommitAsync(ct);
        await Notify();
        return NoContent();
    }

    [HttpGet("{kind}/{id:guid}/attachments")]
    public async Task<IActionResult> Attachments(string kind, Guid id, CancellationToken ct)
    {
        if (!await Exists(kind, id, ct)) return NotFound();
        return Ok(await db.Database.SqlQuery<Attachment>($"""
            SELECT id AS "Id", filename AS "Filename", octet_length(data) AS "Size", created_at AS "CreatedAt"
            FROM techops_attachments WHERE kind={kind} AND item_id={id} ORDER BY created_at DESC
            """).ToListAsync(ct));
    }

    [HttpPost("{kind}/{id:guid}/attachments")]
    [RequestSizeLimit(6_000_000)]
    public async Task<IActionResult> Upload(string kind, Guid id, IFormFile file, CancellationToken ct)
    {
        if (!await Exists(kind, id, ct)) return NotFound();
        if (file is null || file.Length is <= 0 or > 5_000_000) return BadRequest(new { error = "Choose a file up to 5 MB." });
        var filename = Path.GetFileName(file.FileName.Replace('\\', '/'));
        if (string.IsNullOrWhiteSpace(filename) || filename.Length > 200) return BadRequest(new { error = "Invalid filename." });
        var extension = Path.GetExtension(filename).ToLowerInvariant();
        if (extension is not (".pdf" or ".jpg" or ".jpeg" or ".png" or ".docx" or ".xlsx" or ".txt" or ".csv"))
            return BadRequest(new { error = "Unsupported file type." });
        using var stream = new MemoryStream();
        await file.CopyToAsync(stream, ct);
        var bytes = stream.ToArray();
        var attachmentId = Guid.NewGuid();
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        // Serialize uploads for this item before enforcing the attachment quota.
        if (kind == "projects")
            await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE techops_projects SET version=version WHERE id={id}", ct);
        else
            await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE techops_work_orders SET version=version WHERE id={id}", ct);
        var count = await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM techops_attachments WHERE kind={kind} AND item_id={id}").SingleAsync(ct);
        if (count >= 10) return BadRequest(new { error = "Maximum 10 attachments per record." });
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO techops_attachments(id,item_id,kind,filename,data) VALUES ({attachmentId},{id},{kind},{filename},{bytes})
            """, ct);
        await Audit(kind, id, "Attached: " + filename, ct);
        await tx.CommitAsync(ct);
        await Notify();
        return NoContent();
    }

    [HttpGet("{kind}/{id:guid}/attachments/{attachmentId:guid}")]
    public async Task<IActionResult> Download(string kind, Guid id, Guid attachmentId, CancellationToken ct)
    {
        if (!await Exists(kind, id, ct)) return NotFound();
        var row = await db.Database.SqlQuery<AttachmentData>($"""
            SELECT filename AS "Filename", data AS "Data" FROM techops_attachments WHERE kind={kind} AND item_id={id} AND id={attachmentId}
            """).SingleOrDefaultAsync(ct);
        if (row is null) return NotFound();
        Response.Headers["X-Content-Type-Options"] = "nosniff";
        return File(row.Data, "application/octet-stream", row.Filename);
    }

    private static bool ValidDate(string? value) => string.IsNullOrEmpty(value) ||
        DateOnly.TryParseExact(value, "yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.None, out _);

    private async Task<bool> Exists(string kind, Guid id, CancellationToken ct) => kind switch
    {
        "projects" => await db.Database.SqlQuery<bool>($"SELECT EXISTS(SELECT 1 FROM techops_projects WHERE id={id}) AS \"Value\"").SingleAsync(ct),
        "orders" => await db.Database.SqlQuery<bool>($"SELECT EXISTS(SELECT 1 FROM techops_work_orders WHERE id={id}) AS \"Value\"").SingleAsync(ct),
        _ => false
    };

    private Task<int> Audit(string kind, Guid id, string action, CancellationToken ct)
    {
        var actor = User.Identity?.Name ?? User.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value ?? "admin";
        return db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO techops_activity(item_id,kind,actor,action) VALUES ({id},{kind},{actor},{action})
            """, ct);
    }

    private async Task Notify()
    {
        try { await hub.Clients.Group("admin").SendAsync("TechOperationsChanged"); }
        catch (Exception ex) { logger.LogWarning(ex, "Tech Operations saved, but live notification failed."); }
    }
}
