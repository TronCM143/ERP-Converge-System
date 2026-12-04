using converge_server.Models.DTOs.PurchaseOrder;
using converge_server.Services.Interfaces;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace converge_server.Controllers
{
    /* Purchase orders and RFQs (the Odoo-style Purchase workspace). Purchasing
       runs them; admin has the same access for oversight. Business-rule
       refusals come back as 400 with { error }, unknown ids as 404. */
    [ApiController]
    [Route("api/purchase-orders")]
    [Authorize(Roles = "purchasing,admin")]
    public class PurchaseOrderController : ControllerBase
    {
        private readonly IPurchaseOrderService _orders;
        private readonly IPurchaseOrderPdfService _pdf;

        public PurchaseOrderController(IPurchaseOrderService orders, IPurchaseOrderPdfService pdf)
        {
            _orders = orders;
            _pdf = pdf;
        }

        private string Actor => User.Identity?.Name ?? "system";

        private async Task<IActionResult> Run(Func<Task<IActionResult>> action)
        {
            try
            {
                return await action();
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

        /// <summary>filter: all | rfq | to-send | waiting | purchase | to-receive | to-bill | late | priority | cancelled</summary>
        [HttpGet]
        public async Task<IActionResult> List([FromQuery] string? filter, [FromQuery] string? search,
            [FromQuery] int? vendorId, [FromQuery] Guid? purchaseRequestId) =>
            Ok(await _orders.ListAsync(filter, search, vendorId, purchaseRequestId));

        [HttpGet("dashboard")]
        public async Task<IActionResult> Dashboard() => Ok(await _orders.GetDashboardAsync());

        /// <summary>groupBy: vendor | product | month | buyer</summary>
        [HttpGet("report")]
        public async Task<IActionResult> Report([FromQuery] string groupBy = "vendor", [FromQuery] int months = 12) =>
            Ok(await _orders.GetReportAsync(groupBy, months));

        [HttpGet("vendor-price")]
        public Task<IActionResult> VendorPrice([FromQuery] int? vendorId, [FromQuery] int productId) => Run(async () =>
        {
            var (price, source) = await _orders.GetVendorPriceAsync(vendorId, productId);
            return Ok(new { price, source });
        });

        [HttpGet("{id:guid}")]
        public async Task<IActionResult> Get(Guid id)
        {
            var po = await _orders.GetDetailAsync(id);
            return po == null ? NotFound(new { error = "Purchase order not found." }) : Ok(po);
        }

        [HttpPost]
        public Task<IActionResult> Create([FromBody] PurchaseOrderUpsertDto dto) => Run(async () =>
            Ok(new { id = await _orders.CreateAsync(dto, Actor) }));

        [HttpPut("{id:guid}")]
        public Task<IActionResult> Update(Guid id, [FromBody] PurchaseOrderUpsertDto dto) => Run(async () =>
        {
            await _orders.UpdateAsync(id, dto, Actor);
            return Ok(await _orders.GetDetailAsync(id));
        });

        [HttpDelete("{id:guid}")]
        public Task<IActionResult> Delete(Guid id) => Run(async () =>
        {
            await _orders.DeleteAsync(id, Actor);
            return NoContent();
        });

        [HttpPost("{id:guid}/duplicate")]
        public Task<IActionResult> Duplicate(Guid id) => Run(async () =>
            Ok(new { id = await _orders.DuplicateAsync(id, Actor) }));

        [HttpPost("{id:guid}/confirm")]
        public Task<IActionResult> Confirm(Guid id) => Run(async () => { await _orders.ConfirmAsync(id, Actor); return Ok(await _orders.GetDetailAsync(id)); });

        [HttpPost("{id:guid}/cancel")]
        public Task<IActionResult> Cancel(Guid id) => Run(async () => { await _orders.CancelAsync(id, Actor); return Ok(await _orders.GetDetailAsync(id)); });

        [HttpPost("{id:guid}/reset")]
        public Task<IActionResult> Reset(Guid id) => Run(async () => { await _orders.ResetToRfqAsync(id, Actor); return Ok(await _orders.GetDetailAsync(id)); });

        [HttpPost("{id:guid}/lock")]
        public Task<IActionResult> Lock(Guid id) => Run(async () => { await _orders.LockAsync(id, Actor); return Ok(await _orders.GetDetailAsync(id)); });

        [HttpPost("{id:guid}/unlock")]
        public Task<IActionResult> Unlock(Guid id) => Run(async () => { await _orders.UnlockAsync(id, Actor); return Ok(await _orders.GetDetailAsync(id)); });

        [HttpGet("{id:guid}/pdf")]
        public Task<IActionResult> Pdf(Guid id) => Run(async () =>
        {
            var (pdf, fileName) = await _pdf.GenerateAsync(id);
            return File(pdf, "application/pdf", fileName);
        });

        [HttpPost("{id:guid}/send")]
        public Task<IActionResult> Send(Guid id, [FromBody] SendPurchaseOrderDto dto) => Run(async () =>
        {
            var failed = await _orders.SendAsync(id, dto, Actor);
            return Ok(new { failed, order = await _orders.GetDetailAsync(id) });
        });

        [HttpPost("{id:guid}/receive")]
        public Task<IActionResult> Receive(Guid id, [FromBody] ReceiveProductsDto dto) => Run(async () =>
        {
            var receiptId = await _orders.ReceiveAsync(id, dto, Actor);
            return Ok(new { receiptId, order = await _orders.GetDetailAsync(id) });
        });

        [HttpPost("{id:guid}/bills")]
        public Task<IActionResult> CreateBill(Guid id) => Run(async () =>
            Ok(new { billId = await _orders.CreateBillAsync(id, Actor) }));

        // "Create RFQ" on an approved purchase request: its lines not on a live order.
        [HttpPost("from-request/{purchaseRequestId:guid}")]
        public Task<IActionResult> CreateFromRequest(Guid purchaseRequestId) => Run(async () =>
        {
            var orders = await _orders.CreateRfqsForRequestAsync(purchaseRequestId, Actor);
            return Ok(orders.Select(o => new { o.Id, o.PONumber, o.VendorId, o.GrandTotal }));
        });

        // Re-runs the approved-request hand-off for a bill of materials (support use).
        [HttpPost("from-bom/{bomId:guid}")]
        public Task<IActionResult> CreateFromBom(Guid bomId) => Run(async () =>
        {
            var orders = await _orders.CreateFromBomAsync(bomId, Actor);
            return Ok(orders.Select(o => new { o.Id, o.PONumber, o.VendorId, o.GrandTotal }));
        });
    }
}
