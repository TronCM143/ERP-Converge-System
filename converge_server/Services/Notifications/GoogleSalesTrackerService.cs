using Google.Apis.Auth.OAuth2;
using Google.Apis.Services;
using Google.Apis.Sheets.v4;
using Google.Apis.Sheets.v4.Data;
using converge_server.Models.Entities;
using converge_server.Services.Interfaces;

namespace converge_server.Services.Notifications
{
    public class GoogleSalesTrackerService : ISalesTrackerService
    {
        private readonly string? _spreadsheetId;
        private readonly string _sheetName;
        // Automatic sync on quotation create / edit / milestone change. OFF unless
        // GoogleSheets:SalesTrackerAutoSync is true — turned off at the user's
        // request (2026-10-19, "for now"); the hooks stay in QuotationService.
        private readonly bool _autoSync;
        private readonly string? _keyFilePath;
        private readonly ILogger<GoogleSalesTrackerService> _logger;

        public GoogleSalesTrackerService(
            IConfiguration configuration,
            IHostEnvironment env,
            ILogger<GoogleSalesTrackerService> logger)
        {
            _spreadsheetId = configuration["GoogleSheets:SalesTrackerSpreadsheetId"];
            _sheetName = configuration["GoogleSheets:SalesTrackerSheetName"] ?? "Sales Tracker";
            _autoSync = configuration.GetValue("GoogleSheets:SalesTrackerAutoSync", false);
            _logger = logger;

            var configuredPath = configuration["GoogleSheets:ServiceAccountKeyPath"];
            _keyFilePath = string.IsNullOrWhiteSpace(configuredPath)
                ? null
                : Path.IsPathRooted(configuredPath)
                    ? configuredPath
                    : Path.Combine(env.ContentRootPath, configuredPath);
        }

        public async Task<bool> SyncQuotationAsync(Quotation quotation, Client client)
        {
            if (!_autoSync)
            {
                _logger.LogDebug("Sales tracker auto-sync is off; skipping quotation {QuotationNumber}.", quotation.QuotationNumber);
                return false;
            }

            if (string.IsNullOrWhiteSpace(_spreadsheetId) ||
                _keyFilePath == null ||
                !File.Exists(_keyFilePath))
            {
                _logger.LogWarning(
                    "Sales tracker is not configured (spreadsheet ID or service-account key is missing). Skipping quotation {QuotationNumber}.",
                    quotation.QuotationNumber);
                return false;
            }

            try
            {
                GoogleCredential credential;
                await using (var stream = new FileStream(_keyFilePath, FileMode.Open, FileAccess.Read))
                {
                    credential = GoogleCredential
                        .FromStream(stream)
                        .CreateScoped(SheetsService.Scope.Spreadsheets);
                }

                using var sheetsService = new SheetsService(new BaseClientService.Initializer
                {
                    HttpClientInitializer = credential,
                    ApplicationName = "Converge"
                });

                static string FormatDate(DateTime? value) => value?.ToString("yyyy-MM-dd") ?? "";

                var completedAt = client.WonAt ?? client.LostAt ?? DateTime.UtcNow;
                var turnAroundDays = Math.Max(0, (int)(completedAt - client.CreatedAt).TotalDays);
                var tax = quotation.GrandTotal - quotation.MaterialsTotal - quotation.LaborTotal;
                var row = new List<object>
                {
                    "=ROW()-1", // NO.
                    quotation.Status.ToString(),
                    quotation.CreatedAt.ToString("yyyy-MM-dd"),
                    quotation.ServiceRequestNumber,
                    quotation.QuotationName,
                    client.Name,
                    client.Address,
                    quotation.ProjectType ?? "",
                    "", // SALES OWNER is not currently stored.
                    client.Stage.ToString(),
                    turnAroundDays,
                    client.CreatedAt.ToString("yyyy-MM-dd"),
                    // Milestones are per project: this quotation's own dates.
                    FormatDate(quotation.SiteSurveyCompletedAt),
                    FormatDate(quotation.EngineeringDesignEndorsedAt),
                    FormatDate(quotation.EngineeringDesignCompletedAt),
                    FormatDate(quotation.SiteSurveyEndorsedAt),
                    FormatDate(quotation.RfqBomEndorsedAt),
                    FormatDate(quotation.RfqBomCompletedAt),
                    FormatDate(quotation.QuoteEndorsedAt),
                    FormatDate(quotation.QuoteSubmittedAt),
                    FormatDate(quotation.NegoReviewStartedAt),
                    FormatDate(quotation.NegoReviewCompletedAt),
                    FormatDate(client.FirstFollowUpAt),
                    FormatDate(client.LastFollowUpAt),
                    FormatDate(client.WonAt),
                    FormatDate(client.LostAt),
                    quotation.ProcurementType ?? "",
                    "", // Quotation Source is not currently stored.
                    quotation.QuotationNumber,
                    quotation.CreatedAt.ToString("yyyy-MM-dd"),
                    quotation.GrandTotal,
                    tax,
                    quotation.EndorsedBy ?? "",
                    FormatDate(quotation.EndorsementDate),
                    quotation.Notes ?? ""
                };

                var quotedSheetName = $"'{_sheetName.Replace("'", "''")}'";
                var existing = await sheetsService.Spreadsheets.Values.Get(
                    _spreadsheetId,
                    $"{quotedSheetName}!AC:AC").ExecuteAsync();
                var rowIndex = existing.Values?
                    .Select((values, index) => new { values, index })
                    .FirstOrDefault(x => x.values.Count > 0 &&
                        string.Equals(x.values[0]?.ToString(), quotation.QuotationNumber, StringComparison.OrdinalIgnoreCase))?
                    .index + 1;

                if (rowIndex.HasValue)
                {
                    var update = sheetsService.Spreadsheets.Values.Update(
                        new ValueRange { Values = new List<IList<object>> { row } },
                        _spreadsheetId,
                        $"{quotedSheetName}!A{rowIndex}:AI{rowIndex}");
                    update.ValueInputOption = SpreadsheetsResource.ValuesResource.UpdateRequest.ValueInputOptionEnum.USERENTERED;
                    await update.ExecuteAsync();
                }
                else
                {
                    var appendRequest = sheetsService.Spreadsheets.Values.Append(
                        new ValueRange { Values = new List<IList<object>> { row } },
                        _spreadsheetId,
                        $"{quotedSheetName}!A:AI");
                    appendRequest.ValueInputOption = SpreadsheetsResource.ValuesResource.AppendRequest.ValueInputOptionEnum.USERENTERED;
                    appendRequest.InsertDataOption = SpreadsheetsResource.ValuesResource.AppendRequest.InsertDataOptionEnum.INSERTROWS;
                    await appendRequest.ExecuteAsync();
                }

                return true;
            }
            catch (Exception ex)
            {
                _logger.LogError(
                    ex,
                    "Failed to append quotation {QuotationNumber} to the sales tracker.",
                    quotation.QuotationNumber);
                return false;
            }
        }
    }
}