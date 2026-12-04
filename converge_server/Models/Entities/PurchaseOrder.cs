using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace converge_server.Models.Entities
{
    /* An RFQ / purchase order, modelled on Odoo Purchase.

       Status is the Odoo state machine, stored as text:
         RFQ       request for quotation, still being prepared ("draft")
         RFQSent   the RFQ went to the vendor ("sent")
         Purchase  confirmed purchase order ("purchase")
         Done      locked — no more edits ("done")
         Cancelled
       Rows written before 2026-11 used "Draft"; the migration renamed them to
       RFQ.

       Most orders still come from an approved purchase request (one per vendor
       of its bill of materials — see PurchaseOrderService.CreateFromBomAsync),
       but a buyer can also start an RFQ by hand, so the BOM link is optional.
       Received and billed quantities are not stored here: they are summed from
       receipts and vendor bills, so they can never drift from the documents. */
    public class PurchaseOrder
    {
        [Key]
        public Guid Id { get; set; } = Guid.NewGuid();

        // Parent BOM — set for orders created from an approved purchase request.
        public Guid? BillOfMaterialId { get; set; }

        [ForeignKey(nameof(BillOfMaterialId))]
        public BillOfMaterial? BillOfMaterial { get; set; }

        // Legacy, never used (a Guid could not point at Supplier's int key). See VendorId.
        public Guid? SupplierId { get; set; }

        // The vendor (Supplier) this order is placed with.
        public int? VendorId { get; set; }

        [ForeignKey(nameof(VendorId))]
        public Supplier? Vendor { get; set; }

        [Required]
        [MaxLength(20)]
        public string PONumber { get; set; } = string.Empty;

        // The vendor's own number for this order (their quote / SO number).
        [MaxLength(100)]
        public string? VendorReference { get; set; }

        [MaxLength(3)]
        public string Currency { get; set; } = "PHP";

        public DateTime OrderDate { get; set; } = DateTime.Now;

        // RFQ: the date the vendor should answer by (Odoo "Order Deadline").
        public DateTime? OrderDeadline { get; set; }

        // Set when the order is confirmed (Odoo "Confirmation Date").
        public DateTime? ConfirmedAt { get; set; }

        // Last time the RFQ / PO was emailed to the vendor.
        public DateTime? SentAt { get; set; }

        public DateTime? ExpectedArrivalDate { get; set; }

        // Ask the vendor to confirm the expected arrival (printed on the PDF).
        public bool AskConfirmation { get; set; }

        // Starred in the list.
        public bool IsPriority { get; set; }

        // "Deliver To".
        [Required]
        public string ShippingAddress { get; set; } = string.Empty;

        // The project / job this purchase is for (from the purchase request).
        [MaxLength(200)]
        public string? ProjectName { get; set; }

        // Where the order came from, e.g. the purchase request number.
        [MaxLength(100)]
        public string? SourceDocument { get; set; }

        // Purchase representative.
        [MaxLength(50)]
        public string? BuyerUsername { get; set; }

        [MaxLength(100)]
        public string? PaymentTerms { get; set; }

        // Terms & conditions printed under the lines.
        public string? Notes { get; set; }

        /* Signature blocks, as on the company's Odoo purchase order form:
           a name per role and an optional drawn signature (PNG data URL). */
        [MaxLength(100)]
        public string? PreparedByName { get; set; }
        public string? PreparedBySignature { get; set; }

        [MaxLength(100)]
        public string? NotedByName { get; set; }
        public string? NotedBySignature { get; set; }

        [MaxLength(100)]
        public string? ApprovedByName { get; set; }
        public string? ApprovedBySignature { get; set; }

        // Totals, recalculated from the lines on every write.
        // UntaxedAmount is after line discounts (Odoo's "Untaxed Amount").
        public decimal UntaxedAmount { get; set; }

        public decimal VATAmount { get; set; }

        public decimal DiscountAmount { get; set; }

        public decimal GrandTotal { get; set; }

        [Required]
        [MaxLength(30)]
        public string Status { get; set; } = "RFQ";

        public DateTime CreatedAt { get; set; } = DateTime.Now;

        public DateTime? UpdatedAt { get; set; }

        public string? Remarks { get; set; }
        // Navigation
        public ICollection<PurchaseOrderItem> Items { get; set; } = new List<PurchaseOrderItem>();
        public ICollection<PurchaseReceipt> Receipts { get; set; } = new List<PurchaseReceipt>();
        public ICollection<VendorBill> Bills { get; set; } = new List<VendorBill>();
    }
}
