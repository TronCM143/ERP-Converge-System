using converge_server.Data;
using converge_server.Models.DTOs.Client;
using converge_server.Models.Entities;
using converge_server.Services.Caching;
using converge_server.Services.Interfaces;
using Microsoft.EntityFrameworkCore;
using System.Text.Json;

namespace converge_server.Services.Clients
{
    public class ClientService : IClientService
    {
        private readonly AppDbContext _context;
        private readonly IAuditService _auditService;
        private readonly IQuoteApprovalService _approvalService;
        private readonly INotificationDispatchService _dispatchService;
        private readonly ICacheService _cache;
        private readonly IWonDealSheetService _wonDealSheetService;
        private readonly ISalesOrderService _salesOrderService;

        public ClientService(
            AppDbContext context,
            IAuditService auditService,
            INotificationDispatchService dispatchService,
            ICacheService cache,
            IWonDealSheetService wonDealSheetService,
            IQuoteApprovalService approvalService,
            ISalesOrderService salesOrderService)
        {
            _context = context;
            _auditService = auditService;
            _dispatchService = dispatchService;
            _cache = cache;
            _wonDealSheetService = wonDealSheetService;
            _approvalService = approvalService;
            _salesOrderService = salesOrderService;
        }

        public async Task<List<ClientResponseDto>> GetClientsAsync()
        {
            var cached = await _cache.GetAsync<List<ClientResponseDto>>(CacheKeys.Clients);
            if (cached != null)
            {
                return cached;
            }

            var clients = await _context.Clients
                .OrderBy(c => c.SortOrder)
                .ThenBy(c => c.Id)
                .Select(c => new ClientResponseDto
                {
                    Id = c.Id,
                    Name = c.Name,
                    Address = c.Address,
                    ContactNumber = c.ContactNumber,
                    ContactPerson = c.ContactPerson,
                    Email = c.Email,
                    Notes = c.Notes,
                    Stage = c.Stage.ToString(),
                    StageEnteredAt = c.StageEnteredAt,
                    SiteSurveyEndorsedAt = c.SiteSurveyEndorsedAt,
                    SiteSurveyCompletedAt = c.SiteSurveyCompletedAt,
                    EngineeringDesignEndorsedAt = c.EngineeringDesignEndorsedAt,
                    EngineeringDesignCompletedAt = c.EngineeringDesignCompletedAt,
                    RfqBomEndorsedAt = c.RfqBomEndorsedAt,
                    RfqBomCompletedAt = c.RfqBomCompletedAt,
                    QuoteEndorsedAt = c.QuoteEndorsedAt,
                    QuoteSubmittedAt = c.QuoteSubmittedAt,
                    NegoReviewStartedAt = c.NegoReviewStartedAt,
                    NegoReviewCompletedAt = c.NegoReviewCompletedAt,
                    FirstFollowUpAt = c.FirstFollowUpAt,
                    LastFollowUpAt = c.LastFollowUpAt,
                    WonAt = c.WonAt,
                    LostAt = c.LostAt,
                    AccentColor = c.AccentColor,
                    // Soonest open follow-up, for the card's due/overdue chip.
                    NextFollowUpAt = c.FollowUpTasks
                        .Where(t => !t.IsDone)
                        .OrderBy(t => t.DueAt)
                        .Select(t => (DateTime?)t.DueAt)
                        .FirstOrDefault(),
                    QuotationCount = c.Quotations.Count,
                    TotalSales = c.Quotations.Where(q => q.Status == QuotationStatus.Approved).Sum(q => (decimal?)q.GrandTotal) ?? 0,
                    // Newest quotation regardless of status — this is what the
                    // board card shows, so a client with a live (unapproved)
                    // deal reads as its real value instead of a flat 0.
                    CurrentOpportunity = c.Quotations
                        .OrderByDescending(q => q.CreatedAt)
                        .Select(q => (decimal?)q.GrandTotal)
                        .FirstOrDefault(),
                    // Same "newest quotation" the gate judges, so the badge on the
                    // card and the server's answer to a drag can never disagree.
                    ApprovalState = c.Quotations
                        .OrderByDescending(q => q.CreatedAt)
                        .Select(q => q.ApprovalState.ToString())
                        .FirstOrDefault() ?? "NotRequired",
                    CurrentService = c.Quotations
                        .OrderByDescending(q => q.CreatedAt)
                        .Select(q => q.QuotationName)
                        .FirstOrDefault(),
                    LastUpdated = c.Quotations.Any() ? c.Quotations.Max(q => q.UpdatedAt) : c.CreatedAt,
                    // Entries older than the row itself are skipped: ids were
                    // reused after a DB reset, so an old id's history isn't this one's.
                    LastActivityAt = _context.AuditLogs
                        .Where(a =>
                            (a.EntityType == "Client" && a.EntityId == c.Id.ToString() && a.ChangedAt >= c.CreatedAt) ||
                            (a.EntityType == "Quotation" && c.Quotations.Any(q => q.Id.ToString() == a.EntityId && a.ChangedAt >= q.CreatedAt)))
                        .Max(a => (DateTime?)a.ChangedAt) ?? c.CreatedAt,
                    SrNo = c.Quotations
                        .OrderByDescending(q => q.CreatedAt)
                        .Select(q => q.ServiceRequestNumber)
                        .FirstOrDefault(),
                    CurrentQuotationNumber = c.Quotations
                        .OrderByDescending(q => q.CreatedAt)
                        .Select(q => q.QuotationNumber)
                        .FirstOrDefault(),
                    SalesOwner = _context.AuditLogs
                        .Where(a => a.EntityType == "Quotation" && a.Action == "Created" && a.ChangedBy != "system"
                            && c.Quotations.Any(q => q.Id.ToString() == a.EntityId && a.ChangedAt >= q.CreatedAt))
                        .OrderBy(a => a.ChangedAt)
                        .Select(a => a.ChangedBy)
                        .FirstOrDefault(),
                    CurrentProjectId = c.Quotations
                        .Where(q => q.Status == QuotationStatus.Draft || q.Status == QuotationStatus.Sent)
                        .OrderByDescending(q => q.CreatedAt)
                        .Select(q => (int?)q.Id)
                        .FirstOrDefault(),
                    CreatedAt = c.CreatedAt
                })
                .ToListAsync();

            await ApplyCurrentProjectMilestonesAsync(clients);
            await _cache.SetAsync(CacheKeys.Clients, clients, TimeSpan.FromMinutes(2));
            return clients;
        }

