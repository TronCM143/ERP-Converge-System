using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace converge_server.Models.Entities
{
    public enum QuotationStatus
    {
        Draft = 0,
        Sent = 1,
        Approved = 2,
        Rejected = 3
    }

    /* Where a quotation stands with engineer sign-off. Separate from
       QuotationStatus, which means won/lost — see QuoteApproval for why.

       Denormalised from the newest QuoteApproval row on purpose: the CRM board
       renders every client's card and needs the state per quotation without a
       per-card query, and the stage gate reads it on every drag. Written in the
       same transaction as the approval row it mirrors. */
    public enum QuotationApprovalState
    {
        NotRequired = 0,
        Pending = 1,
        Approved = 2,
        Rejected = 3
    }

    public class Quotation : IPipelineMilestones
    {
        [Key]
        public int Id { get; set; }

        [Required]
        [MaxLength(50)]
        public string QuotationNumber { get; set; } = string.Empty;

        [MaxLength(30)]
        public string ServiceRequestNumber { get; set; } = string.Empty;

        [Required]
        [MaxLength(200)]
        public string QuotationName { get; set; } = string.Empty;

        public string? OriginalPrompt { get; set; }

        // Free-form quotation-level note (terms, delivery remarks, etc.)
        public string? Notes { get; set; }

        [MaxLength(200)]
        public string? ProjectType { get; set; }

        /* This project's pipeline milestones (see PipelineMilestones). Per
           quotation, so each project of a repeat client is tracked on its own. */
        public DateTime? SiteSurveyEndorsedAt { get; set; }
        public DateTime? SiteSurveyCompletedAt { get; set; }
        public DateTime? EngineeringDesignEndorsedAt { get; set; }
        public DateTime? EngineeringDesignCompletedAt { get; set; }
        public DateTime? RfqBomEndorsedAt { get; set; }
        public DateTime? RfqBomCompletedAt { get; set; }
        public DateTime? QuoteEndorsedAt { get; set; }
        public DateTime? QuoteSubmittedAt { get; set; }
        public DateTime? NegoReviewStartedAt { get; set; }
        public DateTime? NegoReviewCompletedAt { get; set; }

        [MaxLength(200)]
        public string? ProcurementType { get; set; }

        [MaxLength(200)]
        public string? EndorsedBy { get; set; }

        public DateTime? EndorsementDate { get; set; }

        [Required]
        public int ClientId { get; set; }

        [ForeignKey(nameof(ClientId))]
        public Client? Client { get; set; }

        [Required]
        public QuotationStatus Status { get; set; } = QuotationStatus.Draft;

        /* The date this quotation stops being an offer, stamped when it is
           created from the validity period in Settings.

           STORED, not computed from CreatedAt on the way out. The setting is
           allowed to change, and a quote already sent to a client has to keep
           the deadline it was sent with - recalculating would silently move a
           deadline the client is holding us to. Null for quotations raised
           before this existed; the PDF simply omits the line. */
        public DateTime? ValidUntil { get; set; }

        /* Bookkeeping for the reminder worker: each is stamped the first time
           the matching notification goes out ("expires in N days", then
           "expired"), so a sweep every half hour sends each one once. Expiry
           itself is never stored - it is ValidUntil in the past on a quotation
           that is still Draft or Sent, the same way Invoice derives Overdue. */
        public DateTime? ExpiryReminderSentAt { get; set; }

        public DateTime? ExpiredNotifiedAt { get; set; }

        public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

        public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;

        [Column(TypeName = "decimal(14,2)")]
        public decimal MaterialsTotal { get; set; }

        [Column(TypeName = "decimal(14,2)")]
        public decimal LaborTotal { get; set; }

        [Column(TypeName = "decimal(14,2)")]
        public decimal GrandTotal { get; set; }

        // Set once this quotation has been sent to Purchasing
        public Guid? PurchaseRequestId { get; set; }

        [ForeignKey(nameof(PurchaseRequestId))]
        public PurchaseRequest? PurchaseRequest { get; set; }

        [Required]
        public QuotationApprovalState ApprovalState { get; set; } = QuotationApprovalState.NotRequired;

        // Every submission cycle, newest last. Doubles as the approval history.
        public ICollection<QuoteApproval> Approvals { get; set; } = new List<QuoteApproval>();

        // The order this quotation became once won. At most one (unique index).
        public SalesOrder? SalesOrder { get; set; }

        public ICollection<QuotationMaterialItem> MaterialItems { get; set; } = new List<QuotationMaterialItem>();
        public ICollection<QuotationLaborItem> LaborItems { get; set; } = new List<QuotationLaborItem>();
    }
}
