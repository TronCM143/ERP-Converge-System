using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace converge_server.Models.Entities
{
    /* Goods received against a purchase order (Odoo "Receipt", WH/IN/…).

       Written once, when "Receive Products" is validated, and never edited: a
       receipt is the record of what arrived. Each validation is its own receipt,
       so a partial delivery and its backorder are two receipts. Received
       quantities on the order are the sum of these lines, and receiving a
       catalog product adds the quantity to its stock (an InventoryTransaction
       "In" row is written with it). */
    public class PurchaseReceipt
    {
        [Key]
        public int Id { get; set; }

        [Required]
        [MaxLength(20)]
        public string ReceiptNumber { get; set; } = string.Empty;

        [Required]
        public Guid PurchaseOrderId { get; set; }

        [ForeignKey(nameof(PurchaseOrderId))]
        public PurchaseOrder? PurchaseOrder { get; set; }

        public DateTime ReceivedAt { get; set; } = DateTime.UtcNow;

        [Required]
        [MaxLength(50)]
        public string ReceivedBy { get; set; } = string.Empty;

        public string? Notes { get; set; }

        public ICollection<PurchaseReceiptLine> Lines { get; set; } = new List<PurchaseReceiptLine>();
    }

    public class PurchaseReceiptLine
    {
        [Key]
        public int Id { get; set; }

        [Required]
        public int PurchaseReceiptId { get; set; }

        [ForeignKey(nameof(PurchaseReceiptId))]
        public PurchaseReceipt? Receipt { get; set; }

        [Required]
        public Guid PurchaseOrderItemId { get; set; }

        [ForeignKey(nameof(PurchaseOrderItemId))]
        public PurchaseOrderItem? PurchaseOrderItem { get; set; }

        public int Quantity { get; set; }
    }
}
