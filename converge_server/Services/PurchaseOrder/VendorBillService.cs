using System.Globalization;
using converge_server.Data;
using converge_server.Models.DTOs.PurchaseOrder;
using converge_server.Models.Entities;
using converge_server.Services.Interfaces;
using Microsoft.EntityFrameworkCore;

namespace converge_server.Services.PurchaseOrders
{
    /* Vendor bills (Odoo "Bills"): Draft → Posted → Paid, or Cancelled.
       Only a draft can be edited. Each line keeps its purchase order line so
       the bill can show the three-way match — ordered, received, billed. */
    public class VendorBillService : IVendorBillService
    {
        private const string Entity = "VendorBill";

        private readonly AppDbContext _context;
        private readonly IAuditService _audit;

        public VendorBillService(AppDbContext context, IAuditService audit)
        {
            _context = context;
            _audit = audit;
        }

        private static readonly CultureInfo Ph = CultureInfo.GetCultureInfo("en-PH");
        private static string Money(decimal v) => "₱" + v.ToString("N2", Ph);

        // Same rule as the order: tax on the line's gross, before discount.
        public static void Recalculate(VendorBill bill, IEnumerable<VendorBillLine> lines)
        {
            decimal gross = 0, discount = 0, tax = 0;
            foreach (var line in lines)
            {
                var lineGross = Math.Round(line.Quantity * line.UnitPrice, 2);
                line.DiscountAmount = Math.Min(line.DiscountAmount, lineGross);
                line.Amount = lineGross - line.DiscountAmount;
                gross += lineGross;
                discount += line.DiscountAmount;
                tax += Math.Round(lineGross * line.TaxPercent / 100m, 2);
            }
            bill.Subtotal = gross - discount;
            bill.DiscountAmount = discount;
            bill.TaxAmount = tax;
            bill.Total = bill.Subtotal + tax;
        }

        private static bool IsOverdue(string status, DateTime? due) =>
            status == BillStatus.Posted && due != null && due.Value.Date < DateTime.UtcNow.Date;

        private async Task<VendorBill> LoadAsync(int id) =>
            await _context.VendorBills
                .Include(b => b.Lines)
                .Include(b => b.PurchaseOrder)
                .FirstOrDefaultAsync(b => b.Id == id)
            ?? throw new KeyNotFoundException("Vendor bill not found.");

        public async Task<List<VendorBillListRowDto>> ListAsync(string? filter, string? search, int? vendorId, Guid? purchaseOrderId)
        {
            var query = _context.VendorBills.AsNoTracking().AsQueryable();
            if (vendorId != null) query = query.Where(b => b.VendorId == vendorId);
            if (purchaseOrderId != null) query = query.Where(b => b.PurchaseOrderId == purchaseOrderId);
            if (!string.IsNullOrWhiteSpace(search))
            {
                var s = search.Trim().ToLower();
                query = query.Where(b => b.BillNumber.ToLower().Contains(s)
                    || (b.VendorReference != null && b.VendorReference.ToLower().Contains(s))
                    || (b.Vendor != null && b.Vendor.Name.ToLower().Contains(s))
                    || (b.PurchaseOrder != null && b.PurchaseOrder.PONumber.ToLower().Contains(s)));
            }
            query = (filter ?? "all").ToLowerInvariant() switch
            {
                "draft" => query.Where(b => b.Status == BillStatus.Draft),
                "unpaid" => query.Where(b => b.Status == BillStatus.Posted),
                "paid" => query.Where(b => b.Status == BillStatus.Paid),
                "cancelled" => query.Where(b => b.Status == BillStatus.Cancelled),
                _ => query
            };

            var rows = await query
                .OrderByDescending(b => b.BillDate).ThenByDescending(b => b.Id)
                .Select(b => new VendorBillListRowDto
                {
                    Id = b.Id,
                    BillNumber = b.BillNumber,
                    Status = b.Status,
                    VendorId = b.VendorId,
                    VendorName = b.Vendor != null ? b.Vendor.Name : null,
                    VendorReference = b.VendorReference,
                    BillDate = b.BillDate,
                    DueDate = b.DueDate,
                    Total = b.Total,
                    PurchaseOrderId = b.PurchaseOrderId,
                    PoNumber = b.PurchaseOrder != null ? b.PurchaseOrder.PONumber : null
                })
                .ToListAsync();
            foreach (var r in rows) r.IsOverdue = IsOverdue(r.Status, r.DueDate);

            return (filter ?? "").ToLowerInvariant() == "overdue" ? rows.Where(r => r.IsOverdue).ToList() : rows;
        }

