using converge_server.Models.DTOs.Sales;
using converge_server.Services.Interfaces;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace converge_server.Controllers
{
    /* Follow-up tasks. Same role split as quotations: admin can read for
       oversight, only sales staff schedule and close them. Class level is the
       wider set; mutations narrow it (ASP.NET ANDs the two). */
    [ApiController]
    [Route("api/follow-ups")]
    [Authorize(Roles = "quotation,admin")]
    public class FollowUpsController : ControllerBase
    {
        private readonly IFollowUpService _service;

        public FollowUpsController(IFollowUpService service)
        {
            _service = service;
        }

        private string Actor => User.Identity?.Name ?? "sales";

        [HttpGet]
        public async Task<IActionResult> Get([FromQuery] int? clientId, [FromQuery] string status = "open")
        {
            return Ok(await _service.GetAsync(clientId, status));
        }

        [HttpPost]
        [Authorize(Roles = "quotation")]
        public async Task<IActionResult> Create([FromBody] SaveFollowUpDto dto)
        {
            if (!ModelState.IsValid) return BadRequest(ModelState);
            try
            {
                return Ok(await _service.CreateAsync(dto, Actor));
            }
            catch (KeyNotFoundException ex)
            {
                return NotFound(new { error = ex.Message });
            }
        }

        [HttpPut("{id:int}")]
        [Authorize(Roles = "quotation")]
        public async Task<IActionResult> Update(int id, [FromBody] SaveFollowUpDto dto)
        {
            if (!ModelState.IsValid) return BadRequest(ModelState);
            var updated = await _service.UpdateAsync(id, dto, Actor);
            return updated == null ? NotFound() : Ok(updated);
        }

        [HttpPost("{id:int}/complete")]
        [Authorize(Roles = "quotation")]
        public async Task<IActionResult> Complete(int id)
        {
            var done = await _service.CompleteAsync(id, Actor);
            return done == null ? NotFound() : Ok(done);
        }

        [HttpDelete("{id:int}")]
        [Authorize(Roles = "quotation")]
        public async Task<IActionResult> Delete(int id)
        {
            return await _service.DeleteAsync(id, Actor) ? NoContent() : NotFound();
        }
    }
}
