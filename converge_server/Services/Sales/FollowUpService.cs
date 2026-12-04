using converge_server.Data;
using converge_server.Models.DTOs.Sales;
using converge_server.Models.Entities;
using converge_server.Services.Caching;
using converge_server.Services.Interfaces;
using Microsoft.EntityFrameworkCore;

namespace converge_server.Services.Sales
{
    public class FollowUpService : IFollowUpService
    {
        private readonly AppDbContext _context;
        private readonly IAuditService _auditService;
        private readonly IUserNotificationService _notifications;
        private readonly ICacheService _cache;
        private readonly ILogger<FollowUpService> _logger;

        public FollowUpService(
            AppDbContext context,
            IAuditService auditService,
            IUserNotificationService notifications,
            ICacheService cache,
            ILogger<FollowUpService> logger)
        {
            _context = context;
            _auditService = auditService;
            _notifications = notifications;
            _cache = cache;
            _logger = logger;
        }

        // A due date is a calendar day. Normalised to UTC midnight so "due today"
        // compares dates, and so Npgsql accepts it (timestamptz needs Kind=Utc).
        private static DateTime ToDueDate(DateTime value) =>
            DateTime.SpecifyKind(value.Date, DateTimeKind.Utc);

        private static FollowUpResponseDto Map(FollowUpTask t) => new()
        {
            Id = t.Id,
            ClientId = t.ClientId,
            ClientName = t.Client?.Name ?? string.Empty,
            Title = t.Title,
            Notes = t.Notes,
            DueAt = t.DueAt,
            IsDone = t.IsDone,
            CompletedAt = t.CompletedAt,
            CompletedBy = t.CompletedBy,
            CreatedBy = t.CreatedBy,
            CreatedAt = t.CreatedAt
        };

        public async Task<List<FollowUpResponseDto>> GetAsync(int? clientId, string status)
        {
            var query = _context.FollowUpTasks.AsNoTracking().Include(t => t.Client).AsQueryable();

            if (clientId.HasValue) query = query.Where(t => t.ClientId == clientId.Value);

            query = status?.ToLowerInvariant() switch
            {
                "done" => query.Where(t => t.IsDone),
                "all" => query,
                _ => query.Where(t => !t.IsDone)
            };

            // Open work reads soonest-first; finished work newest-first.
            var ordered = status?.ToLowerInvariant() == "done"
                ? query.OrderByDescending(t => t.CompletedAt)
                : query.OrderBy(t => t.IsDone).ThenBy(t => t.DueAt).ThenBy(t => t.Id);

            var list = await ordered.Take(200).ToListAsync();
            return list.Select(Map).ToList();
        }

        public async Task<FollowUpResponseDto> CreateAsync(SaveFollowUpDto dto, string actorUsername)
        {
            var client = await _context.Clients.FindAsync(dto.ClientId)
                ?? throw new KeyNotFoundException("Client not found.");

            var task = new FollowUpTask
            {
                ClientId = client.Id,
                Title = dto.Title.Trim(),
                Notes = string.IsNullOrWhiteSpace(dto.Notes) ? null : dto.Notes.Trim(),
                DueAt = ToDueDate(dto.DueAt),
                CreatedBy = actorUsername,
                CreatedAt = DateTime.UtcNow
            };

            _context.FollowUpTasks.Add(task);
            await _context.SaveChangesAsync();
            await _cache.RemoveAsync(CacheKeys.Clients);

            // Logged against the CLIENT so the activity feed names and links the
            // client, which is what a reader wants to know about a follow-up.
            await _auditService.LogAsync("Client", client.Id.ToString(), "FollowUpScheduled", actorUsername,
                null, task.Title, $"Follow-up \"{task.Title}\" scheduled for {task.DueAt:MMM d, yyyy}");

            task.Client = client;
            return Map(task);
        }

        public async Task<FollowUpResponseDto?> UpdateAsync(int id, SaveFollowUpDto dto, string actorUsername)
        {
            var task = await _context.FollowUpTasks.Include(t => t.Client).FirstOrDefaultAsync(t => t.Id == id);
            if (task == null) return null;

            var newDue = ToDueDate(dto.DueAt);
            if (newDue != task.DueAt)
            {
                // A moved date re-arms the reminder for the new day.
                task.ReminderSentAt = null;
            }

            task.Title = dto.Title.Trim();
            task.Notes = string.IsNullOrWhiteSpace(dto.Notes) ? null : dto.Notes.Trim();
            task.DueAt = newDue;

            await _context.SaveChangesAsync();
            await _cache.RemoveAsync(CacheKeys.Clients);
            return Map(task);
        }

        public async Task<FollowUpResponseDto?> CompleteAsync(int id, string actorUsername)
        {
            var task = await _context.FollowUpTasks.Include(t => t.Client).FirstOrDefaultAsync(t => t.Id == id);
            if (task == null) return null;
            if (task.IsDone) return Map(task);

            var now = DateTime.UtcNow;
            task.IsDone = true;
            task.CompletedAt = now;
            task.CompletedBy = actorUsername;

            /* The pipeline milestones these tasks exist to feed: the first
               completed follow-up sets "Follow-up 1st", every one moves
               "Follow-up Last". Both used to be typed in by hand. */
            if (task.Client != null)
            {
                task.Client.FirstFollowUpAt ??= now;
                task.Client.LastFollowUpAt = now;
            }

            await _context.SaveChangesAsync();
            await _cache.RemoveAsync(CacheKeys.Clients);

            await _auditService.LogAsync("Client", task.ClientId.ToString(), "FollowUpCompleted", actorUsername,
                null, task.Title, $"Follow-up \"{task.Title}\" completed");

            return Map(task);
        }

        public async Task<bool> DeleteAsync(int id, string actorUsername)
        {
            var task = await _context.FollowUpTasks.FirstOrDefaultAsync(t => t.Id == id);
            if (task == null) return false;

            _context.FollowUpTasks.Remove(task);
            await _context.SaveChangesAsync();
            await _cache.RemoveAsync(CacheKeys.Clients);
            return true;
        }

        public async Task<int> SendDueRemindersAsync()
        {
            var today = DateTime.SpecifyKind(DateTime.UtcNow.Date, DateTimeKind.Utc);
            var tomorrow = today.AddDays(1);

            var due = await _context.FollowUpTasks
                .Include(t => t.Client)
                .Where(t => !t.IsDone && t.ReminderSentAt == null && t.DueAt < tomorrow)
                .OrderBy(t => t.DueAt)
                .Take(100)
                .ToListAsync();

            var sent = 0;
            foreach (var task in due)
            {
                var clientName = task.Client?.Name ?? "client";
                var when = task.DueAt < today
                    ? $"Overdue since {task.DueAt:MMM d}"
                    : "Due today";

                try
                {
                    await _notifications.AddAsync(
                        "quotation",
                        "FollowUpDue",
                        $"⏰ Follow up with {clientName}: {task.Title}",
                        when,
                        $"/sales/clients/{task.ClientId}");
                    task.ReminderSentAt = DateTime.UtcNow;
                    sent++;
                }
                catch (Exception ex)
                {
                    _logger.LogWarning(ex, "Failed to send follow-up reminder for task {TaskId}", task.Id);
                }
            }

            if (sent > 0) await _context.SaveChangesAsync();
            return sent;
        }
    }
}
