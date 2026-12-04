using converge_server.Data;
using converge_server.Models.DTOs.BillOfMaterial;
using converge_server.Models.Entities;
using converge_server.Services.Interfaces;
using Microsoft.EntityFrameworkCore;
using EntityBillOfMaterial = converge_server.Models.Entities.BillOfMaterial;

namespace converge_server.Services.BillOfMaterial
{
    public class BillOfMaterialService : IBillOfMaterialService
    {
        private readonly AppDbContext _context;
        private readonly IAuditService _auditService;

        public BillOfMaterialService(AppDbContext context, IAuditService auditService)
        {
            _context = context;
            _auditService = auditService;
        }

        public async Task<BillOfMaterialItem> UpdateBillOfMaterialItemStatusAsync(Guid billOfMaterialItemId, UpdateBillOfMaterialItemStatusDto dto, string? contentRootPath = null)
        {
            var item = await _context.BillOfMaterialItems
                .Include(i => i.BillOfMaterial)
                .FirstOrDefaultAsync(i => i.Id == billOfMaterialItemId);

            if (item == null)
            {
                throw new KeyNotFoundException("Bill of material item not found.");
            }

            await EnsureNotAwaitingApprovalAsync(item.BillOfMaterial);

            /* Ordering and receiving happen on the purchase orders, which set
               Ordered / Received on the line themselves. By hand a line is only
               sourced: Pending, Ready (vendor and price set) or Cancelled. */
            if (dto.Status != item.Status && dto.Status is "Ordered" or "Received")
            {
                throw new InvalidOperationException("Ordered and Received are set by the purchase order — confirm or receive it there.");
            }

            /* Once the request is ordered, its lines belong to the purchase
               orders: only the note and the proof-of-purchase attachment can
               still change here. Anything else would silently disagree with what
               was ordered from the vendor. */
            if (await IsOrderedAsync(item.BillOfMaterial))
            {
                if (ChangesOrderedFields(item, dto))
                {
                    var po = await _context.PurchaseOrderItems
                        .Where(p => p.BillOfMaterialItemId == item.Id && p.PurchaseOrder!.Status != "Cancelled")
                        .Select(p => p.PurchaseOrder!.PONumber)
                        .FirstOrDefaultAsync();
                    throw new InvalidOperationException(po != null
                        ? $"This line is on {po}. Change quantities, prices, vendor and dates on the purchase order."
                        : "This request is ordered. Change the line on its purchase order, or create an RFQ for it.");
                }
                item.Remarks = dto.Remarks;
                if (dto.ClearEvidence && !string.IsNullOrEmpty(item.EvidenceImageUrl))
                {
                    DeleteEvidenceFile(item.EvidenceImageUrl, contentRootPath);
                    item.EvidenceImageUrl = null;
                }
                item.BillOfMaterial!.UpdatedAt = DateTime.UtcNow;
                await _context.SaveChangesAsync();
                return item;
            }

            // Stamp the received date automatically the first time the item
            // transitions into Received.
            var isNewlyReceived = dto.Status == "Received" && item.Status != "Received" && item.ReceivedAt == null;
            if (isNewlyReceived)
            {
                item.ReceivedAt = DateTime.UtcNow;
            }

            item.Status = dto.Status;
            item.Remarks = dto.Remarks;
            item.DeliveryDate = dto.DeliveryDate.HasValue
                ? DateTime.SpecifyKind(dto.DeliveryDate.Value, DateTimeKind.Utc)
                : null;
            item.OrderDate = dto.OrderDate.HasValue
                ? DateTime.SpecifyKind(dto.OrderDate.Value, DateTimeKind.Utc)
                : null;
            if (dto.Supplier != null)
            {
                item.Supplier = string.IsNullOrWhiteSpace(dto.Supplier) ? null : dto.Supplier.Trim();
            }
            if (dto.SupplierAddress != null)
            {
                item.SupplierAddress = string.IsNullOrWhiteSpace(dto.SupplierAddress) ? null : dto.SupplierAddress.Trim();
            }

            /* Choosing from the supplier master. The name and address are copied
               onto the line as well as linked: the link is what reporting groups
               by, the copy is what the line says it agreed to. Sending 0 unlinks
               without wiping the text, which is how a line reverts to ad-hoc. */
            if (dto.SupplierId.HasValue)
            {
                if (dto.SupplierId.Value <= 0)
                {
                    item.SupplierId = null;
                }
                else
                {
                    var supplier = await _context.Suppliers
                        .AsNoTracking()
                        .FirstOrDefaultAsync(s => s.Id == dto.SupplierId.Value);

                    if (supplier != null)
                    {
                        item.SupplierId = supplier.Id;
                        item.Supplier = supplier.Name;
                        item.SupplierAddress = supplier.Address;
                    }
                }
            }

            /* Pricing and quantity. Each is applied only when the caller sent
               it — the table edits one cell at a time, so treating an absent
               field as "set to zero" would wipe the rest of the line. */
            if (dto.RequiredQuantity.HasValue && dto.RequiredQuantity.Value > 0)
            {
                item.RequiredQuantity = dto.RequiredQuantity.Value;
            }
            if (dto.DiscountAmount.HasValue)
            {
                item.DiscountAmount = Math.Max(0m, dto.DiscountAmount.Value);
            }
            if (dto.TaxPercent.HasValue)
            {
                item.TaxPercent = Math.Clamp(dto.TaxPercent.Value, 0m, 100m);
            }
            // ClearUnitPrice wins over UnitPrice: "reset this to the catalog
            // price" and "override it with this figure" can't both be meant.
            if (dto.ClearUnitPrice)
            {
                item.UnitPrice = null;
            }
            else if (dto.UnitPrice.HasValue)
            {
                item.UnitPrice = Math.Max(0m, dto.UnitPrice.Value);
            }

            /* Removing the proof-of-transaction attachment. The file is deleted
               from disk as well as unlinked — the same cleanup the upload path
               already does when replacing one — otherwise every removed
               attachment stays in wwwroot forever with nothing pointing at it. */
            if (dto.ClearEvidence && !string.IsNullOrEmpty(item.EvidenceImageUrl))
            {
                if (!string.IsNullOrEmpty(contentRootPath))
                {
                    try
                    {
                        var existing = Path.Combine(contentRootPath, "wwwroot",
                            item.EvidenceImageUrl.TrimStart('/').Replace('/', Path.DirectorySeparatorChar));
                        if (File.Exists(existing))
                        {
                            File.Delete(existing);
                        }
                    }
                    catch
                    {
                        // Best-effort, exactly as on the replace path: a file that
                        // can't be deleted must not block the unlink — the user
                        // asked for the attachment to be gone from the item.
                    }
                }

                item.EvidenceImageUrl = null;
            }

            item.BillOfMaterial!.UpdatedAt = DateTime.UtcNow;
            _context.BillOfMaterialItems.Update(item);
            await _context.SaveChangesAsync();

            if (isNewlyReceived && item.BillOfMaterial!.PurchaseRequestId.HasValue)
            {
                await _auditService.LogAsync("PurchaseRequest", item.BillOfMaterial.PurchaseRequestId.Value.ToString(), "Received", "purchasing", null, item.ItemName);
            }

            return item;
        }

