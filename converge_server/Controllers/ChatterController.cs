using converge_server.Data;
using converge_server.Models.DTOs.PurchaseOrder;
using converge_server.Services.Chatter;
using converge_server.Services.Interfaces;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace converge_server.Controllers
{
    /* The chatter beside purchase documents: messages, log notes, activities.
       entityType is PurchaseOrder or VendorBill (see ChatterService). */
    [ApiController]
    [Route("api/chatter")]
    [Authorize(Roles = "purchasing,admin")]
    public class ChatterController : ControllerBase
    {
        private readonly IChatterService _chatter;
        private readonly AppDbContext _context;

        public ChatterController(IChatterService chatter, AppDbContext context)
        {
            _chatter = chatter;
            _context = context;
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

        // Who an activity can be assigned to, and the activity types.
        [HttpGet("options")]
        public async Task<IActionResult> Options()
        {
            var users = await _context.Users.AsNoTracking()
                .OrderBy(u => u.Username)
                .Select(u => new { u.Username, u.Role })
                .ToListAsync();
            return Ok(new { users, activityTypes = ChatterService.ActivityTypes });
        }

        [HttpGet("{entityType}/{entityId}")]
        public Task<IActionResult> Get(string entityType, string entityId) => Run(async () =>
            Ok(await _chatter.GetAsync(entityType, entityId)));

        [HttpPost("{entityType}/{entityId}/messages")]
        public Task<IActionResult> PostMessage(string entityType, string entityId, [FromBody] PostMessageDto dto) => Run(async () =>
        {
            await _chatter.PostMessageAsync(entityType, entityId, dto, Actor);
            return Ok(await _chatter.GetAsync(entityType, entityId));
        });

        [HttpPost("{entityType}/{entityId}/activities")]
        public Task<IActionResult> Schedule(string entityType, string entityId, [FromBody] ScheduleActivityDto dto) => Run(async () =>
        {
            await _chatter.ScheduleActivityAsync(entityType, entityId, dto, Actor);
            return Ok(await _chatter.GetAsync(entityType, entityId));
        });

        [HttpPost("activities/{activityId:int}/done")]
        public Task<IActionResult> Done(int activityId, [FromBody] ActivityDoneDto? dto) => Run(async () =>
        {
            await _chatter.MarkActivityDoneAsync(activityId, dto?.Feedback, Actor);
            return NoContent();
        });

        [HttpDelete("activities/{activityId:int}")]
        public Task<IActionResult> CancelActivity(int activityId) => Run(async () =>
        {
            await _chatter.CancelActivityAsync(activityId, Actor);
            return NoContent();
        });
    }
}
