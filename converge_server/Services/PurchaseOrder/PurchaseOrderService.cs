using System.Globalization;
using System.Net;
using System.Text.RegularExpressions;
using converge_server.Data;
using converge_server.Models.DTOs.PurchaseOrder;
using converge_server.Models.Entities;
using converge_server.Services.Caching;
using converge_server.Services.Interfaces;
using Microsoft.EntityFrameworkCore;

namespace converge_server.Services.PurchaseOrders
{
    /* Purchase orders, modelled on Odoo Purchase (see PurchaseOrder for the
       state machine).

       Received and billed quantities are never stored on the order line: they
       are summed from receipt lines and from the lines of every vendor bill that
       is not cancelled, so the order, the receipts and the bills can never
       disagree (the three-way match). */
    public class PurchaseOrderService : IPurchaseOrderService
    {
        private const string Entity = "PurchaseOrder";
        private const string DefaultCompanyName = "Converge.IT Solutions, Inc.";
        private const string DefaultCompanyAddress = "Judge Alba St., Zone III City of Koronadal, South Cotabato";

        private readonly AppDbContext _context;
        private readonly IUserNotificationService _userNotifications;
        private readonly IAuditService _audit;
        private readonly IEmailSender _email;
        private readonly IPurchaseOrderPdfService _pdf;
        private readonly ICacheService _cache;
        private readonly ILogger<PurchaseOrderService> _logger;

        public PurchaseOrderService(
            AppDbContext context,
            IUserNotificationService userNotifications,
            IAuditService audit,
            IEmailSender email,
            IPurchaseOrderPdfService pdf,
            ICacheService cache,
            ILogger<PurchaseOrderService> logger)
        {
            _context = context;
            _userNotifications = userNotifications;
            _audit = audit;
            _email = email;
            _pdf = pdf;
            _cache = cache;
            _logger = logger;
        }

        private record LineProgress(int Received, int Billed);

        private record ReportLine(Guid PurchaseOrderId, int? VendorId, string? VendorName, string? Buyer, DateTime Date,
            int? ProductId, string ItemName, int Quantity, decimal Untaxed, decimal Vat, int Received, int Billed);

        private static readonly CultureInfo Ph = CultureInfo.GetCultureInfo("en-PH");
        private static string Money(decimal v) => "₱" + v.ToString("N2", Ph);

        private static string StatusLabel(string status) => status switch
        {
            PurchaseStatus.Rfq => "RFQ",
            PurchaseStatus.RfqSent => "RFQ Sent",
            PurchaseStatus.Purchase => "Purchase Order",
            PurchaseStatus.Done => "Locked",
            PurchaseStatus.Cancelled => "Cancelled",
            _ => status
        };

        private static string NormalizeLineType(string? t) => t switch
        {
            "section" => "section",
            "note" => "note",
            _ => "product"
        };

        /* Totals from the lines. Tax is charged on the line's gross (quantity ×
           price, before discount) — the same rule as the bill of materials and
           the purchase request PDF, so an order created from an approved request
           totals exactly what the approver signed off on. */
        private static void Recalculate(PurchaseOrder po, IEnumerable<PurchaseOrderItem> items)
        {
            decimal untaxed = 0, discount = 0, vat = 0;
            foreach (var item in items)
            {
                if (item.LineType != "product")
                {
                    item.Quantity = 0;
                    item.UnitPrice = 0;
                    item.TaxPercent = 0;
                    item.DiscountAmount = 0;
                    item.LineTotal = 0;
                    item.VATAmount = 0;
                    continue;
                }
                item.LineTotal = Math.Round(item.Quantity * item.UnitPrice, 2);
                item.VATAmount = Math.Round(item.LineTotal * item.TaxPercent / 100m, 2);
                untaxed += item.LineTotal - item.DiscountAmount;
                discount += item.DiscountAmount;
                vat += item.VATAmount;
            }
            po.UntaxedAmount = untaxed;
            po.DiscountAmount = discount;
            po.VATAmount = vat;
            po.GrandTotal = untaxed + vat;
        }

        private async Task<Dictionary<Guid, LineProgress>> LineProgressAsync(IEnumerable<Guid> itemIds)
        {
            var ids = itemIds.ToList();
            var received = await _context.PurchaseReceiptLines.AsNoTracking()
                .Where(l => ids.Contains(l.PurchaseOrderItemId))
                .GroupBy(l => l.PurchaseOrderItemId)
                .Select(g => new { g.Key, Qty = g.Sum(x => x.Quantity) })
                .ToListAsync();
            var billed = await _context.VendorBillLines.AsNoTracking()
                .Where(l => l.PurchaseOrderItemId != null && ids.Contains(l.PurchaseOrderItemId.Value)
                            && l.Bill!.Status != BillStatus.Cancelled)
                .GroupBy(l => l.PurchaseOrderItemId!.Value)
                .Select(g => new { g.Key, Qty = g.Sum(x => x.Quantity) })
                .ToListAsync();

            var map = ids.Distinct().ToDictionary(id => id, _ => new LineProgress(0, 0));
            foreach (var r in received) map[r.Key] = map[r.Key] with { Received = r.Qty };
            foreach (var b in billed) map[b.Key] = map[b.Key] with { Billed = b.Qty };
            return map;
        }

        private static string? ReceiptStatusOf(string status, IReadOnlyCollection<(int Ordered, int Received)> lines)
        {
            if (!PurchaseStatus.IsConfirmed(status)) return null;
            var wanted = lines.Where(l => l.Ordered > 0).ToList();
            if (wanted.Count == 0) return "full";
            if (wanted.All(l => l.Received >= l.Ordered)) return "full";
            return wanted.Sum(l => l.Received) == 0 ? "none" : "partial";
        }

        // Billing follows Odoo's "ordered quantities" control policy.
        private static string BillingStatusOf(string status, IReadOnlyCollection<(int Ordered, int Billed)> lines)
        {
            if (!PurchaseStatus.IsConfirmed(status)) return "no";
            var wanted = lines.Where(l => l.Ordered > 0).ToList();
            if (wanted.Count == 0) return "no";
            return wanted.All(l => l.Billed >= l.Ordered) ? "billed" : "to bill";
        }

        private static bool IsLateOf(string status, DateTime? deadline, DateTime? expected, string? receiptStatus)
        {
            var now = DateTime.UtcNow;
            if (PurchaseStatus.IsRfq(status)) return deadline != null && deadline < now;
            return PurchaseStatus.IsConfirmed(status) && receiptStatus != "full" && expected != null && expected < now;
        }

        private async Task<Dictionary<string, string>> SettingsAsync() =>
            await _context.AppSettings.AsNoTracking().ToDictionaryAsync(s => s.Key, s => s.Value);

        private static string Setting(Dictionary<string, string> s, string key, string fallback) =>
            s.TryGetValue(key, out var v) && !string.IsNullOrWhiteSpace(v) ? v.Trim() : fallback;

        private async Task<string> CompanyDeliveryAddressAsync()
        {
            var s = await SettingsAsync();
            return $"{Setting(s, AppSettingKeys.CompanyName, DefaultCompanyName)}\n{Setting(s, AppSettingKeys.CompanyAddress, DefaultCompanyAddress)}";
        }

        private async Task<PurchaseOrder> LoadAsync(Guid id) =>
            await _context.PurchaseOrders
                .Include(p => p.Items)
                .Include(p => p.Vendor)
                .FirstOrDefaultAsync(p => p.Id == id)
            ?? throw new KeyNotFoundException("Purchase order not found.");

        private Task LogAsync(PurchaseOrder po, string action, string actor, string? oldValue, string? newValue, string details) =>
            _audit.LogAsync(Entity, po.Id.ToString(), action, actor, oldValue, newValue, details);

        private async Task SetStatusAsync(PurchaseOrder po, string status, string actor, string details)
        {
            var old = po.Status;
            po.Status = status;
            po.UpdatedAt = DateTime.UtcNow;
            await _context.SaveChangesAsync();
            await LogAsync(po, "StatusChanged", actor, StatusLabel(old), StatusLabel(status), details);
        }

