namespace converge_server.Models.DTOs.Quotation
{
    // Body of PUT /api/quotations/{id}/milestones: the full set of ten dates
    // for one project (null clears a date).
    public class ProjectMilestonesDto : converge_server.Models.Entities.IPipelineMilestones
    {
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
    }
}
