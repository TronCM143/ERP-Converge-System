using converge_server.Models.DTOs.Sales;
using converge_server.Services.Interfaces;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace converge_server.Controllers
{
    /* Sales orders belong to PURCHASING: once a deal is won, fulfilling it is
       purchasing's job. Sales only hands the order over (created automatically
       on Won, or via the manual "Create Order" on a won quotation); purchasing
       reads and advances it; admin reads for oversight.

       Class level is the widest set; each action narrows it (ASP.NET ANDs the
       two). */
    [ApiController]
    [Route("api/sales-orders")]
    [Authorize(Roles = "quotation,purchasing,admin")]
    public class SalesOrdersController : ControllerBase
    {
        private readonly ISalesOrderService _service;

        public SalesOrdersController(ISalesOrderService service)
        {
            _service = service;
        }

        private string Actor => User.Identity?.Name ?? "sales";

        /// <summary>status: "all" (default), "open" or "closed".</summary>
        [HttpGet]
        [Authorize(Roles = "purchasing,admin")]
        public async Task<IActionResult> Get([FromQuery] int? clientId, [FromQuery] string status = "all")
        {
            return Ok(await _service.GetAsync(clientId, status));
        }

        [HttpGet("{id:int}")]
        [Authorize(Roles = "purchasing,admin")]
        public async Task<IActionResult> GetOne(int id)
        {
            var order = await _service.GetByIdAsync(id);
            return order == null ? NotFound() : Ok(order);
        }

        [HttpPost("from-quotation/{quotationId:int}")]
        [Authorize(Roles = "quotation")]
        public async Task<IActionResult> CreateFromQuotation(int quotationId, [FromBody] CreateSalesOrderDto? dto)
        {
            try
            {
                return Ok(await _service.CreateFromQuotationAsync(quotationId, Actor, dto));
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

        [HttpPatch("{id:int}")]
        [Authorize(Roles = "purchasing")]
        public async Task<IActionResult> Update(int id, [FromBody] UpdateSalesOrderDto dto)
        {
            try
            {
                var updated = await _service.UpdateAsync(id, dto, Actor);
                return updated == null ? NotFound() : Ok(updated);
            }
            catch (InvalidOperationException ex)
            {
                return BadRequest(new { error = ex.Message });
            }
        }
    }
}