        // Stores an uploaded proof-of-transaction image for the item and
        // points EvidenceImageUrl at it, replacing any previous file.
        public async Task<BillOfMaterialItem> SaveItemEvidenceAsync(Guid billOfMaterialItemId, IFormFile file, string contentRootPath)
        {
            var item = await _context.BillOfMaterialItems
                .Include(i => i.BillOfMaterial)
                .FirstOrDefaultAsync(i => i.Id == billOfMaterialItemId);

            if (item == null)
            {
                throw new KeyNotFoundException("Bill of material item not found.");
            }

            await EnsureNotAwaitingApprovalAsync(item.BillOfMaterial);

            var extension = Path.GetExtension(file.FileName).ToLowerInvariant();
            var allowed = new[] { ".jpg", ".jpeg", ".png", ".webp", ".gif" };
            if (!allowed.Contains(extension))
            {
                throw new InvalidOperationException("Only image files (.jpg, .png, .webp, .gif) are allowed.");
            }
            if (file.Length > 10 * 1024 * 1024)
            {
                throw new InvalidOperationException("Image must be under 10 MB.");
            }

            var directory = Path.Combine(contentRootPath, "wwwroot", "images", "evidence");
            Directory.CreateDirectory(directory);

            // Best-effort cleanup of the file being replaced.
            if (!string.IsNullOrEmpty(item.EvidenceImageUrl))
            {
                try
                {
                    var oldPath = Path.Combine(contentRootPath, "wwwroot",
                        item.EvidenceImageUrl.TrimStart('/').Replace('/', Path.DirectorySeparatorChar));
                    if (File.Exists(oldPath))
                    {
                        File.Delete(oldPath);
                    }
                }
                catch
                {
                    // A stale orphaned file must never block the new upload.
                }
            }

            // Ticks in the name so a replacement never collides with a
            // browser-cached copy of the previous image.
            var fileName = $"{item.Id}-{DateTime.UtcNow.Ticks}{extension}";
            var filePath = Path.Combine(directory, fileName);
            await using (var stream = new FileStream(filePath, FileMode.Create))
            {
                await file.CopyToAsync(stream);
            }

            item.EvidenceImageUrl = $"/images/evidence/{fileName}";
            item.BillOfMaterial!.UpdatedAt = DateTime.UtcNow;
            await _context.SaveChangesAsync();

            if (item.BillOfMaterial.PurchaseRequestId.HasValue)
            {
                await _auditService.LogAsync("PurchaseRequest", item.BillOfMaterial.PurchaseRequestId.Value.ToString(), "EvidenceUploaded", "purchasing", null, item.ItemName);
            }

            return item;
        }