        public async Task<ClientResponseDto?> GetClientAsync(int clientId)
        {
            var client = await _context.Clients
                .Where(c => c.Id == clientId)
                .Select(c => new ClientResponseDto
                {
                    Id = c.Id,
                    Name = c.Name,
                    Address = c.Address,
                    ContactNumber = c.ContactNumber,
                    ContactPerson = c.ContactPerson,
                    Email = c.Email,
                    Notes = c.Notes,
                    Stage = c.Stage.ToString(),
                    StageEnteredAt = c.StageEnteredAt,
                    SiteSurveyEndorsedAt = c.SiteSurveyEndorsedAt,
                    SiteSurveyCompletedAt = c.SiteSurveyCompletedAt,
                    EngineeringDesignEndorsedAt = c.EngineeringDesignEndorsedAt,
                    EngineeringDesignCompletedAt = c.EngineeringDesignCompletedAt,
                    RfqBomEndorsedAt = c.RfqBomEndorsedAt,
                    RfqBomCompletedAt = c.RfqBomCompletedAt,
                    QuoteEndorsedAt = c.QuoteEndorsedAt,
                    QuoteSubmittedAt = c.QuoteSubmittedAt,
                    NegoReviewStartedAt = c.NegoReviewStartedAt,
                    NegoReviewCompletedAt = c.NegoReviewCompletedAt,
                    FirstFollowUpAt = c.FirstFollowUpAt,
                    LastFollowUpAt = c.LastFollowUpAt,
                    WonAt = c.WonAt,
                    LostAt = c.LostAt,
                    AccentColor = c.AccentColor,
                    // Soonest open follow-up, for the card's due/overdue chip.
                    NextFollowUpAt = c.FollowUpTasks
                        .Where(t => !t.IsDone)
                        .OrderBy(t => t.DueAt)
                        .Select(t => (DateTime?)t.DueAt)
                        .FirstOrDefault(),
                    QuotationCount = c.Quotations.Count,
                    TotalSales = c.Quotations.Where(q => q.Status == QuotationStatus.Approved).Sum(q => (decimal?)q.GrandTotal) ?? 0,
                    // Newest quotation regardless of status — this is what the
                    // board card shows, so a client with a live (unapproved)
                    // deal reads as its real value instead of a flat 0.
                    CurrentOpportunity = c.Quotations
                        .OrderByDescending(q => q.CreatedAt)
                        .Select(q => (decimal?)q.GrandTotal)
                        .FirstOrDefault(),
                    // Same "newest quotation" the gate judges, so the badge on the
                    // card and the server's answer to a drag can never disagree.
                    ApprovalState = c.Quotations
                        .OrderByDescending(q => q.CreatedAt)
                        .Select(q => q.ApprovalState.ToString())
                        .FirstOrDefault() ?? "NotRequired",
                    CurrentService = c.Quotations
                        .OrderByDescending(q => q.CreatedAt)
                        .Select(q => q.QuotationName)
                        .FirstOrDefault(),
                    LastUpdated = c.Quotations.Any() ? c.Quotations.Max(q => q.UpdatedAt) : c.CreatedAt,
                    // Entries older than the row itself are skipped: ids were
                    // reused after a DB reset, so an old id's history isn't this one's.
                    LastActivityAt = _context.AuditLogs
                        .Where(a =>
                            (a.EntityType == "Client" && a.EntityId == c.Id.ToString() && a.ChangedAt >= c.CreatedAt) ||
                            (a.EntityType == "Quotation" && c.Quotations.Any(q => q.Id.ToString() == a.EntityId && a.ChangedAt >= q.CreatedAt)))
                        .Max(a => (DateTime?)a.ChangedAt) ?? c.CreatedAt,
                    SrNo = c.Quotations
                        .OrderByDescending(q => q.CreatedAt)
                        .Select(q => q.ServiceRequestNumber)
                        .FirstOrDefault(),
                    CurrentQuotationNumber = c.Quotations
                        .OrderByDescending(q => q.CreatedAt)
                        .Select(q => q.QuotationNumber)
                        .FirstOrDefault(),
                    SalesOwner = _context.AuditLogs
                        .Where(a => a.EntityType == "Quotation" && a.Action == "Created" && a.ChangedBy != "system"
                            && c.Quotations.Any(q => q.Id.ToString() == a.EntityId && a.ChangedAt >= q.CreatedAt))
                        .OrderBy(a => a.ChangedAt)
                        .Select(a => a.ChangedBy)
                        .FirstOrDefault(),
                    CurrentProjectId = c.Quotations
                        .Where(q => q.Status == QuotationStatus.Draft || q.Status == QuotationStatus.Sent)
                        .OrderByDescending(q => q.CreatedAt)
                        .Select(q => (int?)q.Id)
                        .FirstOrDefault(),
                    CreatedAt = c.CreatedAt
                })
                .FirstOrDefaultAsync();

            if (client != null) await ApplyCurrentProjectMilestonesAsync(new List<ClientResponseDto> { client });
            return client;
        }

