using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace converge_server.Models.Entities
{
    /* Where a confirmed order is in its delivery. Cancelled is terminal; the
       other four only move forward, one step at a time (see SalesOrderService). */
    public enum SalesOrderStatus
    {
        Confirmed = 0,
        InProgress = 1,
        Delivered = 2,
        Completed = 3,
        Cancelled = 4
    }

    /* The customer's confirmed order: what a won quotation turns into.

       Before this, "Won" was the end of the line - the quotation flipped to
       Approved and nothing recorded the commitment itself: the client's PO
       number, when we promised delivery, whether it has gone out. A Sales Order
       is that record, and it is where invoicing starts from.

       Its own document rather than more columns on Quotation for the same
       reasons Invoice is: the order is a snapshot of what was agreed (editing
       the catalog or the quotation afterwards must not change it), and it has a
       life of its own after the quote is settled. One order per quotation -
       enforced by a unique index on QuotationId. */
    public class SalesOrder
    {
        [Key]
        public int Id { get; set; }

        [Required]
        [MaxLength(50)]
        public string OrderNumber { get; set; } = string.Empty;

        [Required]
        public int ClientId { get; set; }

        [ForeignKey(nameof(ClientId))]
        public Client? Client { get; set; }

        [Required]
        public int QuotationId { get; set; }

        [ForeignKey(nameof(QuotationId))]
        public Quotation? Quotation { get; set; }

        [Required]
        public SalesOrderStatus Status { get; set; } = SalesOrderStatus.Confirmed;

        /// <summary>The client's own purchase-order reference, when they issue one.</summary>
        [MaxLength(100)]
        public string? CustomerPoNumber { get; set; }

        public DateTime? ExpectedDeliveryDate { get; set; }

        [MaxLength(2000)]
        public string? Notes { get; set; }

        [Column(TypeName = "decimal(14,2)")]
        public decimal MaterialsTotal { get; set; }

        [Column(TypeName = "decimal(14,2)")]
        public decimal LaborTotal { get; set; }

        [Column(TypeName = "decimal(14,2)")]
        public decimal Total { get; set; }

        [MaxLength(50)]
        public string CreatedBy { get; set; } = string.Empty;

        public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

        public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;

        public ICollection<SalesOrderItem> Items { get; set; } = new List<SalesOrderItem>();
    }

    /// <summary>One ordered line, snapshotted from the quotation it came from.</summary>
    public class SalesOrderItem
    {
        [Key]
        public int Id { get; set; }

        [Required]
        public int SalesOrderId { get; set; }

        [ForeignKey(nameof(SalesOrderId))]
        public SalesOrder? SalesOrder { get; set; }

        /// <summary>"Material" or "Labor".</summary>
        [Required]
        [MaxLength(20)]
        public string Kind { get; set; } = "Material";

        [Required]
        [MaxLength(300)]
        public string Description { get; set; } = string.Empty;

        public int Quantity { get; set; } = 1;

        [MaxLength(50)]
        public string Unit { get; set; } = "pcs";

        [Column(TypeName = "decimal(14,2)")]
        public decimal UnitPrice { get; set; }

        [Column(TypeName = "decimal(14,2)")]
        public decimal LineTotal { get; set; }

        public int SortOrder { get; set; }
    }
}
