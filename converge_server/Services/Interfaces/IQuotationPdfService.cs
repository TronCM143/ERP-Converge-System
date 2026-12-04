using System.Threading.Tasks;

namespace converge_server.Services.Interfaces
{
    public interface IQuotationPdfService
    {
        Task<byte[]> GeneratePdfAsync(Models.Entities.Quotation quotation);

        /* Any HTML document to PDF on the same shared headless browser (one
           Chromium per process, not one per report). Used by the sales reports.
           width/height are CSS sizes, e.g. "13.333in" x "7.5in" for 16:9 slides. */
        Task<byte[]> RenderHtmlAsync(string html, string width, string height);

        /// <summary>The company logo as a data: URI ("" if the file is missing).</summary>
        string LogoDataUri { get; }
    }
}