        // ------------------------------------------------------------ from a purchase request

        /* The purchase request is where purchasing SOURCES the materials (vendor,
           price, quantity per bill-of-materials line); the purchase orders are
           where they are ORDERED, RECEIVED and BILLED. The request's lines follow
           their orders (SyncBomLinesAsync) instead of being ticked by hand:
             Pending / Ready (sourced) / Cancelled   set on the request
             Ordered                                  on a confirmed order
             Received                                 fully received on it
           and a line whose order is cancelled goes back to Ready, free to be put
           on a new RFQ (CreateRfqsForRequestAsync). */

        private async Task<Models.Entities.BillOfMaterial> LoadBomAsync(Guid billOfMaterialId) =>
            await _context.BillOfMaterials
                .Include(b => b.Items)
                .Include(b => b.PurchaseRequest)
                    .ThenInclude(pr => pr!.Items)
                .FirstOrDefaultAsync(b => b.Id == billOfMaterialId)
            ?? throw new KeyNotFoundException("Bill of material not found.");

        /* One order per vendor of the given lines, as Odoo groups procurements
           into one RFQ per vendor. Lines that only carry a typed supplier name
           are matched to the supplier master by name; anything still unmatched
           goes on an order with no vendor, for purchasing to assign. */
        private async Task<List<PurchaseOrder>> BuildOrdersAsync(Models.Entities.BillOfMaterial bom, List<BillOfMaterialItem> items, string status, string actorUsername)
        {
            // Pricing fallback: the sales quotation this request came from.
            Quotation? quotation = null;
            if (bom.PurchaseRequestId.HasValue)
            {
                quotation = await _context.Quotations
                    .Include(q => q.MaterialItems)
                    .AsNoTracking()
                    .FirstOrDefaultAsync(q => q.PurchaseRequestId == bom.PurchaseRequestId);
            }

            var suppliers = await _context.Suppliers.AsNoTracking().Select(s => new { s.Id, s.Name }).ToListAsync();
            int? VendorOf(BillOfMaterialItem i) =>
                i.SupplierId ?? (string.IsNullOrWhiteSpace(i.Supplier)
                    ? null
                    : suppliers.FirstOrDefault(s => string.Equals(s.Name.Trim(), i.Supplier.Trim(), StringComparison.OrdinalIgnoreCase))?.Id);

            var pr = bom.PurchaseRequest;
            var confirmed = status == PurchaseStatus.Purchase;
            // The requester prepared it; whoever approved the request approved the orders.
            var buyer = pr?.ApprovalRequestedBy ?? actorUsername;
            var approver = confirmed ? (actorUsername == "system" ? null : actorUsername) : pr?.ApprovalDecidedBy;
            var created = new List<PurchaseOrder>();

            foreach (var group in items.GroupBy(VendorOf))
            {
                var arrivals = group.Where(i => i.DeliveryDate != null).Select(i => i.DeliveryDate!.Value).ToList();
                var po = new PurchaseOrder
                {
                    BillOfMaterialId = bom.Id,
                    VendorId = group.Key,
                    PONumber = await DocumentNumbers.NextAsync(
                        _context.PurchaseOrders.Select(p => p.PONumber), DocumentNumbers.PurchaseOrder),
                    OrderDate = DateTime.UtcNow,
                    ConfirmedAt = confirmed ? DateTime.UtcNow : null,
                    // The request's planned delivery dates become the expected arrival.
                    ExpectedArrivalDate = arrivals.Count > 0 ? arrivals.Min() : null,
                    ShippingAddress = string.IsNullOrWhiteSpace(pr?.ShippingAddress) ? await CompanyDeliveryAddressAsync() : pr!.ShippingAddress,
                    ProjectName = pr?.ProjectName ?? quotation?.QuotationName,
                    SourceDocument = pr?.PRNumber,
                    BuyerUsername = buyer,
                    PreparedByName = buyer,
                    ApprovedByName = approver,
                    Status = status,
                    CreatedAt = DateTime.UtcNow,
                    Remarks = group.Key == null && group.Any(i => !string.IsNullOrWhiteSpace(i.Supplier))
                        ? $"Supplier on the request: {string.Join(", ", group.Select(i => i.Supplier).Where(s => !string.IsNullOrWhiteSpace(s)).Distinct())}"
                        : null
                };

                var sequence = 0;
                foreach (var item in group)
                {
                    var prItem = pr?.Items.FirstOrDefault(i => i.Id == item.PurchaseRequestItemId);
                    var quotationItem = quotation?.MaterialItems.FirstOrDefault(mi =>
                        (prItem?.ProductId != null && mi.ProductId == prItem.ProductId) ||
                        mi.ItemName.Equals(item.ItemName, StringComparison.OrdinalIgnoreCase));

                    /* The BOM line's own price first — it is what the approver
                       signed off on; the quotation only fills unpriced lines. */
                    var unitPrice = item.UnitPrice ?? quotationItem?.UnitPrice ?? 0;
                    var taxPercent = item.UnitPrice != null ? item.TaxPercent : quotationItem?.TaxPercent ?? 0;
                    var discount = item.UnitPrice != null ? item.DiscountAmount : 0;

                    po.Items.Add(new PurchaseOrderItem
                    {
                        PurchaseOrder = po,
                        BillOfMaterialItemId = item.Id,
                        ProductId = prItem?.ProductId,
                        LineType = "product",
                        Sequence = sequence++,
                        ItemName = item.ItemName,
                        Quantity = item.RequiredQuantity,
                        Unit = item.Unit,
                        UnitPrice = unitPrice,
                        TaxPercent = taxPercent,
                        DiscountAmount = discount,
                        Remarks = item.Remarks
                    });
                }
                Recalculate(po, po.Items);

                _context.PurchaseOrders.Add(po);
                // Saved per order: the next number is read from the table.
                await _context.SaveChangesAsync();
                created.Add(po);

                var vendorName = group.Key == null ? "no vendor yet" : suppliers.First(s => s.Id == group.Key).Name;
                await LogAsync(po, "Created", actorUsername, null, StatusLabel(po.Status),
                    confirmed
                        ? $"Created from {pr?.PRNumber ?? "a bill of materials"} on approval, for {vendorName} — {Money(po.GrandTotal)}"
                        : $"RFQ created from {pr?.PRNumber ?? "a bill of materials"} for {vendorName} — {Money(po.GrandTotal)}");
            }
            return created;
        }

        /* Called when a purchase request is approved: one confirmed purchase
           order per vendor, and the request's lines become Ordered. */
        public async Task<List<PurchaseOrder>> CreateFromBomAsync(Guid billOfMaterialId, string actorUsername = "system")
        {
            var bom = await LoadBomAsync(billOfMaterialId);
            var items = bom.Items.Where(i => i.Status != "Cancelled").ToList();
            var created = await BuildOrdersAsync(bom, items, PurchaseStatus.Purchase, actorUsername);

            bom.Status = "Ordered";
            bom.UpdatedAt = DateTime.UtcNow;
            await _context.SaveChangesAsync();
            await SyncBomLinesAsync(items.Select(i => i.Id), actorUsername);

            // Let the sales team know their quotation just turned into purchase orders.
            try
            {
                if (created.Count > 0)
                {
                    var quotationNumber = bom.PurchaseRequestId == null ? null : await _context.Quotations
                        .Where(q => q.PurchaseRequestId == bom.PurchaseRequestId)
                        .Select(q => q.QuotationNumber)
                        .FirstOrDefaultAsync();
                    await _userNotifications.AddAsync(
                        "quotation",
                        "PurchaseOrderCreated",
                        $"📦 {string.Join(", ", created.Select(p => p.PONumber))} created from {quotationNumber ?? bom.PurchaseRequest?.PRNumber ?? "a purchase request"}",
                        bom.PurchaseRequest?.ClientName);
                }
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "Failed to store/broadcast PO-created notification");
            }

            return created;
        }

