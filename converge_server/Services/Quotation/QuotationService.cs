using converge_server.Data;
using converge_server.Hubs;
using converge_server.Models.DTOs.PurchaseRequest;
using converge_server.Models.DTOs.PurchaseRequestItem;
using converge_server.Models.DTOs.Quotation;
using converge_server.Models.Entities;
using converge_server.Services.Caching;
using converge_server.Services.Interfaces;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;

namespace converge_server.Services.Quotations
{
    public class QuotationService : IQuotationService
    {
        private readonly AppDbContext _context;
        private readonly IPurchaseRequestService _purchaseRequestService;
        private readonly IHubContext<NotificationHub> _hubContext;
        private readonly IClientService _clientService;
        private readonly INotificationDispatchService _dispatchService;
        private readonly IAuditService _auditService;
        private readonly ICacheService _cache;
        private readonly IEmailSender _emailSender;
        private readonly IWonDealSheetService _wonDealSheetService;
        private readonly ISalesTrackerService _salesTrackerService;
        private readonly IQuotationPdfService _pdfService;
        private readonly IUserNotificationService _userNotificationService;
        private readonly ISalesOrderService _salesOrderService;
        private readonly IWebHostEnvironment _env;

        public QuotationService(
            AppDbContext context,
            IPurchaseRequestService purchaseRequestService,
            IHubContext<NotificationHub> hubContext,
            IClientService clientService,
            INotificationDispatchService dispatchService,
            IAuditService auditService,
            ICacheService cache,
            IEmailSender emailSender,
            IWonDealSheetService wonDealSheetService,
            ISalesTrackerService salesTrackerService,
            IQuotationPdfService pdfService,
            IUserNotificationService userNotificationService,
            ISalesOrderService salesOrderService,
            IWebHostEnvironment env)
        {
            _context = context;
            _purchaseRequestService = purchaseRequestService;
            _hubContext = hubContext;
            _clientService = clientService;
            _dispatchService = dispatchService;
            _auditService = auditService;
            _cache = cache;
            _emailSender = emailSender;
            _wonDealSheetService = wonDealSheetService;
            _salesTrackerService = salesTrackerService;
            _pdfService = pdfService;
            _userNotificationService = userNotificationService;
            _salesOrderService = salesOrderService;
            _env = env;
        }

        /* Quotation validity, from Settings.

           Read per creation rather than cached: quotations are created rarely,
           and an admin who changes the period expects the very next quote to use
           it. Falls back to 30 days when unset or unparseable, which is what the
           system did when the number was compiled in. */
        private async Task<int> GetValidityDaysAsync()
        {
            var row = await _context.AppSettings
                .AsNoTracking()
                .FirstOrDefaultAsync(x => x.Key == AppSettingKeys.QuotationValidityDays);

            return row != null && int.TryParse(row.Value, out var days) && days > 0 ? days : 30;
        }

        /* The reference the next created quotation would be given: S{yy}{nnn},
           e.g. S26001 — see DocumentNumbers for the scheme. */
        public Task<string> GetNextQuotationNumberAsync() =>
            DocumentNumbers.NextAsync(_context.Quotations.Select(q => q.QuotationNumber), DocumentNumbers.Quotation);

        private async Task<string> GetNextServiceRequestNumberAsync()
        {
            var year = DateTime.UtcNow.ToString("yy");
            var prefix = $"SR-{year}-";
            var lastNumber = await _context.Quotations
                .Where(q => q.ServiceRequestNumber.StartsWith(prefix))
                .OrderByDescending(q => q.ServiceRequestNumber)
                .Select(q => q.ServiceRequestNumber)
                .FirstOrDefaultAsync();

            var nextSequence = 1;
            if (!string.IsNullOrEmpty(lastNumber) &&
                int.TryParse(lastNumber.Split('-').Last(), out var lastSequence))
            {
                nextSequence = lastSequence + 1;
            }

            return $"{prefix}{nextSequence:000}";
        }

