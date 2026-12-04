using System.Globalization;
using System.Net;
using System.Text;
using converge_server.Data;
using converge_server.Models.DTOs.PurchaseOrder;
using converge_server.Models.Entities;
using converge_server.Services.Interfaces;
using Microsoft.EntityFrameworkCore;

namespace converge_server.Services.PurchaseOrders
{
    /* The RFQ / purchase order document sent to vendors. Same house style as
       the purchase request PDF (logo band, blue headings), titled "Request for
       Quotation" until the order is confirmed and "Purchase Order" after, with
       the Prepared by / Noted by / Approved by signature blocks the company's
       Odoo purchase order carries. Rendered by the shared Chromium instance in
       QuotationPdfService. */
    public class PurchaseOrderPdfService : IPurchaseOrderPdfService
    {
        private const string DefaultCompanyName = "Converge.IT Solutions, Inc.";
        private const string DefaultCompanyAddress = "Judge Alba St., Zone III City of Koronadal, South Cotabato";
        private const string DefaultCompanyPhone = "(83)887-4886";
        private const string DefaultCompanyEmail = "sales@converge.ph";
        private const string DefaultCompanyWebsite = "www.converge.ph";

        private static string? _logoDataUri;

        private readonly AppDbContext _context;
        private readonly IQuotationPdfService _renderer;
        private readonly string _logoPath;

        public PurchaseOrderPdfService(AppDbContext context, IQuotationPdfService renderer, IWebHostEnvironment env)
        {
            _context = context;
            _renderer = renderer;
            _logoPath = Path.Combine(env.ContentRootPath, "resources", "CSiLogo_web.png");
        }

        public async Task<(byte[] Pdf, string FileName)> GenerateAsync(Guid purchaseOrderId)
        {
            var po = await _context.PurchaseOrders
                .AsNoTracking()
                .Include(p => p.Vendor)
                .Include(p => p.Items)
                .FirstOrDefaultAsync(p => p.Id == purchaseOrderId)
                ?? throw new KeyNotFoundException("Purchase order not found.");

            var settings = await _context.AppSettings.AsNoTracking().ToDictionaryAsync(s => s.Key, s => s.Value);
            string Setting(string key, string fallback) =>
                settings.TryGetValue(key, out var v) && !string.IsNullOrWhiteSpace(v) ? v.Trim() : fallback;

            var html = BuildHtml(po,
                Setting(AppSettingKeys.CompanyName, DefaultCompanyName),
                Setting(AppSettingKeys.CompanyAddress, DefaultCompanyAddress),
                Setting(AppSettingKeys.CompanyPhone, DefaultCompanyPhone),
                Setting(AppSettingKeys.CompanyEmail, DefaultCompanyEmail),
                Setting(AppSettingKeys.CompanyWebsite, DefaultCompanyWebsite));

            var pdf = await _renderer.RenderHtmlAsync(html, "8.27in", "11.69in");
            return (pdf, $"{po.PONumber}.pdf");
        }

        private string LogoDataUri()
        {
            if (_logoDataUri != null) return _logoDataUri;
            try
            {
                _logoDataUri = $"data:image/png;base64,{Convert.ToBase64String(File.ReadAllBytes(_logoPath))}";
            }
            catch
            {
                _logoDataUri = string.Empty;
            }
            return _logoDataUri;
        }

        private static string Esc(string? value) => WebUtility.HtmlEncode(value ?? string.Empty);

        private static string Money(decimal amount) =>
            amount.ToString("N2", CultureInfo.GetCultureInfo("en-PH"));

        private static string Date(DateTime? value) =>
            value == null ? "—" : value.Value.AddHours(8).ToString("MM/dd/yyyy");