        public async Task<VendorBillDetailDto?> GetDetailAsync(int billId)
        {
            var bill = await _context.VendorBills.AsNoTracking()
                .Include(b => b.Lines)
                .Include(b => b.Vendor)
                .Include(b => b.PurchaseOrder)
                .FirstOrDefaultAsync(b => b.Id == billId);
            if (bill == null) return null;

            // Three-way match figures for the order lines this bill touches.
            var itemIds = bill.Lines.Where(l => l.PurchaseOrderItemId != null).Select(l => l.PurchaseOrderItemId!.Value).ToList();
            var ordered = await _context.PurchaseOrderItems.AsNoTracking()
                .Where(i => itemIds.Contains(i.Id))
                .ToDictionaryAsync(i => i.Id, i => i.Quantity);
            var received = await _context.PurchaseReceiptLines.AsNoTracking()
                .Where(l => itemIds.Contains(l.PurchaseOrderItemId))
                .GroupBy(l => l.PurchaseOrderItemId)
                .Select(g => new { g.Key, Qty = g.Sum(x => x.Quantity) })
                .ToDictionaryAsync(x => x.Key, x => x.Qty);
            var billedElsewhere = await _context.VendorBillLines.AsNoTracking()
                .Where(l => l.PurchaseOrderItemId != null && itemIds.Contains(l.PurchaseOrderItemId.Value)
                            && l.VendorBillId != bill.Id && l.Bill!.Status != BillStatus.Cancelled)
                .GroupBy(l => l.PurchaseOrderItemId!.Value)
                .Select(g => new { g.Key, Qty = g.Sum(x => x.Quantity) })
                .ToDictionaryAsync(x => x.Key, x => x.Qty);

            return new VendorBillDetailDto
            {
                Id = bill.Id,
                BillNumber = bill.BillNumber,
                Status = bill.Status,
                VendorId = bill.VendorId,
                VendorName = bill.Vendor?.Name,
                VendorReference = bill.VendorReference,
                BillDate = bill.BillDate,
                DueDate = bill.DueDate,
                PostedAt = bill.PostedAt,
                PaidAt = bill.PaidAt,
                PaymentReference = bill.PaymentReference,
                Notes = bill.Notes,
                PurchaseOrderId = bill.PurchaseOrderId,
                PoNumber = bill.PurchaseOrder?.PONumber,
                CreatedBy = bill.CreatedBy,
                CreatedAt = bill.CreatedAt,
                Subtotal = bill.Subtotal,
                DiscountAmount = bill.DiscountAmount,
                TaxAmount = bill.TaxAmount,
                Total = bill.Total,
                IsOverdue = IsOverdue(bill.Status, bill.DueDate),
                Lines = bill.Lines.OrderBy(l => l.Id).Select(l => new VendorBillLineDto
                {
                    Id = l.Id,
                    PurchaseOrderItemId = l.PurchaseOrderItemId,
                    Description = l.Description,
                    Quantity = l.Quantity,
                    Unit = l.Unit,
                    UnitPrice = l.UnitPrice,
                    TaxPercent = l.TaxPercent,
                    DiscountAmount = l.DiscountAmount,
                    Amount = l.Amount,
                    TaxAmount = Math.Round(l.Quantity * l.UnitPrice * l.TaxPercent / 100m, 2),
                    Ordered = l.PurchaseOrderItemId != null && ordered.TryGetValue(l.PurchaseOrderItemId.Value, out var o) ? o : null,
                    Received = l.PurchaseOrderItemId != null ? (received.TryGetValue(l.PurchaseOrderItemId.Value, out var r) ? r : 0) : null,
                    BilledElsewhere = l.PurchaseOrderItemId != null ? (billedElsewhere.TryGetValue(l.PurchaseOrderItemId.Value, out var e) ? e : 0) : null
                }).ToList()
            };
        }

        public async Task UpdateAsync(int billId, VendorBillUpdateDto dto, string actorUsername)
        {
            var bill = await LoadAsync(billId);
            if (bill.Status != BillStatus.Draft)
                throw new InvalidOperationException("Only a draft bill can be edited. Reset it to draft first.");

            var oldTotal = bill.Total;
            bill.VendorReference = string.IsNullOrWhiteSpace(dto.VendorReference) ? null : dto.VendorReference.Trim();
            bill.BillDate = dto.BillDate == default ? bill.BillDate : dto.BillDate.ToUniversalTime();
            bill.DueDate = dto.DueDate?.ToUniversalTime();
            bill.Notes = string.IsNullOrWhiteSpace(dto.Notes) ? null : dto.Notes.Trim();

            var keep = dto.Lines.Select(l => l.Id).ToHashSet();
            foreach (var removed in bill.Lines.Where(l => !keep.Contains(l.Id)).ToList())
            {
                _context.VendorBillLines.Remove(removed);
                bill.Lines.Remove(removed);
            }
            foreach (var input in dto.Lines)
            {
                var line = bill.Lines.FirstOrDefault(l => l.Id == input.Id)
                    ?? throw new InvalidOperationException("One of the bill lines no longer exists. Reload the bill.");
                if (!string.IsNullOrWhiteSpace(input.Description)) line.Description = input.Description.Trim();
                line.Quantity = input.Quantity;
                line.UnitPrice = input.UnitPrice;
                line.TaxPercent = input.TaxPercent;
                line.DiscountAmount = input.DiscountAmount;
            }
            if (bill.Lines.Count == 0)
                throw new InvalidOperationException("A bill needs at least one line.");

            Recalculate(bill, bill.Lines);
            bill.UpdatedAt = DateTime.UtcNow;
            await _context.SaveChangesAsync();
            await _audit.LogAsync(Entity, bill.Id.ToString(), "Updated", actorUsername, null, null,
                oldTotal != bill.Total ? $"Total: {Money(oldTotal)} → {Money(bill.Total)}" : "Details updated");
        }