        public async Task<Models.Entities.Quotation> CreateQuotationAsync(CreateQuotationDto dto, string actorUsername = "system")
        {
            var client = await _context.Clients.FindAsync(dto.ClientId);
            if (client == null)
            {
                throw new InvalidOperationException($"Client {dto.ClientId} was not found.");
            }

            var productIds = dto.MaterialItems.Select(i => i.ProductId).Distinct().ToList();
            var products = await _context.Products
                .Where(p => productIds.Contains(p.Id))
                .ToDictionaryAsync(p => p.Id);

            var missing = productIds.Where(id => !products.ContainsKey(id)).ToList();
            if (missing.Any())
            {
                throw new InvalidOperationException($"Unknown product id(s): {string.Join(", ", missing)}");
            }

            var quotation = new Models.Entities.Quotation
            {
                /* Same call the editor's header uses to preview this reference.
                   Shared rather than duplicated on purpose: two copies of the
                   sequence rule would eventually disagree, and the one place it
                   would show up is a quotation whose header said one number and
                   whose saved record said another. */
                QuotationNumber = await GetNextQuotationNumberAsync(),
                ServiceRequestNumber = await GetNextServiceRequestNumberAsync(),
                QuotationName = dto.QuotationName,
                ProjectType = string.IsNullOrWhiteSpace(dto.ProjectType) ? null : dto.ProjectType.Trim(),
                ProcurementType = string.IsNullOrWhiteSpace(dto.ProcurementType) ? null : dto.ProcurementType.Trim(),
                OriginalPrompt = dto.OriginalPrompt,
                Notes = string.IsNullOrWhiteSpace(dto.Notes) ? null : dto.Notes.Trim(),
                EndorsedBy = string.IsNullOrWhiteSpace(dto.EndorsedBy) ? null : dto.EndorsedBy.Trim(),
                EndorsementDate = dto.EndorsementDate?.Date,
                ClientId = client.Id,
                Status = QuotationStatus.Draft,
                /* Stamped from Settings at creation and never recomputed. The
                   admin may change the validity period tomorrow; a quote already
                   in a client's inbox keeps the deadline it was sent with. */
                ValidUntil = DateTime.UtcNow.Date.AddDays(await GetValidityDaysAsync()),
                CreatedAt = DateTime.UtcNow,
                UpdatedAt = DateTime.UtcNow
            };

            decimal materialsTotal = 0;
            decimal taxTotal = 0;
            var sortOrder = 0;
            foreach (var itemDto in dto.MaterialItems)
            {
                var product = products[itemDto.ProductId];
                var unitPrice = itemDto.UnitPrice ?? product.Price;
                var gross = unitPrice * itemDto.Quantity;
                // Discount can't exceed the line, or a typo turns into negative
                // revenue that silently reduces the whole quotation.
                var discount = Math.Clamp(itemDto.DiscountAmount, 0m, gross);
                var lineTotal = gross - discount;
                materialsTotal += lineTotal;
                // Tax applies to the DISCOUNTED line, matching how the editor
                // shows it. Previously discount was ignored entirely here.
                taxTotal += lineTotal * itemDto.TaxPercent / 100m;

                quotation.MaterialItems.Add(new QuotationMaterialItem
                {
                    Quotation = quotation,
                    ProductId = product.Id,
                    ItemName = product.ProductName,
                    Specification = itemDto.Note ?? string.Empty,
                    Model = product.Model,
                    /* Snapshot, not a live lookup. A quotation renders what the
                       catalog said when it was generated: editing a product next
                       month must not rewrite a quote already sent, and
                       deactivating one must not blank an old PDF. */
                    Sku = product.Sku,
                    Brand = product.Brand,
                    ImageUrl = product.ImageUrl,
                    DatasheetUrl = product.DatasheetUrl,
                    Manufacturer = product.Manufacturer,
                    UnitCost = product.Cost,
                    Quantity = itemDto.Quantity,
                    Unit = string.IsNullOrWhiteSpace(itemDto.Unit) ? "pcs" : itemDto.Unit,
                    UnitPrice = unitPrice,
                    TaxPercent = itemDto.TaxPercent,
                    DiscountAmount = discount,
                    SortOrder = sortOrder++,
                    LineTotal = lineTotal
                });
            }

            decimal laborTotal = 0;
            var laborSortOrder = 0;
            foreach (var laborDto in dto.LaborItems)
            {
                var lineTotal = laborDto.Days * laborDto.Persons * laborDto.RatePerPersonPerDay;
                laborTotal += lineTotal;

                quotation.LaborItems.Add(new QuotationLaborItem
                {
                    Quotation = quotation,
                    Description = laborDto.Description,
                    Days = laborDto.Days,
                    Persons = laborDto.Persons,
                    RatePerPersonPerDay = laborDto.RatePerPersonPerDay,
                    SortOrder = laborSortOrder++,
                    LineTotal = lineTotal
                });
            }

            quotation.MaterialsTotal = materialsTotal;
            quotation.LaborTotal = laborTotal;
            quotation.GrandTotal = materialsTotal + taxTotal + laborTotal;

            /* CRM stage automation: creating a quotation returns the client to
               Quote, wherever their card was. A new quotation is new business at
               the quoting step, so that is where the board should show it.

               Applies from ANY stage, Won included: a follow-up quotation for an
               existing customer starts a new conversation. The previous deal's
               booked revenue is untouched by this — that lives on the earlier
               quotation's own status, not on the client's stage.

               Deliberately only on CREATE. Editing an existing quotation leaves
               the card alone: approval now moves a card to Proposal
               automatically, and a later edit that yanked it back to Quote would
               force the whole approval round again for no reason. */
            /* Milestones are per project: dates recorded on the client before it
               had a quotation (a new lead's site survey, say) belong to this one. */
            if (PipelineMilestones.Any(client))
            {
                PipelineMilestones.CopyMissing(client, quotation);
                PipelineMilestones.Clear(client);
            }

            var previousStage = client.Stage;
            var stageChanged = client.Stage != ClientStage.Quote;
            if (stageChanged)
            {
                client.Stage = ClientStage.Quote;
                client.StageEnteredAt = DateTime.UtcNow;
            }

            _context.Quotations.Add(quotation);
            await _context.SaveChangesAsync();
            // Quotation count / auto stage promotion changed the client list.
            await _cache.RemoveAsync(CacheKeys.Clients);

            // Who created it, and what with — the first line of the quotation's history.
            await _auditService.LogAsync("Quotation", quotation.Id.ToString(), "Created", actorUsername, null, quotation.QuotationNumber,
                $"Created with {quotation.MaterialItems.Count} item(s){(quotation.LaborItems.Count > 0 ? $" and {quotation.LaborItems.Count} labor line(s)" : "")} · total {Peso(R(quotation.GrandTotal))}");

            await _salesTrackerService.SyncQuotationAsync(quotation, client);

            /* Audited like any other stage change, so the activity log explains
               why a card moved rather than leaving it looking like someone
               dragged it. Not dispatched as a notification: creating quotations
               is routine, and an email for each one would be noise. */
            if (stageChanged)
            {
                await _auditService.LogAsync("Client", client.Id.ToString(), "StageChanged", "system",
                    previousStage.ToString(), ClientStage.Quote.ToString(),
                    $"Moved to Quote automatically - new quotation {quotation.QuotationNumber}");
            }

            return quotation;
        }

