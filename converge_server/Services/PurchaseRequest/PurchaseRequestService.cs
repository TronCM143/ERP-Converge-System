using converge_server.Data;
using converge_server.Models.DTOs.PurchaseRequest;
using converge_server.Models.Entities;
using converge_server.Services.Interfaces;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using EntityBillOfMaterial = converge_server.Models.Entities.BillOfMaterial;

namespace converge_server.Services
{
    public class PurchaseRequestService : IPurchaseRequestService
    {
        private readonly AppDbContext _context;
        private readonly IBillOfMaterialService _billOfMaterialService;
        private readonly IPurchaseOrderService _purchaseOrderService;
        private readonly IPurchaseRequestPdfService _pdfService;
        private readonly INotificationDispatchService _notificationDispatchService;
        private readonly IAuditService _auditService;
        private readonly IUserNotificationService _userNotificationService;

        public PurchaseRequestService(
            AppDbContext context,
            IBillOfMaterialService billOfMaterialService,
            IPurchaseOrderService purchaseOrderService,
            IPurchaseRequestPdfService pdfService,
            INotificationDispatchService notificationDispatchService,
            IAuditService auditService,
            IUserNotificationService userNotificationService)
        {
            _context = context;
            _billOfMaterialService = billOfMaterialService;
            _purchaseOrderService = purchaseOrderService;
            _pdfService = pdfService;
            _notificationDispatchService = notificationDispatchService;
            _auditService = auditService;
            _userNotificationService = userNotificationService;
        }

        public async Task<PurchaseRequest> CreatePurchaseRequestAsync(CreatePurchaseRequestDto dto, string source = "Manual", int? quotationId = null)
        {
            if (dto == null)
            {
                throw new ArgumentNullException(nameof(dto));
            }

            using var transaction = await _context.Database.BeginTransactionAsync();

            // PR{yy}{nnn}, e.g. PR26001 — see DocumentNumbers. Read inside the
            // transaction above, as before.
            var prNumber = await DocumentNumbers.NextAsync(
                _context.PurchaseRequests.Select(pr => pr.PRNumber), DocumentNumbers.PurchaseRequest);

            var purchaseRequest = new PurchaseRequest
            {
                PRNumber = prNumber,
                ClientName = dto.ClientName,
                ProjectName = string.IsNullOrWhiteSpace(dto.ProjectName) ? null : dto.ProjectName.Trim(),
                ShippingAddress = dto.ShippingAddress,
                Remarks = dto.Remarks,
                Status = "Pending",
                RequestDate = DateTime.UtcNow,
                CreatedAt = DateTime.UtcNow,
                UpdatedAt = DateTime.UtcNow,
                Source = source,
                QuotationId = quotationId
            };

            // Preload catalog products for matched items only
            var catalogProductIds = dto.Products
                .Where(p => p.ProductId.HasValue && p.ProductId.Value > 0)
                .Select(p => p.ProductId!.Value)
                .Distinct()
                .ToList();

            var products = catalogProductIds.Any()
                ? await _context.Products
                    .Where(product => catalogProductIds.Contains(product.Id))
                    .ToDictionaryAsync(product => product.Id)
                : new Dictionary<int, Product>();

            foreach (var itemDto in dto.Products)
            {
                string resolvedName;
                int? resolvedProductId = null;

                if (itemDto.ProductId.HasValue && itemDto.ProductId.Value > 0
                    && products.TryGetValue(itemDto.ProductId.Value, out var matchedProduct))
                {
                    // Matched from catalog
                    resolvedName = matchedProduct.ProductName;
                    resolvedProductId = matchedProduct.Id;
                }
                else
                {
                    // Free-text item not in catalog
                    resolvedName = string.IsNullOrWhiteSpace(itemDto.ItemName)
                        ? "Unnamed Item"
                        : itemDto.ItemName.Trim();
                }

                purchaseRequest.Items.Add(new PurchaseRequestItem
                {
                    PurchaseRequest = purchaseRequest,
                    ProductId = resolvedProductId,
                    ItemName = resolvedName,
                    Quantity = itemDto.Quantity,
                    Unit = string.IsNullOrWhiteSpace(itemDto.Unit) ? "pcs" : itemDto.Unit.Trim(),
                    UnitPrice = itemDto.UnitPrice,
                    Status = "Pending"
                });
            }

            _context.PurchaseRequests.Add(purchaseRequest);
            await _context.SaveChangesAsync();
            await transaction.CommitAsync();
            return purchaseRequest;
        }