        /* "Create RFQ" on an approved request: puts every line that is not on a
           live order (never ordered, or its order was cancelled) on new RFQs,
           one per vendor, for purchasing to send and confirm. */
        public async Task<List<PurchaseOrder>> CreateRfqsForRequestAsync(Guid purchaseRequestId, string actorUsername)
        {
            var pr = await _context.PurchaseRequests.AsNoTracking()
                .Where(p => p.Id == purchaseRequestId)
                .Select(p => new { p.Status, BomId = p.BillOfMaterial != null ? (Guid?)p.BillOfMaterial.Id : null })
                .FirstOrDefaultAsync()
                ?? throw new KeyNotFoundException("Purchase request not found.");
            if (pr.BomId == null)
                throw new InvalidOperationException("This request has no bill of materials yet.");
            if (pr.Status != "Ordered")
                throw new InvalidOperationException("Submit the request for approval first — approving it creates its purchase orders.");

            var bom = await LoadBomAsync(pr.BomId.Value);
            var onOrder = await _context.PurchaseOrderItems.AsNoTracking()
                .Where(i => i.BillOfMaterialItemId != null && i.PurchaseOrder!.Status != PurchaseStatus.Cancelled
                            && i.PurchaseOrder.BillOfMaterialId == bom.Id)
                .Select(i => i.BillOfMaterialItemId!.Value)
                .ToListAsync();
            var open = bom.Items.Where(i => i.Status != "Cancelled" && !onOrder.Contains(i.Id)).ToList();
            if (open.Count == 0)
                throw new InvalidOperationException("Every line of this request is already on a purchase order or RFQ.");

            return await BuildOrdersAsync(bom, open, PurchaseStatus.Rfq, actorUsername);
        }

        /* Brings request (BOM) lines in line with their purchase orders: Ordered
           while on a confirmed order, Received once its order lines are fully
           received, back to Ready if the order was cancelled. The planned
           delivery date follows the order's expected arrival, so the delivery
           calendar shows what the vendor committed to. The bill of materials
           becomes Received when every live line is. */
        private async Task SyncBomLinesAsync(IEnumerable<Guid> bomItemIds, string actorUsername)
        {
            var ids = bomItemIds.Distinct().ToList();
            if (ids.Count == 0) return;

            var bomIds = await _context.BillOfMaterialItems.Where(b => ids.Contains(b.Id)).Select(b => b.BillOfMaterialId).Distinct().ToListAsync();
            // Every line of the affected BOMs, tracked (same instances as any
            // already loaded), so the BOM's own status can be worked out below.
            var allLines = await _context.BillOfMaterialItems.Include(b => b.BillOfMaterial)
                .Where(b => bomIds.Contains(b.BillOfMaterialId))
                .ToListAsync();

            var poLines = await _context.PurchaseOrderItems.AsNoTracking()
                .Where(i => i.BillOfMaterialItemId != null && ids.Contains(i.BillOfMaterialItemId.Value)
                            && (i.PurchaseOrder!.Status == PurchaseStatus.Purchase || i.PurchaseOrder.Status == PurchaseStatus.Done))
                .Select(i => new
                {
                    BomItemId = i.BillOfMaterialItemId!.Value,
                    i.Quantity,
                    i.PurchaseOrder!.ConfirmedAt,
                    i.PurchaseOrder.ExpectedArrivalDate,
                    Received = _context.PurchaseReceiptLines.Where(l => l.PurchaseOrderItemId == i.Id).Sum(l => (int?)l.Quantity) ?? 0
                })
                .ToListAsync();

            var newlyReceived = new List<BillOfMaterialItem>();
            foreach (var line in allLines.Where(l => ids.Contains(l.Id) && l.Status != "Cancelled"))
            {
                var orders = poLines.Where(p => p.BomItemId == line.Id).ToList();
                if (orders.Count == 0)
                {
                    // Its order was cancelled (or never confirmed): sourced, not ordered.
                    if (line.Status is "Ordered" or "Received")
                    {
                        line.Status = "Ready";
                        line.ReceivedAt = null;
                    }
                    continue;
                }

                var ordered = orders.Sum(o => o.Quantity);
                var received = orders.Sum(o => o.Received);
                var confirmedAt = orders.Where(o => o.ConfirmedAt != null).Select(o => o.ConfirmedAt).Min();
                line.OrderDate ??= confirmedAt;
                var arrival = orders.Where(o => o.ExpectedArrivalDate != null).Select(o => o.ExpectedArrivalDate).Min();
                if (arrival != null) line.DeliveryDate = arrival;

                if (ordered > 0 && received >= ordered)
                {
                    if (line.Status != "Received") newlyReceived.Add(line);
                    line.Status = "Received";
                    line.ReceivedAt ??= DateTime.UtcNow;
                }
                else
                {
                    line.Status = "Ordered";
                    line.ReceivedAt = null;
                }
            }

            var completedBoms = new List<Models.Entities.BillOfMaterial>();
            foreach (var bom in allLines.Select(l => l.BillOfMaterial!).Distinct())
            {
                if (bom.Status is not ("Ordered" or "Received")) continue;
                var live = allLines.Where(l => l.BillOfMaterialId == bom.Id && l.Status != "Cancelled").ToList();
                var next = live.Count > 0 && live.All(l => l.Status == "Received") ? "Received" : "Ordered";
                if (next == "Received" && bom.Status != "Received") completedBoms.Add(bom);
                if (bom.Status != next)
                {
                    bom.Status = next;
                    bom.UpdatedAt = DateTime.UtcNow;
                }
            }
            await _context.SaveChangesAsync();

            // The request's own history says what arrived, and sales hears when
            // a job's materials are all in.
            foreach (var group in newlyReceived.GroupBy(l => l.BillOfMaterial!))
            {
                if (group.Key.PurchaseRequestId == null) continue;
                await _audit.LogAsync("PurchaseRequest", group.Key.PurchaseRequestId.Value.ToString(), "Received", actorUsername, null,
                    string.Join(", ", group.Select(l => l.ItemName)),
                    $"Received on the purchase order: {string.Join(", ", group.Select(l => l.ItemName))}");
            }
            foreach (var bom in completedBoms.Where(b => b.PurchaseRequestId != null))
            {
                try
                {
                    var request = await _context.PurchaseRequests.AsNoTracking()
                        .Where(p => p.Id == bom.PurchaseRequestId)
                        .Select(p => new { p.PRNumber, p.ClientName })
                        .FirstOrDefaultAsync();
                    if (request == null) continue;
                    await _userNotifications.AddAsync("quotation", "MaterialsReceived",
                        $"📦 All materials received for {request.PRNumber} — {request.ClientName}", null);
                }
                catch (Exception ex)
                {
                    _logger.LogWarning(ex, "Failed to notify sales that {Bom} is fully received", bom.BOMNumber);
                }
            }
        }

        private Task SyncLinkedAsync(PurchaseOrder po, string actorUsername, IEnumerable<Guid>? extra = null) =>
            SyncBomLinesAsync(po.Items.Where(i => i.BillOfMaterialItemId != null).Select(i => i.BillOfMaterialItemId!.Value)
                .Concat(extra ?? Enumerable.Empty<Guid>()), actorUsername);

        // ------------------------------------------------------------ reading