        public async Task<Models.Entities.Quotation> UpdateQuotationAsync(int quotationId, CreateQuotationDto dto, string actorUsername)
        {
            var quotation = await _context.Quotations
                .Include(q => q.MaterialItems)
                .Include(q => q.Approvals)
                .Include(q => q.LaborItems)
                .FirstOrDefaultAsync(q => q.Id == quotationId);

            if (quotation == null)
            {
                throw new KeyNotFoundException("Quotation not found.");
            }

            if (quotation.Status != QuotationStatus.Draft)
            {
                throw new InvalidOperationException("Only draft quotations can be edited.");
            }

            // What the quotation looked like before this save, so the audit entry
            // can say exactly what changed (see DescribeChanges).
            var before = Snapshot(quotation);

            var productIds = dto.MaterialItems.Select(i => i.ProductId).Distinct().ToList();
            var products = await _context.Products
                .Where(p => productIds.Contains(p.Id))
                .ToDictionaryAsync(p => p.Id);

            var missing = productIds.Where(id => !products.ContainsKey(id)).ToList();
            if (missing.Any())
            {
                throw new InvalidOperationException($"Unknown product id(s): {string.Join(", ", missing)}");
            }

            // Replace items wholesale; the form always submits the full set.
            _context.RemoveRange(quotation.MaterialItems);
            _context.RemoveRange(quotation.LaborItems);
            quotation.MaterialItems.Clear();
            quotation.LaborItems.Clear();

            decimal materialsTotal = 0;
            decimal taxTotal = 0;
            var sortOrder = 0;
            foreach (var itemDto in dto.MaterialItems)
            {
                var product = products[itemDto.ProductId];
                var unitPrice = itemDto.UnitPrice ?? product.Price;
                var gross = unitPrice * itemDto.Quantity;
                // Discount can't exceed the line, or a typo turns into negative
                // revenue that silently reduces the whole quotation.
                var discount = Math.Clamp(itemDto.DiscountAmount, 0m, gross);
                var lineTotal = gross - discount;
                materialsTotal += lineTotal;
                // Tax applies to the DISCOUNTED line, matching how the editor
                // shows it. Previously discount was ignored entirely here.
                taxTotal += lineTotal * itemDto.TaxPercent / 100m;

                quotation.MaterialItems.Add(new QuotationMaterialItem
                {
                    Quotation = quotation,
                    ProductId = product.Id,
                    ItemName = product.ProductName,
                    Specification = itemDto.Note ?? string.Empty,
                    Model = product.Model,
                    /* Snapshot, not a live lookup. A quotation renders what the
                       catalog said when it was generated: editing a product next
                       month must not rewrite a quote already sent, and
                       deactivating one must not blank an old PDF. */
                    Sku = product.Sku,
                    Brand = product.Brand,
                    ImageUrl = product.ImageUrl,
                    DatasheetUrl = product.DatasheetUrl,
                    Manufacturer = product.Manufacturer,
                    UnitCost = product.Cost,
                    Quantity = itemDto.Quantity,
                    Unit = string.IsNullOrWhiteSpace(itemDto.Unit) ? "pcs" : itemDto.Unit,
                    UnitPrice = unitPrice,
                    TaxPercent = itemDto.TaxPercent,
                    DiscountAmount = discount,
                    SortOrder = sortOrder++,
                    LineTotal = lineTotal
                });
            }

            decimal laborTotal = 0;
            var laborSortOrder = 0;
            foreach (var laborDto in dto.LaborItems)
            {
                var lineTotal = laborDto.Days * laborDto.Persons * laborDto.RatePerPersonPerDay;
                laborTotal += lineTotal;

                quotation.LaborItems.Add(new QuotationLaborItem
                {
                    Quotation = quotation,
                    Description = laborDto.Description,
                    Days = laborDto.Days,
                    Persons = laborDto.Persons,
                    RatePerPersonPerDay = laborDto.RatePerPersonPerDay,
                    SortOrder = laborSortOrder++,
                    LineTotal = lineTotal
                });
            }

            /* Closing the obvious bypass: get a cheap quotation approved, then
               edit it upward. Any edit that RAISES an approved total drops it
               back to needing approval; lowering it or editing wording does not,
               since neither increases what the engineer signed off on. */
            var totalBeforeEdit = quotation.GrandTotal;

            quotation.QuotationName = dto.QuotationName;
            quotation.ProjectType = string.IsNullOrWhiteSpace(dto.ProjectType) ? null : dto.ProjectType.Trim();
            quotation.ProcurementType = string.IsNullOrWhiteSpace(dto.ProcurementType) ? null : dto.ProcurementType.Trim();
            quotation.OriginalPrompt = dto.OriginalPrompt;
            quotation.Notes = string.IsNullOrWhiteSpace(dto.Notes) ? null : dto.Notes.Trim();
            quotation.EndorsedBy = string.IsNullOrWhiteSpace(dto.EndorsedBy) ? null : dto.EndorsedBy.Trim();
            quotation.EndorsementDate = dto.EndorsementDate?.Date;
            quotation.MaterialsTotal = materialsTotal;
            quotation.LaborTotal = laborTotal;
            quotation.GrandTotal = materialsTotal + taxTotal + laborTotal;
            quotation.UpdatedAt = DateTime.UtcNow;

            if (quotation.ApprovalState == QuotationApprovalState.Approved && quotation.GrandTotal > totalBeforeEdit)
            {
                quotation.ApprovalState = QuotationApprovalState.NotRequired;
                await _auditService.LogAsync("Quotation", quotation.Id.ToString(), "ApprovalInvalidated",
                    actorUsername, QuotationApprovalState.Approved.ToString(), QuotationApprovalState.NotRequired.ToString(),
                    $"Total raised from {totalBeforeEdit:N2} to {quotation.GrandTotal:N2} after approval - needs resubmitting");
            }

            await _context.SaveChangesAsync();
            // LastUpdated on the client list is derived from quotation timestamps.
            await _cache.RemoveAsync(CacheKeys.Clients);

            /* One line per actual change, in Details. A save that changed nothing
               — most of them: the editor autosaves every few seconds — is not
               logged at all; those used to fill the activity panel with dozens
               of identical "Updated" rows that said nothing. */
            var changes = DescribeChanges(before, Snapshot(quotation));
            if (changes.Count > 0)
            {
                await _auditService.LogAsync("Quotation", quotation.Id.ToString(), "Updated", actorUsername,
                    null, quotation.QuotationNumber, string.Join("\n", changes));
            }

            var client = await _context.Clients.FindAsync(quotation.ClientId);
            if (client != null)
            {
                await _salesTrackerService.SyncQuotationAsync(quotation, client);
            }

            return quotation;
        }

