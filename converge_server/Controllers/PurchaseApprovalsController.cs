using converge_server.Data;
using converge_server.Services.Interfaces;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace converge_server.Controllers
{
    /* Purchase-order approval, for the approvers (engineer / admin).

       Lives apart from PurchaseRequestController on purpose: that controller is
       [Authorize(Roles = "purchasing,admin")] at class level, and a method-level
       role list can only narrow it — an engineer could never reach an approve
       action there. Purchasing submits through PurchaseRequestController
       (POST …/submit); the decision is made here. */
    [ApiController]
    [Route("api/purchase-approvals")]
    [Authorize(Roles = "engineer,admin")]
    public class PurchaseApprovalsController : ControllerBase
    {
        private readonly AppDbContext _context;
        private readonly IPurchaseRequestService _purchaseRequestService;
        private readonly IPurchaseRequestPdfService _pdfService;

        public PurchaseApprovalsController(
            AppDbContext context,
            IPurchaseRequestService purchaseRequestService,
            IPurchaseRequestPdfService pdfService)
        {
            _context = context;
            _purchaseRequestService = purchaseRequestService;
            _pdfService = pdfService;
        }

        // ?status=pending|approved|rejected (default pending)
        [HttpGet]
        public async Task<IActionResult> List([FromQuery] string? status)
        {
            var state = (status ?? "pending").ToLowerInvariant() switch
            {
                "approved" => "Approved",
                "rejected" => "Rejected",
                _ => "Pending"
            };

            var rows = await _context.PurchaseRequests
                .AsNoTracking()
                .Where(pr => pr.ApprovalState == state)
                .OrderByDescending(pr => state == "Pending" ? pr.ApprovalRequestedAt : pr.ApprovalDecidedAt)
                .Select(pr => new
                {
                    pr.Id,
                    pr.PRNumber,
                    pr.ClientName,
                    pr.ProjectName,
                    pr.ShippingAddress,
                    pr.Source,
                    pr.ApprovalState,
                    pr.ApprovalAmount,
                    pr.ApprovalRequestedBy,
                    pr.ApprovalRequestedAt,
                    pr.ApprovalDecidedBy,
                    pr.ApprovalDecidedAt,
                    pr.ApprovalNote,
                    QuotationNumber = _context.Quotations
                        .Where(q => q.PurchaseRequestId == pr.Id)
                        .Select(q => q.QuotationNumber)
                        .FirstOrDefault(),
                    Items = pr.BillOfMaterial == null
                        ? null
                        : pr.BillOfMaterial.Items
                            .OrderBy(i => i.ItemName)
                            .Select(i => new
                            {
                                i.ItemName,
                                Quantity = i.RequiredQuantity,
                                i.Unit,
                                i.Status,
                                i.UnitPrice,
                                i.Supplier
                            })
                            .ToList()
                })
                .ToListAsync();

            return Ok(rows);
        }

        // The request's PDF, so the approver can read it without purchasing access.
        [HttpGet("{purchaseRequestId:guid}/pdf")]
        public async Task<IActionResult> Pdf(Guid purchaseRequestId)
        {
            var pr = await _context.PurchaseRequests
                .Include(p => p.BillOfMaterial)
                    .ThenInclude(b => b!.Items)
                .AsNoTracking()
                .FirstOrDefaultAsync(p => p.Id == purchaseRequestId);
            if (pr == null) return NotFound();
            var bytes = await _pdfService.GeneratePdfAsync(pr);
            return File(bytes, "application/pdf", $"{pr.PRNumber}.pdf");
        }

        public class DecisionDto
        {
            // Required to reject; optional note when approving.
            public string? Note { get; set; }
        }

        [HttpPost("{purchaseRequestId:guid}/approve")]
        public Task<IActionResult> Approve(Guid purchaseRequestId, [FromBody] DecisionDto? dto) =>
            Decide(purchaseRequestId, true, dto?.Note);

        [HttpPost("{purchaseRequestId:guid}/reject")]
        public Task<IActionResult> Reject(Guid purchaseRequestId, [FromBody] DecisionDto? dto) =>
            Decide(purchaseRequestId, false, dto?.Note);

        private async Task<IActionResult> Decide(Guid id, bool approve, string? note)
        {
            try
            {
                await _purchaseRequestService.DecideOrderApprovalAsync(id, approve, User.Identity?.Name ?? "system", note);
                var result = await _context.PurchaseRequests
                    .AsNoTracking()
                    .Where(pr => pr.Id == id)
                    .Select(pr => new
                    {
                        pr.Id,
                        pr.PRNumber,
                        pr.Status,
                        pr.ApprovalState,
                        PoNumber = _context.PurchaseOrders
                            .Where(po => po.BillOfMaterial != null && po.BillOfMaterial.PurchaseRequestId == pr.Id)
                            .OrderByDescending(po => po.CreatedAt)
                            .Select(po => po.PONumber)
                            .FirstOrDefault()
                    })
                    .FirstAsync();
                return Ok(result);
            }
            catch (KeyNotFoundException ex)
            {
                return NotFound(new { error = ex.Message });
            }
            catch (InvalidOperationException ex)
            {
                return BadRequest(new { error = ex.Message });
            }
        }
    }
}
