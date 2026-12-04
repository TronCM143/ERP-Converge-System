using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace converge_server.Data.Migrations
{
    /// <inheritdoc />
    public partial class QuoteApprovalMoveTarget : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "ClearMilestones",
                table: "QuoteApprovals",
                type: "character varying(400)",
                maxLength: 400,
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "PreviousApprovalState",
                table: "QuoteApprovals",
                type: "integer",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "TargetMilestone",
                table: "QuoteApprovals",
                type: "character varying(60)",
                maxLength: 60,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "TargetStage",
                table: "QuoteApprovals",
                type: "character varying(30)",
                maxLength: 30,
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "ClearMilestones",
                table: "QuoteApprovals");

            migrationBuilder.DropColumn(
                name: "PreviousApprovalState",
                table: "QuoteApprovals");

            migrationBuilder.DropColumn(
                name: "TargetMilestone",
                table: "QuoteApprovals");

            migrationBuilder.DropColumn(
                name: "TargetStage",
                table: "QuoteApprovals");
        }
    }
}
