using converge_server.Models.DTOs.Sales;

namespace converge_server.Services.Interfaces
{
    public interface ISalesOrderService
    {
        Task<List<SalesOrderResponseDto>> GetAsync(int? clientId, string status);
        Task<SalesOrderResponseDto?> GetByIdAsync(int id);

        /* Idempotent: a quotation that already has an order returns that order
           rather than a second one, so the automatic call on Won and a manual
           "Create sales order" click can never double up. Throws
           InvalidOperationException unless the quotation is Approved. */
        Task<SalesOrderResponseDto> CreateFromQuotationAsync(int quotationId, string actorUsername, CreateSalesOrderDto? details = null);

        /// <summary>Best-effort wrapper for the Won paths: never throws, returns null on failure.</summary>
        Task<SalesOrderResponseDto?> TryCreateForWonQuotationAsync(int quotationId, string actorUsername);

        Task<SalesOrderResponseDto?> UpdateAsync(int id, UpdateSalesOrderDto dto, string actorUsername);
    }
}
