using System.ComponentModel.DataAnnotations;

namespace converge_server.Models.Entities
{
    /* The chatter beside a document (Odoo mail.message), for purchase orders
       and vendor bills. EntityType + EntityId name the record, the same way
       AuditLog does, so one table serves every document type.

       Kind "message" = Send message: emailed to the recipients listed in
       EmailedTo (usually the vendor) and kept here. Kind "note" = Log note:
       internal only, never sent. Status changes and other system events are not
       stored here — the chatter reads them from AuditLog. */
    public class RecordMessage
    {
        [Key]
        public int Id { get; set; }

        [Required]
        [MaxLength(30)]
        public string EntityType { get; set; } = string.Empty;

        [Required]
        [MaxLength(64)]
        public string EntityId { get; set; } = string.Empty;

        [Required]
        [MaxLength(10)]
        public string Kind { get; set; } = "note";

        [Required]
        public string Body { get; set; } = string.Empty;

        [Required]
        [MaxLength(50)]
        public string Author { get; set; } = string.Empty;

        // Comma-separated addresses a message was emailed to.
        [MaxLength(1000)]
        public string? EmailedTo { get; set; }

        public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    }

    /* A scheduled activity on a document (Odoo mail.activity): a to-do, call,
       email or meeting, due on a date and assigned to a user. Marking it done
       stamps DoneAt and logs a note in the chatter. */
    public class RecordActivity
    {
        [Key]
        public int Id { get; set; }

        [Required]
        [MaxLength(30)]
        public string EntityType { get; set; } = string.Empty;

        [Required]
        [MaxLength(64)]
        public string EntityId { get; set; } = string.Empty;

        // "To-Do" | "Email" | "Call" | "Meeting" | "Upload Document"
        [Required]
        [MaxLength(30)]
        public string ActivityType { get; set; } = "To-Do";

        [Required]
        [MaxLength(200)]
        public string Summary { get; set; } = string.Empty;

        public string? Note { get; set; }

        public DateTime DueDate { get; set; }

        [Required]
        [MaxLength(50)]
        public string AssignedTo { get; set; } = string.Empty;

        [Required]
        [MaxLength(50)]
        public string CreatedBy { get; set; } = string.Empty;

        public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

        public DateTime? DoneAt { get; set; }

        [MaxLength(50)]
        public string? DoneBy { get; set; }

        public string? Feedback { get; set; }
    }
}
