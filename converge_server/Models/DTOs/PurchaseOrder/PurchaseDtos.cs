using System.ComponentModel.DataAnnotations;

namespace converge_server.Models.DTOs.PurchaseOrder
{
    /* Request/response shapes for the Odoo-style Purchase workspace: purchase
       orders (RFQs), receipts, vendor bills, the dashboard and the analysis
       report. JSON is camelCase like the rest of the API. */

    public static class PurchaseStatus
    {
        public const string Rfq = "RFQ";
        public const string RfqSent = "RFQSent";
        public const string Purchase = "Purchase";
        public const string Done = "Done";
        public const string Cancelled = "Cancelled";

        public static bool IsRfq(string s) => s == Rfq || s == RfqSent;
        public static bool IsConfirmed(string s) => s == Purchase || s == Done;
    }

    public static class BillStatus
    {
        public const string Draft = "Draft";
        public const string Posted = "Posted";
        public const string Paid = "Paid";
        public const string Cancelled = "Cancelled";
    }

    public class PurchaseOrderListRowDto
    {
        public Guid Id { get; set; }
        public string PoNumber { get; set; } = string.Empty;
        public string Status { get; set; } = string.Empty;
        public int? VendorId { get; set; }
        public string? VendorName { get; set; }
        public string? VendorReference { get; set; }
        public string? Buyer { get; set; }
        public DateTime CreatedAt { get; set; }
        public DateTime? OrderDeadline { get; set; }
        public DateTime? ConfirmedAt { get; set; }
        public DateTime? ExpectedArrivalDate { get; set; }
        public string? SourceDocument { get; set; }
        public string? ProjectName { get; set; }
        public decimal UntaxedAmount { get; set; }
        public decimal Total { get; set; }
        public string Currency { get; set; } = "PHP";
        public bool IsPriority { get; set; }
        /// <summary>Confirmed orders only: "none" | "partial" | "full".</summary>
        public string? ReceiptStatus { get; set; }
        /// <summary>"no" (nothing to bill) | "to bill" (waiting bills) | "billed".</summary>
        public string BillingStatus { get; set; } = "no";
        /// <summary>RFQ past its order deadline, or a confirmed order past its expected arrival and not fully received.</summary>
        public bool IsLate { get; set; }
        public DateTime? NextActivityDue { get; set; }
        public string? NextActivitySummary { get; set; }
    }

    public class PurchaseOrderLineDto
    {
        public Guid Id { get; set; }
        public string LineType { get; set; } = "product";
        public int Sequence { get; set; }
        public int? ProductId { get; set; }
        public string? ProductSku { get; set; }
        public int? ProductStock { get; set; }
        public Guid? BillOfMaterialItemId { get; set; }
        public string ItemName { get; set; } = string.Empty;
        public string? Description { get; set; }
        public int Quantity { get; set; }
        public string Unit { get; set; } = "pcs";
        public decimal UnitPrice { get; set; }
        public decimal TaxPercent { get; set; }
        public decimal DiscountAmount { get; set; }
        /// <summary>Quantity × unit price − discount.</summary>
        public decimal Subtotal { get; set; }
        public decimal TaxAmount { get; set; }
        public int QuantityReceived { get; set; }
        public int QuantityBilled { get; set; }
    }

    public class PurchaseReceiptSummaryDto
    {
        public int Id { get; set; }
        public string ReceiptNumber { get; set; } = string.Empty;
        public DateTime ReceivedAt { get; set; }
        public string ReceivedBy { get; set; } = string.Empty;
        public string? Notes { get; set; }
        public List<PurchaseReceiptLineDto> Lines { get; set; } = new();
    }

    public class PurchaseReceiptLineDto
    {
        public Guid PurchaseOrderItemId { get; set; }
        public string ItemName { get; set; } = string.Empty;
        public int Quantity { get; set; }
        public string Unit { get; set; } = "pcs";
    }

    public class VendorBillSummaryDto
    {
        public int Id { get; set; }
        public string BillNumber { get; set; } = string.Empty;
        public string Status { get; set; } = string.Empty;
        public DateTime BillDate { get; set; }
        public decimal Total { get; set; }
    }

    public class PagerDto
    {
        public int Index { get; set; }
        public int Count { get; set; }
        public Guid? PrevId { get; set; }
        public Guid? NextId { get; set; }
    }

