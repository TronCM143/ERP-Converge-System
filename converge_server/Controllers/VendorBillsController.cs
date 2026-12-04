using converge_server.Models.DTOs.PurchaseOrder;
using converge_server.Services.Interfaces;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace converge_server.Controllers
{
    // Vendor bills (Odoo "Bills"), created from purchase orders.
    [ApiController]
    [Route("api/vendor-bills")]
    [Authorize(Roles = "purchasing,admin")]
    public class VendorBillsController : ControllerBase
    {
        private readonly IVendorBillService _bills;

        public VendorBillsController(IVendorBillService bills)
        {
            _bills = bills;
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

        /// <summary>filter: all | draft | unpaid | overdue | paid | cancelled</summary>
        [HttpGet]
        public async Task<IActionResult> List([FromQuery] string? filter, [FromQuery] string? search,
            [FromQuery] int? vendorId, [FromQuery] Guid? purchaseOrderId) =>
            Ok(await _bills.ListAsync(filter, search, vendorId, purchaseOrderId));

        [HttpGet("{id:int}")]
        public async Task<IActionResult> Get(int id)
        {
            var bill = await _bills.GetDetailAsync(id);
            return bill == null ? NotFound(new { error = "Vendor bill not found." }) : Ok(bill);
        }

        [HttpPut("{id:int}")]
        public Task<IActionResult> Update(int id, [FromBody] VendorBillUpdateDto dto) => Run(async () =>
        {
            await _bills.UpdateAsync(id, dto, Actor);
            return Ok(await _bills.GetDetailAsync(id));
        });

        [HttpPost("{id:int}/post")]
        public Task<IActionResult> Post(int id) => Run(async () => { await _bills.PostAsync(id, Actor); return Ok(await _bills.GetDetailAsync(id)); });

        [HttpPost("{id:int}/pay")]
        public Task<IActionResult> Pay(int id, [FromBody] RegisterPaymentDto? dto) => Run(async () =>
        {
            await _bills.RegisterPaymentAsync(id, dto ?? new RegisterPaymentDto(), Actor);
            return Ok(await _bills.GetDetailAsync(id));
        });

        [HttpPost("{id:int}/cancel")]
        public Task<IActionResult> Cancel(int id) => Run(async () => { await _bills.CancelAsync(id, Actor); return Ok(await _bills.GetDetailAsync(id)); });

        [HttpPost("{id:int}/draft")]
        public Task<IActionResult> Draft(int id) => Run(async () => { await _bills.ResetToDraftAsync(id, Actor); return Ok(await _bills.GetDetailAsync(id)); });

        [HttpDelete("{id:int}")]
        public Task<IActionResult> Delete(int id) => Run(async () => { await _bills.DeleteAsync(id, Actor); return NoContent(); });
    }
}
