namespace converge_server.Models.Entities
{
    /* The CRM pipeline milestone dates (site survey → nego / review).

       They belong to a PROJECT — a quotation — not to the customer (user rule,
       2026-10-19), so a repeat client's second project is tracked on its own.
       Quotation carries them. Client keeps the same fields only as a holding
       place for dates recorded before any quotation exists (a new lead's site
       survey, say); CreateQuotationAsync moves them onto the new quotation.

       The board shows a client's CURRENT project: its newest open (Draft / Sent)
       quotation, or the client's held dates when it has none. */
    public interface IPipelineMilestones
    {
        DateTime? SiteSurveyEndorsedAt { get; set; }
        DateTime? SiteSurveyCompletedAt { get; set; }
        DateTime? EngineeringDesignEndorsedAt { get; set; }
        DateTime? EngineeringDesignCompletedAt { get; set; }
        DateTime? RfqBomEndorsedAt { get; set; }
        DateTime? RfqBomCompletedAt { get; set; }
        DateTime? QuoteEndorsedAt { get; set; }
        DateTime? QuoteSubmittedAt { get; set; }
        DateTime? NegoReviewStartedAt { get; set; }
        DateTime? NegoReviewCompletedAt { get; set; }
    }

    public static class PipelineMilestones
    {
        public static bool Any(IPipelineMilestones m) =>
            m.SiteSurveyEndorsedAt != null || m.SiteSurveyCompletedAt != null ||
            m.EngineeringDesignEndorsedAt != null || m.EngineeringDesignCompletedAt != null ||
            m.RfqBomEndorsedAt != null || m.RfqBomCompletedAt != null ||
            m.QuoteEndorsedAt != null || m.QuoteSubmittedAt != null ||
            m.NegoReviewStartedAt != null || m.NegoReviewCompletedAt != null;

        // Copies every date that is set on `from` and still empty on `to`.
        public static void CopyMissing(IPipelineMilestones from, IPipelineMilestones to)
        {
            to.SiteSurveyEndorsedAt ??= from.SiteSurveyEndorsedAt;
            to.SiteSurveyCompletedAt ??= from.SiteSurveyCompletedAt;
            to.EngineeringDesignEndorsedAt ??= from.EngineeringDesignEndorsedAt;
            to.EngineeringDesignCompletedAt ??= from.EngineeringDesignCompletedAt;
            to.RfqBomEndorsedAt ??= from.RfqBomEndorsedAt;
            to.RfqBomCompletedAt ??= from.RfqBomCompletedAt;
            to.QuoteEndorsedAt ??= from.QuoteEndorsedAt;
            to.QuoteSubmittedAt ??= from.QuoteSubmittedAt;
            to.NegoReviewStartedAt ??= from.NegoReviewStartedAt;
            to.NegoReviewCompletedAt ??= from.NegoReviewCompletedAt;
        }

        // Overwrites all ten (an edit form sends the full set).
        public static void Assign(IPipelineMilestones from, IPipelineMilestones to)
        {
            to.SiteSurveyEndorsedAt = from.SiteSurveyEndorsedAt;
            to.SiteSurveyCompletedAt = from.SiteSurveyCompletedAt;
            to.EngineeringDesignEndorsedAt = from.EngineeringDesignEndorsedAt;
            to.EngineeringDesignCompletedAt = from.EngineeringDesignCompletedAt;
            to.RfqBomEndorsedAt = from.RfqBomEndorsedAt;
            to.RfqBomCompletedAt = from.RfqBomCompletedAt;
            to.QuoteEndorsedAt = from.QuoteEndorsedAt;
            to.QuoteSubmittedAt = from.QuoteSubmittedAt;
            to.NegoReviewStartedAt = from.NegoReviewStartedAt;
            to.NegoReviewCompletedAt = from.NegoReviewCompletedAt;
        }

        public static void Clear(IPipelineMilestones m)
        {
            m.SiteSurveyEndorsedAt = null;
            m.SiteSurveyCompletedAt = null;
            m.EngineeringDesignEndorsedAt = null;
            m.EngineeringDesignCompletedAt = null;
            m.RfqBomEndorsedAt = null;
            m.RfqBomCompletedAt = null;
            m.QuoteEndorsedAt = null;
            m.QuoteSubmittedAt = null;
            m.NegoReviewStartedAt = null;
            m.NegoReviewCompletedAt = null;
        }
    }
}
