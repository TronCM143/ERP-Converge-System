using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace converge_server.Models.Entities
{
    /* A scheduled "get back to this client" for the sales team.

       Client.FirstFollowUpAt / LastFollowUpAt only ever recorded that a
       follow-up HAD happened - there was nowhere to say one was due, so nothing
       could remind anyone. A task is the forward-looking half: it carries a due
       date, the reminder worker turns it into a notification on the day, and
       completing it stamps those two milestone dates, so the client's pipeline
       history keeps filling in exactly as before.

       DueAt is a calendar date stored as UTC midnight, the same convention as
       Quotation.ValidUntil - the board asks "is this due today", never "at what
       minute". */
    public class FollowUpTask
    {
        [Key]
        public int Id { get; set; }

        [Required]
        public int ClientId { get; set; }

        [ForeignKey(nameof(ClientId))]
        public Client? Client { get; set; }

        [Required]
        [MaxLength(200)]
        public string Title { get; set; } = string.Empty;

        [MaxLength(1000)]
        public string? Notes { get; set; }

        public DateTime DueAt { get; set; }

        public bool IsDone { get; set; }

        public DateTime? CompletedAt { get; set; }

        [MaxLength(50)]
        public string? CompletedBy { get; set; }

        [MaxLength(50)]
        public string CreatedBy { get; set; } = string.Empty;

        public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

        /* Set once the reminder worker has notified about this task, so a sweep
           every half hour does not repeat the same reminder all day. Cleared when
           the due date is moved, which re-arms it for the new date. */
        public DateTime? ReminderSentAt { get; set; }
    }
}