        public async Task<List<PurchaseOrderListRowDto>> ListAsync(string? filter, string? search, int? vendorId, Guid? purchaseRequestId)
        {
            var query = _context.PurchaseOrders.AsNoTracking().AsQueryable();
            if (vendorId != null) query = query.Where(p => p.VendorId == vendorId);
            if (purchaseRequestId != null)
                query = query.Where(p => p.BillOfMaterial != null && p.BillOfMaterial.PurchaseRequestId == purchaseRequestId);
            if (!string.IsNullOrWhiteSpace(search))
            {
                var s = search.Trim().ToLower();
                query = query.Where(p =>
                    p.PONumber.ToLower().Contains(s)
                    || (p.Vendor != null && p.Vendor.Name.ToLower().Contains(s))
                    || (p.VendorReference != null && p.VendorReference.ToLower().Contains(s))
                    || (p.SourceDocument != null && p.SourceDocument.ToLower().Contains(s))
                    || (p.ProjectName != null && p.ProjectName.ToLower().Contains(s))
                    || p.Items.Any(i => i.ItemName.ToLower().Contains(s)));
            }

            var orders = await query
                .OrderByDescending(p => p.IsPriority)
                .ThenByDescending(p => p.CreatedAt)
                .Select(p => new
                {
                    p.Id, p.PONumber, p.Status, p.VendorId,
                    VendorName = p.Vendor != null ? p.Vendor.Name : null,
                    p.VendorReference, p.BuyerUsername, p.CreatedAt, p.OrderDeadline, p.ConfirmedAt,
                    p.ExpectedArrivalDate, p.SourceDocument, p.ProjectName, p.UntaxedAmount, p.GrandTotal,
                    p.Currency, p.IsPriority
                })
                .ToListAsync();

            var ids = orders.Select(o => o.Id).ToList();
            var lines = await _context.PurchaseOrderItems.AsNoTracking()
                .Where(i => ids.Contains(i.PurchaseOrderId) && i.LineType == "product")
                .Select(i => new
                {
                    i.PurchaseOrderId,
                    i.Quantity,
                    Received = _context.PurchaseReceiptLines.Where(l => l.PurchaseOrderItemId == i.Id).Sum(l => (int?)l.Quantity) ?? 0,
                    Billed = _context.VendorBillLines.Where(l => l.PurchaseOrderItemId == i.Id && l.Bill!.Status != BillStatus.Cancelled).Sum(l => (int?)l.Quantity) ?? 0
                })
                .ToListAsync();
            var linesByOrder = lines.GroupBy(l => l.PurchaseOrderId).ToDictionary(g => g.Key, g => g.ToList());

            var idStrings = ids.Select(i => i.ToString()).ToList();
            var activities = await _context.RecordActivities.AsNoTracking()
                .Where(a => a.EntityType == Entity && a.DoneAt == null && idStrings.Contains(a.EntityId))
                .OrderBy(a => a.DueDate)
                .Select(a => new { a.EntityId, a.DueDate, a.Summary })
                .ToListAsync();
            var nextActivity = activities.GroupBy(a => a.EntityId).ToDictionary(g => g.Key, g => g.First());

            var rows = orders.Select(o =>
            {
                var orderLines = linesByOrder.TryGetValue(o.Id, out var l) ? l : new();
                var receipt = ReceiptStatusOf(o.Status, orderLines.Select(x => (x.Quantity, x.Received)).ToList());
                var billing = BillingStatusOf(o.Status, orderLines.Select(x => (x.Quantity, x.Billed)).ToList());
                nextActivity.TryGetValue(o.Id.ToString(), out var act);
                return new PurchaseOrderListRowDto
                {
                    Id = o.Id,
                    PoNumber = o.PONumber,
                    Status = o.Status,
                    VendorId = o.VendorId,
                    VendorName = o.VendorName,
                    VendorReference = o.VendorReference,
                    Buyer = o.BuyerUsername,
                    CreatedAt = o.CreatedAt,
                    OrderDeadline = o.OrderDeadline,
                    ConfirmedAt = o.ConfirmedAt,
                    ExpectedArrivalDate = o.ExpectedArrivalDate,
                    SourceDocument = o.SourceDocument,
                    ProjectName = o.ProjectName,
                    UntaxedAmount = o.UntaxedAmount,
                    Total = o.GrandTotal,
                    Currency = o.Currency,
                    IsPriority = o.IsPriority,
                    ReceiptStatus = receipt,
                    BillingStatus = billing,
                    IsLate = IsLateOf(o.Status, o.OrderDeadline, o.ExpectedArrivalDate, receipt),
                    NextActivityDue = act?.DueDate,
                    NextActivitySummary = act?.Summary
                };
            });

            return (filter ?? "all").ToLowerInvariant() switch
            {
                "rfq" => rows.Where(r => PurchaseStatus.IsRfq(r.Status)).ToList(),
                "to-send" => rows.Where(r => r.Status == PurchaseStatus.Rfq).ToList(),
                "waiting" => rows.Where(r => r.Status == PurchaseStatus.RfqSent).ToList(),
                "purchase" => rows.Where(r => PurchaseStatus.IsConfirmed(r.Status)).ToList(),
                "to-receive" => rows.Where(r => PurchaseStatus.IsConfirmed(r.Status) && r.ReceiptStatus != "full").ToList(),
                "to-bill" => rows.Where(r => r.BillingStatus == "to bill").ToList(),
                "late" => rows.Where(r => r.IsLate).ToList(),
                "priority" => rows.Where(r => r.IsPriority).ToList(),
                "cancelled" => rows.Where(r => r.Status == PurchaseStatus.Cancelled).ToList(),
                _ => rows.ToList()
            };
        }

        public async Task<PurchaseOrderDetailDto?> GetDetailAsync(Guid purchaseOrderId)
        {
            var po = await _context.PurchaseOrders.AsNoTracking()
                .Include(p => p.Vendor)
                .Include(p => p.Items).ThenInclude(i => i.Product)
                .Include(p => p.BillOfMaterial)
                .Include(p => p.Receipts).ThenInclude(r => r.Lines)
                .Include(p => p.Bills)
                .AsSplitQuery()
                .FirstOrDefaultAsync(p => p.Id == purchaseOrderId);
            if (po == null) return null;

            var progress = await LineProgressAsync(po.Items.Select(i => i.Id));
            var productLines = po.Items.Where(i => i.LineType == "product").ToList();
            var receipt = ReceiptStatusOf(po.Status, productLines.Select(i => (i.Quantity, progress[i.Id].Received)).ToList());
            var billing = BillingStatusOf(po.Status, productLines.Select(i => (i.Quantity, progress[i.Id].Billed)).ToList());

            // Record pager (Odoo's "1 / 80"), in the list's default order.
            var order = await _context.PurchaseOrders.AsNoTracking()
                .OrderByDescending(p => p.IsPriority).ThenByDescending(p => p.CreatedAt)
                .Select(p => p.Id).ToListAsync();
            var index = order.IndexOf(po.Id);

            var itemNames = po.Items.ToDictionary(i => i.Id, i => (i.ItemName, i.Unit));

            return new PurchaseOrderDetailDto
            {
                Id = po.Id,
                PoNumber = po.PONumber,
                Status = po.Status,
                VendorId = po.VendorId,
                VendorName = po.Vendor?.Name,
                VendorEmail = po.Vendor?.Email,
                VendorAddress = po.Vendor?.Address,
                VendorReference = po.VendorReference,
                Currency = po.Currency,
                CreatedAt = po.CreatedAt,
                OrderDeadline = po.OrderDeadline,
                ConfirmedAt = po.ConfirmedAt,
                SentAt = po.SentAt,
                ExpectedArrivalDate = po.ExpectedArrivalDate,
                AskConfirmation = po.AskConfirmation,
                IsPriority = po.IsPriority,
                ShippingAddress = po.ShippingAddress,
                ProjectName = po.ProjectName,
                SourceDocument = po.SourceDocument,
                PurchaseRequestId = po.BillOfMaterial?.PurchaseRequestId,
                Buyer = po.BuyerUsername,
                PaymentTerms = po.PaymentTerms,
                Notes = po.Notes,
                PreparedByName = po.PreparedByName,
                PreparedBySignature = po.PreparedBySignature,
                NotedByName = po.NotedByName,
                NotedBySignature = po.NotedBySignature,
                ApprovedByName = po.ApprovedByName,
                ApprovedBySignature = po.ApprovedBySignature,
                UntaxedAmount = po.UntaxedAmount,
                DiscountAmount = po.DiscountAmount,
                TaxAmount = po.VATAmount,
                Total = po.GrandTotal,
                ReceiptStatus = receipt,
                BillingStatus = billing,
                IsLate = IsLateOf(po.Status, po.OrderDeadline, po.ExpectedArrivalDate, receipt),
                Lines = po.Items.OrderBy(i => i.Sequence).Select(i => new PurchaseOrderLineDto
                {
                    Id = i.Id,
                    LineType = i.LineType,
                    Sequence = i.Sequence,
                    ProductId = i.ProductId,
                    ProductSku = i.Product?.Sku,
                    ProductStock = i.Product?.StockQuantity,
                    BillOfMaterialItemId = i.BillOfMaterialItemId,
                    ItemName = i.ItemName,
                    Description = i.Description,
                    Quantity = i.Quantity,
                    Unit = i.Unit,
                    UnitPrice = i.UnitPrice,
                    TaxPercent = i.TaxPercent,
                    DiscountAmount = i.DiscountAmount,
                    Subtotal = i.LineTotal - i.DiscountAmount,
                    TaxAmount = i.VATAmount,
                    QuantityReceived = progress[i.Id].Received,
                    QuantityBilled = progress[i.Id].Billed
                }).ToList(),
                Receipts = po.Receipts.OrderByDescending(r => r.ReceivedAt).Select(r => new PurchaseReceiptSummaryDto
                {
                    Id = r.Id,
                    ReceiptNumber = r.ReceiptNumber,
                    ReceivedAt = r.ReceivedAt,
                    ReceivedBy = r.ReceivedBy,
                    Notes = r.Notes,
                    Lines = r.Lines.Select(l => new PurchaseReceiptLineDto
                    {
                        PurchaseOrderItemId = l.PurchaseOrderItemId,
                        ItemName = itemNames.TryGetValue(l.PurchaseOrderItemId, out var n) ? n.ItemName : "—",
                        Unit = itemNames.TryGetValue(l.PurchaseOrderItemId, out var u) ? u.Unit : "pcs",
                        Quantity = l.Quantity
                    }).ToList()
                }).ToList(),
                Bills = po.Bills.OrderByDescending(b => b.BillDate).Select(b => new VendorBillSummaryDto
                {
                    Id = b.Id,
                    BillNumber = b.BillNumber,
                    Status = b.Status,
                    BillDate = b.BillDate,
                    Total = b.Total
                }).ToList(),
                Pager = new PagerDto
                {
                    Index = index + 1,
                    Count = order.Count,
                    PrevId = index > 0 ? order[index - 1] : null,
                    NextId = index >= 0 && index < order.Count - 1 ? order[index + 1] : null
                }
            };
        }

