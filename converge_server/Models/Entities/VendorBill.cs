using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace converge_server.Models.Entities
{
    /* A vendor bill (Odoo "Bill", account.move of type in_invoice).

       Usually created from a purchase order ("Create Bill"), which copies the
       quantities still to bill. Status:
         Draft      editable
         Posted     confirmed, waiting for payment
         Paid
         Cancelled  kept for the record; its quantities no longer count as billed
       Billed quantities on the order are the sum of the lines of every bill
       that is not Cancelled. */
    public class VendorBill
    {
        [Key]
        public int Id { get; set; }

        [Required]
        [MaxLength(20)]
        public string BillNumber { get; set; } = string.Empty;

        public Guid? PurchaseOrderId { get; set; }

        [ForeignKey(nameof(PurchaseOrderId))]
        public PurchaseOrder? PurchaseOrder { get; set; }

        public int? VendorId { get; set; }

        [ForeignKey(nameof(VendorId))]
        public Supplier? Vendor { get; set; }

        // The vendor's invoice number.
        [MaxLength(100)]
        public string? VendorReference { get; set; }

        public DateTime BillDate { get; set; } = DateTime.UtcNow;

        public DateTime? DueDate { get; set; }

        [Required]
        [MaxLength(20)]
        public string Status { get; set; } = "Draft";

        [Column(TypeName = "numeric(18,2)")]
        public decimal Subtotal { get; set; }

        [Column(TypeName = "numeric(18,2)")]
        public decimal DiscountAmount { get; set; }

        [Column(TypeName = "numeric(18,2)")]
        public decimal TaxAmount { get; set; }

        [Column(TypeName = "numeric(18,2)")]
        public decimal Total { get; set; }

        public DateTime? PostedAt { get; set; }

        public DateTime? PaidAt { get; set; }

        [MaxLength(100)]
        public string? PaymentReference { get; set; }

        public string? Notes { get; set; }

        [Required]
        [MaxLength(50)]
        public string CreatedBy { get; set; } = string.Empty;

        public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

        public DateTime? UpdatedAt { get; set; }

        public ICollection<VendorBillLine> Lines { get; set; } = new List<VendorBillLine>();
    }

    public class VendorBillLine
    {
        [Key]
        public int Id { get; set; }

        [Required]
        public int VendorBillId { get; set; }

        [ForeignKey(nameof(VendorBillId))]
        public VendorBill? Bill { get; set; }

        // The order line this bills, if any (three-way match: ordered / received / billed).
        public Guid? PurchaseOrderItemId { get; set; }

        [ForeignKey(nameof(PurchaseOrderItemId))]
        public PurchaseOrderItem? PurchaseOrderItem { get; set; }

        [Required]
        [MaxLength(200)]
        public string Description { get; set; } = string.Empty;

        public int Quantity { get; set; }

        [MaxLength(20)]
        public string Unit { get; set; } = "pcs";

        [Column(TypeName = "numeric(18,2)")]
        public decimal UnitPrice { get; set; }

        [Column(TypeName = "numeric(5,2)")]
        public decimal TaxPercent { get; set; }

        [Column(TypeName = "numeric(18,2)")]
        public decimal DiscountAmount { get; set; }

        // Quantity × unit price − discount (untaxed).
        [Column(TypeName = "numeric(18,2)")]
        public decimal Amount { get; set; }
    }
}
