using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace converge_server.Data.Migrations
{
    /// <inheritdoc />
    public partial class ClientPipelineMilestones : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<DateTime>(
                name: "EngineeringDesignCompletedAt",
                table: "Clients",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "EngineeringDesignEndorsedAt",
                table: "Clients",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "FirstFollowUpAt",
                table: "Clients",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "LastFollowUpAt",
                table: "Clients",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "LostAt",
                table: "Clients",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "NegoReviewCompletedAt",
                table: "Clients",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "NegoReviewStartedAt",
                table: "Clients",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "QuoteEndorsedAt",
                table: "Clients",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "QuoteSubmittedAt",
                table: "Clients",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "RfqBomCompletedAt",
                table: "Clients",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "RfqBomEndorsedAt",
                table: "Clients",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "SiteSurveyCompletedAt",
                table: "Clients",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "SiteSurveyEndorsedAt",
                table: "Clients",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "WonAt",
                table: "Clients",
                type: "timestamp with time zone",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "EngineeringDesignCompletedAt",
                table: "Clients");

            migrationBuilder.DropColumn(
                name: "EngineeringDesignEndorsedAt",
                table: "Clients");

            migrationBuilder.DropColumn(
                name: "FirstFollowUpAt",
                table: "Clients");

            migrationBuilder.DropColumn(
                name: "LastFollowUpAt",
                table: "Clients");

            migrationBuilder.DropColumn(
                name: "LostAt",
                table: "Clients");

            migrationBuilder.DropColumn(
                name: "NegoReviewCompletedAt",
                table: "Clients");

            migrationBuilder.DropColumn(
                name: "NegoReviewStartedAt",
                table: "Clients");

            migrationBuilder.DropColumn(
                name: "QuoteEndorsedAt",
                table: "Clients");

            migrationBuilder.DropColumn(
                name: "QuoteSubmittedAt",
                table: "Clients");

            migrationBuilder.DropColumn(
                name: "RfqBomCompletedAt",
                table: "Clients");

            migrationBuilder.DropColumn(
                name: "RfqBomEndorsedAt",
                table: "Clients");

            migrationBuilder.DropColumn(
                name: "SiteSurveyCompletedAt",
                table: "Clients");

            migrationBuilder.DropColumn(
                name: "SiteSurveyEndorsedAt",
                table: "Clients");

            migrationBuilder.DropColumn(
                name: "WonAt",
                table: "Clients");
        }
    }
}
