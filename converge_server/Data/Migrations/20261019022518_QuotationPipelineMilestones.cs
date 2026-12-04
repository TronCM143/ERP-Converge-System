using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace converge_server.Data.Migrations
{
    /// <inheritdoc />
    public partial class QuotationPipelineMilestones : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<DateTime>(
                name: "EngineeringDesignCompletedAt",
                table: "Quotations",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "EngineeringDesignEndorsedAt",
                table: "Quotations",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "NegoReviewCompletedAt",
                table: "Quotations",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "NegoReviewStartedAt",
                table: "Quotations",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "QuoteEndorsedAt",
                table: "Quotations",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "QuoteSubmittedAt",
                table: "Quotations",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "RfqBomCompletedAt",
                table: "Quotations",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "RfqBomEndorsedAt",
                table: "Quotations",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "SiteSurveyCompletedAt",
                table: "Quotations",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "SiteSurveyEndorsedAt",
                table: "Quotations",
                type: "timestamp with time zone",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "EngineeringDesignCompletedAt",
                table: "Quotations");

            migrationBuilder.DropColumn(
                name: "EngineeringDesignEndorsedAt",
                table: "Quotations");

            migrationBuilder.DropColumn(
                name: "NegoReviewCompletedAt",
                table: "Quotations");

            migrationBuilder.DropColumn(
                name: "NegoReviewStartedAt",
                table: "Quotations");

            migrationBuilder.DropColumn(
                name: "QuoteEndorsedAt",
                table: "Quotations");

            migrationBuilder.DropColumn(
                name: "QuoteSubmittedAt",
                table: "Quotations");

            migrationBuilder.DropColumn(
                name: "RfqBomCompletedAt",
                table: "Quotations");

            migrationBuilder.DropColumn(
                name: "RfqBomEndorsedAt",
                table: "Quotations");

            migrationBuilder.DropColumn(
                name: "SiteSurveyCompletedAt",
                table: "Quotations");

            migrationBuilder.DropColumn(
                name: "SiteSurveyEndorsedAt",
                table: "Quotations");
        }
    }
}
