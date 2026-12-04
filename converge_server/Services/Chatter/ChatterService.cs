using System.Net;
using converge_server.Data;
using converge_server.Models.DTOs.PurchaseOrder;
using converge_server.Models.Entities;
using converge_server.Services.Interfaces;
using Microsoft.EntityFrameworkCore;

namespace converge_server.Services.Chatter
{
    /* The chatter beside purchase orders and vendor bills (Odoo's Send message /
       Log note / Activities). The timeline merges what people wrote
       (RecordMessage) with what the system did (AuditLog for the same record),
       newest first. */
    public class ChatterService : IChatterService
    {
        public static readonly IReadOnlySet<string> EntityTypes = new HashSet<string> { "PurchaseOrder", "VendorBill" };
        public static readonly IReadOnlyList<string> ActivityTypes = new[] { "To-Do", "Email", "Call", "Meeting", "Upload Document" };

        private readonly AppDbContext _context;
        private readonly IEmailSender _email;
        private readonly ILogger<ChatterService> _logger;

        public ChatterService(AppDbContext context, IEmailSender email, ILogger<ChatterService> logger)
        {
            _context = context;
            _email = email;
            _logger = logger;
        }

        // The document's name for email subjects, and proof that it exists.
        private async Task<string> DocumentNameAsync(string entityType, string entityId)
        {
            if (!EntityTypes.Contains(entityType)) throw new InvalidOperationException("Unknown document type.");
            string? name = entityType switch
            {
                "PurchaseOrder" when Guid.TryParse(entityId, out var g) =>
                    await _context.PurchaseOrders.Where(p => p.Id == g).Select(p => p.PONumber).FirstOrDefaultAsync(),
                "VendorBill" when int.TryParse(entityId, out var i) =>
                    await _context.VendorBills.Where(b => b.Id == i).Select(b => b.BillNumber).FirstOrDefaultAsync(),
                _ => null
            };
            return name ?? throw new KeyNotFoundException("Document not found.");
        }

        public async Task<ChatterDto> GetAsync(string entityType, string entityId)
        {
            await DocumentNameAsync(entityType, entityId);

            var messages = await _context.RecordMessages.AsNoTracking()
                .Where(m => m.EntityType == entityType && m.EntityId == entityId)
                .Select(m => new ChatterEntryDto
                {
                    Id = "m" + m.Id,
                    Kind = m.Kind,
                    Author = m.Author,
                    CreatedAt = m.CreatedAt,
                    Body = m.Body,
                    EmailedTo = m.EmailedTo
                })
                .ToListAsync();

            var history = await _context.AuditLogs.AsNoTracking()
                .Where(a => a.EntityType == entityType && a.EntityId == entityId)
                .Select(a => new ChatterEntryDto
                {
                    Id = "a" + a.Id,
                    Kind = "system",
                    Author = a.ChangedBy,
                    CreatedAt = a.ChangedAt,
                    Body = a.Details ?? a.Action,
                    Action = a.Action,
                    OldValue = a.OldValue,
                    NewValue = a.NewValue
                })
                .ToListAsync();

            var activities = await _context.RecordActivities.AsNoTracking()
                .Where(a => a.EntityType == entityType && a.EntityId == entityId && a.DoneAt == null)
                .OrderBy(a => a.DueDate)
                .Select(a => new ChatterActivityDto
                {
                    Id = a.Id,
                    ActivityType = a.ActivityType,
                    Summary = a.Summary,
                    Note = a.Note,
                    DueDate = a.DueDate,
                    AssignedTo = a.AssignedTo,
                    CreatedBy = a.CreatedBy,
                    CreatedAt = a.CreatedAt
                })
                .ToListAsync();

            return new ChatterDto
            {
                Entries = messages.Concat(history).OrderByDescending(e => e.CreatedAt).ToList(),
                Activities = activities
            };
        }

