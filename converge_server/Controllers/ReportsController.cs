using converge_server.Services.Reports;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace converge_server.Controllers
{
    /* Sales reports for the project list page (/sales/quotations): the styled
       Excel export, the same table as a PDF, and the slide-deck report. All take
       an inclusive from/to date range (yyyy-MM-dd); see SalesReportService. */
    [ApiController]
    [Route("api/reports")]
    [Authorize(Roles = "quotation,admin")]
    public class ReportsController : ControllerBase
    {
        private readonly SalesReportService _reports;

        public ReportsController(SalesReportService reports)
        {
            _reports = reports;
        }

        private static string Stamp(SalesReportService.Range r) => $"{r.From:yyyyMMdd}-{r.ToInclusive:yyyyMMdd}";

        [HttpGet("projects.xlsx")]
        public async Task<IActionResult> ProjectsExcel([FromQuery] DateTime? from, [FromQuery] DateTime? to)
        {
            var range = SalesReportService.ResolveRange(from, to);
            var bytes = await _reports.BuildProjectsExcelAsync(range);
            return File(bytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", $"Converge-Projects-{Stamp(range)}.xlsx");
        }

        [HttpGet("projects.pdf")]
        public async Task<IActionResult> ProjectsPdf([FromQuery] DateTime? from, [FromQuery] DateTime? to)
        {
            var range = SalesReportService.ResolveRange(from, to);
            var bytes = await _reports.BuildProjectsPdfAsync(range);
            return File(bytes, "application/pdf", $"Converge-Projects-{Stamp(range)}.pdf");
        }

        [HttpGet("sales-presentation.pdf")]
        public async Task<IActionResult> SalesPresentation([FromQuery] DateTime? from, [FromQuery] DateTime? to)
        {
            var range = SalesReportService.ResolveRange(from, to);
            var bytes = await _reports.BuildPresentationAsync(range, User.Identity?.Name ?? "Sales");
            return File(bytes, "application/pdf", $"Converge-Sales-Report-{Stamp(range)}.pdf");
        }
    }
}