        // ── Change tracking for the activity log ──────────────────────────────

        private sealed record LineSnap(int? ProductId, string Name, int Qty, string Unit, decimal UnitPrice, decimal Discount, decimal Tax, string Note);
        private sealed record LaborSnap(string Description, int Days, int Persons, decimal Rate);
        private sealed record QuoteSnap(
            string Name, string? ProjectType, string? ProcurementType, string? Notes, string? EndorsedBy,
            DateTime? EndorsementDate, decimal GrandTotal, List<LineSnap> Lines, List<LaborSnap> Labor);

        /* Money is rounded to centavos: the "before" side comes back from
           decimal(…,2) columns while the "after" side is freshly computed (tax can
           carry more decimals), and unrounded they would differ on every save —
           reporting a phantom "Grand total ₱X → ₱X" on each autosave. */
        private static decimal R(decimal v) => Math.Round(v, 2, MidpointRounding.AwayFromZero);

        private static QuoteSnap Snapshot(Models.Entities.Quotation q) => new(
            q.QuotationName, q.ProjectType, q.ProcurementType, q.Notes, q.EndorsedBy, q.EndorsementDate, R(q.GrandTotal),
            q.MaterialItems.OrderBy(i => i.SortOrder)
                .Select(i => new LineSnap(i.ProductId, i.ItemName, i.Quantity, i.Unit, R(i.UnitPrice), R(i.DiscountAmount), i.TaxPercent, i.Specification ?? ""))
                .ToList(),
            q.LaborItems.OrderBy(l => l.SortOrder)
                .Select(l => new LaborSnap(l.Description, l.Days, l.Persons, R(l.RatePerPersonPerDay)))
                .ToList());

        private static string Peso(decimal v) => $"₱{v:N2}";

        /* One project's milestone dates, edited from the client profile's
           expandable project rows or the quotation generator. Allowed whatever
           the quotation's status: milestones track the work, not the offer.
           Logged only when something changed, one line per date. */
        public async Task<Models.Entities.Quotation> UpdateMilestonesAsync(int quotationId, IPipelineMilestones dates, string actorUsername)
        {
            var quotation = await _context.Quotations
                .Include(q => q.Client)
                .FirstOrDefaultAsync(q => q.Id == quotationId)
                ?? throw new KeyNotFoundException("Quotation not found.");

            static string D(DateTime? d) => d == null ? "—" : d.Value.ToString("MMM d, yyyy");
            var labels = new (string Label, Func<IPipelineMilestones, DateTime?> Get)[]
            {
                ("Site survey completed", m => m.SiteSurveyCompletedAt),
                ("Site survey endorsed", m => m.SiteSurveyEndorsedAt),
                ("Eng'g design endorsed", m => m.EngineeringDesignEndorsedAt),
                ("Eng'g design completed", m => m.EngineeringDesignCompletedAt),
                ("RFQ / BOM endorsed", m => m.RfqBomEndorsedAt),
                ("RFQ / BOM completed", m => m.RfqBomCompletedAt),
                ("Quote endorsed", m => m.QuoteEndorsedAt),
                ("Quote submitted", m => m.QuoteSubmittedAt),
                ("Nego / review started", m => m.NegoReviewStartedAt),
                ("Nego / review completed", m => m.NegoReviewCompletedAt)
            };
            var changes = labels
                .Where(l => l.Get(quotation)?.Date != l.Get(dates)?.Date)
                .Select(l => $"{l.Label}: {D(l.Get(quotation))} → {D(l.Get(dates))}")
                .ToList();
            if (changes.Count == 0) return quotation;

            PipelineMilestones.Assign(dates, quotation);
            await _context.SaveChangesAsync();
            await _cache.RemoveAsync(CacheKeys.Clients);
            await _auditService.LogAsync("Quotation", quotation.Id.ToString(), "MilestonesUpdated", actorUsername, null, null,
                string.Join("\n", changes));

            // The sales-tracker row carries the project's milestones too.
            if (quotation.Client != null)
            {
                await _salesTrackerService.SyncQuotationAsync(quotation, quotation.Client);
            }
            return quotation;
        }
        private static string Pct(decimal v) => $"{v:0.##}%";
        // Catalog names are stored slug-style ("dahua_hac_hdw1200"); read as words.
        private static string Pretty(string name) => name.Replace('_', ' ').Trim();
        private static string Clip(string? s, int max = 80)
        {
            var t = (s ?? "").Trim();
            return t.Length <= max ? t : t[..max] + "…";
        }

