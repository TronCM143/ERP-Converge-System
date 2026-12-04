    using converge_server.Models.Entities;
    using System.ComponentModel.DataAnnotations;
    using System.ComponentModel.DataAnnotations.Schema;

    namespace converge_server.Models.Entities
    {
        public class PurchaseRequest
        {
            [Key]
            public Guid Id { get; set; } = Guid.NewGuid();

            [Required]
            [MaxLength(20)]
            public string PRNumber { get; set; } = string.Empty;

            [Required]
            [MaxLength(150)]
            public string ClientName { get; set; } = string.Empty;

            // The quotation's name when sent from sales ("project name").
            [MaxLength(200)]
            public string? ProjectName { get; set; }

            [Required]
            public string ShippingAddress { get; set; } = string.Empty;

            public DateTime RequestDate { get; set; } = DateTime.Now;

            [Required]
            [MaxLength(20)]
            public string Status { get; set; } = "Pending";

            public string? Remarks { get; set; }

            public DateTime CreatedAt { get; set; } = DateTime.Now;

            public DateTime? UpdatedAt { get; set; }

            // Set when this PR originated from a Quotation sent by the sales team
            public int? QuotationId { get; set; }

            [MaxLength(20)]
            public string? Source { get; set; }

            // Green-dot "unseen" indicator for sales-originated requests; cleared
            // the first time purchasing opens the request.
            public bool IsSeenByPurchasing { get; set; } = false;

            // Whole-request supporting document uploaded by purchasing (e.g. a
            // supplier quote), distinct from the auto-generated submission PDF.
            public string? AttachmentPdfUrl { get; set; }

            /* Purchase-order approval. "Submit Request" no longer creates the PO
               directly: it asks engineer/admin sign-off (ApprovalState Pending),
               and the PO is created at the moment it is approved. Rejected
               requests go back to purchasing with ApprovalNote as the reason and
               can be resubmitted. Status keeps its own meaning (Pending /
               Processing / Ordered); the full trail is in the audit log. */
            [MaxLength(20)]
            public string? ApprovalState { get; set; } // null | Pending | Approved | Rejected

            [MaxLength(50)]
            public string? ApprovalRequestedBy { get; set; }

            public DateTime? ApprovalRequestedAt { get; set; }

            [MaxLength(50)]
            public string? ApprovalDecidedBy { get; set; }

            public DateTime? ApprovalDecidedAt { get; set; }

            [MaxLength(500)]
            public string? ApprovalNote { get; set; }

            // BOM total at the moment it was submitted — what the approver signs.
            [Column(TypeName = "decimal(18,2)")]
            public decimal? ApprovalAmount { get; set; }

            // Who gets the PR PDF email once the PO is created on approval, as
            // chosen in the submit dialog. JSON list; null = default recipients,
            // "[]" = explicitly nobody.
            public string? ApprovalNotifyEmailsJson { get; set; }

            public ICollection<PurchaseRequestItem> Items { get; set; } = new List<PurchaseRequestItem>();
            public BillOfMaterial? BillOfMaterial { get; set; }
        }
    }

