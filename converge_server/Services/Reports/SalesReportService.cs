using System.Globalization;
using System.Net;
using System.Text;
using ClosedXML.Excel;
using converge_server.Data;
using converge_server.Models.Entities;
using converge_server.Services.Interfaces;
using Microsoft.EntityFrameworkCore;

namespace converge_server.Services.Reports
{
    /* The sales department's reports, from one set of rows:

       - BuildProjectsExcelAsync  — the project tracker as a styled .xlsx: a
         title, a colour-coded column-GROUP band over the column headers, banded
         rows, formatted dates/money, coloured status, frozen headers, filters
         and a totals row.
       - BuildProjectsPdfAsync    — the same table as a landscape PDF.
       - BuildPresentationAsync   — a slide deck (16:9 PDF): KPIs, monthly trend,
         pipeline, won vs lost, top sales, largest clients, new clients,
         approved projects, open/pending work and the project list.

       Everything is computed here, server-side, from the database — the browser
       only asks for a date range. Dates are calendar days; the range is
       inclusive on both ends. */
    public class SalesReportService
    {
        private readonly AppDbContext _context;
        private readonly IQuotationPdfService _pdf;

        public SalesReportService(AppDbContext context, IQuotationPdfService pdf)
        {
            _context = context;
            _pdf = pdf;
        }

        // ── Range ───────────────────────────────────────────────────────────

        public record Range(DateTime From, DateTime ToExclusive)
        {
            public DateTime ToInclusive => ToExclusive.AddDays(-1);
            public string Label => From.Year == ToInclusive.Year && From.Month == ToInclusive.Month && From.Day == 1
                                   && ToExclusive == From.AddMonths(1)
                ? From.ToString("MMMM yyyy", CultureInfo.InvariantCulture)
                : $"{From:MMM d, yyyy} – {ToInclusive:MMM d, yyyy}";
            public bool Contains(DateTime? d) => d.HasValue && d.Value >= From && d.Value < ToExclusive;
        }

        /// <summary>Defaults to January 1 of this year through today.</summary>
        public static Range ResolveRange(DateTime? from, DateTime? to)
        {
            var today = DateTime.UtcNow.Date;
            var f = (from ?? new DateTime(today.Year, 1, 1)).Date;
            var t = (to ?? today).Date;
            if (t < f) (f, t) = (t, f);
            return new Range(DateTime.SpecifyKind(f, DateTimeKind.Utc), DateTime.SpecifyKind(t.AddDays(1), DateTimeKind.Utc));
        }

        // ── Rows ────────────────────────────────────────────────────────────

        public class ProjectRow
        {
            public int No { get; set; }
            public int QuotationId { get; set; }
            public string Status { get; set; } = "";
            public DateTime Date { get; set; }
            public string SrNo { get; set; } = "";
            public string ProjectTitle { get; set; } = "";
            public string ClientName { get; set; } = "";
            public string ProjectAddress { get; set; } = "";
            public string ProjectType { get; set; } = "";
            public string SalesOwner { get; set; } = "";
            public string Pipeline { get; set; } = "";
            public int? TurnAroundDays { get; set; }
            public DateTime? LeadDate { get; set; }
            public DateTime? SiteSurveyEndorsed { get; set; }
            public DateTime? SiteSurveyCompleted { get; set; }
            public DateTime? EngDesignEndorsed { get; set; }
            public DateTime? EngDesignCompleted { get; set; }
            public DateTime? RfqBomEndorsed { get; set; }
            public DateTime? RfqBomCompleted { get; set; }
            public DateTime? QuoteEndorsed { get; set; }
            public DateTime? QuoteSubmitted { get; set; }
            public DateTime? NegoStarted { get; set; }
            public DateTime? NegoCompleted { get; set; }
            public DateTime? FollowUpFirst { get; set; }
            public DateTime? FollowUpLast { get; set; }
            public DateTime? Won { get; set; }
            public DateTime? Lost { get; set; }
            public string ProcurementType { get; set; } = "";
            public string QuotationSource { get; set; } = "";
            public string QuotationNo { get; set; } = "";
            public DateTime QuotationDate { get; set; }
            public decimal SalesAmount { get; set; }
            public decimal Tax { get; set; }
            public string EndorsedBy { get; set; } = "";
            public DateTime? EndorsementDate { get; set; }
            public string Notes { get; set; } = "";
        }

        // Board labels, so the report says what the CRM board says.
        public static string StageLabel(ClientStage s) => s switch
        {
            ClientStage.Proposal or ClientStage.Pending or ClientStage.NegoReview => "Nego / Review",
            ClientStage.Cancelled => "Lost",
            ClientStage.Followup => "Follow-up",
            ClientStage.SiteSurvey => "Site Survey",
            ClientStage.EngineeringDesign => "Eng'g Design",
            ClientStage.Quote => "RFQ / Quote",
            ClientStage.Completed => "Started",
            _ => s.ToString()
        };

        public static string StatusLabel(QuotationStatus s) => s switch
        {
            QuotationStatus.Approved => "Won",
            QuotationStatus.Rejected => "Lost",
            QuotationStatus.Sent => "Sent",
            _ => "Draft"
        };