        /* The edit, as the exact values that changed: "Dahua camera: qty 5 → 8",
           "Added Cat6 cable: 3 box × ₱4,500.00", "Grand total ₱… → ₱…".

           Lines are matched by product (then by position among repeats of the
           same product), so reordering rows is not reported as a change, and a
           price edit reads as a price edit rather than a remove + add. Labor is
           matched by its description. */
        private static List<string> DescribeChanges(QuoteSnap a, QuoteSnap b)
        {
            var changes = new List<string>();

            void Field(string label, string? from, string? to, bool clip = false)
            {
                var f = (from ?? "").Trim();
                var t = (to ?? "").Trim();
                if (f == t) return;
                if (f.Length == 0) changes.Add($"{label} set to \"{(clip ? Clip(t) : t)}\"");
                else if (t.Length == 0) changes.Add($"{label} cleared (was \"{(clip ? Clip(f) : f)}\")");
                else changes.Add($"{label}: \"{(clip ? Clip(f) : f)}\" → \"{(clip ? Clip(t) : t)}\"");
            }

            Field("Quotation name", a.Name, b.Name);
            Field("Project type", a.ProjectType, b.ProjectType);
            Field("Procurement type", a.ProcurementType, b.ProcurementType);
            Field("Endorsed by", a.EndorsedBy, b.EndorsedBy);
            Field("Endorsement date", a.EndorsementDate?.ToString("MMM d, yyyy"), b.EndorsementDate?.ToString("MMM d, yyyy"));
            Field("Notes", a.Notes, b.Notes, clip: true);

            // Materials: pair old and new lines that are the same product.
            string KeyOf(LineSnap l) => l.ProductId?.ToString() ?? "n:" + l.Name.ToLowerInvariant();
            var oldQueues = a.Lines.GroupBy(KeyOf).ToDictionary(g => g.Key, g => new Queue<LineSnap>(g));
            foreach (var n in b.Lines)
            {
                var name = Pretty(n.Name);
                if (oldQueues.TryGetValue(KeyOf(n), out var q) && q.Count > 0)
                {
                    var o = q.Dequeue();
                    var parts = new List<string>();
                    if (o.Qty != n.Qty) parts.Add($"qty {o.Qty} → {n.Qty}");
                    if (!string.Equals(o.Unit, n.Unit, StringComparison.OrdinalIgnoreCase)) parts.Add($"unit {o.Unit} → {n.Unit}");
                    if (o.UnitPrice != n.UnitPrice) parts.Add($"unit price {Peso(o.UnitPrice)} → {Peso(n.UnitPrice)}");
                    if (o.Discount != n.Discount) parts.Add($"discount {Peso(o.Discount)} → {Peso(n.Discount)}");
                    if (o.Tax != n.Tax) parts.Add($"tax {Pct(o.Tax)} → {Pct(n.Tax)}");
                    if (o.Note.Trim() != n.Note.Trim()) parts.Add($"note \"{Clip(o.Note, 40)}\" → \"{Clip(n.Note, 40)}\"");
                    if (parts.Count > 0) changes.Add($"{name}: {string.Join("; ", parts)}");
                }
                else
                {
                    var extra = (n.Discount > 0 ? $", discount {Peso(n.Discount)}" : "") + (n.Tax > 0 ? $", tax {Pct(n.Tax)}" : "");
                    changes.Add($"Added {name}: {n.Qty} {n.Unit} × {Peso(n.UnitPrice)}{extra}");
                }
            }
            foreach (var o in oldQueues.Values.SelectMany(q => q))
            {
                changes.Add($"Removed {Pretty(o.Name)} ({o.Qty} {o.Unit} × {Peso(o.UnitPrice)})");
            }

            // Labor, matched by description.
            var oldLabor = a.Labor.GroupBy(l => l.Description.Trim().ToLowerInvariant())
                .ToDictionary(g => g.Key, g => new Queue<LaborSnap>(g));
            foreach (var n in b.Labor)
            {
                if (oldLabor.TryGetValue(n.Description.Trim().ToLowerInvariant(), out var q) && q.Count > 0)
                {
                    var o = q.Dequeue();
                    var parts = new List<string>();
                    if (o.Days != n.Days) parts.Add($"days {o.Days} → {n.Days}");
                    if (o.Persons != n.Persons) parts.Add($"persons {o.Persons} → {n.Persons}");
                    if (o.Rate != n.Rate) parts.Add($"rate {Peso(o.Rate)} → {Peso(n.Rate)}");
                    if (parts.Count > 0) changes.Add($"Labor \"{n.Description}\": {string.Join("; ", parts)}");
                }
                else
                {
                    changes.Add($"Added labor \"{n.Description}\": {n.Days} day(s) × {n.Persons} person(s) × {Peso(n.Rate)}");
                }
            }
            foreach (var o in oldLabor.Values.SelectMany(q => q))
            {
                changes.Add($"Removed labor \"{o.Description}\"");
            }

            // The money effect last, and only when there was one.
            if (a.GrandTotal != b.GrandTotal)
            {
                changes.Add($"Grand total {Peso(a.GrandTotal)} → {Peso(b.GrandTotal)}");
            }

            return changes;
        }

