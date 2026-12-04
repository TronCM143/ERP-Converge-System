using System.ComponentModel.DataAnnotations;

namespace converge_server.Models.DTOs.Sales
{
    // ── Follow-up tasks ─────────────────────────────────────────────────────

    public class SaveFollowUpDto
    {
        [Required]
        public int ClientId { get; set; }

        [Required]
        [MaxLength(200)]
        public string Title { get; set; } = string.Empty;

        [MaxLength(1000)]
        public string? Notes { get; set; }

        /// <summary>Calendar date; any time part is dropped.</summary>
        [Required]
        public DateTime DueAt { get; set; }
    }

    public class FollowUpResponseDto
    {
        public int Id { get; set; }
        public int ClientId { get; set; }
        public string ClientName { get; set; } = string.Empty;
        public string Title { get; set; } = string.Empty;
        public string? Notes { get; set; }
        public DateTime DueAt { get; set; }
        public bool IsDone { get; set; }
        public DateTime? CompletedAt { get; set; }
        public string? CompletedBy { get; set; }
        public string CreatedBy { get; set; } = string.Empty;
        public DateTime CreatedAt { get; set; }
    }

    // ── Sales orders ────────────────────────────────────────────────────────

    public class CreateSalesOrderDto
    {
        [MaxLength(100)]
        public string? CustomerPoNumber { get; set; }

        public DateTime? ExpectedDeliveryDate { get; set; }

        [MaxLength(2000)]
        public string? Notes { get; set; }
    }

    /* Every field optional: a PATCH changes only what it names. Status is the
       enum's name ("InProgress"), validated against the allowed transitions in
       the service rather than here. */
    public class UpdateSalesOrderDto
    {
        public string? Status { get; set; }

        [MaxLength(100)]
        public string? CustomerPoNumber { get; set; }

        public DateTime? ExpectedDeliveryDate { get; set; }

        // Distinguishes "leave the date alone" (false) from "clear it" (true with null).
        public bool ClearExpectedDeliveryDate { get; set; }

        [MaxLength(2000)]
        public string? Notes { get; set; }
    }

    public class SalesOrderItemResponseDto
    {
        public int Id { get; set; }
        public string Kind { get; set; } = string.Empty;
        public string Description { get; set; } = string.Empty;
        public int Quantity { get; set; }
        public string Unit { get; set; } = string.Empty;
        public decimal UnitPrice { get; set; }
        public decimal LineTotal { get; set; }
    }

    public class SalesOrderInvoiceDto
    {
        public int Id { get; set; }
        public string InvoiceNumber { get; set; } = string.Empty;
        public string Status { get; set; } = string.Empty;
        public decimal Total { get; set; }
        public decimal Paid { get; set; }
        public DateTime? DueDate { get; set; }
    }

    public class SalesOrderResponseDto
    {
        public int Id { get; set; }
        public string OrderNumber { get; set; } = string.Empty;
        public int ClientId { get; set; }
        public string ClientName { get; set; } = string.Empty;
        public int QuotationId { get; set; }
        public string QuotationNumber { get; set; } = string.Empty;
        public string QuotationName { get; set; } = string.Empty;
        // Linked so purchasing can jump from the order to the PR raised for it.
        public Guid? PurchaseRequestId { get; set; }
        public string? PurchaseRequestNumber { get; set; }
        public string Status { get; set; } = string.Empty;
        public string? CustomerPoNumber { get; set; }
        public DateTime? ExpectedDeliveryDate { get; set; }
        public string? Notes { get; set; }
        public decimal MaterialsTotal { get; set; }
        public decimal LaborTotal { get; set; }
        public decimal Total { get; set; }
        public string CreatedBy { get; set; } = string.Empty;
        public DateTime CreatedAt { get; set; }
        public DateTime UpdatedAt { get; set; }
        public List<SalesOrderItemResponseDto> Items { get; set; } = new();
        public List<SalesOrderInvoiceDto> Invoices { get; set; } = new();
    }
}