        /* Milestones are per project: replace each DTO's (client-held) dates
           with its current project's, in one query for the whole list. */
        private async Task ApplyCurrentProjectMilestonesAsync(List<ClientResponseDto> dtos)
        {
            var ids = dtos.Where(d => d.CurrentProjectId != null).Select(d => d.CurrentProjectId!.Value).ToList();
            if (ids.Count == 0) return;
            var projects = await _context.Quotations
                .AsNoTracking()
                .Where(q => ids.Contains(q.Id))
                .ToDictionaryAsync(q => q.Id);
            foreach (var dto in dtos)
            {
                if (dto.CurrentProjectId is int id && projects.TryGetValue(id, out var q))
                {
                    PipelineMilestones.Assign(q, dto);
                    dto.CurrentProjectNumber = q.QuotationNumber;
                }
            }
        }

        // Where a client's milestone dates are written: its current project, or
        // the client itself while it has no open quotation.
        private async Task<IPipelineMilestones> MilestoneTargetAsync(Client client)
        {
            var project = await _context.Quotations
                .Where(q => q.ClientId == client.Id && (q.Status == QuotationStatus.Draft || q.Status == QuotationStatus.Sent))
                .OrderByDescending(q => q.CreatedAt)
                .FirstOrDefaultAsync();
            return (IPipelineMilestones?)project ?? client;
        }