        public async Task<IEnumerable<Models.Entities.Quotation>> GetQuotationsAsync(int? clientId = null)
        {
            var query = _context.Quotations
                .Include(q => q.Client)
                .Include(q => q.MaterialItems)
                .Include(q => q.Approvals)
                .Include(q => q.LaborItems)
                .Include(q => q.SalesOrder)
                .AsQueryable();

            if (clientId.HasValue)
            {
                query = query.Where(q => q.ClientId == clientId.Value);
            }

            return await query.OrderByDescending(q => q.CreatedAt).ToListAsync();
        }

        public Task<Models.Entities.Quotation?> GetQuotationAsync(int quotationId)
        {
            return _context.Quotations
                .Include(q => q.Client)
                .Include(q => q.MaterialItems)
                .Include(q => q.Approvals)
                .Include(q => q.LaborItems)
                .Include(q => q.SalesOrder)
                .AsNoTracking()
                .FirstOrDefaultAsync(q => q.Id == quotationId);
        }

        public async Task<PurchaseRequest> SendToPurchasingAsync(int quotationId, string actorUsername = "system")
        {
            var quotation = await _context.Quotations
                .Include(q => q.Client)
                .Include(q => q.MaterialItems)
                .Include(q => q.LaborItems)
                .Include(q => q.Approvals)
                .FirstOrDefaultAsync(q => q.Id == quotationId);

            if (quotation == null)
            {
                throw new KeyNotFoundException("Quotation not found.");
            }

            if (quotation.PurchaseRequestId.HasValue)
            {
                throw new InvalidOperationException("This quotation has already been sent to purchasing.");
            }

            if (!quotation.MaterialItems.Any())
            {
                throw new InvalidOperationException("This quotation has no material items to request.");
            }

            /* Everything purchasing needs to act without asking sales: the
               quotation's name as the project, each line's quantity, unit and
               quoted unit price, the totals in the remarks, and the quotation PDF
               itself as the request's attachment. */
            var projectName = string.IsNullOrWhiteSpace(quotation.QuotationName) ? null : quotation.QuotationName.Trim();
            if (projectName is { Length: > 200 }) projectName = projectName[..200];
            var srPart = string.IsNullOrWhiteSpace(quotation.ServiceRequestNumber) ? "" : $" ({quotation.ServiceRequestNumber})";
            var prDto = new CreatePurchaseRequestDto
            {
                ClientName = quotation.Client!.Name,
                ProjectName = projectName,
                ShippingAddress = quotation.Client.Address,
                Remarks = $"From quotation {quotation.QuotationNumber}{srPart} · materials ₱{quotation.MaterialItems.Sum(i => i.LineTotal):N2} · grand total ₱{quotation.GrandTotal:N2}",
                Products = quotation.MaterialItems.OrderBy(i => i.SortOrder).Select(i => new CreatePurchaseRequestItemDto
                {
                    ProductId = i.ProductId,
                    ItemName = i.ItemName,
                    Quantity = i.Quantity,
                    Unit = i.Unit,
                    UnitPrice = i.UnitPrice
                }).ToList()
            };

            var purchaseRequest = await _purchaseRequestService.CreatePurchaseRequestAsync(prDto, source: "Quotation", quotationId: quotation.Id);

            quotation.PurchaseRequestId = purchaseRequest.Id;
            quotation.Status = QuotationStatus.Sent;
            quotation.UpdatedAt = DateTime.UtcNow;
            await _context.SaveChangesAsync();

            // The quotation PDF goes with it. Best-effort: a rendering failure
            // must not undo a request that has already been raised.
            try
            {
                var pdf = await _pdfService.GeneratePdfAsync(quotation);
                var directory = Path.Combine(_env.ContentRootPath, "wwwroot", "documents", "requests");
                Directory.CreateDirectory(directory);
                var fileName = $"{purchaseRequest.Id}-{quotation.QuotationNumber}.pdf";
                await File.WriteAllBytesAsync(Path.Combine(directory, fileName), pdf);
                purchaseRequest.AttachmentPdfUrl = $"/documents/requests/{fileName}";
                purchaseRequest.UpdatedAt = DateTime.UtcNow;
                await _context.SaveChangesAsync();
            }
            catch (Exception ex)
            {
                Console.WriteLine($"Failed to attach quotation PDF to {purchaseRequest.PRNumber}: {ex.Message}");
            }

            await _auditService.LogAsync("Quotation", quotation.Id.ToString(), "SentToPurchasing", actorUsername, null, purchaseRequest.PRNumber, $"Sent to purchasing as {purchaseRequest.PRNumber}");

            await _hubContext.Clients.Group("purchasing").SendAsync("NewPurchaseRequest", new
            {
                purchaseRequest.Id,
                purchaseRequest.PRNumber,
                purchaseRequest.ClientName,
                ItemCount = purchaseRequest.Items.Count,
                Source = purchaseRequest.Source,
                QuotationNumber = quotation.QuotationNumber
            });

            // Persisted + dropdown-visible version of the same event (the
            // broadcast above only drives the ephemeral popup/bell-dot).
            try
            {
                await _userNotificationService.AddAsync(
                    "purchasing",
                    "NewPurchaseRequest",
                    $"📦 New PR {purchaseRequest.PRNumber} from {quotation.Client.Name}",
                    projectName is null ? $"{purchaseRequest.Items.Count} item(s)" : $"{projectName} · {purchaseRequest.Items.Count} item(s)");
            }
            catch (Exception ex)
            {
                Console.WriteLine($"Failed to store/broadcast purchasing notification: {ex.Message}");
            }

            // Notify the purchasing department by email when an address is
            // configured in Settings. (PDF attachment: planned, not built yet.)
            try
            {
                var purchasingEmail = await _context.DepartmentEmails
                    .Where(d => d.Department == "purchasing" && d.Email != null && d.Email != "")
                    .Select(d => d.Email)
                    .FirstOrDefaultAsync();

                if (!string.IsNullOrWhiteSpace(purchasingEmail))
                {
                    var itemsHtml = string.Join("", quotation.MaterialItems.Select(i => $"<li>{i.Quantity} {i.Unit} × {i.ItemName}</li>"));
                    await _emailSender.SendAsync(
                        purchasingEmail,
                        $"New Purchase Request {purchaseRequest.PRNumber} — {quotation.Client.Name}",
                        $"<p>Quotation <strong>{quotation.QuotationNumber}</strong> for client <strong>{quotation.Client.Name}</strong> was sent to purchasing as <strong>{purchaseRequest.PRNumber}</strong>.</p><ul>{itemsHtml}</ul>");
                }
            }
            catch (Exception ex)
            {
                // Email failure must never block the purchasing flow itself.
                Console.WriteLine($"Failed to email purchasing department: {ex.Message}");
            }

            return purchaseRequest;
        }