        private async Task SetStatusAsync(VendorBill bill, string status, string actor, string details)
        {
            var old = bill.Status;
            bill.Status = status;
            bill.UpdatedAt = DateTime.UtcNow;
            await _context.SaveChangesAsync();
            await _audit.LogAsync(Entity, bill.Id.ToString(), "StatusChanged", actor, old, status, details);
            if (bill.PurchaseOrderId != null)
            {
                await _audit.LogAsync("PurchaseOrder", bill.PurchaseOrderId.Value.ToString(), "BillStatusChanged", actor, old, status,
                    $"{bill.BillNumber}: {old} → {status}");
            }
        }

        public async Task PostAsync(int billId, string actorUsername)
        {
            var bill = await LoadAsync(billId);
            if (bill.Status != BillStatus.Draft)
                throw new InvalidOperationException("Only a draft bill can be confirmed.");
            if (!bill.Lines.Any(l => l.Quantity > 0))
                throw new InvalidOperationException("The bill has no quantity to confirm.");
            bill.PostedAt = DateTime.UtcNow;
            await SetStatusAsync(bill, BillStatus.Posted, actorUsername, $"Bill confirmed — {Money(bill.Total)}");
        }

        public async Task RegisterPaymentAsync(int billId, RegisterPaymentDto dto, string actorUsername)
        {
            var bill = await LoadAsync(billId);
            if (bill.Status != BillStatus.Posted)
                throw new InvalidOperationException("Confirm the bill before registering a payment.");
            bill.PaidAt = dto.PaidAt?.ToUniversalTime() ?? DateTime.UtcNow;
            bill.PaymentReference = string.IsNullOrWhiteSpace(dto.PaymentReference) ? null : dto.PaymentReference.Trim();
            await SetStatusAsync(bill, BillStatus.Paid, actorUsername,
                $"Paid {Money(bill.Total)}{(bill.PaymentReference != null ? $" — ref {bill.PaymentReference}" : "")}");
        }

        public async Task CancelAsync(int billId, string actorUsername)
        {
            var bill = await LoadAsync(billId);
            if (bill.Status == BillStatus.Paid)
                throw new InvalidOperationException("A paid bill can't be cancelled.");
            if (bill.Status == BillStatus.Cancelled)
                throw new InvalidOperationException("This bill is already cancelled.");
            await SetStatusAsync(bill, BillStatus.Cancelled, actorUsername, "Bill cancelled");
        }

        public async Task ResetToDraftAsync(int billId, string actorUsername)
        {
            var bill = await LoadAsync(billId);
            if (bill.Status != BillStatus.Posted && bill.Status != BillStatus.Cancelled)
                throw new InvalidOperationException("Only a confirmed or cancelled bill can be reset to draft.");

            /* Reviving a cancelled bill must not bill more than was ordered:
               another bill may have taken those quantities meanwhile. */
            if (bill.Status == BillStatus.Cancelled)
            {
                foreach (var line in bill.Lines.Where(l => l.PurchaseOrderItemId != null))
                {
                    var ordered = await _context.PurchaseOrderItems.Where(i => i.Id == line.PurchaseOrderItemId)
                        .Select(i => (int?)i.Quantity).FirstOrDefaultAsync() ?? 0;
                    var others = await _context.VendorBillLines
                        .Where(l => l.PurchaseOrderItemId == line.PurchaseOrderItemId && l.VendorBillId != bill.Id
                                    && l.Bill!.Status != BillStatus.Cancelled)
                        .SumAsync(l => (int?)l.Quantity) ?? 0;
                    if (others + line.Quantity > ordered)
                        throw new InvalidOperationException($"{line.Description} is already billed on another bill, so this one can't be revived.");
                }
            }
            bill.PostedAt = null;
            await SetStatusAsync(bill, BillStatus.Draft, actorUsername, "Reset to draft");
        }

        public async Task DeleteAsync(int billId, string actorUsername)
        {
            var bill = await LoadAsync(billId);
            if (bill.Status != BillStatus.Draft && bill.Status != BillStatus.Cancelled)
                throw new InvalidOperationException("Only a draft or cancelled bill can be deleted.");
            _context.VendorBillLines.RemoveRange(bill.Lines);
            _context.VendorBills.Remove(bill);
            await _context.SaveChangesAsync();
            await _audit.LogAsync(Entity, bill.Id.ToString(), "Deleted", actorUsername, bill.Status, null, $"{bill.BillNumber} deleted");
            if (bill.PurchaseOrderId != null)
            {
                await _audit.LogAsync("PurchaseOrder", bill.PurchaseOrderId.Value.ToString(), "BillDeleted", actorUsername, null, null,
                    $"{bill.BillNumber} deleted");
            }
        }
    }
}