    public class PurchaseOrderDetailDto
    {
        public Guid Id { get; set; }
        public string PoNumber { get; set; } = string.Empty;
        public string Status { get; set; } = string.Empty;
        public int? VendorId { get; set; }
        public string? VendorName { get; set; }
        public string? VendorEmail { get; set; }
        public string? VendorAddress { get; set; }
        public string? VendorReference { get; set; }
        public string Currency { get; set; } = "PHP";
        public DateTime CreatedAt { get; set; }
        public DateTime? OrderDeadline { get; set; }
        public DateTime? ConfirmedAt { get; set; }
        public DateTime? SentAt { get; set; }
        public DateTime? ExpectedArrivalDate { get; set; }
        public bool AskConfirmation { get; set; }
        public bool IsPriority { get; set; }
        public string ShippingAddress { get; set; } = string.Empty;
        public string? ProjectName { get; set; }
        public string? SourceDocument { get; set; }
        public Guid? PurchaseRequestId { get; set; }
        public string? Buyer { get; set; }
        public string? PaymentTerms { get; set; }
        public string? Notes { get; set; }
        public string? PreparedByName { get; set; }
        public string? PreparedBySignature { get; set; }
        public string? NotedByName { get; set; }
        public string? NotedBySignature { get; set; }
        public string? ApprovedByName { get; set; }
        public string? ApprovedBySignature { get; set; }
        public decimal UntaxedAmount { get; set; }
        public decimal DiscountAmount { get; set; }
        public decimal TaxAmount { get; set; }
        public decimal Total { get; set; }
        public string? ReceiptStatus { get; set; }
        public string BillingStatus { get; set; } = "no";
        public bool IsLate { get; set; }
        public List<PurchaseOrderLineDto> Lines { get; set; } = new();
        public List<PurchaseReceiptSummaryDto> Receipts { get; set; } = new();
        public List<VendorBillSummaryDto> Bills { get; set; } = new();
        public PagerDto Pager { get; set; } = new();
    }

    public class PurchaseOrderLineInputDto
    {
        public Guid? Id { get; set; }
        public string LineType { get; set; } = "product";
        public int? ProductId { get; set; }

        [Required]
        [MaxLength(200)]
        public string ItemName { get; set; } = string.Empty;

        public string? Description { get; set; }

        [Range(0, int.MaxValue)]
        public int Quantity { get; set; }

        [MaxLength(20)]
        public string Unit { get; set; } = "pcs";

        [Range(0, double.MaxValue)]
        public decimal UnitPrice { get; set; }

        [Range(0, 100)]
        public decimal TaxPercent { get; set; }

        [Range(0, double.MaxValue)]
        public decimal DiscountAmount { get; set; }
    }

    public class PurchaseOrderUpsertDto
    {
        public int? VendorId { get; set; }

        [MaxLength(100)]
        public string? VendorReference { get; set; }

        [MaxLength(3)]
        public string? Currency { get; set; }

        public DateTime? OrderDeadline { get; set; }
        public DateTime? ExpectedArrivalDate { get; set; }
        public bool AskConfirmation { get; set; }
        public bool IsPriority { get; set; }
        public string? ShippingAddress { get; set; }

        [MaxLength(200)]
        public string? ProjectName { get; set; }

        [MaxLength(50)]
        public string? Buyer { get; set; }

        [MaxLength(100)]
        public string? PaymentTerms { get; set; }

        public string? Notes { get; set; }

        [MaxLength(100)]
        public string? PreparedByName { get; set; }
        public string? PreparedBySignature { get; set; }

        [MaxLength(100)]
        public string? NotedByName { get; set; }
        public string? NotedBySignature { get; set; }

        [MaxLength(100)]
        public string? ApprovedByName { get; set; }
        public string? ApprovedBySignature { get; set; }

        public List<PurchaseOrderLineInputDto> Lines { get; set; } = new();
    }

    public class ReceiveLineDto
    {
        public Guid ItemId { get; set; }

        [Range(0, int.MaxValue)]
        public int Quantity { get; set; }
    }

    public class ReceiveProductsDto
    {
        public List<ReceiveLineDto> Lines { get; set; } = new();
        public string? Notes { get; set; }
    }

    public class SendPurchaseOrderDto
    {
        public List<string> Emails { get; set; } = new();

        [MaxLength(300)]
        public string? Subject { get; set; }

        public string? Message { get; set; }
    }

    public class PurchaseDashboardDto
    {
        public int ToSend { get; set; }
        public int Waiting { get; set; }
        public int Late { get; set; }
        public int ToReceive { get; set; }
        public int LateReceipts { get; set; }
        public int ToBill { get; set; }
        public decimal AvgOrderValue { get; set; }
        public decimal PurchasedLast7Days { get; set; }
        public decimal LeadTimeDays { get; set; }
        public int RfqsSentLast7Days { get; set; }
    }

    public class PurchaseReportRowDto
    {
        public string Key { get; set; } = string.Empty;
        public string Label { get; set; } = string.Empty;
        public int Orders { get; set; }
        public int QtyOrdered { get; set; }
        public int QtyReceived { get; set; }
        public int QtyBilled { get; set; }
        public decimal Untaxed { get; set; }
        public decimal Total { get; set; }
    }

    // ---------------------------------------------------------------- bills