        public async Task<ClientResponseDto> CreateClientAsync(CreateClientDto dto)
        {
            // New cards land at the bottom of their column.
            var maxSortOrder = await _context.Clients.MaxAsync(c => (int?)c.SortOrder) ?? 0;

            var client = new Client
            {
                Name = dto.Name,
                Address = dto.Address,
                ContactNumber = dto.ContactNumber,
                ContactPerson = dto.ContactPerson,
                Email = dto.Email,
                Notes = dto.Notes,
                SiteSurveyEndorsedAt = dto.SiteSurveyEndorsedAt,
                SiteSurveyCompletedAt = dto.SiteSurveyCompletedAt,
                EngineeringDesignEndorsedAt = dto.EngineeringDesignEndorsedAt,
                EngineeringDesignCompletedAt = dto.EngineeringDesignCompletedAt,
                RfqBomEndorsedAt = dto.RfqBomEndorsedAt,
                RfqBomCompletedAt = dto.RfqBomCompletedAt,
                QuoteEndorsedAt = dto.QuoteEndorsedAt,
                QuoteSubmittedAt = dto.QuoteSubmittedAt,
                NegoReviewStartedAt = dto.NegoReviewStartedAt,
                NegoReviewCompletedAt = dto.NegoReviewCompletedAt,
                FirstFollowUpAt = dto.FirstFollowUpAt,
                LastFollowUpAt = dto.LastFollowUpAt,
                Stage = ClientStage.Leads,
                StageEnteredAt = DateTime.UtcNow,
                SortOrder = maxSortOrder + 1,
                CreatedAt = DateTime.UtcNow
            };

            _context.Clients.Add(client);
            await _context.SaveChangesAsync();
            await _cache.RemoveAsync(CacheKeys.Clients);

            await _auditService.LogAsync("Client", client.Id.ToString(), "Created", "system", null, JsonSerializer.Serialize(dto));

            return (await GetClientAsync(client.Id))!;
        }

        public async Task<ClientResponseDto?> UpdateClientAsync(int clientId, CreateClientDto dto)
        {
            var client = await _context.Clients.FindAsync(clientId);
            if (client == null)
            {
                return null;
            }

            client.Name = dto.Name;
            client.Address = dto.Address;
            client.ContactNumber = dto.ContactNumber;
            client.ContactPerson = dto.ContactPerson;
            client.Email = dto.Email;
            client.Notes = dto.Notes;
            /* Contact details only. Milestone dates are per project (edited in the
               project's milestones dialog, stamped by board moves) and follow-up
               dates come from follow-up tasks — the client form no longer carries
               either, so it must not overwrite them. */

            await _context.SaveChangesAsync();
            await _cache.RemoveAsync(CacheKeys.Clients);
            await _auditService.LogAsync("Client", clientId.ToString(), "Updated", "system", null, JsonSerializer.Serialize(dto));

            return await GetClientAsync(clientId);
        }

        public async Task<ClientResponseDto?> UpdateClientAccentAsync(int clientId, string? accentColor)
        {
            var client = await _context.Clients.FindAsync(clientId);
            if (client == null)
            {
                return null;
            }

            // Normalised to lowercase so "#1F6FB2" and "#1f6fb2" don't render as
            // two different-looking values in the picker's "current colour" dot.
            client.AccentColor = string.IsNullOrWhiteSpace(accentColor)
                ? null
                : accentColor.Trim().ToLowerInvariant();

            await _context.SaveChangesAsync();
            await _cache.RemoveAsync(CacheKeys.Clients);

            // Deliberately not audit-logged: a card colour is a display
            // preference, and logging it would bury real pipeline changes in
            // the activity feed.

            return await GetClientAsync(clientId);
        }

        public async Task<(ClientResponseDto? Client, bool WonSheetSaved)> UpdateClientStageAsync(int clientId, ClientStage stage)
        {
            var client = await _context.Clients.FindAsync(clientId);
            if (client == null)
            {
                return (null, false);
            }

            var result = await PrepareStageChangeAsync(client, stage, "system");
            await _context.SaveChangesAsync();
            await _cache.RemoveAsync(CacheKeys.Clients);

            var wonSheetSaved = false;
            if (result != null)
            {
                await _auditService.LogAsync("Client", clientId.ToString(), "StageChanged", "system", result.OldStage.ToString(), result.NewStage.ToString(), $"Stage changed from {result.OldStage} to {result.NewStage}");

                // Dispatch notifications
                await _dispatchService.DispatchAsync(Models.Entities.NotificationType.StageChanged, "Client Stage Changed", $"Client {client.Name} moved from {result.OldStage} to {result.NewStage}.");

                if (result.EnteredWon)
                {
                    var approved = await ApproveWonQuotationAsync(client, "system");
                    if (approved != null)
                    {
                        await _context.SaveChangesAsync();
                        await _salesOrderService.TryCreateForWonQuotationAsync(approved.Id, "system");
                    }

                    wonSheetSaved = await HandleWonAsync(client);
                }
                // Kept in step with the board's reorder path: whichever route a
                // client reaches Lost by, its sent quotation is settled the same
                // way. No reason is available here — this endpoint has no dialog
                // behind it.
                else if (result.EnteredLost)
                {
                    var rejected = await RejectLostQuotationAsync(client, "system", null);
                    if (rejected != null) await _context.SaveChangesAsync();
                }
            }

            return (await GetClientAsync(clientId), wonSheetSaved);
        }