        public async Task<bool> ApproveAsync(int quotationId, string actorUsername, List<string>? notifyEmails = null)
        {
            var quotation = await _context.Quotations
                .Include(q => q.Client)
                .Include(q => q.MaterialItems)
                .Include(q => q.Approvals)
                .Include(q => q.LaborItems)
                .FirstOrDefaultAsync(q => q.Id == quotationId);

            if (quotation == null)
            {
                throw new KeyNotFoundException("Quotation not found.");
            }

            if (quotation.Status != QuotationStatus.Sent)
            {
                throw new InvalidOperationException("Only a quotation that has been sent to purchasing can be approved.");
            }

            quotation.Status = QuotationStatus.Approved;
            quotation.UpdatedAt = DateTime.UtcNow;

            var result = await _clientService.PrepareStageChangeAsync(quotation.Client!, ClientStage.Won, actorUsername);
            await _context.SaveChangesAsync();
            await _cache.RemoveAsync(CacheKeys.Clients);

            await _auditService.LogAsync("Quotation", quotation.Id.ToString(), "Approved", actorUsername, null, quotation.QuotationNumber);

            // A won quotation becomes a confirmed order. Best-effort: it never
            // undoes the approval above.
            await _salesOrderService.TryCreateForWonQuotationAsync(quotation.Id, actorUsername);

            var wonSheetSaved = false;
            if (result != null)
            {
                await _auditService.LogAsync("Client", quotation.ClientId.ToString(), "StageChanged", actorUsername, result.OldStage.ToString(), result.NewStage.ToString(), $"Stage changed from {result.OldStage} to {result.NewStage}");
                await _dispatchService.DispatchAsync(NotificationType.StageChanged, "Client Stage Changed", $"Client {quotation.Client!.Name} moved from {result.OldStage} to {result.NewStage}.");

                if (result.EnteredWon)
                {
                    var subject = $"🎉 Deal Won — {quotation.Client!.Name}";
                    var body = $"<p>Quotation <strong>{quotation.QuotationNumber}</strong> from client <strong>{quotation.Client.Name}</strong> was approved and the deal is <strong>WON</strong>! 🎉 The quotation PDF is attached.</p>";
                    var pdfBytes = await _pdfService.GeneratePdfAsync(quotation);
                    var attachment = new EmailAttachment($"{quotation.QuotationNumber}.pdf", pdfBytes, "application/pdf");

                    if (notifyEmails != null)
                    {
                        if (notifyEmails.Count > 0)
                        {
                            await _dispatchService.DispatchToExplicitRecipientsAsync(NotificationType.WonApproval, subject, body, notifyEmails, attachment);
                        }
                        // else: explicitly skipped, no email at all.
                    }
                    else
                    {
                        await _dispatchService.DispatchAsync(NotificationType.WonApproval, subject, body, attachment);
                    }

                    wonSheetSaved = await _wonDealSheetService.AppendWonDealAsync(
                        projectCode: quotation.QuotationNumber,
                        clientName: quotation.Client!.Name,
                        totalSales: quotation.GrandTotal,
                        wonDate: DateTime.UtcNow);
                }
            }

            return wonSheetSaved;
        }

        public async Task RejectAsync(int quotationId, string actorUsername)
        {
            var quotation = await _context.Quotations
                .Include(q => q.Client)
                .FirstOrDefaultAsync(q => q.Id == quotationId);

            if (quotation == null)
            {
                throw new KeyNotFoundException("Quotation not found.");
            }

            if (quotation.Status != QuotationStatus.Sent)
            {
                throw new InvalidOperationException("Only a quotation that has been sent to purchasing can be rejected.");
            }

            quotation.Status = QuotationStatus.Rejected;
            quotation.UpdatedAt = DateTime.UtcNow;

            await _context.SaveChangesAsync();
            await _cache.RemoveAsync(CacheKeys.Clients);

            await _auditService.LogAsync("Quotation", quotation.Id.ToString(), "Rejected", actorUsername, null, quotation.QuotationNumber);
        }

