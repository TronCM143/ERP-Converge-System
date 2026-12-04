using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace converge_server.Models.Entities
{
    /* One line of a purchase order. As in Odoo, a line is a product, or a
       section heading / note that only structures the document (LineType
       "section" / "note": no quantity, no price, never received or billed). */
    public class PurchaseOrderItem
    {
        [Key]
        public Guid Id { get; set; } = Guid.NewGuid();

        // Parent Purchase Order
        [Required]
        public Guid PurchaseOrderId { get; set; }

        [ForeignKey(nameof(PurchaseOrderId))]
        public PurchaseOrder? PurchaseOrder { get; set; }

        // Source BOM item — set for lines of an order made from a purchase request.
        public Guid? BillOfMaterialItemId { get; set; }

        [ForeignKey(nameof(BillOfMaterialItemId))]
        public BillOfMaterialItem? BillOfMaterialItem { get; set; }

        // Catalog product, when the line is one. Receiving it adds to its stock.
        public int? ProductId { get; set; }

        [ForeignKey(nameof(ProductId))]
        public Product? Product { get; set; }

        // "product" | "section" | "note"
        [MaxLength(10)]
        public string LineType { get; set; } = "product";

        // Display order on the document.
        public int Sequence { get; set; }

        [Required]
        [MaxLength(200)]
        public string ItemName { get; set; } = string.Empty;

        // Longer description printed under the name.
        public string? Description { get; set; }

        [Required]
        public int Quantity { get; set; }

        [Required]
        [MaxLength(20)]
        public string Unit { get; set; } = "pcs";

        [Column(TypeName = "numeric(18,2)")]
        public decimal UnitPrice { get; set; }

        [Column(TypeName = "numeric(5,2)")]
        public decimal TaxPercent { get; set; }

        [Column(TypeName = "numeric(18,2)")]
        public decimal DiscountAmount { get; set; }

        [Column(TypeName = "numeric(18,2)")]
        public decimal VATAmount { get; set; }

        // Quantity × unit price, before discount and tax.
        [Column(TypeName = "numeric(18,2)")]
        public decimal LineTotal { get; set; }

        public string? Remarks { get; set; }
    }
}