        private string BuildHtml(PurchaseOrder po, string companyName, string companyAddress, string phone, string email, string website)
        {
            var isRfq = PurchaseStatus.IsRfq(po.Status) || (po.Status == PurchaseStatus.Cancelled && po.ConfirmedAt == null);
            var title = isRfq ? "Request for Quotation" : "Purchase Order";
            var logo = LogoDataUri();

            var rows = new StringBuilder();
            var shade = 0;
            foreach (var item in po.Items.OrderBy(i => i.Sequence))
            {
                if (item.LineType == "section")
                {
                    rows.Append($@"<tr><td colspan=""6"" style=""padding:12px 0 6px;font-weight:700;border-bottom:1px solid #d5dde6"">{Esc(item.ItemName)}</td></tr>");
                    continue;
                }
                if (item.LineType == "note")
                {
                    rows.Append($@"<tr><td colspan=""6"" style=""padding:8px 0;font-style:italic;color:#555"">{Esc(item.ItemName)}</td></tr>");
                    continue;
                }

                var bg = shade++ % 2 == 0 ? "#f7f8fa" : "#fff";
                var subtotal = item.LineTotal - item.DiscountAmount;
                var description = string.IsNullOrWhiteSpace(item.Description)
                    ? ""
                    : $@"<div style=""color:#666;font-size:11px;margin-top:2px"">{Esc(item.Description)}</div>";
                rows.Append($@"
                <tr style=""background:{bg}"">
                  <td style=""padding:9px 8px 9px 6px;vertical-align:top"">{Esc(item.ItemName.Replace('_', ' '))}{description}</td>
                  <td style=""padding:9px 0;text-align:right;vertical-align:top;white-space:nowrap"">{item.Quantity} {Esc(item.Unit)}</td>
                  <td style=""padding:9px 0;text-align:right;vertical-align:top;white-space:nowrap"">{Money(item.UnitPrice)}</td>
                  <td style=""padding:9px 0;text-align:right;vertical-align:top;white-space:nowrap"">{(item.TaxPercent > 0 ? $"{item.TaxPercent:0.##}%" : "—")}</td>
                  <td style=""padding:9px 0;text-align:right;vertical-align:top;white-space:nowrap"">{(item.DiscountAmount > 0 ? Money(item.DiscountAmount) : "—")}</td>
                  <td style=""padding:9px 6px 9px 8px;text-align:right;vertical-align:top;white-space:nowrap"">{Money(subtotal)}</td>
                </tr>");
            }

            string InfoBox(string label, string value) => string.IsNullOrWhiteSpace(value) || value == "—" ? "" : $@"
              <div>
                <div style=""font-size:11px;font-weight:700;color:#1f6fb2"">{label}</div>
                <div style=""font-size:13px"">{Esc(value)}</div>
              </div>";

            string Signature(string label, string? name, string? image) => $@"
              <div style=""flex:1;min-width:0"">
                <div style=""font-size:11px;font-weight:700;color:#1f6fb2;margin-bottom:6px"">{label}</div>
                <div style=""height:64px;border-bottom:1px solid #999;display:flex;align-items:flex-end;justify-content:center"">
                  {(string.IsNullOrWhiteSpace(image) || !image.StartsWith("data:image/") ? "" : $@"<img src=""{image}"" style=""max-height:60px;max-width:100%"" />")}
                </div>
                <div style=""font-size:12px;text-align:center;margin-top:4px;min-height:16px"">{Esc(name)}</div>
              </div>";

            var vendorName = po.Vendor?.Name ?? "—";
            var vendorLines = new[] { po.Vendor?.Address, po.Vendor?.ContactNumber, po.Vendor?.Email }
                .Where(s => !string.IsNullOrWhiteSpace(s))
                .Select(s => $@"<div style=""font-size:12px;color:#555"">{Esc(s)}</div>");

            var dateLabel = isRfq ? "Order Deadline" : "Confirmation Date";
            var dateValue = isRfq ? Date(po.OrderDeadline) : Date(po.ConfirmedAt);
            var askConfirm = po.AskConfirmation && !isRfq
                ? @"<p style=""font-size:12px;color:#333;margin:18px 0 0"">Please confirm the expected arrival date of this order.</p>"
                : "";

            return $@"<!DOCTYPE html>
<html><head><meta charset=""utf-8"" />
<style>
  body {{ margin:0; font-family: Arial, Helvetica, sans-serif; color:#2b2b2b; }}
  table {{ page-break-inside:auto; }} tr {{ page-break-inside:avoid; }}
</style></head>
<body>
  <div style=""max-width:820px;margin:0 auto;background:#fff"">
    <div style=""background:#e9eff5;padding:32px 48px 28px"">
      <div style=""display:flex;justify-content:space-between;align-items:flex-start"">
        <div>{(string.IsNullOrEmpty(logo)
            ? @"<span style=""font-size:20px;font-weight:800;color:#1f6fb2"">CONVERGE<span style=""color:#e8770f"">.IT</span></span>"
            : $@"<img src=""{logo}"" style=""height:64px;width:auto;display:block"" />")}</div>
        <div style=""text-align:right;font-size:11.5px;line-height:1.6;color:#333"">
          <div style=""font-weight:700"">{Esc(companyName)}</div>
          <div>{Esc(companyAddress)}</div>
          <div>{Esc(phone)}</div>
          <div><span style=""color:#1f6fb2"">{Esc(email)}</span> | <span style=""color:#1f6fb2"">{Esc(website)}</span></div>
        </div>
      </div>
    </div>

    <div style=""padding:24px 48px 32px"">
      <div style=""display:flex;gap:32px;justify-content:space-between;margin-bottom:22px"">
        <div style=""min-width:0"">
          <div style=""font-size:11px;font-weight:700;color:#1f6fb2;margin-bottom:2px"">Vendor</div>
          <div style=""font-size:14px;font-weight:700"">{Esc(vendorName)}</div>
          {string.Join("", vendorLines)}
        </div>
        <div style=""min-width:0;text-align:right"">
          <div style=""font-size:11px;font-weight:700;color:#1f6fb2;margin-bottom:2px"">Deliver To</div>
          <div style=""font-size:12px;color:#333;white-space:pre-line"">{Esc(po.ShippingAddress)}</div>
        </div>
      </div>

      <h1 style=""color:#1f6fb2;font-size:26px;font-weight:600;margin:0 0 22px"">{title} #{Esc(po.PONumber)}</h1>

      <div style=""background:#f4f6f8;padding:14px 22px;display:flex;flex-wrap:wrap;gap:36px;margin-bottom:24px"">
        {InfoBox(dateLabel, dateValue)}
        {InfoBox("Expected Arrival", Date(po.ExpectedArrivalDate))}
        {InfoBox("Buyer", po.BuyerUsername ?? "")}
        {InfoBox("Your Reference", po.VendorReference ?? "")}
        {InfoBox("Project", po.ProjectName ?? "")}
        {InfoBox("Payment Terms", po.PaymentTerms ?? "")}
      </div>

      <table style=""width:100%;border-collapse:collapse;font-size:12.5px"">
        <thead>
          <tr style=""text-align:left;border-bottom:2px solid #1f6fb2"">
            <th style=""padding:8px 6px;font-weight:700"">Description</th>
            <th style=""padding:8px 0;font-weight:700;text-align:right"">Qty</th>
            <th style=""padding:8px 0;font-weight:700;text-align:right"">Unit Price</th>
            <th style=""padding:8px 0;font-weight:700;text-align:right"">Taxes</th>
            <th style=""padding:8px 0;font-weight:700;text-align:right"">Discount</th>
            <th style=""padding:8px 6px 8px 8px;font-weight:700;text-align:right"">Amount</th>
          </tr>
        </thead>
        <tbody>{rows}</tbody>
      </table>

      <div style=""display:flex;justify-content:flex-end;margin-top:12px"">
        <div style=""width:290px"">
          <div style=""display:flex;justify-content:space-between;background:#f4f6f8;padding:9px 16px;font-size:13px""><span style=""color:#666"">Untaxed Amount</span><span>₱ {Money(po.UntaxedAmount)}</span></div>
          <div style=""display:flex;justify-content:space-between;background:#f4f6f8;padding:9px 16px;font-size:13px;margin-top:2px""><span style=""color:#666"">Taxes</span><span>₱ {Money(po.VATAmount)}</span></div>
          <div style=""display:flex;justify-content:space-between;background:#e9eff5;padding:11px 16px;font-size:14px;font-weight:700;margin-top:4px""><span>Total</span><span>₱ {Money(po.GrandTotal)}</span></div>
        </div>
      </div>

      {(string.IsNullOrWhiteSpace(po.Notes) ? "" : $@"
      <div style=""margin-top:22px"">
        <div style=""font-size:11px;font-weight:700;color:#1f6fb2;margin-bottom:4px"">Terms &amp; Conditions</div>
        <div style=""font-size:12px;color:#333;white-space:pre-line"">{Esc(po.Notes)}</div>
      </div>")}
      {askConfirm}

      <div style=""display:flex;gap:28px;margin-top:40px;page-break-inside:avoid"">
        {Signature("Prepared by", po.PreparedByName, po.PreparedBySignature)}
        {Signature("Noted by", po.NotedByName, po.NotedBySignature)}
        {Signature("Approved by", po.ApprovedByName, po.ApprovedBySignature)}
      </div>
    </div>

    <div style=""background:#e9eff5;text-align:center;padding:16px 0 10px;font-size:12px;color:#444"">
      <div>{Esc(email)} · {Esc(website)}</div>
    </div>
  </div>
</body></html>";
        }
    }
}