        public async Task<EntityBillOfMaterial> CreateBillOfMaterialForPurchaseRequestAsync(Guid purchaseRequestId)
        {
            var purchaseRequest = await _context.PurchaseRequests
                .Include(pr => pr.Items)
                .Include(pr => pr.BillOfMaterial)
                .FirstOrDefaultAsync(pr => pr.Id == purchaseRequestId);

            if (purchaseRequest == null)
            {
                throw new KeyNotFoundException("Purchase request not found.");
            }

            if (purchaseRequest.BillOfMaterial != null)
            {
                throw new InvalidOperationException("A bill of materials already exists for this purchase request.");
            }

            var billOfMaterial = new EntityBillOfMaterial
            {
                PurchaseRequestId = purchaseRequest.Id,
                BOMNumber = GenerateBomNumber(),
                Source = "PurchaseRequest",
                Status = "Processing",
                Remarks = "Generated from purchase request",
                CreatedAt = DateTime.UtcNow
            };

            // If this request came from a quotation, carry the sales team's
            // per-item note (stored on Specification) into the BOM item's note.
            var quotationMaterialItems = purchaseRequest.QuotationId.HasValue
                ? await _context.Quotations
                    .Where(q => q.Id == purchaseRequest.QuotationId.Value)
                    .SelectMany(q => q.MaterialItems)
                    .AsNoTracking()
                    .ToListAsync()
                : new List<QuotationMaterialItem>();

            foreach (var item in purchaseRequest.Items)
            {
                var product = item.ProductId.HasValue
                    ? await _context.Products.FindAsync(item.ProductId.Value)
                    : await _context.Products.FirstOrDefaultAsync(p => p.ProductName == item.ItemName);

                var quotationItem = quotationMaterialItems.FirstOrDefault(mi =>
                    (item.ProductId != null && mi.ProductId == item.ProductId) ||
                    mi.ItemName.Equals(item.ItemName, StringComparison.OrdinalIgnoreCase));

                var status = product != null ? "Waiting" : "Unavailable";
                billOfMaterial.Items.Add(new BillOfMaterialItem
                {
                    BillOfMaterial = billOfMaterial,
                    PurchaseRequestItemId = item.Id,
                    ItemName = item.ItemName,
                    RequiredQuantity = item.Quantity,
                    Unit = item.Unit,
                    Status = status,
                    QuantityToPurchase = status == "Unavailable" ? item.Quantity : 0,
                    Remarks = string.IsNullOrWhiteSpace(quotationItem?.Specification) ? null : quotationItem.Specification,

                    /* Carry the quotation's pricing onto the BOM line. The
                       matching quotation item was already being resolved above
                       (for the specification note) but its price was thrown
                       away, so every BOM line was created with a null price and
                       the PO/PR totals could only ever sum to zero.

                       Falls back to the catalog price when the line has no
                       quotation behind it (a BOM raised directly, not from a
                       quotation), and stays null when there's neither — a
                       priceless line is excluded from totals rather than
                       counted as free. */
                    UnitPrice = quotationItem?.UnitPrice ?? product?.Price,
                    DiscountAmount = quotationItem?.DiscountAmount ?? 0m,
                    TaxPercent = quotationItem?.TaxPercent ?? 0m
                });
            }

            purchaseRequest.Status = "Processing";
            _context.BillOfMaterials.Add(billOfMaterial);
            await _context.SaveChangesAsync();

            return billOfMaterial;
        }

        public Task<PurchaseRequest?> GetPurchaseRequestProcessAsync(Guid purchaseRequestId)
        {
            return _context.PurchaseRequests
                .Include(pr => pr.Items)
                .Include(pr => pr.BillOfMaterial)
                    .ThenInclude(bom => bom!.Items)
                .AsNoTracking()
                .FirstOrDefaultAsync(pr => pr.Id == purchaseRequestId);
        }

