using converge_server.Models.DTOs.Quotation;
using converge_server.Models.Entities;

namespace converge_server.Services.Interfaces
{
    public interface IQuotationService
    {
        Task<Quotation> CreateQuotationAsync(CreateQuotationDto dto, string actorUsername = "system");

        /* The reference the NEXT created quotation would be given, so the
           editor can show it in its header before anything is saved.
           A preview, not a reservation: it takes no lock and reserves no
           sequence, so two people starting a quotation at the same moment
           both see the same string and the second one to save gets the
           following number. Nothing is built on it being final. */
        Task<string> GetNextQuotationNumberAsync();
        Task<Quotation> UpdateQuotationAsync(int quotationId, CreateQuotationDto dto, string actorUsername);
        Task<IEnumerable<Quotation>> GetQuotationsAsync(int? clientId = null);
        Task<Quotation?> GetQuotationAsync(int quotationId);
        Task<PurchaseRequest> SendToPurchasingAsync(int quotationId, string actorUsername = "system");
        Task<bool> ApproveAsync(int quotationId, string actorUsername, List<string>? notifyEmails = null);
        Task RejectAsync(int quotationId, string actorUsername);
        Task<(byte[] Bytes, string FileName)> GenerateQuotationPdfAsync(int quotationId);
        Task<int> SendQuotationPdfAsync(int quotationId, List<string> emails, string actorUsername);

        /* Re-quotes a lapsed (or about-to-lapse) quotation: a new Draft with a new
           number, a fresh validity period and CURRENT catalog prices. The old one
           is left as it was - it is the record of what was offered then. */
        Task<Quotation> RenewAsync(int quotationId, string actorUsername);
        Task<Quotation> UpdateMilestonesAsync(int quotationId, IPipelineMilestones dates, string actorUsername);
    }
}