        public async Task<PurchaseDashboardDto> GetDashboardAsync()
        {
            var rows = await ListAsync(null, null, null, null);
            var now = DateTime.UtcNow;
            var confirmed90 = rows.Where(r => PurchaseStatus.IsConfirmed(r.Status) && r.ConfirmedAt >= now.AddDays(-90)).ToList();
            var sentLast7 = await _context.PurchaseOrders.AsNoTracking().CountAsync(p => p.SentAt >= now.AddDays(-7));

            return new PurchaseDashboardDto
            {
                ToSend = rows.Count(r => r.Status == PurchaseStatus.Rfq),
                Waiting = rows.Count(r => r.Status == PurchaseStatus.RfqSent),
                Late = rows.Count(r => PurchaseStatus.IsRfq(r.Status) && r.IsLate),
                ToReceive = rows.Count(r => PurchaseStatus.IsConfirmed(r.Status) && r.ReceiptStatus != "full"),
                LateReceipts = rows.Count(r => PurchaseStatus.IsConfirmed(r.Status) && r.IsLate),
                ToBill = rows.Count(r => r.BillingStatus == "to bill"),
                AvgOrderValue = confirmed90.Count == 0 ? 0 : Math.Round(confirmed90.Average(r => r.Total), 2),
                PurchasedLast7Days = rows.Where(r => PurchaseStatus.IsConfirmed(r.Status) && r.ConfirmedAt >= now.AddDays(-7)).Sum(r => r.Total),
                LeadTimeDays = confirmed90.Count == 0
                    ? 0
                    : Math.Round((decimal)confirmed90.Average(r => (r.ConfirmedAt!.Value - r.CreatedAt).TotalDays), 1),
                RfqsSentLast7Days = sentLast7
            };
        }

        public async Task<List<PurchaseReportRowDto>> GetReportAsync(string groupBy, int months)
        {
            months = Math.Clamp(months, 1, 60);
            var since = DateTime.UtcNow.AddMonths(-months);
            var lines = await _context.PurchaseOrderItems.AsNoTracking()
                .Where(i => i.LineType == "product"
                            && (i.PurchaseOrder!.Status == PurchaseStatus.Purchase || i.PurchaseOrder.Status == PurchaseStatus.Done)
                            && (i.PurchaseOrder.ConfirmedAt ?? i.PurchaseOrder.CreatedAt) >= since)
                .Select(i => new
                {
                    i.PurchaseOrderId,
                    VendorId = i.PurchaseOrder!.VendorId,
                    VendorName = i.PurchaseOrder.Vendor != null ? i.PurchaseOrder.Vendor.Name : null,
                    Buyer = i.PurchaseOrder.BuyerUsername,
                    Date = i.PurchaseOrder.ConfirmedAt ?? i.PurchaseOrder.CreatedAt,
                    i.ProductId,
                    i.ItemName,
                    i.Quantity,
                    Untaxed = i.LineTotal - i.DiscountAmount,
                    i.VATAmount,
                    Received = _context.PurchaseReceiptLines.Where(l => l.PurchaseOrderItemId == i.Id).Sum(l => (int?)l.Quantity) ?? 0,
                    Billed = _context.VendorBillLines.Where(l => l.PurchaseOrderItemId == i.Id && l.Bill!.Status != BillStatus.Cancelled).Sum(l => (int?)l.Quantity) ?? 0
                })
                .ToListAsync();
            var typed = lines.Select(l => new ReportLine(l.PurchaseOrderId, l.VendorId, l.VendorName, l.Buyer, l.Date,
                l.ProductId, l.ItemName, l.Quantity, l.Untaxed, l.VATAmount, l.Received, l.Billed));

            (string Key, string Label) KeyOf(ReportLine l) => groupBy switch
            {
                "product" => (l.ProductId != null ? $"p{l.ProductId}" : $"n{l.ItemName.ToLowerInvariant()}", l.ItemName),
                "month" => (l.Date.AddHours(8).ToString("yyyy-MM"), l.Date.AddHours(8).ToString("MMM yyyy", CultureInfo.InvariantCulture)),
                "buyer" => (l.Buyer ?? "", l.Buyer ?? "No buyer"),
                _ => (l.VendorId != null ? $"v{l.VendorId}" : "none", l.VendorName ?? "No vendor")
            };

            var grouped = typed
                .Select(l => new { Line = l, Group = KeyOf(l) })
                .GroupBy(x => x.Group.Key)
                .Select(g => new PurchaseReportRowDto
                {
                    Key = g.Key,
                    Label = g.First().Group.Label,
                    Orders = g.Select(x => x.Line.PurchaseOrderId).Distinct().Count(),
                    QtyOrdered = g.Sum(x => x.Line.Quantity),
                    QtyReceived = g.Sum(x => x.Line.Received),
                    QtyBilled = g.Sum(x => x.Line.Billed),
                    Untaxed = g.Sum(x => x.Line.Untaxed),
                    Total = g.Sum(x => x.Line.Untaxed + x.Line.Vat)
                });

            return groupBy == "month"
                ? grouped.OrderBy(r => r.Key).ToList()
                : grouped.OrderByDescending(r => r.Total).ToList();
        }

