using converge_server.Models.Entities;
using converge_server.Models.DTOs.PurchaseOrder;

namespace converge_server.Services.Interfaces
{
    /* The Odoo-style Purchase workflow: RFQ → RFQ sent → purchase order →
       locked, with receipts and vendor bills against the order. Every method
       that changes an order takes the acting username for the audit trail
       (which is also the chatter's system history). */
    public interface IPurchaseOrderService
    {
        /* Called when a purchase request is approved: one confirmed purchase
           order per vendor of its bill of materials. */
        Task<List<PurchaseOrder>> CreateFromBomAsync(Guid billOfMaterialId, string actorUsername = "system");

        /* An approved request's lines that are not on a live order (e.g. their
           order was cancelled) put on new RFQs, one per vendor. */
        Task<List<PurchaseOrder>> CreateRfqsForRequestAsync(Guid purchaseRequestId, string actorUsername);

        Task<List<PurchaseOrderListRowDto>> ListAsync(string? filter, string? search, int? vendorId, Guid? purchaseRequestId);
        Task<PurchaseOrderDetailDto?> GetDetailAsync(Guid purchaseOrderId);
        Task<PurchaseDashboardDto> GetDashboardAsync();
        Task<List<PurchaseReportRowDto>> GetReportAsync(string groupBy, int months);
        Task<(decimal Price, string Source)> GetVendorPriceAsync(int? vendorId, int productId);

        Task<Guid> CreateAsync(PurchaseOrderUpsertDto dto, string actorUsername);
        Task UpdateAsync(Guid purchaseOrderId, PurchaseOrderUpsertDto dto, string actorUsername);
        Task<Guid> DuplicateAsync(Guid purchaseOrderId, string actorUsername);
        Task DeleteAsync(Guid purchaseOrderId, string actorUsername);

        Task ConfirmAsync(Guid purchaseOrderId, string actorUsername);
        Task CancelAsync(Guid purchaseOrderId, string actorUsername);
        Task ResetToRfqAsync(Guid purchaseOrderId, string actorUsername);
        Task LockAsync(Guid purchaseOrderId, string actorUsername);
        Task UnlockAsync(Guid purchaseOrderId, string actorUsername);
        Task<List<string>> SendAsync(Guid purchaseOrderId, SendPurchaseOrderDto dto, string actorUsername);

        Task<int> ReceiveAsync(Guid purchaseOrderId, ReceiveProductsDto dto, string actorUsername);
        Task<int> CreateBillAsync(Guid purchaseOrderId, string actorUsername);
    }

    public interface IPurchaseOrderPdfService
    {
        Task<(byte[] Pdf, string FileName)> GenerateAsync(Guid purchaseOrderId);
    }

    public interface IVendorBillService
    {
        Task<List<VendorBillListRowDto>> ListAsync(string? filter, string? search, int? vendorId, Guid? purchaseOrderId);
        Task<VendorBillDetailDto?> GetDetailAsync(int billId);
        Task UpdateAsync(int billId, VendorBillUpdateDto dto, string actorUsername);
        Task PostAsync(int billId, string actorUsername);
        Task RegisterPaymentAsync(int billId, RegisterPaymentDto dto, string actorUsername);
        Task CancelAsync(int billId, string actorUsername);
        Task ResetToDraftAsync(int billId, string actorUsername);
        Task DeleteAsync(int billId, string actorUsername);
    }

    public interface IChatterService
    {
        Task<ChatterDto> GetAsync(string entityType, string entityId);
        Task PostMessageAsync(string entityType, string entityId, PostMessageDto dto, string actorUsername);
        Task<int> ScheduleActivityAsync(string entityType, string entityId, ScheduleActivityDto dto, string actorUsername);
        Task MarkActivityDoneAsync(int activityId, string? feedback, string actorUsername);
        Task CancelActivityAsync(int activityId, string actorUsername);
    }
}