        // Milestone dates the board may stamp, with the wording used in history.
        public static readonly IReadOnlyDictionary<string, string> MilestoneLabels =
            new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
            {
                [nameof(Client.SiteSurveyCompletedAt)] = "Site survey completed",
                [nameof(Client.SiteSurveyEndorsedAt)] = "Site survey endorsed",
                [nameof(Client.EngineeringDesignEndorsedAt)] = "Eng'g design endorsed",
                [nameof(Client.EngineeringDesignCompletedAt)] = "Eng'g design completed",
                [nameof(Client.RfqBomEndorsedAt)] = "RFQ / BOM endorsed",
                [nameof(Client.RfqBomCompletedAt)] = "RFQ / BOM completed",
                [nameof(Client.QuoteEndorsedAt)] = "Quote endorsed",
                [nameof(Client.QuoteSubmittedAt)] = "Quote submitted",
                [nameof(Client.NegoReviewStartedAt)] = "Nego / review started",
                [nameof(Client.NegoReviewCompletedAt)] = "Nego / review completed"
            };

        // Board column names for messages ("moved to RFQ / Quote"). Retired
        // stages read as the column that shows them (see pipeline.ts boardStage).
        public static string StageLabel(ClientStage stage) => stage switch
        {
            ClientStage.SiteSurvey => "Site Survey",
            ClientStage.EngineeringDesign => "Eng'g Design",
            ClientStage.Quote => "RFQ / Quote",
            ClientStage.NegoReview or ClientStage.Proposal or ClientStage.Pending => "Nego / Review",
            ClientStage.Followup => "Follow-up",
            ClientStage.Completed => "Started",
            ClientStage.Cancelled => "Lost",
            _ => stage.ToString()
        };

        /* A drop into a sub-column of an expanded group. Backward moves are
           allowed: a card sits in the furthest sub-column it has a date for, so
           moving it back means clearing the group's later dates (the board sends
           which). Then the target sub-column's own date is recorded if empty. */
        public async Task ApplyMilestoneMoveAsync(int clientId, string? stamp, IReadOnlyCollection<string>? clear, string actorUsername)
        {
            if (clear != null && clear.Count > 0)
            {
                await ClearMilestonesAsync(clientId, clear, actorUsername);
            }
            if (!string.IsNullOrWhiteSpace(stamp))
            {
                await StampMilestoneAsync(clientId, stamp, actorUsername);
            }
        }

        private async Task ClearMilestonesAsync(int clientId, IEnumerable<string> milestones, string actorUsername)
        {
            var keys = milestones
                .Select(m => MilestoneLabels.Keys.FirstOrDefault(k => string.Equals(k, m, StringComparison.OrdinalIgnoreCase)))
                .Where(k => k != null)
                .Select(k => k!)
                .Distinct()
                .ToList();
            if (keys.Count == 0) return;
            var client = await _context.Clients.FirstOrDefaultAsync(c => c.Id == clientId);
            if (client == null) return;

            // Same place the dates are read from and stamped: the current project.
            var target = await MilestoneTargetAsync(client);
            var cleared = new List<string>();
            foreach (var key in keys)
            {
                var prop = typeof(IPipelineMilestones).GetProperty(key)!;
                if (prop.GetValue(target) == null) continue;
                prop.SetValue(target, null);
                cleared.Add(MilestoneLabels[key]);
            }
            if (cleared.Count == 0) return;

            await _context.SaveChangesAsync();
            await _cache.RemoveAsync(CacheKeys.Clients);
            var project = target as Quotation;
            await _auditService.LogAsync("Client", clientId.ToString(), "MilestonesCleared", actorUsername, null, null,
                $"Moved back on the board — cleared {string.Join(", ", cleared)}{(project != null ? $" ({project.QuotationNumber})" : "")}");
        }

        /* Makes a board move that sales sent for approval instead of making it
           (approval purpose "Move"). Runs the same path as a drag — stage
           change, audit, Won / Lost side effects — with the card landing at the
           bottom of its new column. The approval IS the sign-off, so the
           Nego / Review gate is not asked again. */
        public async Task<bool> ApplyApprovedMoveAsync(int clientId, ClientStage stage, string? milestone, IReadOnlyCollection<string>? clear, string actorUsername)
        {
            var current = await _context.Clients
                .AsNoTracking()
                .Where(c => c.Id == clientId)
                .Select(c => (ClientStage?)c.Stage)
                .FirstOrDefaultAsync();
            if (current == null) return false;

            if (current != stage)
            {
                var order = await _context.Clients
                    .Where(c => c.Stage == stage && c.Id != clientId)
                    .OrderBy(c => c.SortOrder)
                    .Select(c => c.Id)
                    .ToListAsync();
                order.Add(clientId);
                var (ok, _, _, _) = await ReorderClientsAsync(stage, order, actorUsername, null, null, skipApproval: true);
                if (!ok) return false;
            }

            await ApplyMilestoneMoveAsync(clientId, milestone, clear, actorUsername);
            return true;
        }