        public async Task PostMessageAsync(string entityType, string entityId, PostMessageDto dto, string actorUsername)
        {
            var name = await DocumentNameAsync(entityType, entityId);
            var body = dto.Body?.Trim() ?? "";
            if (body.Length == 0) throw new InvalidOperationException("Write something first.");
            var kind = dto.Kind == "message" ? "message" : "note";

            var sentTo = new List<string>();
            if (kind == "message")
            {
                var emails = (dto.Emails ?? new List<string>())
                    .Select(e => e.Trim()).Where(e => e.Contains('@'))
                    .Distinct(StringComparer.OrdinalIgnoreCase).ToList();
                if (emails.Count == 0)
                    throw new InvalidOperationException("Add the email address to send the message to, or log a note instead.");

                var html = $"<div style=\"font-family:Arial,sans-serif;font-size:14px;line-height:1.5\">{WebUtility.HtmlEncode(body).Replace("\n", "<br>")}</div>";
                foreach (var to in emails)
                {
                    try
                    {
                        await _email.SendAsync(to, $"Re: {name}", html);
                        sentTo.Add(to);
                    }
                    catch (Exception ex)
                    {
                        _logger.LogWarning(ex, "Chatter message on {Doc} to {Email} failed", name, to);
                    }
                }
                if (sentTo.Count == 0)
                    throw new InvalidOperationException("The message could not be emailed. Check the email settings, or log it as a note.");
            }

            _context.RecordMessages.Add(new RecordMessage
            {
                EntityType = entityType,
                EntityId = entityId,
                Kind = kind,
                Body = body,
                Author = actorUsername,
                EmailedTo = sentTo.Count > 0 ? string.Join(", ", sentTo) : null
            });
            await _context.SaveChangesAsync();
        }

        public async Task<int> ScheduleActivityAsync(string entityType, string entityId, ScheduleActivityDto dto, string actorUsername)
        {
            await DocumentNameAsync(entityType, entityId);
            if (!await _context.Users.AnyAsync(u => u.Username == dto.AssignedTo))
                throw new InvalidOperationException("Assign the activity to an existing user.");

            var activity = new RecordActivity
            {
                EntityType = entityType,
                EntityId = entityId,
                ActivityType = ActivityTypes.Contains(dto.ActivityType) ? dto.ActivityType : "To-Do",
                Summary = dto.Summary.Trim(),
                Note = string.IsNullOrWhiteSpace(dto.Note) ? null : dto.Note.Trim(),
                DueDate = DateTime.SpecifyKind(dto.DueDate.Date, DateTimeKind.Utc),
                AssignedTo = dto.AssignedTo,
                CreatedBy = actorUsername
            };
            _context.RecordActivities.Add(activity);
            await _context.SaveChangesAsync();
            return activity.Id;
        }

        public async Task MarkActivityDoneAsync(int activityId, string? feedback, string actorUsername)
        {
            var activity = await _context.RecordActivities.FirstOrDefaultAsync(a => a.Id == activityId)
                ?? throw new KeyNotFoundException("Activity not found.");
            if (activity.DoneAt != null) throw new InvalidOperationException("This activity is already done.");

            activity.DoneAt = DateTime.UtcNow;
            activity.DoneBy = actorUsername;
            activity.Feedback = string.IsNullOrWhiteSpace(feedback) ? null : feedback.Trim();
            _context.RecordMessages.Add(new RecordMessage
            {
                EntityType = activity.EntityType,
                EntityId = activity.EntityId,
                Kind = "note",
                Body = $"✓ {activity.ActivityType} done: {activity.Summary}" + (activity.Feedback != null ? $"\n{activity.Feedback}" : ""),
                Author = actorUsername
            });
            await _context.SaveChangesAsync();
        }

        public async Task CancelActivityAsync(int activityId, string actorUsername)
        {
            var activity = await _context.RecordActivities.FirstOrDefaultAsync(a => a.Id == activityId)
                ?? throw new KeyNotFoundException("Activity not found.");
            if (activity.DoneAt != null) throw new InvalidOperationException("A finished activity can't be cancelled.");
            _context.RecordActivities.Remove(activity);
            await _context.SaveChangesAsync();
        }
    }
}