        /// <summary>Quotations CREATED in the range, oldest first.</summary>
        public async Task<List<ProjectRow>> GetProjectRowsAsync(Range range)
        {
            var quotations = await _context.Quotations
                .AsNoTracking()
                .Include(q => q.Client)
                .Where(q => q.CreatedAt >= range.From && q.CreatedAt < range.ToExclusive)
                .OrderBy(q => q.CreatedAt)
                .ToListAsync();

            var owners = await SalesOwnersAsync(quotations.Select(q => q.Id).ToList());

            var rows = new List<ProjectRow>();
            var no = 0;
            foreach (var q in quotations)
            {
                var c = q.Client;
                var lead = c?.CreatedAt;
                /* Turn-around: days from the lead coming in to the quote going out
                   — the "Quote Submitted" milestone when recorded, otherwise the
                   date the quotation was raised. */
                var quoteOut = q.QuoteSubmittedAt ?? q.CreatedAt;
                rows.Add(new ProjectRow
                {
                    No = ++no,
                    QuotationId = q.Id,
                    Status = StatusLabel(q.Status),
                    Date = q.CreatedAt,
                    SrNo = q.ServiceRequestNumber,
                    ProjectTitle = q.QuotationName,
                    ClientName = c?.Name ?? "",
                    ProjectAddress = c?.Address ?? "",
                    ProjectType = q.ProjectType ?? "",
                    SalesOwner = owners.TryGetValue(q.Id, out var o) ? o : "",
                    Pipeline = c != null ? StageLabel(c.Stage) : "",
                    TurnAroundDays = lead.HasValue ? Math.Max(0, (int)(quoteOut.Date - lead.Value.Date).TotalDays) : null,
                    LeadDate = lead,
                    // Per project: this quotation's own milestones.
                    SiteSurveyEndorsed = q.SiteSurveyEndorsedAt,
                    SiteSurveyCompleted = q.SiteSurveyCompletedAt,
                    EngDesignEndorsed = q.EngineeringDesignEndorsedAt,
                    EngDesignCompleted = q.EngineeringDesignCompletedAt,
                    RfqBomEndorsed = q.RfqBomEndorsedAt,
                    RfqBomCompleted = q.RfqBomCompletedAt,
                    QuoteEndorsed = q.QuoteEndorsedAt,
                    QuoteSubmitted = q.QuoteSubmittedAt,
                    NegoStarted = q.NegoReviewStartedAt,
                    NegoCompleted = q.NegoReviewCompletedAt,
                    FollowUpFirst = c?.FirstFollowUpAt,
                    FollowUpLast = c?.LastFollowUpAt,
                    Won = c?.WonAt,
                    Lost = c?.LostAt,
                    ProcurementType = q.ProcurementType ?? "",
                    QuotationSource = string.IsNullOrWhiteSpace(q.OriginalPrompt) ? "Manual" : "AI-assisted",
                    QuotationNo = q.QuotationNumber,
                    QuotationDate = q.CreatedAt,
                    SalesAmount = q.GrandTotal,
                    // Grand total = materials + tax + labor, so tax is the remainder.
                    Tax = Math.Max(0, q.GrandTotal - q.MaterialsTotal - q.LaborTotal),
                    EndorsedBy = q.EndorsedBy ?? "",
                    EndorsementDate = q.EndorsementDate,
                    Notes = q.Notes ?? ""
                });
            }
            return rows;
        }

        /* Who raised each quotation. There is no salesperson column, so it comes
           from the audit trail: the "Created" entry's user, or — for quotations
           created before creation was attributed — the first named user to
           touch it. */
        private async Task<Dictionary<int, string>> SalesOwnersAsync(List<int> ids)
        {
            var keys = ids.Select(i => i.ToString()).ToList();
            var entries = await _context.AuditLogs
                .AsNoTracking()
                .Where(a => a.EntityType == "Quotation" && keys.Contains(a.EntityId) && a.ChangedBy != "system")
                .OrderBy(a => a.ChangedAt)
                .Select(a => new { a.EntityId, a.Action, a.ChangedBy })
                .ToListAsync();

            var result = new Dictionary<int, string>();
            foreach (var g in entries.GroupBy(e => e.EntityId))
            {
                var pick = g.FirstOrDefault(e => e.Action == "Created") ?? g.First();
                if (int.TryParse(g.Key, out var id)) result[id] = pick.ChangedBy;
            }
            return result;
        }

        // ── Excel ───────────────────────────────────────────────────────────

        private record Col(string Header, Func<ProjectRow, object?> Value, double Width, string Kind = "text");
        private record Group(string Name, string Dark, string Light, Col[] Cols);

        // Kind: text | date | money | int. Colours: header band (Dark) and the
        // column-header tint (Light) per group.
        private static readonly Group[] Groups =
        {
            new("Project Information", "#1B2F4C", "#DBE4F3", new Col[]
            {
                new("NO.", r => r.No, 6, "int"),
                new("STATUS", r => r.Status, 10),
                new("DATE", r => r.Date, 12, "date"),
                new("SR-No", r => r.SrNo, 11),
                new("Project Title", r => r.ProjectTitle, 30),
                new("Client Name", r => r.ClientName, 24),
                new("Project Address", r => r.ProjectAddress, 28),
                new("Project Type", r => r.ProjectType, 16)
            }),
            new("Sales Tracking", "#3A598F", "#E2E9F5", new Col[]
            {
                new("Sales Owner", r => r.SalesOwner, 14),
                new("Pipeline", r => r.Pipeline, 14),
                new("Turn-Around Time (in Days)", r => r.TurnAroundDays, 13, "int"),
                new("Lead Date", r => r.LeadDate, 12, "date")
            }),
            new("Site Survey", "#0F766E", "#D5EFEC", new Col[]
            {
                new("Site Survey Endorsed", r => r.SiteSurveyEndorsed, 13, "date"),
                new("Site Survey Completed", r => r.SiteSurveyCompleted, 13, "date")
            }),
            new("Engineering Design", "#6D28D9", "#EDE5FC", new Col[]
            {
                new("Eng'g Design Endorsed", r => r.EngDesignEndorsed, 13, "date"),
                new("Eng'g Design Completed", r => r.EngDesignCompleted, 13, "date")
            }),
            new("RFQ / BOM", "#B45309", "#FBEBD5", new Col[]
            {
                new("RFQ / BOM Endorsed", r => r.RfqBomEndorsed, 13, "date"),
                new("RFQ / BOM Completed", r => r.RfqBomCompleted, 13, "date")
            }),
            new("Quotation", "#C2410C", "#FDE4D3", new Col[]
            {
                new("Quote Endorsed", r => r.QuoteEndorsed, 13, "date"),
                new("Quote Submitted", r => r.QuoteSubmitted, 13, "date")
            }),
            new("Negotiation & Review", "#BE185D", "#FBE0EC", new Col[]
            {
                new("Nego/Review Started", r => r.NegoStarted, 13, "date"),
                new("Nego/Review Completed", r => r.NegoCompleted, 13, "date")
            }),
            new("Follow-up", "#4D7C0F", "#E5F1D3", new Col[]
            {
                new("Follow-up 1st", r => r.FollowUpFirst, 13, "date"),
                new("Follow-up Last", r => r.FollowUpLast, 13, "date")
            }),
            new("Sales Outcome", "#15803D", "#D8F0DF", new Col[]
            {
                new("Won", r => r.Won, 12, "date"),
                new("Lost", r => r.Lost, 12, "date")
            }),
            new("Procurement & Financials", "#1D4ED8", "#DCE6FB", new Col[]
            {
                new("Procurement Type", r => r.ProcurementType, 15),
                new("Quotation Source", r => r.QuotationSource, 13),
                new("Quotation No.", r => r.QuotationNo, 15),
                new("Quotation Date", r => r.QuotationDate, 12, "date"),
                new("Sales Amount", r => r.SalesAmount, 16, "money"),
                new("Tax", r => r.Tax, 13, "money")
            }),
            new("Approval & Notes", "#475569", "#E5E9EF", new Col[]
            {
                new("Endorsed By", r => r.EndorsedBy, 15),
                new("Endorsement Date", r => r.EndorsementDate, 13, "date"),
                new("Remarks/Notes", r => r.Notes, 40)
            })
        };