    public class VendorBillListRowDto
    {
        public int Id { get; set; }
        public string BillNumber { get; set; } = string.Empty;
        public string Status { get; set; } = string.Empty;
        public int? VendorId { get; set; }
        public string? VendorName { get; set; }
        public string? VendorReference { get; set; }
        public DateTime BillDate { get; set; }
        public DateTime? DueDate { get; set; }
        public decimal Total { get; set; }
        public Guid? PurchaseOrderId { get; set; }
        public string? PoNumber { get; set; }
        public bool IsOverdue { get; set; }
    }

    public class VendorBillLineDto
    {
        public int Id { get; set; }
        public Guid? PurchaseOrderItemId { get; set; }
        public string Description { get; set; } = string.Empty;
        public int Quantity { get; set; }
        public string Unit { get; set; } = "pcs";
        public decimal UnitPrice { get; set; }
        public decimal TaxPercent { get; set; }
        public decimal DiscountAmount { get; set; }
        public decimal Amount { get; set; }
        public decimal TaxAmount { get; set; }
        /// <summary>Three-way match: the order line's ordered and received quantities, and what other live bills already bill.</summary>
        public int? Ordered { get; set; }
        public int? Received { get; set; }
        public int? BilledElsewhere { get; set; }
    }

    public class VendorBillDetailDto
    {
        public int Id { get; set; }
        public string BillNumber { get; set; } = string.Empty;
        public string Status { get; set; } = string.Empty;
        public int? VendorId { get; set; }
        public string? VendorName { get; set; }
        public string? VendorReference { get; set; }
        public DateTime BillDate { get; set; }
        public DateTime? DueDate { get; set; }
        public DateTime? PostedAt { get; set; }
        public DateTime? PaidAt { get; set; }
        public string? PaymentReference { get; set; }
        public string? Notes { get; set; }
        public Guid? PurchaseOrderId { get; set; }
        public string? PoNumber { get; set; }
        public string CreatedBy { get; set; } = string.Empty;
        public DateTime CreatedAt { get; set; }
        public decimal Subtotal { get; set; }
        public decimal DiscountAmount { get; set; }
        public decimal TaxAmount { get; set; }
        public decimal Total { get; set; }
        public bool IsOverdue { get; set; }
        public List<VendorBillLineDto> Lines { get; set; } = new();
    }

    public class VendorBillLineInputDto
    {
        public int Id { get; set; }

        [MaxLength(200)]
        public string Description { get; set; } = string.Empty;

        [Range(0, int.MaxValue)]
        public int Quantity { get; set; }

        [Range(0, double.MaxValue)]
        public decimal UnitPrice { get; set; }

        [Range(0, 100)]
        public decimal TaxPercent { get; set; }

        [Range(0, double.MaxValue)]
        public decimal DiscountAmount { get; set; }
    }

    public class VendorBillUpdateDto
    {
        [MaxLength(100)]
        public string? VendorReference { get; set; }

        public DateTime BillDate { get; set; }
        public DateTime? DueDate { get; set; }
        public string? Notes { get; set; }

        public List<VendorBillLineInputDto> Lines { get; set; } = new();
    }

    public class RegisterPaymentDto
    {
        public DateTime? PaidAt { get; set; }

        [MaxLength(100)]
        public string? PaymentReference { get; set; }
    }

    // ---------------------------------------------------------------- chatter

    public class ChatterEntryDto
    {
        public string Id { get; set; } = string.Empty;
        /// <summary>"message" | "note" | "system"</summary>
        public string Kind { get; set; } = "note";
        public string Author { get; set; } = string.Empty;
        public DateTime CreatedAt { get; set; }
        public string Body { get; set; } = string.Empty;
        public string? Action { get; set; }
        public string? OldValue { get; set; }
        public string? NewValue { get; set; }
        public string? EmailedTo { get; set; }
    }

    public class ChatterActivityDto
    {
        public int Id { get; set; }
        public string ActivityType { get; set; } = string.Empty;
        public string Summary { get; set; } = string.Empty;
        public string? Note { get; set; }
        public DateTime DueDate { get; set; }
        public string AssignedTo { get; set; } = string.Empty;
        public string CreatedBy { get; set; } = string.Empty;
        public DateTime CreatedAt { get; set; }
    }

    public class ChatterDto
    {
        public List<ChatterEntryDto> Entries { get; set; } = new();
        public List<ChatterActivityDto> Activities { get; set; } = new();
    }

    public class PostMessageDto
    {
        /// <summary>"message" (emailed to Emails) | "note" (internal).</summary>
        public string Kind { get; set; } = "note";

        [Required]
        public string Body { get; set; } = string.Empty;

        public List<string>? Emails { get; set; }
    }

    public class ScheduleActivityDto
    {
        [MaxLength(30)]
        public string ActivityType { get; set; } = "To-Do";

        [Required]
        [MaxLength(200)]
        public string Summary { get; set; } = string.Empty;

        public string? Note { get; set; }

        public DateTime DueDate { get; set; }

        [Required]
        [MaxLength(50)]
        public string AssignedTo { get; set; } = string.Empty;
    }

    public class ActivityDoneDto
    {
        public string? Feedback { get; set; }
    }
}