        /* The price to start a new line at, like Odoo's vendor pricelist: what
           this vendor charged for the product last time, else the product's cost,
           else its sales price. */
        public async Task<(decimal Price, string Source)> GetVendorPriceAsync(int? vendorId, int productId)
        {
            if (vendorId != null)
            {
                var last = await _context.PurchaseOrderItems.AsNoTracking()
                    .Where(i => i.ProductId == productId && i.PurchaseOrder!.VendorId == vendorId
                                && (i.PurchaseOrder.Status == PurchaseStatus.Purchase || i.PurchaseOrder.Status == PurchaseStatus.Done))
                    .OrderByDescending(i => i.PurchaseOrder!.ConfirmedAt ?? i.PurchaseOrder.CreatedAt)
                    .Select(i => new { i.UnitPrice, i.PurchaseOrder!.PONumber })
                    .FirstOrDefaultAsync();
                if (last != null) return (last.UnitPrice, $"Last price on {last.PONumber}");
            }

            var product = await _context.Products.AsNoTracking()
                .Where(p => p.Id == productId)
                .Select(p => new { p.Cost, p.Price })
                .FirstOrDefaultAsync()
                ?? throw new KeyNotFoundException("Product not found.");
            return product.Cost is > 0 ? (product.Cost.Value, "Product cost") : (product.Price, "Sales price");
        }

        // ------------------------------------------------------------ editing

        private async Task ApplyHeaderAsync(PurchaseOrder po, PurchaseOrderUpsertDto dto)
        {
            if (dto.VendorId != null && !await _context.Suppliers.AnyAsync(s => s.Id == dto.VendorId))
                throw new InvalidOperationException("That vendor no longer exists.");

            po.VendorId = dto.VendorId;
            po.VendorReference = Trim(dto.VendorReference);
            po.Currency = string.IsNullOrWhiteSpace(dto.Currency) ? "PHP" : dto.Currency.Trim().ToUpperInvariant();
            po.OrderDeadline = dto.OrderDeadline?.ToUniversalTime();
            po.ExpectedArrivalDate = dto.ExpectedArrivalDate?.ToUniversalTime();
            po.AskConfirmation = dto.AskConfirmation;
            po.IsPriority = dto.IsPriority;
            if (!string.IsNullOrWhiteSpace(dto.ShippingAddress)) po.ShippingAddress = dto.ShippingAddress.Trim();
            po.ProjectName = Trim(dto.ProjectName);
            po.BuyerUsername = Trim(dto.Buyer);
            po.PaymentTerms = Trim(dto.PaymentTerms);
            po.Notes = Trim(dto.Notes);
            po.PreparedByName = Trim(dto.PreparedByName);
            po.PreparedBySignature = Signature(dto.PreparedBySignature);
            po.NotedByName = Trim(dto.NotedByName);
            po.NotedBySignature = Signature(dto.NotedBySignature);
            po.ApprovedByName = Trim(dto.ApprovedByName);
            po.ApprovedBySignature = Signature(dto.ApprovedBySignature);
        }

        private static string? Trim(string? s) => string.IsNullOrWhiteSpace(s) ? null : s.Trim();

        // Only drawn images are kept (and only reasonably sized ones).
        private static string? Signature(string? s) =>
            !string.IsNullOrWhiteSpace(s) && s.StartsWith("data:image/png;base64,") && s.Length < 400_000 ? s : null;

        private static void ApplyLine(PurchaseOrderItem item, PurchaseOrderLineInputDto line, int sequence)
        {
            item.LineType = NormalizeLineType(line.LineType);
            item.Sequence = sequence;
            item.ItemName = line.ItemName.Trim();
            item.Description = Trim(line.Description);
            item.ProductId = item.LineType == "product" ? line.ProductId : null;
            item.Quantity = line.Quantity;
            item.Unit = string.IsNullOrWhiteSpace(line.Unit) ? "pcs" : line.Unit.Trim();
            item.UnitPrice = line.UnitPrice;
            item.TaxPercent = line.TaxPercent;
            item.DiscountAmount = Math.Min(line.DiscountAmount, line.Quantity * line.UnitPrice);
        }

        private async Task ValidateProductsAsync(IEnumerable<PurchaseOrderLineInputDto> lines)
        {
            var ids = lines.Where(l => NormalizeLineType(l.LineType) == "product" && l.ProductId != null)
                .Select(l => l.ProductId!.Value).Distinct().ToList();
            if (ids.Count == 0) return;
            var found = await _context.Products.Where(p => ids.Contains(p.Id)).CountAsync();
            if (found != ids.Count) throw new InvalidOperationException("One of the products no longer exists.");
        }

        public async Task<Guid> CreateAsync(PurchaseOrderUpsertDto dto, string actorUsername)
        {
            await ValidateProductsAsync(dto.Lines);
            var po = new PurchaseOrder
            {
                PONumber = await DocumentNumbers.NextAsync(_context.PurchaseOrders.Select(p => p.PONumber), DocumentNumbers.PurchaseOrder),
                Status = PurchaseStatus.Rfq,
                OrderDate = DateTime.UtcNow,
                CreatedAt = DateTime.UtcNow,
                ShippingAddress = await CompanyDeliveryAddressAsync()
            };
            await ApplyHeaderAsync(po, dto);
            po.BuyerUsername ??= actorUsername;
            po.PreparedByName ??= po.BuyerUsername;

            var sequence = 0;
            foreach (var line in dto.Lines)
            {
                var item = new PurchaseOrderItem { PurchaseOrder = po };
                ApplyLine(item, line, sequence++);
                po.Items.Add(item);
            }
            Recalculate(po, po.Items);

            _context.PurchaseOrders.Add(po);
            await _context.SaveChangesAsync();
            await LogAsync(po, "Created", actorUsername, null, StatusLabel(po.Status), $"RFQ created — {Money(po.GrandTotal)}");
            return po.Id;
        }

        public async Task UpdateAsync(Guid purchaseOrderId, PurchaseOrderUpsertDto dto, string actorUsername)
        {
            var po = await LoadAsync(purchaseOrderId);
            if (po.Status == PurchaseStatus.Done)
                throw new InvalidOperationException("This order is locked. Unlock it to make changes.");
            if (po.Status == PurchaseStatus.Cancelled)
                throw new InvalidOperationException("This order is cancelled. Set it back to RFQ to edit it.");
            if (PurchaseStatus.IsConfirmed(po.Status) && dto.VendorId != po.VendorId)
                throw new InvalidOperationException("The vendor of a confirmed order can't be changed.");
            await ValidateProductsAsync(dto.Lines);

            var oldTotal = po.GrandTotal;
            var oldVendor = po.Vendor?.Name;
            await ApplyHeaderAsync(po, dto);

            var progress = await LineProgressAsync(po.Items.Select(i => i.Id));
            var keep = dto.Lines.Where(l => l.Id != null).Select(l => l.Id!.Value).ToHashSet();
            var unlinkedBomLines = new List<Guid>();
            foreach (var removed in po.Items.Where(i => !keep.Contains(i.Id)).ToList())
            {
                if (removed.BillOfMaterialItemId != null) unlinkedBomLines.Add(removed.BillOfMaterialItemId.Value);
                var p = progress[removed.Id];
                if (p.Received > 0 || p.Billed > 0)
                    throw new InvalidOperationException($"{removed.ItemName} has already been received or billed, so it can't be removed.");
                _context.PurchaseOrderItems.Remove(removed);
                po.Items.Remove(removed);
            }

            var finalItems = new List<PurchaseOrderItem>();
            var sequence = 0;
            foreach (var line in dto.Lines)
            {
                PurchaseOrderItem item;
                if (line.Id != null)
                {
                    item = po.Items.FirstOrDefault(i => i.Id == line.Id)
                        ?? throw new InvalidOperationException("One of the lines no longer exists. Reload the order.");
                    var p = progress[item.Id];
                    var floor = Math.Max(p.Received, p.Billed);
                    if (line.Quantity < floor)
                        throw new InvalidOperationException($"{item.ItemName}: the quantity can't go below the {floor} already received or billed.");
                    if (floor > 0 && NormalizeLineType(line.LineType) != "product")
                        throw new InvalidOperationException($"{item.ItemName} has been received or billed, so it must stay a product line.");
                }
                else
                {
                    item = new PurchaseOrderItem { PurchaseOrderId = po.Id };
                    // Explicit Add: a new Guid-keyed child found only through the
                    // navigation would be taken for an existing row.
                    _context.PurchaseOrderItems.Add(item);
                }
                ApplyLine(item, line, sequence++);
                finalItems.Add(item);
            }

            Recalculate(po, finalItems);
            po.UpdatedAt = DateTime.UtcNow;
            await _context.SaveChangesAsync();

            var changes = new List<string>();
            var newVendor = po.VendorId == null ? null : await _context.Suppliers.Where(s => s.Id == po.VendorId).Select(s => s.Name).FirstOrDefaultAsync();
            if (newVendor != oldVendor) changes.Add($"Vendor: {oldVendor ?? "none"} → {newVendor ?? "none"}");
            if (oldTotal != po.GrandTotal) changes.Add($"Total: {Money(oldTotal)} → {Money(po.GrandTotal)}");
            await LogAsync(po, "Updated", actorUsername, null, null, changes.Count > 0 ? string.Join(" · ", changes) : "Details updated");
            // Quantities and the expected arrival flow back to the request's lines.
            if (PurchaseStatus.IsConfirmed(po.Status)) await SyncLinkedAsync(po, actorUsername, unlinkedBomLines);
        }

