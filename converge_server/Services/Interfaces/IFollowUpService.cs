using converge_server.Models.DTOs.Sales;

namespace converge_server.Services.Interfaces
{
    public interface IFollowUpService
    {
        /// <summary>status: "open" (default), "done" or "all".</summary>
        Task<List<FollowUpResponseDto>> GetAsync(int? clientId, string status);
        Task<FollowUpResponseDto> CreateAsync(SaveFollowUpDto dto, string actorUsername);
        Task<FollowUpResponseDto?> UpdateAsync(int id, SaveFollowUpDto dto, string actorUsername);

        /// <summary>Marks the task done and stamps the client's follow-up milestones.</summary>
        Task<FollowUpResponseDto?> CompleteAsync(int id, string actorUsername);
        Task<bool> DeleteAsync(int id, string actorUsername);

        /// <summary>Notifies sales once about each open task that has fallen due. Returns how many were sent.</summary>
        Task<int> SendDueRemindersAsync();
    }
}
