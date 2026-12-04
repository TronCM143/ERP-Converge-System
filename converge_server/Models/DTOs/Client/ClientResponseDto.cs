namespace converge_server.Models.DTOs.Client
{
    public class ClientResponseDto : converge_server.Models.Entities.IPipelineMilestones
    {
        public int Id { get; set; }
        public string Name { get; set; } = string.Empty;
        public string Address { get; set; } = string.Empty;
        public string? ContactNumber { get; set; }
        public string? ContactPerson { get; set; }
        public string? Email { get; set; }
        public string? Notes { get; set; }
        public string Stage { get; set; } = string.Empty;
        public DateTime? StageEnteredAt { get; set; }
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
        public DateTime? FirstFollowUpAt { get; set; }
        public DateTime? LastFollowUpAt { get; set; }
        public DateTime? WonAt { get; set; }
        public DateTime? LostAt { get; set; }
        // CSS hex, or null when the user hasn't picked one. See Client.AccentColor.
        public string? AccentColor { get; set; }

        /// <summary>Due date of the soonest open follow-up task, if any.</summary>
        public DateTime? NextFollowUpAt { get; set; }
        public int QuotationCount { get; set; }
        // Everything this client has already bought: approved quotations only.
        public decimal TotalSales { get; set; }
        // The deal on the table right now — the newest quotation's total and
        // name, whatever its status. Distinct from TotalSales, which stays 0
        // until a quotation is actually approved.
        public decimal? CurrentOpportunity { get; set; }
        public string? CurrentService { get; set; }

        /// <summary>
        /// Engineer sign-off state of the client's newest quotation:
        /// NotRequired / Pending / Approved / Rejected. The board shows it on the
        /// card so a salesperson sees a quote is stuck before dragging it.
        /// </summary>
        public string ApprovalState { get; set; } = "NotRequired";
        public DateTime LastUpdated { get; set; }

        /// <summary>
        /// Newest audit-log entry for the client or any of its quotations (stage
        /// moves, follow-ups, edits, approvals), falling back to CreatedAt. Drives
        /// the board's "stale deals" card. LastUpdated only sees quotation edits.
        /// </summary>
        public DateTime LastActivityAt { get; set; }

        /// <summary>
        /// The client's current project: newest open (Draft / Sent) quotation.
        /// The milestone dates in this DTO are that project's; with no open
        /// project they are the client's held, pre-quotation dates.
        /// </summary>
        public int? CurrentProjectId { get; set; }
        public string? CurrentProjectNumber { get; set; }

        /// <summary>Newest quotation's service-request number (SR-yyyy-nnn) and number.</summary>
        public string? SrNo { get; set; }
        public string? CurrentQuotationNumber { get; set; }

        /// <summary>
        /// Who created the client's first quotation (from the audit log) — the
        /// same "sales owner" rule the sales reports use. Null if unknown.
        /// </summary>
        public string? SalesOwner { get; set; }
        public DateTime CreatedAt { get; set; }
    }
}
