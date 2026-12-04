using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace converge_server.Models.Entities
{
    public enum QuoteApprovalStatus
    {
        Pending = 0,
        Approved = 1,
        Rejected = 2
    }

    /* One submission cycle of a quotation for engineer sign-off.

       Rejected work is resubmitted as a NEW row rather than by reopening the old
       one, so the set of rows for a quotation IS its approval history — which is
       why there is no separate QuoteApprovalHistory table. Each row already
       carries who submitted, who decided, both timestamps and the reason, and
       the AuditLog records the previous/new status alongside it.

       Deliberately NOT folded into Quotation.Status: that field already means
       "the deal was won/lost" — it drives TotalSales, the won-vs-lost chart and
       the CRM's Won/Lost columns — so an engineer approving a quote would book
       revenue. Approval is a separate axis and lives here. */
    public class QuoteApproval
    {
        [Key]
        public int Id { get; set; }

        [Required]
        public int QuotationId { get; set; }

        [ForeignKey(nameof(QuotationId))]
        public Quotation? Quotation { get; set; }

        [Required]
        public QuoteApprovalStatus Status { get; set; } = QuoteApprovalStatus.Pending;

        // Snapshot of the figure that triggered the requirement. Kept because the
        // quotation stays editable: the dashboard has to show what was actually
        // submitted, not what the total has drifted to since.
        [Column(TypeName = "decimal(14,2)")]
        public decimal AmountAtSubmission { get; set; }

        [Required]
        [MaxLength(50)]
        public string SubmittedBy { get; set; } = string.Empty;

        public DateTime SubmittedAt { get; set; } = DateTime.UtcNow;

        // Set once decided; null while Pending.
        [MaxLength(50)]
        public string? DecidedBy { get; set; }

        public DateTime? DecidedAt { get; set; }

        /* When the approvers were last chased about this request. Stored so a
           request is escalated once rather than on every sweep of the worker -
           an approver texted every ten minutes stops reading the texts. */
        public DateTime? EscalatedAt { get; set; }

        /* Flagged by sales in the Endorsed dialog ("this one is urgent"). Sorts
           first on the approval dashboard and is called out in the SMS, email
           and in-app notification, so the approver sees it before the queue. */
        public bool IsPriority { get; set; }

        /* What the approval is FOR. "Endorse" = sales asked to endorse the quote
           (the Endorse button on a project in RFQ / Quote, or the CRM's Endorsed
           dialog); approving it moves the client to Endorsed. "Move" = a card
           move on the CRM board that sales sent for approval instead of making
           it (the move dialog's "Needs admin approval"); approving it makes the
           move described by the Target* fields below. Null = the Nego / Review
           gate, where approving moves the client to Proposal. */
        [MaxLength(20)]
        public string? Purpose { get; set; }

        /* Purpose "Move" only: the board stage (ClientStage name) the card goes
           to once approved, the milestone date to record there (a sub-column of
           an expanded group), and the later milestones of that group to clear
           (a backward move), comma-separated. Names are whitelisted against
           ClientService.MilestoneLabels when submitted. */
        [MaxLength(30)]
        public string? TargetStage { get; set; }

        [MaxLength(60)]
        public string? TargetMilestone { get; set; }

        [MaxLength(400)]
        public string? ClearMilestones { get; set; }

        /* Purpose "Move" only: the quotation's own ApprovalState before this
           request set it to Pending, put back once the move is decided. A move
           approval is about the card, not the quote — leaving the quotation at
           Approved would make a later endorsement look already approved, and
           leaving it at Rejected would block the Nego / Review gate. */
        public QuotationApprovalState? PreviousApprovalState { get; set; }

        // Required by the API when rejecting — sales cannot act on "no".
        [MaxLength(1000)]
        public string? RejectionReason { get; set; }
    }
}
