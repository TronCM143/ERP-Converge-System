using System.ComponentModel.DataAnnotations;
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
    public sealed record CreateItem(Guid Id, [Required, StringLength(160)] string Title, Guid? ProjectId);
    public sealed record ChangeStatus(string Previous, string Status);
    public sealed record Item(Guid Id, string Title, string Status, Guid? ProjectId);

    [HttpGet]
    public async Task<List<Item>> List(CancellationToken ct) =>
        await db.Database.SqlQuery<Item>($"""
            SELECT id AS "Id", title AS "Title", status AS "Status", project_id AS "ProjectId"
            FROM (
                SELECT id, title, status, NULL::uuid AS project_id, created_at FROM techops_projects
                UNION ALL
                SELECT id, title, status, project_id, created_at FROM techops_work_orders
            ) records ORDER BY created_at DESC, id
            """).ToListAsync(ct);

    [HttpPost]
    public async Task<IActionResult> Create(CreateItem item, CancellationToken ct)
    {
        var title = item.Title.Trim();
        if (title.Length == 0 || item.Id == Guid.Empty) return BadRequest(new { error = "Enter a title." });
        int count;
        if (item.ProjectId is Guid project)
        {
            count = await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO techops_work_orders(id, title, project_id)
                SELECT {item.Id}, {title}, id FROM techops_projects WHERE id = {project}
                ON CONFLICT (id) DO NOTHING
                """, ct);
        }
        else
        {
            count = await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO techops_projects(id, title) VALUES ({item.Id}, {title}) ON CONFLICT (id) DO NOTHING
                """, ct);
        }
        if (count == 0) return Conflict(new { error = "Refresh the list to check the project or existing item." });
        await Notify();
        return NoContent();
    }

    [HttpPatch("{kind}/{id:guid}")]
    public async Task<IActionResult> Update(string kind, Guid id, ChangeStatus change, CancellationToken ct)
    {
        if (change.Status is not ("Open" or "In progress" or "Completed"))
            return BadRequest(new { error = "Unknown status." });
        FormattableString sql;
        if (kind == "projects")
            sql = $"UPDATE techops_projects SET status={change.Status} WHERE id={id} AND status={change.Previous}";
        else if (kind == "orders")
            sql = $"UPDATE techops_work_orders SET status={change.Status} WHERE id={id} AND status={change.Previous}";
        else return NotFound();
        if (await db.Database.ExecuteSqlInterpolatedAsync(sql, ct) == 0)
            return Conflict(new { error = "Another admin changed this item. Check its latest status." });
        await Notify();
        return NoContent();
    }

    private async Task Notify()
    {
        try { await hub.Clients.Group("admin").SendAsync("TechOperationsChanged"); }
        catch (Exception ex) { logger.LogWarning(ex, "Tech Operations saved, but live notification failed."); }
    }
}
