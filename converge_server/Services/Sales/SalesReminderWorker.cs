using converge_server.Data;
using converge_server.Models.Entities;
using converge_server.Services.Interfaces;
using Microsoft.EntityFrameworkCore;

namespace converge_server.Services.Sales
{
    /* The sales team's two "don't let this slip" reminders, swept on a timer:

       - follow-up tasks that have fallen due (FollowUpService does the work);
       - quotations about to lapse, and ones that just did.

       Same reasoning as ApprovalEscalationWorker for a sweep over per-item
       timers: it reads table state, so it is correct however long the server
       was down. Each reminder is stamped on its row when sent, so the sweep can
       run often (every 30 minutes) without repeating itself. */
    public class SalesReminderWorker : BackgroundService
    {
        private static readonly TimeSpan SweepInterval = TimeSpan.FromMinutes(30);

        // "Expires in N days" goes out once a quotation is this close.
        private const int ExpiryWarningDays = 3;

        /* Expired notices only for quotations that lapsed this recently. On the
           first run after this shipped every old draft would otherwise announce
           itself at once, burying the notifications that matter. */
        private const int ExpiredLookbackDays = 7;

        private readonly IServiceScopeFactory _scopeFactory;
        private readonly ILogger<SalesReminderWorker> _logger;

        public SalesReminderWorker(IServiceScopeFactory scopeFactory, ILogger<SalesReminderWorker> logger)
        {
            _scopeFactory = scopeFactory;
            _logger = logger;
        }

        protected override async Task ExecuteAsync(CancellationToken stoppingToken)
        {
            try
            {
                await Task.Delay(TimeSpan.FromMinutes(1), stoppingToken);
            }
            catch (OperationCanceledException)
            {
                return;
            }

            while (!stoppingToken.IsCancellationRequested)
            {
                try
                {
                    using var scope = _scopeFactory.CreateScope();
                    var followUps = scope.ServiceProvider.GetRequiredService<IFollowUpService>();
                    await followUps.SendDueRemindersAsync();

                    var context = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                    var notifications = scope.ServiceProvider.GetRequiredService<IUserNotificationService>();
                    await SendQuotationExpiryRemindersAsync(context, notifications);
                }
                catch (Exception ex)
                {
                    // Never let one bad sweep stop the worker; the next one retries.
                    _logger.LogError(ex, "Sales reminder sweep failed");
                }

                try
                {
                    await Task.Delay(SweepInterval, stoppingToken);
                }
                catch (OperationCanceledException)
                {
                    return;
                }
            }
        }

        private async Task SendQuotationExpiryRemindersAsync(AppDbContext context, IUserNotificationService notifications)
        {
            var today = DateTime.SpecifyKind(DateTime.UtcNow.Date, DateTimeKind.Utc);
            var warnBefore = today.AddDays(ExpiryWarningDays + 1);
            var lookback = today.AddDays(-ExpiredLookbackDays);

            // Only offers still on the table can lapse: Draft or Sent, and not
            // already turned into an order.
            var candidates = await context.Quotations
                .Include(q => q.Client)
                .Where(q => (q.Status == QuotationStatus.Draft || q.Status == QuotationStatus.Sent)
                            && q.SalesOrder == null
                            && q.ValidUntil != null
                            && q.ValidUntil >= lookback
                            && q.ValidUntil < warnBefore
                            && q.ExpiredNotifiedAt == null)
                .Take(100)
                .ToListAsync();

            var changed = false;
            foreach (var q in candidates)
            {
                var validUntil = q.ValidUntil!.Value.Date;
                var link = $"/sales/clients/{q.ClientId}?quotation={q.Id}";
                var clientName = q.Client?.Name ?? "client";

                try
                {
                    if (validUntil < today)
                    {
                        await notifications.AddAsync("quotation", "QuotationExpired",
                            $"⌛ {q.QuotationNumber} has expired — {clientName}",
                            $"Valid until {validUntil:MMM d}. Renew it to re-quote at current prices.",
                            link);
                        q.ExpiredNotifiedAt = DateTime.UtcNow;
                        q.ExpiryReminderSentAt ??= DateTime.UtcNow;
                        changed = true;
                    }
                    else if (q.ExpiryReminderSentAt == null)
                    {
                        var days = (validUntil - today).Days;
                        var when = days == 0 ? "today" : days == 1 ? "tomorrow" : $"in {days} days";
                        await notifications.AddAsync("quotation", "QuotationExpiring",
                            $"⏳ {q.QuotationNumber} expires {when} — {clientName}",
                            $"Valid until {validUntil:MMM d}",
                            link);
                        q.ExpiryReminderSentAt = DateTime.UtcNow;
                        changed = true;
                    }
                }
                catch (Exception ex)
                {
                    _logger.LogWarning(ex, "Failed to send expiry reminder for {QuotationNumber}", q.QuotationNumber);
                }
            }

            if (changed) await context.SaveChangesAsync();
        }
    }
}