        private static readonly Dictionary<string, (string Fill, string Font)> StatusColors = new()
        {
            ["Won"] = ("#D8F0DF", "#15803D"),
            ["Lost"] = ("#FCE1E4", "#BE123C"),
            ["Sent"] = ("#DCE6FB", "#1D4ED8"),
            ["Draft"] = ("#EEF1F5", "#475569")
        };

        public async Task<byte[]> BuildProjectsExcelAsync(Range range)
        {
            var rows = await GetProjectRowsAsync(range);
            var cols = Groups.SelectMany(g => g.Cols.Select(c => (Group: g, Col: c))).ToList();
            var lastCol = cols.Count;

            using var wb = new XLWorkbook();
            var ws = wb.Worksheets.Add("Projects");
            ws.Style.Font.FontName = "Calibri";
            ws.Style.Font.FontSize = 10;

            // Title + subtitle.
            var title = ws.Range(1, 1, 1, lastCol).Merge();
            title.Value = "CONVERGE.IT SOLUTIONS — PROJECT LIST";
            title.Style.Font.SetBold().Font.SetFontSize(16).Font.SetFontColor(XLColor.FromHtml("#1B2F4C"));
            title.Style.Alignment.SetVertical(XLAlignmentVerticalValues.Center);
            ws.Row(1).Height = 26;
            var sub = ws.Range(2, 1, 2, lastCol).Merge();
            sub.Value = $"Period: {range.Label}   ·   {rows.Count} project(s)   ·   Generated {DateTime.UtcNow.AddHours(8):MMM d, yyyy h:mm tt} (PHT)";
            sub.Style.Font.SetItalic().Font.SetFontColor(XLColor.FromHtml("#5B7196"));

            // Group band (row 3) and column headers (row 4).
            const int groupRow = 3, headRow = 4, firstData = 5;
            var c0 = 1;
            foreach (var g in Groups)
            {
                var band = ws.Range(groupRow, c0, groupRow, c0 + g.Cols.Length - 1);
                if (g.Cols.Length > 1) band.Merge();
                band.FirstCell().Value = g.Name.ToUpperInvariant();
                band.Style.Fill.SetBackgroundColor(XLColor.FromHtml(g.Dark))
                    .Font.SetBold().Font.SetFontColor(XLColor.White).Font.SetFontSize(10)
                    .Alignment.SetHorizontal(XLAlignmentHorizontalValues.Center)
                    .Alignment.SetVertical(XLAlignmentVerticalValues.Center)
                    .Border.SetOutsideBorder(XLBorderStyleValues.Thin).Border.SetOutsideBorderColor(XLColor.White);

                for (var i = 0; i < g.Cols.Length; i++)
                {
                    var col = g.Cols[i];
                    var cell = ws.Cell(headRow, c0 + i);
                    cell.Value = col.Header;
                    cell.Style.Fill.SetBackgroundColor(XLColor.FromHtml(g.Light))
                        .Font.SetBold().Font.SetFontColor(XLColor.FromHtml(g.Dark))
                        .Alignment.SetHorizontal(XLAlignmentHorizontalValues.Center)
                        .Alignment.SetVertical(XLAlignmentVerticalValues.Center)
                        .Alignment.SetWrapText(true)
                        .Border.SetOutsideBorder(XLBorderStyleValues.Thin).Border.SetOutsideBorderColor(XLColor.FromHtml("#B8C4D6"));
                    ws.Column(c0 + i).Width = col.Width;
                }
                c0 += g.Cols.Length;
            }
            ws.Row(groupRow).Height = 20;
            ws.Row(headRow).Height = 32;
            ws.Cell(headRow, cols.FindIndex(x => x.Col.Header.StartsWith("Turn-Around")) + 1)
                .CreateComment().AddText("Days from Lead Date to Quote Submitted (or to the quotation date when no submission date is recorded).");

            // Data.
            var r = firstData;
            foreach (var row in rows)
            {
                var banded = (r - firstData) % 2 == 1;
                for (var i = 0; i < cols.Count; i++)
                {
                    var (group, col) = cols[i];
                    var cell = ws.Cell(r, i + 1);
                    var v = col.Value(row);
                    switch (v)
                    {
                        case null: break;
                        case DateTime d: cell.Value = d.Date; cell.Style.DateFormat.Format = "mmm d, yyyy"; break;
                        case decimal m: cell.Value = (double)m; cell.Style.NumberFormat.Format = "₱#,##0.00"; break;
                        case int n: cell.Value = n; break;
                        default: cell.Value = v.ToString(); break;
                    }

                    cell.Style.Border.SetOutsideBorder(XLBorderStyleValues.Hair).Border.SetOutsideBorderColor(XLColor.FromHtml("#CCD6E6"))
                        .Alignment.SetVertical(XLAlignmentVerticalValues.Top);
                    if (banded) cell.Style.Fill.SetBackgroundColor(XLColor.FromHtml("#F5F8FC"));
                    if (col.Kind is "date" or "int") cell.Style.Alignment.SetHorizontal(XLAlignmentHorizontalValues.Center);
                    if (col.Kind == "money") cell.Style.Alignment.SetHorizontal(XLAlignmentHorizontalValues.Right);
                    if (col.Header == "Remarks/Notes" || col.Header == "Project Title" || col.Header == "Project Address")
                        cell.Style.Alignment.SetWrapText(true);
                }

                // Emphasis where it carries meaning: status chip, outcome dates, amount.
                var status = ws.Cell(r, cols.FindIndex(x => x.Col.Header == "STATUS") + 1);
                if (StatusColors.TryGetValue(row.Status, out var sc))
                {
                    status.Style.Fill.SetBackgroundColor(XLColor.FromHtml(sc.Fill)).Font.SetBold().Font.SetFontColor(XLColor.FromHtml(sc.Font))
                        .Alignment.SetHorizontal(XLAlignmentHorizontalValues.Center);
                }
                ws.Cell(r, cols.FindIndex(x => x.Col.Header == "Won") + 1).Style.Font.SetFontColor(XLColor.FromHtml("#15803D")).Font.SetBold();
                ws.Cell(r, cols.FindIndex(x => x.Col.Header == "Lost") + 1).Style.Font.SetFontColor(XLColor.FromHtml("#BE123C")).Font.SetBold();
                ws.Cell(r, cols.FindIndex(x => x.Col.Header == "Sales Amount") + 1).Style.Font.SetBold();
                ws.Cell(r, cols.FindIndex(x => x.Col.Header == "Project Title") + 1).Style.Font.SetBold().Font.SetFontColor(XLColor.FromHtml("#1B2F4C"));
                r++;
            }

            // Totals.
            if (rows.Count > 0)
            {
                var label = ws.Range(r, 1, r, 3).Merge();
                label.Value = $"TOTAL ({rows.Count})";
                var amountCol = cols.FindIndex(x => x.Col.Header == "Sales Amount") + 1;
                var taxCol = cols.FindIndex(x => x.Col.Header == "Tax") + 1;
                ws.Cell(r, amountCol).FormulaA1 = $"SUM({ws.Cell(firstData, amountCol).Address}:{ws.Cell(r - 1, amountCol).Address})";
                ws.Cell(r, taxCol).FormulaA1 = $"SUM({ws.Cell(firstData, taxCol).Address}:{ws.Cell(r - 1, taxCol).Address})";
                var totals = ws.Range(r, 1, r, lastCol);
                totals.Style.Fill.SetBackgroundColor(XLColor.FromHtml("#1B2F4C")).Font.SetBold().Font.SetFontColor(XLColor.White);
                ws.Cell(r, amountCol).Style.NumberFormat.Format = "₱#,##0.00";
                ws.Cell(r, taxCol).Style.NumberFormat.Format = "₱#,##0.00";
                ws.Row(r).Height = 20;
            }
            else
            {
                var none = ws.Range(firstData, 1, firstData, lastCol).Merge();
                none.Value = "No projects in this period.";
                none.Style.Font.SetItalic().Font.SetFontColor(XLColor.FromHtml("#5B7196"));
            }

            ws.SheetView.FreezeRows(headRow);
            ws.SheetView.FreezeColumns(5);
            if (rows.Count > 0) ws.Range(headRow, 1, firstData + rows.Count - 1, lastCol).SetAutoFilter();
            ws.PageSetup.PageOrientation = XLPageOrientation.Landscape;
            ws.PageSetup.FitToPages(1, 0);

            using var ms = new MemoryStream();
            wb.SaveAs(ms);
            return ms.ToArray();
        }