        public async Task<Models.Entities.Quotation> RenewAsync(int quotationId, string actorUsername)
        {
            var source = await _context.Quotations
                .Include(q => q.MaterialItems)
                .Include(q => q.LaborItems)
                .AsNoTracking()
                .FirstOrDefaultAsync(q => q.Id == quotationId)
                ?? throw new KeyNotFoundException("Quotation not found.");

            if (source.Status == QuotationStatus.Approved)
            {
                throw new InvalidOperationException("A won quotation doesn't need renewing.");
            }

            /* Built as an ordinary create request so the new quotation goes
               through exactly the same numbering, pricing, totals, stage and
               tracker side effects as one typed in by hand.

               UnitPrice is left null on purpose: CreateQuotationAsync then takes
               each product's CURRENT catalog price, which is the point of
               renewing rather than re-sending. Discounts, tax, units and notes
               carry over. Lines whose product has since been deleted from the
               catalog can't be priced and are dropped. */
            var sourceProductIds = source.MaterialItems
                .Where(i => i.ProductId.HasValue)
                .Select(i => i.ProductId!.Value)
                .ToList();
            var liveProductIds = await _context.Products
                .Where(p => sourceProductIds.Contains(p.Id))
                .Select(p => p.Id)
                .ToListAsync();

            var materials = source.MaterialItems
                .Where(i => i.ProductId.HasValue && liveProductIds.Contains(i.ProductId.Value))
                .OrderBy(i => i.SortOrder)
                .Select(i => new CreateQuotationMaterialItemDto
                {
                    ProductId = i.ProductId!.Value,
                    Quantity = i.Quantity,
                    UnitPrice = null,
                    TaxPercent = (int)Math.Round(i.TaxPercent),
                    DiscountAmount = i.DiscountAmount,
                    Unit = i.Unit,
                    Note = string.IsNullOrWhiteSpace(i.Specification) ? null : i.Specification
                })
                .ToList();

            if (materials.Count == 0)
            {
                throw new InvalidOperationException("None of this quotation's products are still in the catalog, so it can't be re-priced.");
            }

            var dto = new CreateQuotationDto
            {
                ClientId = source.ClientId,
                QuotationName = source.QuotationName,
                ProjectType = source.ProjectType,
                ProcurementType = source.ProcurementType,
                OriginalPrompt = source.OriginalPrompt,
                Notes = source.Notes,
                EndorsedBy = source.EndorsedBy,
                EndorsementDate = source.EndorsementDate,
                MaterialItems = materials,
                LaborItems = source.LaborItems
                    .OrderBy(l => l.SortOrder)
                    .Select(l => new CreateQuotationLaborItemDto
                    {
                        Description = l.Description,
                        Days = l.Days,
                        Persons = l.Persons,
                        RatePerPersonPerDay = l.RatePerPersonPerDay
                    })
                    .ToList()
            };

            var renewed = await CreateQuotationAsync(dto, actorUsername);

            // A renewal re-prices the same project, so it keeps that project's milestones.
            if (PipelineMilestones.Any(source))
            {
                PipelineMilestones.CopyMissing(source, renewed);
                await _context.SaveChangesAsync();
                await _cache.RemoveAsync(CacheKeys.Clients);
            }

            await _auditService.LogAsync("Quotation", source.Id.ToString(), "Renewed", actorUsername,
                source.QuotationNumber, renewed.QuotationNumber,
                $"{source.QuotationNumber} renewed as {renewed.QuotationNumber} at current prices");

            return renewed;
        }

        public async Task<(byte[] Bytes, string FileName)> GenerateQuotationPdfAsync(int quotationId)
        {
            var quotation = await _context.Quotations
                .Include(q => q.Client)
                .Include(q => q.MaterialItems)
                .Include(q => q.Approvals)
                .Include(q => q.LaborItems)
                .AsNoTracking()
                .FirstOrDefaultAsync(q => q.Id == quotationId);

            if (quotation == null)
            {
                throw new KeyNotFoundException("Quotation not found.");
            }

            var bytes = await _pdfService.GeneratePdfAsync(quotation);
            return (bytes, $"{quotation.QuotationNumber}.pdf");
        }

        public async Task<int> SendQuotationPdfAsync(int quotationId, List<string> emails, string actorUsername)
        {
            var (bytes, fileName) = await GenerateQuotationPdfAsync(quotationId);
            var quotation = await _context.Quotations
                .Include(q => q.Client)
                .AsNoTracking()
                .FirstOrDefaultAsync(q => q.Id == quotationId);

            if (quotation == null)
            {
                throw new KeyNotFoundException("Quotation not found.");
            }

            var subject = $"Quotation {quotation.QuotationNumber} — {quotation.Client?.Name}";
            var body = $"<p>Please find attached quotation <strong>{quotation.QuotationNumber}</strong> for <strong>{quotation.Client?.Name}</strong>.</p>";
            var attachment = new EmailAttachment(fileName, bytes, "application/pdf");

            var sentCount = 0;
            foreach (var email in emails.Where(e => !string.IsNullOrWhiteSpace(e)).Distinct())
            {
                try
                {
                    await _emailSender.SendAsync(email, subject, body, attachment);
                    sentCount++;
                }
                catch (Exception ex)
                {
                    Console.WriteLine($"Failed to email quotation PDF to {email}: {ex.Message}");
                }
            }

            await _auditService.LogAsync("Quotation", quotationId.ToString(), "PdfSent", actorUsername, null, $"Sent to {sentCount} recipient(s)");

            return sentCount;
        }
    }
}