        /* Records one milestone date as "now", only if it is still empty — an
           existing date is history and is never overwritten from the board. */
        public async Task<bool> StampMilestoneAsync(int clientId, string milestone, string actorUsername)
        {
            var key = MilestoneLabels.Keys.FirstOrDefault(k => string.Equals(k, milestone, StringComparison.OrdinalIgnoreCase));
            if (key == null) return false;
            var client = await _context.Clients.FirstOrDefaultAsync(c => c.Id == clientId);
            if (client == null) return false;

            // Recorded on the client's current project (newest open quotation),
            // or held on the client until its first quotation exists.
            var target = await MilestoneTargetAsync(client);
            var prop = typeof(IPipelineMilestones).GetProperty(key)!;
            if (prop.GetValue(target) != null) return false;

            var now = DateTime.UtcNow;
            prop.SetValue(target, now);
            await _context.SaveChangesAsync();
            await _cache.RemoveAsync(CacheKeys.Clients);
            var project = target as Quotation;
            await _auditService.LogAsync("Client", clientId.ToString(), "MilestoneSet", actorUsername, null, now.ToString("o"),
                $"{MilestoneLabels[key]}{(project != null ? $" ({project.QuotationNumber})" : "")} — {now.AddHours(8):MMM d, yyyy}");
            return true;
        }

        public async Task<(bool Success, bool WonSheetSaved, string? DecidedQuotationNumber, decimal? DecidedAmount)> ReorderClientsAsync(ClientStage stage, List<int> orderedClientIds, string actorUsername, List<string>? wonNotifyEmails = null, string? lossReason = null, bool skipApproval = false)
        {
            var clientsToUpdate = await _context.Clients
                .Where(c => orderedClientIds.Contains(c.Id))
                .ToListAsync();

            if (clientsToUpdate.Count == 0)
            {
                return (false, false, null, null);
            }

            // At most one card changes column per drag; the rest are same-column reorders.
            Client? movedClient = null;
            StageChangeResult? stageChange = null;

            foreach (var client in clientsToUpdate)
            {
                if (client.Stage != stage)
                {
                    movedClient = client;
                    stageChange = await PrepareStageChangeAsync(client, stage, actorUsername, skipApproval);
                }
                client.SortOrder = orderedClientIds.IndexOf(client.Id);
            }

            await _context.SaveChangesAsync();
            await _cache.RemoveAsync(CacheKeys.Clients);

            var wonSheetSaved = false;
            Quotation? decided = null;
            if (stageChange != null && movedClient != null)
            {
                // The loss reason the board collected has no column of its own on Client,
                // so the audit entry is where it is kept — otherwise the dialog
                // asks "why?" and throws the answer away.
                var stageDetail = $"Stage changed from {stageChange.OldStage} to {stageChange.NewStage}"
                    + (stageChange.EnteredLost && !string.IsNullOrWhiteSpace(lossReason) ? $" — {lossReason.Trim()}" : "");
                await _auditService.LogAsync("Client", movedClient.Id.ToString(), "StageChanged", actorUsername, stageChange.OldStage.ToString(), stageChange.NewStage.ToString(), stageDetail);

                await _dispatchService.DispatchAsync(Models.Entities.NotificationType.StageChanged, "Client Stage Changed", $"Client {movedClient.Name} moved from {stageChange.OldStage} to {stageChange.NewStage}.");

                if (stageChange.EnteredWon)
                {
                    // Book the deal BEFORE the sheet/email so the row logged to
                    // the spreadsheet reflects an approved quotation.
                    decided = await ApproveWonQuotationAsync(movedClient, actorUsername);
                    if (decided != null)
                    {
                        await _context.SaveChangesAsync();
                        // The won quote becomes a confirmed order; never blocks the move.
                        await _salesOrderService.TryCreateForWonQuotationAsync(decided.Id, actorUsername);
                    }

                    wonSheetSaved = await HandleWonAsync(movedClient, wonNotifyEmails);
                }
                else if (stageChange.EnteredLost)
                {
                    // The mirror of the Won booking. Every "lost" figure in the
                    // app — the won/lost chart included — counts REJECTED
                    // quotations, so a card in Lost whose quotation is still
                    // sitting at Sent registers nowhere.
                    decided = await RejectLostQuotationAsync(movedClient, actorUsername, lossReason);
                    if (decided != null) await _context.SaveChangesAsync();
                }
            }

            return (true, wonSheetSaved, decided?.QuotationNumber, decided?.GrandTotal);
        }