        // ── Shared HTML helpers ─────────────────────────────────────────────

        private static string E(string? s) => WebUtility.HtmlEncode(s ?? "");
        private static string Peso(decimal v) => "₱" + v.ToString("N2", CultureInfo.InvariantCulture);
        private static string PesoShort(decimal v) => v >= 1_000_000m
            ? "₱" + (v / 1_000_000m).ToString("0.#", CultureInfo.InvariantCulture) + "M"
            : v >= 1_000m ? "₱" + (v / 1_000m).ToString("0.#", CultureInfo.InvariantCulture) + "K" : "₱" + v.ToString("0", CultureInfo.InvariantCulture);
        private static string D(DateTime? d) => d.HasValue ? d.Value.ToString("MMM d, yyyy", CultureInfo.InvariantCulture) : "";

        // ── Projects table PDF (landscape A3) ───────────────────────────────

        public async Task<byte[]> BuildProjectsPdfAsync(Range range)
        {
            var rows = await GetProjectRowsAsync(range);
            var cols = Groups.SelectMany(g => g.Cols.Select(c => (Group: g, Col: c))).ToList();
            var sb = new StringBuilder();
            sb.Append($@"<!doctype html><html><head><meta charset=""utf-8""><style>
@page {{ size: 16.54in 11.69in; margin: 0; }}
body {{ margin: 0; padding: 18px 18px; font-family: 'Segoe UI', Arial, sans-serif; color: #1B2F4C; }}
h1 {{ font-size: 16px; margin: 0; }} .sub {{ font-size: 10px; color: #5B7196; margin: 2px 0 10px; }}
table {{ border-collapse: collapse; width: 100%; font-size: 7px; }}
th, td {{ border: 1px solid #CCD6E6; padding: 3px 3px; vertical-align: top; }}
thead {{ display: table-header-group; }} tr {{ page-break-inside: avoid; }}
th.g {{ color: #fff; font-size: 7.5px; letter-spacing: .04em; text-align: center; }}
th.c {{ font-size: 6.8px; text-align: center; }}
tbody tr:nth-child(even) td {{ background: #F5F8FC; }}
td.num, td.date {{ text-align: center; white-space: nowrap; }} td.money {{ text-align: right; white-space: nowrap; font-weight: 600; }}
td.st {{ font-weight: 700; text-align: center; }} tfoot td {{ background: #1B2F4C; color: #fff; font-weight: 700; }}
</style></head><body>
<h1>CONVERGE.IT SOLUTIONS — PROJECT LIST</h1>
<div class=""sub"">Period: {E(range.Label)} · {rows.Count} project(s) · Generated {DateTime.UtcNow.AddHours(8):MMM d, yyyy h:mm tt} (PHT)</div>
<table><thead><tr>");
            foreach (var g in Groups)
                sb.Append($@"<th class=""g"" colspan=""{g.Cols.Length}"" style=""background:{g.Dark}"">{E(g.Name.ToUpperInvariant())}</th>");
            sb.Append("</tr><tr>");
            foreach (var (g, c) in cols)
                sb.Append($@"<th class=""c"" style=""background:{g.Light};color:{g.Dark}"">{E(c.Header)}</th>");
            sb.Append("</tr></thead><tbody>");
            foreach (var row in rows)
            {
                sb.Append("<tr>");
                foreach (var (_, c) in cols)
                {
                    var v = c.Value(row);
                    if (c.Header == "STATUS" && StatusColors.TryGetValue(row.Status, out var sc))
                    {
                        sb.Append($@"<td class=""st"" style=""background:{sc.Fill};color:{sc.Font}"">{E(row.Status)}</td>");
                        continue;
                    }
                    var text = v switch
                    {
                        null => "",
                        DateTime d => D(d),
                        decimal m => Peso(m),
                        _ => v.ToString()
                    };
                    var cls = c.Kind == "money" ? "money" : c.Kind == "date" ? "date" : c.Kind == "int" ? "num" : "";
                    var style = c.Header == "Won" ? " style=\"color:#15803D;font-weight:700\"" : c.Header == "Lost" ? " style=\"color:#BE123C;font-weight:700\"" : "";
                    sb.Append($@"<td class=""{cls}""{style}>{E(text)}</td>");
                }
                sb.Append("</tr>");
            }
            if (rows.Count == 0)
                sb.Append($@"<tr><td colspan=""{cols.Count}"" style=""text-align:center;font-style:italic;color:#5B7196"">No projects in this period.</td></tr>");
            sb.Append("</tbody>");
            if (rows.Count > 0)
            {
                var amountIdx = cols.FindIndex(x => x.Col.Header == "Sales Amount");
                sb.Append($@"<tfoot><tr><td colspan=""{amountIdx}"">TOTAL ({rows.Count})</td><td class=""money"">{Peso(rows.Sum(x => x.SalesAmount))}</td><td class=""money"">{Peso(rows.Sum(x => x.Tax))}</td><td colspan=""{cols.Count - amountIdx - 2}""></td></tr></tfoot>");
            }
            sb.Append("</table></body></html>");
            return await _pdf.RenderHtmlAsync(sb.ToString(), "16.54in", "11.69in");
        }

        // ── Presentation (16:9 slides) ──────────────────────────────────────

        public async Task<byte[]> BuildPresentationAsync(Range range, string preparedBy)
        {
            var projects = await GetProjectRowsAsync(range);

            // Booked outcomes are dated by the quotation's UpdatedAt — the moment
            // it was approved or rejected — the same convention the analytics use.
            var decided = await _context.Quotations.AsNoTracking().Include(q => q.Client).Include(q => q.SalesOrder)
                .Where(q => (q.Status == QuotationStatus.Approved || q.Status == QuotationStatus.Rejected)
                            && q.UpdatedAt >= range.From && q.UpdatedAt < range.ToExclusive)
                .ToListAsync();
            var won = decided.Where(q => q.Status == QuotationStatus.Approved).OrderByDescending(q => q.GrandTotal).ToList();
            var lost = decided.Where(q => q.Status == QuotationStatus.Rejected).OrderByDescending(q => q.GrandTotal).ToList();
            var wonOwners = await SalesOwnersAsync(won.Select(q => q.Id).ToList());

            var newClients = await _context.Clients.AsNoTracking()
                .Where(c => c.CreatedAt >= range.From && c.CreatedAt < range.ToExclusive)
                .OrderBy(c => c.CreatedAt)
                .Select(c => new
                {
                    c.Name, c.Stage, c.CreatedAt,
                    Value = c.Quotations.OrderByDescending(q => q.CreatedAt).Select(q => (decimal?)q.GrandTotal).FirstOrDefault()
                })
                .ToListAsync();

            // Pipeline right now (a snapshot, not range-bound): open quotations.
            var openQuotes = await _context.Quotations.AsNoTracking().Include(q => q.Client)
                .Where(q => q.Status == QuotationStatus.Draft || q.Status == QuotationStatus.Sent)
                .OrderByDescending(q => q.GrandTotal)
                .ToListAsync();
            var pendingApproval = openQuotes.Where(q => q.ApprovalState == QuotationApprovalState.Pending).ToList();

            var stageRows = await _context.Clients.AsNoTracking()
                .Select(c => new
                {
                    c.Stage,
                    Value = c.Quotations.OrderByDescending(q => q.CreatedAt).Select(q => (decimal?)q.GrandTotal).FirstOrDefault() ?? 0m
                })
                .ToListAsync();
            string[] boardOrder = { "Leads", "Site Survey", "Eng'g Design", "RFQ / Quote", "Endorsed", "Started", "Nego / Review", "Follow-up", "Won", "Lost" };
            // Every board column, empty ones included, so the slide reads as the board.
            var stages = boardOrder
                .Select(label => new
                {
                    Label = label,
                    Count = stageRows.Count(x => StageLabel(x.Stage) == label),
                    Value = stageRows.Where(x => StageLabel(x.Stage) == label).Sum(x => x.Value)
                })
                .ToList();

            /* Loss reasons have no column of their own: the board's Lost dialog
               appends the reason to the StageChanged audit entry, as
               "Stage changed from X to Lost — <reason>". */
            var lostEntries = await _context.AuditLogs.AsNoTracking()
                .Where(a => a.EntityType == "Client" && a.Action == "StageChanged" && a.NewValue == "Lost"
                            && a.ChangedAt >= range.From && a.ChangedAt < range.ToExclusive && a.Details != null)
                .Select(a => a.Details!)
                .ToListAsync();
            var lossReasons = lostEntries
                .Select(d => d.Contains(" — ") ? d[(d.LastIndexOf(" — ", StringComparison.Ordinal) + 3)..].Trim() : "")
                .Where(r => r.Length > 0)
                .GroupBy(r => r, StringComparer.OrdinalIgnoreCase)
                .Select(g => new { Reason = g.Key, Count = g.Count() })
                .OrderByDescending(g => g.Count)
                .Take(6)
                .ToList();

            var wonValue = won.Sum(q => q.GrandTotal);
            var lostValue = lost.Sum(q => q.GrandTotal);
            var winRate = won.Count + lost.Count > 0 ? (double)won.Count / (won.Count + lost.Count) : (double?)null;
            var quotedValue = projects.Sum(p => p.SalesAmount);

            // Monthly series across the range.
            var months = new List<DateTime>();
            for (var m = new DateTime(range.From.Year, range.From.Month, 1); m < range.ToExclusive; m = m.AddMonths(1)) months.Add(m);
            if (months.Count > 24) months = months.Skip(months.Count - 24).ToList();
            var monthly = months.Select(m => new
            {
                Label = m.ToString(months.Count > 12 ? "MMM yy" : "MMM", CultureInfo.InvariantCulture),
                Quoted = projects.Where(p => p.Date.Year == m.Year && p.Date.Month == m.Month).Sum(p => p.SalesAmount),
                Won = won.Where(q => q.UpdatedAt.Year == m.Year && q.UpdatedAt.Month == m.Month).Sum(q => q.GrandTotal),
                Lost = lost.Where(q => q.UpdatedAt.Year == m.Year && q.UpdatedAt.Month == m.Month).Sum(q => q.GrandTotal),
                Count = projects.Count(p => p.Date.Year == m.Year && p.Date.Month == m.Month)
            }).ToList();

            var topClients = won.GroupBy(q => q.Client?.Name ?? "—")
                .Select(g => new { Name = g.Key, Value = g.Sum(q => q.GrandTotal), Count = g.Count() })
                .OrderByDescending(x => x.Value).Take(8).ToList();
            var topPeople = won.GroupBy(q => wonOwners.TryGetValue(q.Id, out var o) ? o : "Unattributed")
                .Select(g => new { Name = g.Key, Value = g.Sum(q => q.GrandTotal), Count = g.Count() })
                .OrderByDescending(x => x.Value).Take(6).ToList();

            // ── Render ──
            var slides = new List<string>();
            var logo = _pdf.LogoDataUri;
            string Slide(string title, string body, string? kicker = null) => $@"
<section class=""slide"">
  <header><div><div class=""kicker"">{E(kicker ?? range.Label)}</div><h2>{E(title)}</h2></div>{(logo != "" ? $@"<img src=""{logo}"" alt="""">" : "")}</header>
  <div class=""body"">{body}</div>
  <footer><span>Converge.IT Solutions · Sales Report</span><span class=""pg""></span></footer>
</section>";

            string Kpi(string label, string value, string? note = null, string tone = "") =>
                $@"<div class=""kpi {tone}""><div class=""kl"">{E(label)}</div><div class=""kv"">{E(value)}</div>{(note != null ? $@"<div class=""kn"">{E(note)}</div>" : "")}</div>";

            string HBars<T>(IEnumerable<T> items, Func<T, string> label, Func<T, decimal> value, Func<T, string> right, string color)
            {
                var list = items.ToList();
                if (list.Count == 0) return @"<p class=""empty"">Nothing in this period.</p>";
                var max = Math.Max(1m, list.Max(value));
                var sbb = new StringBuilder(@"<div class=""hbars"">");
                foreach (var it in list)
                {
                    var pct = (double)(value(it) / max) * 100;
                    sbb.Append($@"<div class=""hb""><div class=""hl"">{E(label(it))}</div><div class=""ht""><div class=""hf"" style=""width:{Math.Max(1.5, pct).ToString("0.0", CultureInfo.InvariantCulture)}%;background:{color}""></div></div><div class=""hr"">{E(right(it))}</div></div>");
                }
                return sbb.Append("</div>").ToString();
            }

            string Table(string[] heads, IEnumerable<string[]> body, string[]? align = null)
            {
                var sbt = new StringBuilder(@"<table class=""t""><thead><tr>");
                for (var i = 0; i < heads.Length; i++) sbt.Append($@"<th class=""{(align != null ? align[i] : "")}"">{E(heads[i])}</th>");
                sbt.Append("</tr></thead><tbody>");
                var any = false;
                foreach (var row in body)
                {
                    any = true;
                    sbt.Append("<tr>");
                    for (var i = 0; i < row.Length; i++) sbt.Append($@"<td class=""{(align != null ? align[i] : "")}"">{row[i]}</td>");
                    sbt.Append("</tr>");
                }
                if (!any) sbt.Append($@"<tr><td colspan=""{heads.Length}"" class=""empty"">Nothing in this period.</td></tr>");
                return sbt.Append("</tbody></table>").ToString();
            }

            // 1. Cover
            slides.Add($@"
<section class=""slide cover"">
  {(logo != "" ? $@"<img class=""cl"" src=""{logo}"" alt="""">" : "")}
  <div class=""ct"">
    <div class=""kicker"">Sales Report</div>
    <h1>Sales Performance &amp; Project Review</h1>
    <p class=""period"">{E(range.Label)}</p>
    <p class=""meta"">Prepared by {E(preparedBy)} · {DateTime.UtcNow.AddHours(8):MMMM d, yyyy}</p>
  </div>
  <div class=""band""></div>
</section>");

            // 2. Executive summary
            slides.Add(Slide("Executive summary", $@"
<div class=""kpis"">
  {Kpi("Projects quoted", projects.Count.ToString(), PesoShort(quotedValue) + " quoted")}
  {Kpi("Won", won.Count.ToString(), Peso(wonValue), "good")}
  {Kpi("Lost", lost.Count.ToString(), Peso(lostValue), "bad")}
  {Kpi("Win rate", winRate.HasValue ? $"{winRate.Value * 100:0}%" : "—", "won ÷ (won + lost)")}
  {Kpi("New clients", newClients.Count.ToString(), "added in period")}
  {Kpi("Open pipeline", PesoShort(openQuotes.Sum(q => q.GrandTotal)), $"{openQuotes.Count} open quotation(s) today")}
  {Kpi("Awaiting approval", pendingApproval.Count.ToString(), PesoShort(pendingApproval.Sum(q => q.GrandTotal)), pendingApproval.Count > 0 ? "warn" : "")}
  {Kpi("Average deal won", won.Count > 0 ? PesoShort(wonValue / won.Count) : "—", won.Count > 0 ? $"largest {PesoShort(won.Max(q => q.GrandTotal))}" : null)}
</div>
<h3 class=""hh"">Highlights</h3>
<div class=""hl4"">
  <div><span>Largest deal won</span><b>{(won.Count > 0 ? E($"{won[0].QuotationNumber} · {won[0].Client?.Name}") : "—")}</b><em>{(won.Count > 0 ? Peso(won[0].GrandTotal) : "")}</em></div>
  <div><span>Biggest client</span><b>{(topClients.Count > 0 ? E(topClients[0].Name) : "—")}</b><em>{(topClients.Count > 0 ? Peso(topClients[0].Value) : "")}</em></div>
  <div><span>Busiest month</span><b>{(monthly.Count > 0 && monthly.Max(m => m.Count) > 0 ? E(monthly.OrderByDescending(m => m.Count).First().Label) : "—")}</b><em>{(monthly.Count > 0 && monthly.Max(m => m.Count) > 0 ? $"{monthly.Max(m => m.Count)} quotation(s)" : "")}</em></div>
  <div><span>Top salesperson</span><b>{(topPeople.Count > 0 ? E(topPeople[0].Name) : "—")}</b><em>{(topPeople.Count > 0 ? PesoShort(topPeople[0].Value) + " won" : "")}</em></div>
</div>
<p class=""note"">Won / lost are dated when the quotation was decided; “projects quoted” counts quotations created in the period. Pipeline and approval figures are as of today.</p>"));

            // 3. Monthly trend (inline SVG grouped bars)
            {
                var max = Math.Max(1m, monthly.Count == 0 ? 1m : monthly.Max(m => Math.Max(m.Quoted, Math.Max(m.Won, m.Lost))));
                const int W = 1120, H = 400, padL = 70, padB = 40, padT = 14;
                var plotW = W - padL - 10; var plotH = H - padB - padT;
                var n = Math.Max(1, monthly.Count);
                var slot = (double)plotW / n; var bw = Math.Min(28, slot / 4);
                var svg = new StringBuilder($@"<svg width=""{W}"" height=""{H}"" viewBox=""0 0 {W} {H}"" xmlns=""http://www.w3.org/2000/svg"" font-family=""Segoe UI, Arial"" font-size=""12"">");
                for (var i = 0; i <= 4; i++)
                {
                    var y = padT + plotH - plotH * i / 4.0;
                    svg.Append($@"<line x1=""{padL}"" x2=""{W - 10}"" y1=""{y:0.0}"" y2=""{y:0.0}"" stroke=""#E4EAF3""/><text x=""{padL - 8}"" y=""{y + 4:0.0}"" text-anchor=""end"" fill=""#64788F"">{E(PesoShort(max * i / 4))}</text>");
                }
                for (var i = 0; i < monthly.Count; i++)
                {
                    var m = monthly[i];
                    var cx = padL + slot * i + slot / 2;
                    void Bar(decimal v, double offset, string color)
                    {
                        var h = (double)(v / max) * plotH;
                        svg.Append($@"<rect x=""{cx + offset:0.0}"" y=""{padT + plotH - h:0.0}"" width=""{bw:0.0}"" height=""{Math.Max(0, h):0.0}"" fill=""{color}"" rx=""2""/>");
                    }
                    Bar(m.Quoted, -bw * 1.5 - 2, "#3A598F");
                    Bar(m.Won, -bw / 2, "#16A34A");
                    Bar(m.Lost, bw / 2 + 2, "#E11D48");
                    svg.Append($@"<text x=""{cx:0.0}"" y=""{H - 18}"" text-anchor=""middle"" fill=""#1B2F4C"">{E(m.Label)}</text><text x=""{cx:0.0}"" y=""{H - 4}"" text-anchor=""middle"" fill=""#64788F"" font-size=""10"">{m.Count} quote(s)</text>");
                }
                svg.Append("</svg>");
                slides.Add(Slide("Monthly trend", $@"
<div class=""legend""><span><i style=""background:#3A598F""></i>Quoted</span><span><i style=""background:#16A34A""></i>Won</span><span><i style=""background:#E11D48""></i>Lost</span></div>
<div class=""chart"">{svg}</div>"));
            }

            // 4. Pipeline by stage + 5. Won vs lost
            slides.Add(Slide("Pipeline by stage (today)", $@"
<div class=""two"">
  <div><h3>Clients per stage</h3>{HBars(stages, s => s.Label, s => s.Count, s => $"{s.Count} client(s)", "#3A598F")}</div>
  <div><h3>Opportunity value per stage</h3>{HBars(stages, s => s.Label, s => s.Value, s => PesoShort(s.Value), "#F97316")}</div>
</div>"));

            slides.Add(Slide("Won vs lost", $@"
<div class=""kpis three"">
  {Kpi("Won", $"{won.Count} · {PesoShort(wonValue)}", null, "good")}
  {Kpi("Lost", $"{lost.Count} · {PesoShort(lostValue)}", null, "bad")}
  {Kpi("Win rate", winRate.HasValue ? $"{winRate.Value * 100:0}%" : "—")}
</div>
<div class=""two"">
  <div><h3>Largest deals lost</h3>{Table(new[] { "Quotation", "Client", "Amount" }, lost.Take(6).Select(q => new[] { E(q.QuotationNumber), E(q.Client?.Name), Peso(q.GrandTotal) }), new[] { "", "", "r" })}</div>
  <div><h3>Why deals were lost</h3>{HBars(lossReasons, x => x.Reason, x => x.Count, x => $"{x.Count}", "#E11D48")}</div>
</div>"));

            // 6. Top sales
            slides.Add(Slide("Top sales", $@"
<div class=""two"">
  <div><h3>Largest deals won</h3>{Table(new[] { "Quotation", "Client", "Amount" }, won.Take(8).Select(q => new[] { E(q.QuotationNumber), E(q.Client?.Name), $"<b>{Peso(q.GrandTotal)}</b>" }), new[] { "", "", "r" })}</div>
  <div><h3>Top salespeople (won value)</h3>{HBars(topPeople, x => x.Name, x => x.Value, x => $"{PesoShort(x.Value)} · {x.Count}", "#16A34A")}</div>
</div>"));

            // 7. Largest client revenue
            slides.Add(Slide("Largest client revenue", $@"
{HBars(topClients, x => x.Name, x => x.Value, x => $"{Peso(x.Value)} · {x.Count} deal(s)", "#1B2F4C")}
<p class=""note"">Revenue = approved (won) quotations booked in the period.</p>"));

            // 8. New clients
            slides.Add(Slide($"New clients ({newClients.Count})", Table(
                new[] { "Client", "Added", "Stage", "Current opportunity" },
                newClients.Take(14).Select(c => new[] { $"<b>{E(c.Name)}</b>", D(c.CreatedAt), E(StageLabel(c.Stage)), c.Value.HasValue ? Peso(c.Value.Value) : "<span class=\"mut\">No quote yet</span>" }),
                new[] { "", "", "", "r" }) + (newClients.Count > 14 ? $@"<p class=""note"">+{newClients.Count - 14} more.</p>" : "")));

            // 9. Approved projects
            slides.Add(Slide($"Approved projects ({won.Count})", Table(
                new[] { "Quotation", "Project", "Client", "Approved", "Sales order", "Amount" },
                won.OrderByDescending(q => q.UpdatedAt).Take(13).Select(q => new[]
                {
                    E(q.QuotationNumber), E(q.QuotationName), E(q.Client?.Name), D(q.UpdatedAt),
                    q.SalesOrder != null ? E(q.SalesOrder.OrderNumber) : "<span class=\"mut\">—</span>", $"<b>{Peso(q.GrandTotal)}</b>"
                }),
                new[] { "", "", "", "", "", "r" }) + (won.Count > 13 ? $@"<p class=""note"">+{won.Count - 13} more.</p>" : "")));

            // 10. Pending & open work
            slides.Add(Slide("Pending & open quotations (today)", $@"
<div class=""two"">
  <div><h3>Awaiting approval ({pendingApproval.Count})</h3>{Table(new[] { "Quotation", "Client", "Amount" }, pendingApproval.Take(7).Select(q => new[] { E(q.QuotationNumber), E(q.Client?.Name), Peso(q.GrandTotal) }), new[] { "", "", "r" })}</div>
  <div><h3>Largest open quotations ({openQuotes.Count})</h3>{Table(new[] { "Quotation", "Client", "Status", "Amount" }, openQuotes.Take(7).Select(q => new[] { E(q.QuotationNumber), E(q.Client?.Name), E(StatusLabel(q.Status)), Peso(q.GrandTotal) }), new[] { "", "", "", "r" })}</div>
</div>"));

            // 11+. Project list, paginated
            const int perSlide = 13;
            var pages = Math.Max(1, (int)Math.Ceiling(projects.Count / (double)perSlide));
            for (var pIdx = 0; pIdx < pages; pIdx++)
            {
                var chunk = projects.Skip(pIdx * perSlide).Take(perSlide);
                var title = pages > 1 ? $"Project list ({pIdx + 1}/{pages})" : $"Project list ({projects.Count})";
                slides.Add(Slide(title, Table(
                    new[] { "No.", "Date", "Quotation", "Project", "Client", "Owner", "Pipeline", "Status", "Amount" },
                    chunk.Select(p => new[]
                    {
                        p.No.ToString(), D(p.Date), E(p.QuotationNo), E(p.ProjectTitle), E(p.ClientName), E(p.SalesOwner),
                        E(p.Pipeline), $@"<span class=""chip {p.Status.ToLowerInvariant()}"">{E(p.Status)}</span>", Peso(p.SalesAmount)
                    }),
                    new[] { "c", "", "", "", "", "", "", "c", "r" })));
            }

            var html = $@"<!doctype html><html><head><meta charset=""utf-8""><style>{DeckCss}</style></head><body>{string.Join("", slides)}</body></html>";
            return await _pdf.RenderHtmlAsync(html, "13.333in", "7.5in");
        }

        // 1280 × 720 CSS px per slide = 13.333in × 7.5in at 96 dpi.
        private const string DeckCss = @"
@page { size: 13.333in 7.5in; margin: 0; }
* { box-sizing: border-box; }
body { margin: 0; font-family: 'Segoe UI', Arial, sans-serif; color: #1B2F4C; counter-reset: pg; }
.slide { width: 1280px; height: 720px; position: relative; overflow: hidden; page-break-after: always; background: #fff; padding: 36px 56px 54px; counter-increment: pg; }
.slide:last-child { page-break-after: auto; }
.slide header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 3px solid #F97316; padding-bottom: 12px; margin-bottom: 22px; }
.slide header img { height: 44px; }
.kicker { font-size: 13px; font-weight: 700; letter-spacing: .14em; text-transform: uppercase; color: #F97316; }
h2 { font-size: 34px; margin: 4px 0 0; }
h3 { font-size: 15px; margin: 0 0 10px; color: #3A598F; text-transform: uppercase; letter-spacing: .06em; }
footer { position: absolute; left: 56px; right: 56px; bottom: 18px; display: flex; justify-content: space-between; font-size: 11px; color: #64788F; }
footer .pg::after { content: counter(pg); }
.cover { padding: 0; background: linear-gradient(135deg, #1B2F4C 0%, #2B446B 60%, #3A598F 100%); color: #fff; }
.cover .cl { position: absolute; top: 48px; left: 64px; height: 64px; background: #fff; padding: 8px 12px; border-radius: 6px; }
.cover .ct { position: absolute; left: 64px; top: 230px; right: 64px; }
.cover .kicker { color: #FDBA74; }
.cover h1 { font-size: 56px; margin: 10px 0 14px; line-height: 1.05; }
.cover .period { font-size: 26px; margin: 0; color: #DBE4F3; }
.cover .meta { font-size: 15px; margin-top: 26px; color: #9AABC4; }
.cover .band { position: absolute; left: 0; right: 0; bottom: 0; height: 14px; background: #F97316; }
.kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 16px; }
.kpis.three { grid-template-columns: repeat(3, 1fr); margin-bottom: 22px; }
.kpi { border: 1px solid #CCD6E6; border-top: 5px solid #3A598F; padding: 16px 18px; background: #F7F9FC; }
.kpi.good { border-top-color: #16A34A; } .kpi.bad { border-top-color: #E11D48; } .kpi.warn { border-top-color: #F97316; }
.kl { font-size: 12px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: #64788F; }
.kv { font-size: 34px; font-weight: 700; margin-top: 6px; }
.kn { font-size: 13px; color: #5B7196; margin-top: 4px; }
.hh { margin-top: 26px; }
.hl4 { display: grid; grid-template-columns: repeat(4, 1fr); gap: 16px; }
.hl4 div { border-left: 4px solid #F97316; padding: 6px 0 6px 14px; display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.hl4 span { font-size: 12px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: #64788F; }
.hl4 b { font-size: 18px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hl4 em { font-style: normal; font-size: 14px; color: #2B446B; }
.note { font-size: 12px; color: #64788F; font-style: italic; margin-top: 18px; }
.two { display: grid; grid-template-columns: 1fr 1fr; gap: 40px; }
.legend { display: flex; gap: 22px; font-size: 13px; margin-bottom: 8px; } .legend i { display: inline-block; width: 12px; height: 12px; margin-right: 6px; vertical-align: -1px; }
.hbars { display: flex; flex-direction: column; gap: 10px; }
.hb { display: grid; grid-template-columns: 200px 1fr 170px; align-items: center; gap: 12px; font-size: 14px; }
.hl { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-weight: 600; }
.ht { background: #EEF2F8; height: 18px; } .hf { height: 100%; }
.hr { text-align: right; color: #2B446B; font-variant-numeric: tabular-nums; white-space: nowrap; }
.t { width: 100%; border-collapse: collapse; font-size: 13px; }
.t th { background: #1B2F4C; color: #fff; text-align: left; padding: 8px 10px; font-size: 11.5px; letter-spacing: .05em; text-transform: uppercase; }
.t td { padding: 7px 10px; border-bottom: 1px solid #E4EAF3; vertical-align: top; }
.t tbody tr:nth-child(even) td { background: #F5F8FC; }
.t .r { text-align: right; white-space: nowrap; } .t .c { text-align: center; }
.empty, .mut { color: #64788F; font-style: italic; }
.chip { display: inline-block; padding: 2px 8px; font-size: 11px; font-weight: 700; border-radius: 10px; }
.chip.won { background: #D8F0DF; color: #15803D; } .chip.lost { background: #FCE1E4; color: #BE123C; }
.chip.sent { background: #DCE6FB; color: #1D4ED8; } .chip.draft { background: #EEF1F5; color: #475569; }
";
    }
}