        public async Task<Guid> DuplicateAsync(Guid purchaseOrderId, string actorUsername)
        {
            var source = await _context.PurchaseOrders.AsNoTracking()
                .Include(p => p.Items)
                .FirstOrDefaultAsync(p => p.Id == purchaseOrderId)
                ?? throw new KeyNotFoundException("Purchase order not found.");

            var copy = new PurchaseOrder
            {
                PONumber = await DocumentNumbers.NextAsync(_context.PurchaseOrders.Select(p => p.PONumber), DocumentNumbers.PurchaseOrder),
                Status = PurchaseStatus.Rfq,
                VendorId = source.VendorId,
                Currency = source.Currency,
                ShippingAddress = source.ShippingAddress,
                ProjectName = source.ProjectName,
                BuyerUsername = actorUsername,
                PreparedByName = actorUsername,
                PaymentTerms = source.PaymentTerms,
                Notes = source.Notes,
                OrderDate = DateTime.UtcNow,
                CreatedAt = DateTime.UtcNow
            };
            foreach (var item in source.Items.OrderBy(i => i.Sequence))
            {
                copy.Items.Add(new PurchaseOrderItem
                {
                    PurchaseOrder = copy,
                    ProductId = item.ProductId,
                    LineType = item.LineType,
                    Sequence = item.Sequence,
                    ItemName = item.ItemName,
                    Description = item.Description,
                    Quantity = item.Quantity,
                    Unit = item.Unit,
                    UnitPrice = item.UnitPrice,
                    TaxPercent = item.TaxPercent,
                    DiscountAmount = item.DiscountAmount
                });
            }
            Recalculate(copy, copy.Items);
            _context.PurchaseOrders.Add(copy);
            await _context.SaveChangesAsync();
            await LogAsync(copy, "Created", actorUsername, null, StatusLabel(copy.Status), $"Duplicated from {source.PONumber}");
            return copy.Id;
        }

        public async Task DeleteAsync(Guid purchaseOrderId, string actorUsername)
        {
            var po = await LoadAsync(purchaseOrderId);
            if (PurchaseStatus.IsConfirmed(po.Status))
                throw new InvalidOperationException("A confirmed order can't be deleted. Cancel it instead.");
            if (await _context.PurchaseReceipts.AnyAsync(r => r.PurchaseOrderId == po.Id)
                || await _context.VendorBills.AnyAsync(b => b.PurchaseOrderId == po.Id))
                throw new InvalidOperationException("This order has receipts or bills, so it can't be deleted.");

            _context.PurchaseOrderItems.RemoveRange(po.Items);
            _context.PurchaseOrders.Remove(po);
            await _context.SaveChangesAsync();
            await LogAsync(po, "Deleted", actorUsername, StatusLabel(po.Status), null, $"{po.PONumber} deleted");
        }

        // ------------------------------------------------------------ state changes

        public async Task ConfirmAsync(Guid purchaseOrderId, string actorUsername)
        {
            var po = await LoadAsync(purchaseOrderId);
            if (!PurchaseStatus.IsRfq(po.Status))
                throw new InvalidOperationException("Only an RFQ can be confirmed.");
            if (po.VendorId == null)
                throw new InvalidOperationException("Choose a vendor before confirming the order.");
            if (!po.Items.Any(i => i.LineType == "product" && i.Quantity > 0))
                throw new InvalidOperationException("Add at least one product with a quantity before confirming.");

            po.ConfirmedAt = DateTime.UtcNow;
            await SetStatusAsync(po, PurchaseStatus.Purchase, actorUsername, $"Order confirmed — {Money(po.GrandTotal)}");
            await SyncLinkedAsync(po, actorUsername);
        }

        public async Task CancelAsync(Guid purchaseOrderId, string actorUsername)
        {
            var po = await LoadAsync(purchaseOrderId);
            if (po.Status == PurchaseStatus.Done)
                throw new InvalidOperationException("Unlock the order before cancelling it.");
            if (po.Status == PurchaseStatus.Cancelled)
                throw new InvalidOperationException("This order is already cancelled.");
            if (await _context.PurchaseReceipts.AnyAsync(r => r.PurchaseOrderId == po.Id))
                throw new InvalidOperationException("Products were already received on this order, so it can't be cancelled.");
            if (await _context.VendorBills.AnyAsync(b => b.PurchaseOrderId == po.Id && b.Status != BillStatus.Cancelled))
                throw new InvalidOperationException("Cancel this order's vendor bills first.");

            await SetStatusAsync(po, PurchaseStatus.Cancelled, actorUsername, "Order cancelled");
            // Its request lines are no longer ordered: back to Ready, free for a new RFQ.
            await SyncLinkedAsync(po, actorUsername);
        }

        public async Task ResetToRfqAsync(Guid purchaseOrderId, string actorUsername)
        {
            var po = await LoadAsync(purchaseOrderId);
            if (po.Status != PurchaseStatus.Cancelled)
                throw new InvalidOperationException("Only a cancelled order can be set back to RFQ.");
            po.ConfirmedAt = null;
            await SetStatusAsync(po, PurchaseStatus.Rfq, actorUsername, "Set back to RFQ");
        }

        public async Task LockAsync(Guid purchaseOrderId, string actorUsername)
        {
            var po = await LoadAsync(purchaseOrderId);
            if (po.Status != PurchaseStatus.Purchase)
                throw new InvalidOperationException("Only a confirmed purchase order can be locked.");
            await SetStatusAsync(po, PurchaseStatus.Done, actorUsername, "Order locked");
        }

        public async Task UnlockAsync(Guid purchaseOrderId, string actorUsername)
        {
            var po = await LoadAsync(purchaseOrderId);
            if (po.Status != PurchaseStatus.Done)
                throw new InvalidOperationException("This order isn't locked.");
            await SetStatusAsync(po, PurchaseStatus.Purchase, actorUsername, "Order unlocked");
        }