        // Fires everything tied to a client entering Won: the notification
        // email and a logged row in the "Deals Won" Google Sheet. Named after
        // the client's latest quotation, e.g. project code "QTN-2026-0004".
        // overrideEmails is non-null only when the Kanban drag went through the
        // pre-move confirmation dialog: null keeps the default admin-configured
        // recipient list, a (possibly empty) list sends to exactly those emails.
        private async Task<bool> HandleWonAsync(Client client, List<string>? overrideEmails = null)
        {
            var latestQuotation = await _context.Quotations
                .Where(q => q.ClientId == client.Id)
                .OrderByDescending(q => q.CreatedAt)
                .Select(q => new { q.QuotationNumber, q.GrandTotal })
                .FirstOrDefaultAsync();

            var subject = $"🎉 Deal Won — {client.Name}";
            var body = latestQuotation != null
                ? $"<p>Quotation <strong>{latestQuotation.QuotationNumber}</strong> from client <strong>{client.Name}</strong> was already <strong>WON</strong>! 🎉</p>"
                : $"<p>Client <strong>{client.Name}</strong> was moved to <strong>WON</strong>! 🎉</p>";

            if (overrideEmails != null)
            {
                await _dispatchService.DispatchToExplicitRecipientsAsync(Models.Entities.NotificationType.WonApproval, subject, body, overrideEmails);
            }
            else
            {
                await _dispatchService.DispatchAsync(Models.Entities.NotificationType.WonApproval, subject, body);
            }

            return await _wonDealSheetService.AppendWonDealAsync(
                projectCode: latestQuotation?.QuotationNumber ?? $"CLIENT-{client.Id}",
                clientName: client.Name,
                totalSales: latestQuotation?.GrandTotal ?? 0m,
                wonDate: DateTime.UtcNow);
        }

        public async Task<StageChangeResult?> PrepareStageChangeAsync(Client trackedClient, ClientStage newStage, string actorUsername, bool skipApproval = false)
        {
            if (trackedClient.Stage == newStage)
            {
                return null;
            }

            /* The approval gate, enforced here rather than in the controller so
               EVERY route into Proposal passes it - the board's reorder, the
               PATCH stage endpoint, and anything added later. The spec requires
               that an API call cannot bypass approval, and a check in one
               controller action would not deliver that. */
            if ((newStage == ClientStage.Proposal || newStage == ClientStage.NegoReview)
                && trackedClient.Stage != newStage)
            {
                var gate = await _approvalService.EvaluateClientAsync(trackedClient.Id);
                if (!gate.Allowed)
                {
                    if (!skipApproval)
                    {
                        throw new ApprovalRequiredException(gate);
                    }

                    /* Skipped. Recorded against the QUOTATION, not just the
                       client, so the trail sits with the money: who moved a
                       quotation past sign-off, for how much, and when. Without
                       this the option would be indistinguishable from a
                       quotation that never needed approval at all. */
                    await _auditService.LogAsync(
                        "Quotation", gate.QuotationId?.ToString() ?? "0", "ApprovalSkipped", actorUsername,
                        gate.Reason, "Proposal",
                        $"Moved to Proposal without approval by {actorUsername} - {gate.QuotationNumber} ({gate.Amount:N2})");
                }
            }

            var oldStage = trackedClient.Stage;
            trackedClient.Stage = newStage;
            trackedClient.StageEnteredAt = DateTime.UtcNow;

            /* Moving a card into a column records that column's first milestone
               on the client's current project (only if it is still empty), so the
               project's dates follow the board. Site Survey's entry step has no
               date of its own; Started / Follow-up / Won / Lost are client-level. */
            var entryMilestone = newStage switch
            {
                ClientStage.EngineeringDesign => nameof(IPipelineMilestones.EngineeringDesignEndorsedAt),
                ClientStage.Quote => nameof(IPipelineMilestones.RfqBomEndorsedAt),
                ClientStage.Endorsed => nameof(IPipelineMilestones.QuoteEndorsedAt),
                ClientStage.NegoReview or ClientStage.Proposal or ClientStage.Pending => nameof(IPipelineMilestones.NegoReviewStartedAt),
                _ => null
            };
            if (entryMilestone != null)
            {
                var target = await MilestoneTargetAsync(trackedClient);
                var prop = typeof(IPipelineMilestones).GetProperty(entryMilestone)!;
                if (prop.GetValue(target) == null) prop.SetValue(target, DateTime.UtcNow);
            }
            if (newStage == ClientStage.Won && trackedClient.WonAt == null)
            {
                trackedClient.WonAt = DateTime.UtcNow;
            }
            else if (newStage == ClientStage.Lost && trackedClient.LostAt == null)
            {
                trackedClient.LostAt = DateTime.UtcNow;
            }
            var enteredWon = oldStage != ClientStage.Won && newStage == ClientStage.Won;
            var enteredLost = oldStage != ClientStage.Lost && newStage == ClientStage.Lost;

            return new StageChangeResult(oldStage, newStage, enteredWon, enteredLost);
        }

