using converge_server.Models.DTOs.Client;
using converge_server.Models.Entities;

namespace converge_server.Services.Interfaces
{
    public record StageChangeResult(ClientStage OldStage, ClientStage NewStage, bool EnteredWon, bool EnteredLost);

    public interface IClientService
    {
        Task<List<ClientResponseDto>> GetClientsAsync();
        Task<ClientResponseDto?> GetClientAsync(int clientId);
        Task<ClientResponseDto> CreateClientAsync(CreateClientDto dto);
        Task<ClientResponseDto?> UpdateClientAsync(int clientId, CreateClientDto dto);
        Task<(ClientResponseDto? Client, bool WonSheetSaved)> UpdateClientStageAsync(int clientId, ClientStage stage);
        Task<ClientResponseDto?> UpdateClientAccentAsync(int clientId, string? accentColor);
        /* DecidedQuotationNumber/Amount describe the quotation this move settled:
           APPROVED when the card entered Won, REJECTED when it entered Lost. One
           field pair rather than two, because a single drag can only ever be one
           of the two. */
        Task<bool> StampMilestoneAsync(int clientId, string milestone, string actorUsername);
        /* A drop into a sub-column: records `stamp` (only if empty) and clears
           `clear` — the group's later dates, on a backward move. */
        Task ApplyMilestoneMoveAsync(int clientId, string? stamp, IReadOnlyCollection<string>? clear, string actorUsername);
        /* Makes a board move that was held for approval, once it is approved. */
        Task<bool> ApplyApprovedMoveAsync(int clientId, ClientStage stage, string? milestone, IReadOnlyCollection<string>? clear, string actorUsername);
        Task<(bool Success, bool WonSheetSaved, string? DecidedQuotationNumber, decimal? DecidedAmount)> ReorderClientsAsync(ClientStage stage, List<int> orderedClientIds, string actorUsername, List<string>? wonNotifyEmails = null, string? lossReason = null, bool skipApproval = false);
        Task<StageChangeResult?> PrepareStageChangeAsync(Client trackedClient, ClientStage newStage, string actorUsername, bool skipApproval = false);
    }
}