        /* Emails the RFQ / PO PDF (Odoo "Send by Email" / "Send PO by Email").
           An RFQ becomes "RFQ Sent". The message is kept in the chatter. Returns
           the addresses that could not be reached; fails only if none could. */
        public async Task<List<string>> SendAsync(Guid purchaseOrderId, SendPurchaseOrderDto dto, string actorUsername)
        {
            var po = await LoadAsync(purchaseOrderId);
            if (po.Status == PurchaseStatus.Cancelled)
                throw new InvalidOperationException("A cancelled order can't be sent.");

            var emails = dto.Emails
                .Select(e => e.Trim())
                .Where(e => e.Contains('@'))
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .ToList();
            if (emails.Count == 0)
                throw new InvalidOperationException("Add at least one email address.");

            var settings = await SettingsAsync();
            var company = Setting(settings, AppSettingKeys.CompanyName, DefaultCompanyName);
            var isRfq = PurchaseStatus.IsRfq(po.Status);
            var kind = isRfq ? "Request for Quotation" : "Order";
            var subject = string.IsNullOrWhiteSpace(dto.Subject) ? $"{company} {kind} (Ref {po.PONumber})" : dto.Subject.Trim();
            var message = string.IsNullOrWhiteSpace(dto.Message)
                ? $"Here is in attachment {(isRfq ? "a request for quotation" : "a purchase order")} {po.PONumber} from {company}."
                : dto.Message.Trim();
            var body = $"<div style=\"font-family:Arial,sans-serif;font-size:14px;line-height:1.5\">{WebUtility.HtmlEncode(message).Replace("\n", "<br>")}</div>";

            var (pdf, fileName) = await _pdf.GenerateAsync(po.Id);
            var attachment = new EmailAttachment(fileName, pdf, "application/pdf");

            var failed = new List<string>();
            foreach (var to in emails)
            {
                try
                {
                    await _email.SendAsync(to, subject, body, attachment);
                }
                catch (Exception ex)
                {
                    _logger.LogWarning(ex, "Sending {Po} to {Email} failed", po.PONumber, to);
                    failed.Add(to);
                }
            }
            if (failed.Count == emails.Count)
                throw new InvalidOperationException("The email could not be sent. Check the email settings and try again.");

            var sentTo = emails.Except(failed).ToList();
            _context.RecordMessages.Add(new RecordMessage
            {
                EntityType = Entity,
                EntityId = po.Id.ToString(),
                Kind = "message",
                Body = $"{subject}\n\n{message}\n\n📎 {fileName}",
                Author = actorUsername,
                EmailedTo = string.Join(", ", sentTo)
            });
            po.SentAt = DateTime.UtcNow;
            if (po.Status == PurchaseStatus.Rfq)
            {
                await SetStatusAsync(po, PurchaseStatus.RfqSent, actorUsername, $"RFQ sent to {string.Join(", ", sentTo)}");
            }
            else
            {
                po.UpdatedAt = DateTime.UtcNow;
                await _context.SaveChangesAsync();
            }
            return failed;
        }

        // ------------------------------------------------------------ receipts & bills

        public async Task<int> ReceiveAsync(Guid purchaseOrderId, ReceiveProductsDto dto, string actorUsername)
        {
            var po = await LoadAsync(purchaseOrderId);
            if (!PurchaseStatus.IsConfirmed(po.Status))
                throw new InvalidOperationException("Confirm the order before receiving products.");

            var wanted = dto.Lines.Where(l => l.Quantity > 0).ToList();
            if (wanted.Count == 0)
                throw new InvalidOperationException("Enter a quantity to receive.");

            var progress = await LineProgressAsync(po.Items.Select(i => i.Id));
            var receipt = new PurchaseReceipt
            {
                ReceiptNumber = await DocumentNumbers.NextAsync(_context.PurchaseReceipts.Select(r => r.ReceiptNumber), "RC"),
                PurchaseOrderId = po.Id,
                ReceivedAt = DateTime.UtcNow,
                ReceivedBy = actorUsername,
                Notes = Trim(dto.Notes)
            };

            var summary = new List<string>();
            foreach (var line in wanted)
            {
                var item = po.Items.FirstOrDefault(i => i.Id == line.ItemId && i.LineType == "product")
                    ?? throw new InvalidOperationException("One of the lines isn't on this order.");
                var remaining = item.Quantity - progress[item.Id].Received;
                if (line.Quantity > remaining)
                    throw new InvalidOperationException($"{item.ItemName}: only {remaining} left to receive.");

                receipt.Lines.Add(new PurchaseReceiptLine { Receipt = receipt, PurchaseOrderItemId = item.Id, Quantity = line.Quantity });
                summary.Add($"{line.Quantity} {item.Unit} {item.ItemName}");

                // A catalog product goes into stock, with its ledger row.
                if (item.ProductId != null)
                {
                    var product = await _context.Products.FirstOrDefaultAsync(p => p.Id == item.ProductId);
                    if (product != null)
                    {
                        product.StockQuantity += line.Quantity;
                        product.UpdatedAt = DateTime.UtcNow;
                        _context.InventoryTransactions.Add(new InventoryTransaction
                        {
                            ProductId = product.Id,
                            Direction = InventoryDirection.In,
                            Quantity = line.Quantity,
                            ResultingStock = product.StockQuantity,
                            Reason = $"Received {receipt.ReceiptNumber} ({po.PONumber}){(po.Vendor != null ? $" from {po.Vendor.Name}" : "")}",
                            PointPerson = po.Vendor?.Name,
                            PerformedBy = actorUsername,
                            OccurredAt = DateTime.UtcNow
                        });
                    }
                }

            }

            _context.PurchaseReceipts.Add(receipt);
            po.UpdatedAt = DateTime.UtcNow;
            await _context.SaveChangesAsync();
            // Stock changed: the catalog list (cached by ProductService) must re-read it.
            if (po.Items.Any(i => i.ProductId != null && wanted.Any(w => w.ItemId == i.Id)))
            {
                await _cache.RemoveAsync(CacheKeys.Products);
            }
            await LogAsync(po, "Received", actorUsername, null, receipt.ReceiptNumber,
                $"{receipt.ReceiptNumber} received — {string.Join(", ", summary)}");
            // The request's lines become Received once their order lines are.
            await SyncLinkedAsync(po, actorUsername);
            return receipt.Id;
        }

        private static DateTime? DueDateFor(string? paymentTerms, DateTime billDate)
        {
            if (string.IsNullOrWhiteSpace(paymentTerms)) return billDate.AddDays(30);
            if (paymentTerms.Contains("immediate", StringComparison.OrdinalIgnoreCase)) return billDate;
            var days = Regex.Match(paymentTerms, @"\d+");
            return days.Success && int.TryParse(days.Value, out var n) ? billDate.AddDays(n) : billDate.AddDays(30);
        }

        // Odoo "Create Bill": a draft bill for whatever is ordered but not yet billed.
        public async Task<int> CreateBillAsync(Guid purchaseOrderId, string actorUsername)
        {
            var po = await LoadAsync(purchaseOrderId);
            if (!PurchaseStatus.IsConfirmed(po.Status))
                throw new InvalidOperationException("Confirm the order before creating a bill.");

            var progress = await LineProgressAsync(po.Items.Select(i => i.Id));
            var billable = po.Items
                .Where(i => i.LineType == "product")
                .OrderBy(i => i.Sequence)
                .Select(i => new { Item = i, Qty = i.Quantity - progress[i.Id].Billed })
                .Where(x => x.Qty > 0)
                .ToList();
            if (billable.Count == 0)
                throw new InvalidOperationException("Everything on this order is already billed.");

            var billDate = DateTime.UtcNow;
            var bill = new VendorBill
            {
                BillNumber = await DocumentNumbers.NextAsync(_context.VendorBills.Select(b => b.BillNumber), "BILL"),
                PurchaseOrderId = po.Id,
                VendorId = po.VendorId,
                BillDate = billDate,
                DueDate = DueDateFor(po.PaymentTerms, billDate),
                Status = BillStatus.Draft,
                CreatedBy = actorUsername,
                CreatedAt = DateTime.UtcNow
            };
            foreach (var x in billable)
            {
                // A partial bill carries its share of the line discount.
                var discount = x.Item.Quantity == 0 ? 0 : Math.Round(x.Item.DiscountAmount * x.Qty / x.Item.Quantity, 2);
                bill.Lines.Add(new VendorBillLine
                {
                    Bill = bill,
                    PurchaseOrderItemId = x.Item.Id,
                    Description = x.Item.ItemName,
                    Quantity = x.Qty,
                    Unit = x.Item.Unit,
                    UnitPrice = x.Item.UnitPrice,
                    TaxPercent = x.Item.TaxPercent,
                    DiscountAmount = discount
                });
            }
            VendorBillService.Recalculate(bill, bill.Lines);

            _context.VendorBills.Add(bill);
            await _context.SaveChangesAsync();
            await LogAsync(po, "BillCreated", actorUsername, null, bill.BillNumber, $"{bill.BillNumber} created — {Money(bill.Total)}");
            await _audit.LogAsync("VendorBill", bill.Id.ToString(), "Created", actorUsername, null, "Draft", $"Created from {po.PONumber}");
            return bill.Id;
        }
    }
}