        public Task<EntityBillOfMaterial?> GetBillOfMaterialAsync(Guid billOfMaterialId)
        {
            return _context.BillOfMaterials
                .Include(bom => bom.Items)
                .AsNoTracking()
                .FirstOrDefaultAsync(bom => bom.Id == billOfMaterialId);
        }

        public async Task<IEnumerable<PurchaseRequest>> GetPurchaseRequestsAsync()
        {
            return await _context.PurchaseRequests
                .Include(pr => pr.Items)
                .Include(pr => pr.BillOfMaterial)
                    .ThenInclude(bom => bom!.Items)
                .OrderByDescending(pr => pr.CreatedAt)
                .ToListAsync();
        }

        public async Task<PurchaseRequest> UpdateRequestDetailsAsync(Guid purchaseRequestId, UpdatePurchaseRequestDto dto)
        {
            var purchaseRequest = await _context.PurchaseRequests.FirstOrDefaultAsync(pr => pr.Id == purchaseRequestId);
            if (purchaseRequest == null)
            {
                throw new KeyNotFoundException("Purchase request not found.");
            }

            purchaseRequest.ClientName = dto.ClientName;
            purchaseRequest.ShippingAddress = dto.ShippingAddress;
            purchaseRequest.Remarks = dto.Remarks;
            purchaseRequest.UpdatedAt = DateTime.UtcNow;
            await _context.SaveChangesAsync();
            return purchaseRequest;
        }

        public async Task<PurchaseRequest> MarkSeenAsync(Guid purchaseRequestId)
        {
            var purchaseRequest = await _context.PurchaseRequests.FirstOrDefaultAsync(pr => pr.Id == purchaseRequestId);
            if (purchaseRequest == null)
            {
                throw new KeyNotFoundException("Purchase request not found.");
            }

            if (!purchaseRequest.IsSeenByPurchasing)
            {
                purchaseRequest.IsSeenByPurchasing = true;
                await _context.SaveChangesAsync();
            }

            return purchaseRequest;
        }