        /* Books the deal when a client is dragged into Won.

           The link between the board and the money was one-way: approving a
           quotation moved its client to Won, but moving a card to Won did
           nothing to any quotation. Since every revenue figure in the app is
           derived from APPROVED quotations — "Sales this month", the client's
           Total Sales, the whole analytics page — a card dragged to Won
           produced no revenue anywhere, which reads as the dashboard being
           broken.

           Approves the most recently updated SENT quotation. Deliberately not
           all of them: several sent quotations for one client are usually
           competing versions of the same job, and approving every one would
           multiply the booked value. Draft quotations are skipped — the
           existing rule is that a quotation reaches purchasing before it can be
           approved, and that rule isn't this method's to overturn.

           Returns the approved quotation, or null when there was nothing
           approvable, so the caller can tell the user which happened instead of
           silently booking nothing. */
        /* The Lost counterpart of ApproveWonQuotationAsync.

           Rejects the most recently updated SENT quotation, for the same reason
           and with the same restraint: several sent quotations for one client
           are usually competing versions of one job, so rejecting all of them
           would multiply the lost value. Drafts are left alone — a draft was
           never put to the client, so it cannot have been lost.

           Returns null when there is nothing at Sent. That is a real outcome,
           not a failure: the card still moves to Lost, there is simply no
           quotation for the chart to count. */
        private async Task<Quotation?> RejectLostQuotationAsync(Client client, string actorUsername, string? lossReason)
        {
            /* Draft OR Sent, unlike the Won path which insists on Sent.

               The asymmetry is real, not an oversight. Approving a draft would
               book revenue for a quotation the client was never shown, so Won
               requires it to have gone out. Losing one does not: deals fall
               through before the quote is formally sent all the time — the
               client goes elsewhere, the project is shelved — and that is
               genuinely a lost opportunity.

               Restricting this to Sent is what produced a board showing a lost
               deal worth 37,270 next to a won/lost chart reporting nothing lost
               at all: the card moved, the quotation stayed a draft, and the
               chart counts rejected quotations. */
            var quotation = await _context.Quotations
                .Where(q => q.ClientId == client.Id
                            && (q.Status == QuotationStatus.Sent || q.Status == QuotationStatus.Draft))
                .OrderByDescending(q => q.UpdatedAt)
                .FirstOrDefaultAsync();

            if (quotation == null)
            {
                return null;
            }

            quotation.Status = QuotationStatus.Rejected;
            // Same stamp as the approval path: the monthly buckets on the
            // analytics endpoints are keyed on UpdatedAt, so without this the
            // rejection would land in whatever month the quotation last changed.
            quotation.UpdatedAt = DateTime.UtcNow;

            var reason = string.IsNullOrWhiteSpace(lossReason) ? "" : $" — {lossReason.Trim()}";
            await _auditService.LogAsync(
                "Quotation", quotation.Id.ToString(), "Rejected", actorUsername,
                null, quotation.QuotationNumber,
                $"Rejected automatically — {client.Name} moved to Lost{reason}");

            return quotation;
        }

        private async Task<Quotation?> ApproveWonQuotationAsync(Client client, string actorUsername)
        {
            var quotation = await _context.Quotations
                .Where(q => q.ClientId == client.Id && q.Status == QuotationStatus.Sent)
                .OrderByDescending(q => q.UpdatedAt)
                .FirstOrDefaultAsync();

            if (quotation == null)
            {
                return null;
            }

            quotation.Status = QuotationStatus.Approved;
            // Stamps the booking date — this is what the monthly sales figures
            // and the analytics page bucket on.
            quotation.UpdatedAt = DateTime.UtcNow;

            await _auditService.LogAsync(
                "Quotation", quotation.Id.ToString(), "Approved", actorUsername,
                null, quotation.QuotationNumber,
                $"Approved automatically — {client.Name} moved to Won");

            return quotation;
        }
    }
}
