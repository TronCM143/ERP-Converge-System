using System.ComponentModel.DataAnnotations;

namespace converge_server.Models.DTOs.Client
{
    public class CreateClientDto : converge_server.Models.Entities.IPipelineMilestones
    {
        [Required]
        public string Name { get; set; } = string.Empty;

        [Required]
        public string Address { get; set; } = string.Empty;

        public string? ContactNumber { get; set; }

        public string? ContactPerson { get; set; }

        public string? Email { get; set; }

        public string? Notes { get; set; }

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
    }
}