        /* While a request waits for purchase-order approval its BOM is frozen:
           the approver signs off on these lines and this total, so they can't
           change underneath the decision. */
        // The request was approved and turned into purchase orders.
        private async Task<bool> IsOrderedAsync(EntityBillOfMaterial? bom)
        {
            if (bom?.PurchaseRequestId == null) return bom?.Status is "Ordered" or "Received";
            var status = await _context.PurchaseRequests
                .Where(pr => pr.Id == bom.PurchaseRequestId)
                .Select(pr => pr.Status)
                .FirstOrDefaultAsync();
            return status == "Ordered";
        }

        /* Whether an edit to an ordered line touches anything but its note or
           attachment. The table sends the whole line on every edit, so values
           are compared rather than checked for presence. */
        private static bool ChangesOrderedFields(BillOfMaterialItem item, UpdateBillOfMaterialItemStatusDto dto)
        {
            static bool DateDiffers(DateTime? a, DateTime? b) => a?.Date != b?.Date;
            static bool TextDiffers(string? a, string? b) => (a ?? "").Trim() != (b ?? "").Trim();
            return dto.Status != item.Status
                || (dto.RequiredQuantity.HasValue && dto.RequiredQuantity.Value != item.RequiredQuantity)
                || (dto.UnitPrice.HasValue && dto.UnitPrice.Value != item.UnitPrice)
                || dto.ClearUnitPrice
                || (dto.DiscountAmount.HasValue && dto.DiscountAmount.Value != item.DiscountAmount)
                || (dto.TaxPercent.HasValue && dto.TaxPercent.Value != item.TaxPercent)
                || (dto.SupplierId.HasValue && dto.SupplierId.Value != (item.SupplierId ?? 0))
                || (dto.Supplier != null && TextDiffers(dto.Supplier, item.Supplier))
                || (dto.SupplierAddress != null && TextDiffers(dto.SupplierAddress, item.SupplierAddress))
                || DateDiffers(dto.OrderDate, item.OrderDate)
                || DateDiffers(dto.DeliveryDate, item.DeliveryDate);
        }

        private static void DeleteEvidenceFile(string url, string? contentRootPath)
        {
            if (string.IsNullOrEmpty(contentRootPath)) return;
            try
            {
                var path = Path.Combine(contentRootPath, "wwwroot", url.TrimStart('/').Replace('/', Path.DirectorySeparatorChar));
                if (File.Exists(path)) File.Delete(path);
            }
            catch
            {
                // Best-effort, as on the replace path.
            }
        }

        private async Task EnsureNotAwaitingApprovalAsync(EntityBillOfMaterial? bom)
        {
            if (bom?.PurchaseRequestId == null) return;
            var state = await _context.PurchaseRequests
                .Where(pr => pr.Id == bom.PurchaseRequestId)
                .Select(pr => pr.ApprovalState)
                .FirstOrDefaultAsync();
            if (state == "Pending")
            {
                throw new InvalidOperationException("Waiting for approval — items are locked until it's approved or rejected.");
            }
        }

        public async Task<EntityBillOfMaterial> CompleteBillOfMaterialAsync(Guid billOfMaterialId)
        {
            var bom = await _context.BillOfMaterials
                .Include(b => b.Items)
                .FirstOrDefaultAsync(b => b.Id == billOfMaterialId);

            if (bom == null)
            {
                throw new KeyNotFoundException("Bill of material not found.");
            }

            if (!bom.Items.Any())
            {
                throw new InvalidOperationException("Bill of material has no items.");
            }

            if (bom.Items.Any(i => i.Status != "Ready" && i.Status != "Cancelled"))
            {
                throw new InvalidOperationException("Cannot complete BOM until all items are marked Ready or Cancelled.");
            }

            bom.Status = "Completed";
            bom.UpdatedAt = DateTime.UtcNow;
            _context.BillOfMaterials.Update(bom);
            await _context.SaveChangesAsync();
            return bom;
        }
    }
}