        // Whole-request supporting document (e.g. a supplier quote), separate
        // from the auto-generated submission PDF. PDF only.
        public async Task<PurchaseRequest> SaveRequestAttachmentAsync(Guid purchaseRequestId, IFormFile file, string contentRootPath)
        {
            var purchaseRequest = await _context.PurchaseRequests.FirstOrDefaultAsync(pr => pr.Id == purchaseRequestId);
            if (purchaseRequest == null)
            {
                throw new KeyNotFoundException("Purchase request not found.");
            }

            var extension = Path.GetExtension(file.FileName).ToLowerInvariant();
            if (extension != ".pdf")
            {
                throw new InvalidOperationException("Only PDF files are allowed.");
            }
            if (file.Length > 20 * 1024 * 1024)
            {
                throw new InvalidOperationException("Attachment must be under 20 MB.");
            }

            var directory = Path.Combine(contentRootPath, "wwwroot", "documents", "requests");
            Directory.CreateDirectory(directory);

            if (!string.IsNullOrEmpty(purchaseRequest.AttachmentPdfUrl))
            {
                try
                {
                    var oldPath = Path.Combine(contentRootPath, "wwwroot",
                        purchaseRequest.AttachmentPdfUrl.TrimStart('/').Replace('/', Path.DirectorySeparatorChar));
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

            var fileName = $"{purchaseRequest.Id}-{DateTime.UtcNow.Ticks}{extension}";
            var filePath = Path.Combine(directory, fileName);
            await using (var stream = new FileStream(filePath, FileMode.Create))
            {
                await file.CopyToAsync(stream);
            }

            purchaseRequest.AttachmentPdfUrl = $"/documents/requests/{fileName}";
            purchaseRequest.UpdatedAt = DateTime.UtcNow;
            await _context.SaveChangesAsync();

            await _auditService.LogAsync("PurchaseRequest", purchaseRequest.Id.ToString(), "AttachmentAdded", "purchasing", null, fileName);

            return purchaseRequest;
        }

        // Finalizes the request: completes the BOM, auto-creates the priced
        // Purchase Order from it, generates a PDF snapshot, and emails it to
        // whichever recipients are configured for PurchaseRequestCompleted.
        /* "Submit Request": every request now goes to engineer/admin for
           approval first (user rule, 2026-10-19). Nothing is ordered here — the
           PO is created by DecideOrderApprovalAsync when it is approved. The
           email recipients picked in the submit dialog are kept for that moment. */
        public async Task<PurchaseRequest> SubmitRequestAsync(Guid purchaseRequestId, string actorUsername, List<string>? notifyEmails = null)
        {
            var purchaseRequest = await LoadForOrderAsync(purchaseRequestId);
            if (purchaseRequest.ApprovalState == "Pending")
            {
                throw new InvalidOperationException("This request is already waiting for approval.");
            }

            var items = purchaseRequest.BillOfMaterial!.Items;

            /* Approval turns the request into one purchase order per vendor, so
               every line being bought needs one. */
            var noVendor = items
                .Where(i => i.Status != "Cancelled" && i.SupplierId == null && string.IsNullOrWhiteSpace(i.Supplier))
                .Select(i => i.ItemName.Replace('_', ' '))
                .ToList();
            if (noVendor.Count > 0)
            {
                throw new InvalidOperationException($"Choose a supplier for: {string.Join(", ", noVendor.Take(5))}{(noVendor.Count > 5 ? $" and {noVendor.Count - 5} more" : "")}.");
            }

            // Same total the purchasing screen shows (bomTotals): price × required
            // quantity, less the line discount, plus tax. Unpriced lines add nothing.
            var amount = items.Where(i => i.UnitPrice != null).Sum(i =>
            {
                var gross = i.UnitPrice!.Value * i.RequiredQuantity;
                return gross - i.DiscountAmount + gross * i.TaxPercent / 100m;
            });

            purchaseRequest.ApprovalState = "Pending";
            purchaseRequest.ApprovalRequestedBy = actorUsername;
            purchaseRequest.ApprovalRequestedAt = DateTime.UtcNow;
            purchaseRequest.ApprovalDecidedBy = null;
            purchaseRequest.ApprovalDecidedAt = null;
            purchaseRequest.ApprovalNote = null;
            purchaseRequest.ApprovalAmount = Math.Round(amount, 2);
            purchaseRequest.ApprovalNotifyEmailsJson = notifyEmails == null ? null : System.Text.Json.JsonSerializer.Serialize(notifyEmails);
            purchaseRequest.UpdatedAt = DateTime.UtcNow;
            await _context.SaveChangesAsync();

            await _auditService.LogAsync("PurchaseRequest", purchaseRequest.Id.ToString(), "ApprovalRequested", actorUsername, null, purchaseRequest.PRNumber,
                $"Sent for purchase-order approval · ₱{purchaseRequest.ApprovalAmount:N2}");

            // Approvers: in-app for both roles, and an email to each engineer /
            // admin account that has an address. No SMS (paid channel).
            var subject = $"PR {purchaseRequest.PRNumber} needs approval to order — {purchaseRequest.ClientName}";
            var details = $"{(string.IsNullOrWhiteSpace(purchaseRequest.ProjectName) ? "" : purchaseRequest.ProjectName + " · ")}₱{purchaseRequest.ApprovalAmount:N2} · {items.Count} item(s) · by {actorUsername}";
            try
            {
                foreach (var role in new[] { "engineer", "admin" })
                {
                    await _userNotificationService.AddAsync(role, "PurchaseOrderApproval", $"🧾 {subject}", details, "/engineer/approvals?kind=purchase");
                }
                var approverIds = await _context.Users
                    .Where(u => (u.Role == "engineer" || u.Role == "admin") && u.Email != null && u.Email != "")
                    .Select(u => u.Id)
                    .ToListAsync();
                if (approverIds.Count > 0)
                {
                    await _notificationDispatchService.DispatchToUsersByChannelAsync(
                        NotificationType.PurchaseOrderApproval, subject,
                        $"<p>Purchase request <strong>{purchaseRequest.PRNumber}</strong> for <strong>{purchaseRequest.ClientName}</strong> is waiting for your approval before it becomes a purchase order.</p><p>{details}</p><p>Open Converge → Approvals → Purchase orders to approve or reject it.</p>",
                        approverIds, new List<int>());
                }
            }
            catch (Exception ex)
            {
                // Notification failure must never block the request itself.
                Console.WriteLine($"Failed to notify approvers for {purchaseRequest.PRNumber}: {ex.Message}");
            }

            return purchaseRequest;
        }

        /* The approver's decision. Approve = what Submit Request used to do on
           its own: complete the BOM, create the PO, email the PDF. Reject sends it
           back to purchasing with the reason; it can be fixed and resubmitted. */
        public async Task<PurchaseRequest> DecideOrderApprovalAsync(Guid purchaseRequestId, bool approve, string actorUsername, string? note)
        {
            var purchaseRequest = await _context.PurchaseRequests.FirstOrDefaultAsync(pr => pr.Id == purchaseRequestId)
                ?? throw new KeyNotFoundException("Purchase request not found.");
            if (purchaseRequest.ApprovalState != "Pending")
            {
                throw new InvalidOperationException("This request isn't waiting for approval.");
            }
            if (!approve && string.IsNullOrWhiteSpace(note))
            {
                throw new InvalidOperationException("Give a reason for rejecting it.");
            }

            var trimmedNote = string.IsNullOrWhiteSpace(note) ? null : note.Trim();
            if (trimmedNote is { Length: > 500 }) trimmedNote = trimmedNote[..500];

            if (!approve)
            {
                purchaseRequest.ApprovalState = "Rejected";
                purchaseRequest.ApprovalDecidedBy = actorUsername;
                purchaseRequest.ApprovalDecidedAt = DateTime.UtcNow;
                purchaseRequest.ApprovalNote = trimmedNote;
                purchaseRequest.UpdatedAt = DateTime.UtcNow;
                await _context.SaveChangesAsync();
                await _auditService.LogAsync("PurchaseRequest", purchaseRequest.Id.ToString(), "OrderRejected", actorUsername, "Pending", "Rejected",
                    $"Purchase order rejected — {trimmedNote}");
                await NotifyPurchasingAsync(purchaseRequest, $"↩ PR {purchaseRequest.PRNumber} was not approved", $"{actorUsername}: {trimmedNote}");
                return purchaseRequest;
            }

            var emails = purchaseRequest.ApprovalNotifyEmailsJson == null
                ? null
                : System.Text.Json.JsonSerializer.Deserialize<List<string>>(purchaseRequest.ApprovalNotifyEmailsJson);

            // Re-checks the BOM (it was locked while pending, but the rules stay
            // in one place) and creates the PO.
            var ordered = await FinalizeOrderAsync(purchaseRequestId, actorUsername, emails);

            purchaseRequest.ApprovalState = "Approved";
            purchaseRequest.ApprovalDecidedBy = actorUsername;
            purchaseRequest.ApprovalDecidedAt = DateTime.UtcNow;
            purchaseRequest.ApprovalNote = trimmedNote;
            await _context.SaveChangesAsync();
            await _auditService.LogAsync("PurchaseRequest", purchaseRequest.Id.ToString(), "OrderApproved", actorUsername, "Pending", "Approved",
                $"Purchase order approved{(trimmedNote == null ? "" : " — " + trimmedNote)}");

            var orders = await _context.PurchaseOrders
                .Where(po => po.BillOfMaterial != null && po.BillOfMaterial.PurchaseRequestId == purchaseRequestId)
                .OrderBy(po => po.PONumber)
                .Select(po => new { po.Id, po.PONumber })
                .ToListAsync();
            /* The orders are where purchasing works next (send to the vendor,
               receive, bill), so the notification opens them: the single order
               itself, or the order list filtered to this request. */
            var link = orders.Count == 1
                ? $"/purchasing/purchase-orders/{orders[0].Id}"
                : $"/purchasing/purchase-orders?request={purchaseRequestId}";
            await NotifyPurchasingAsync(purchaseRequest,
                $"✅ PR {purchaseRequest.PRNumber} approved{(orders.Count == 0 ? "" : $" — {string.Join(", ", orders.Select(o => o.PONumber))} created")}",
                $"Approved by {actorUsername}", link);

            return ordered;
        }

        private async Task NotifyPurchasingAsync(PurchaseRequest pr, string title, string details, string? linkUrl = null)
        {
            try
            {
                await _userNotificationService.AddAsync("purchasing", "PurchaseOrderApproval", title, details, linkUrl ?? $"/purchasing/purchase-requests/{pr.Id}");
            }
            catch (Exception ex)
            {
                Console.WriteLine($"Failed to notify purchasing for {pr.PRNumber}: {ex.Message}");
            }
        }

        // The checks a request must pass before it can be ordered.
        private async Task<PurchaseRequest> LoadForOrderAsync(Guid purchaseRequestId)
        {
            var purchaseRequest = await _context.PurchaseRequests
                .Include(pr => pr.BillOfMaterial)
                    .ThenInclude(bom => bom!.Items)
                .FirstOrDefaultAsync(pr => pr.Id == purchaseRequestId);

            if (purchaseRequest == null)
            {
                throw new KeyNotFoundException("Purchase request not found.");
            }

            if (purchaseRequest.BillOfMaterial == null || !purchaseRequest.BillOfMaterial.Items.Any())
            {
                throw new InvalidOperationException("This request has no bill of materials to submit.");
            }

            if (purchaseRequest.Status == "Ordered")
            {
                throw new InvalidOperationException("This request has already been submitted.");
            }

            if (purchaseRequest.BillOfMaterial.Items.Any(i => i.Status != "Ready" && i.Status != "Cancelled"))
            {
                throw new InvalidOperationException("Every item must be Ready or Cancelled before submitting.");
            }

            return purchaseRequest;
        }

        // Completes the BOM, creates the priced PO, emails the PR PDF. Called only
        // once the request is approved.
        private async Task<PurchaseRequest> FinalizeOrderAsync(Guid purchaseRequestId, string actorUsername, List<string>? notifyEmails)
        {
            var purchaseRequest = await LoadForOrderAsync(purchaseRequestId);

            await _billOfMaterialService.CompleteBillOfMaterialAsync(purchaseRequest.BillOfMaterial!.Id);
            // One confirmed purchase order per vendor; the approver signs them.
            await _purchaseOrderService.CreateFromBomAsync(purchaseRequest.BillOfMaterial.Id, actorUsername);

            purchaseRequest.Status = "Ordered";
            purchaseRequest.UpdatedAt = DateTime.UtcNow;
            await _context.SaveChangesAsync();

            // Reload with everything the PDF needs.
            var fullRequest = await _context.PurchaseRequests
                .Include(pr => pr.BillOfMaterial)
                    .ThenInclude(bom => bom!.Items)
                .AsNoTracking()
                .FirstAsync(pr => pr.Id == purchaseRequestId);

            try
            {
                if (notifyEmails == null || notifyEmails.Count > 0)
                {
                    var pdfBytes = await _pdfService.GeneratePdfAsync(fullRequest);
                    var subject = $"Purchase Request {fullRequest.PRNumber} submitted — {fullRequest.ClientName}";
                    var body = $"<p>Purchase Request <strong>{fullRequest.PRNumber}</strong> for client <strong>{fullRequest.ClientName}</strong> has been submitted. The full request is attached as a PDF.</p>";
                    var attachment = new EmailAttachment($"{fullRequest.PRNumber}.pdf", pdfBytes, "application/pdf");

                    if (notifyEmails != null)
                    {
                        await _notificationDispatchService.DispatchToExplicitRecipientsAsync(NotificationType.PurchaseRequestCompleted, subject, body, notifyEmails, attachment);
                    }
                    else
                    {
                        await _notificationDispatchService.DispatchAsync(NotificationType.PurchaseRequestCompleted, subject, body, attachment);
                    }
                }
                // else: notifyEmails is an empty (non-null) list — explicitly skipped by the user.
            }
            catch (Exception ex)
            {
                // Email/PDF failure must never undo an already-submitted request.
                Console.WriteLine($"Failed to generate/email purchase request PDF: {ex.Message}");
            }

            await _auditService.LogAsync("PurchaseRequest", purchaseRequest.Id.ToString(), "Submitted", actorUsername, null, purchaseRequest.PRNumber);

            return fullRequest;
        }

        private static string GenerateBomNumber()
        {
            return $"BOM-{DateTime.UtcNow:yyyyMMddHHmmss}-{Guid.NewGuid():N}".Substring(0, 30);
        }
    }
}
