using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace converge_server.Data.Migrations
{
    /// <inheritdoc />
    public partial class PurchaseOrderApproval : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<decimal>(
                name: "ApprovalAmount",
                table: "PurchaseRequests",
                type: "numeric(18,2)",
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "ApprovalDecidedAt",
                table: "PurchaseRequests",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "ApprovalDecidedBy",
                table: "PurchaseRequests",
                type: "character varying(50)",
                maxLength: 50,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "ApprovalNote",
                table: "PurchaseRequests",
                type: "character varying(500)",
                maxLength: 500,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "ApprovalNotifyEmailsJson",
                table: "PurchaseRequests",
                type: "text",
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "ApprovalRequestedAt",
                table: "PurchaseRequests",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "ApprovalRequestedBy",
                table: "PurchaseRequests",
                type: "character varying(50)",
                maxLength: 50,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "ApprovalState",
                table: "PurchaseRequests",
                type: "character varying(20)",
                maxLength: 20,
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "ApprovalAmount",
                table: "PurchaseRequests");

            migrationBuilder.DropColumn(
                name: "ApprovalDecidedAt",
                table: "PurchaseRequests");

            migrationBuilder.DropColumn(
                name: "ApprovalDecidedBy",
                table: "PurchaseRequests");

            migrationBuilder.DropColumn(
                name: "ApprovalNote",
                table: "PurchaseRequests");

            migrationBuilder.DropColumn(
                name: "ApprovalNotifyEmailsJson",
                table: "PurchaseRequests");

            migrationBuilder.DropColumn(
                name: "ApprovalRequestedAt",
                table: "PurchaseRequests");

            migrationBuilder.DropColumn(
                name: "ApprovalRequestedBy",
                table: "PurchaseRequests");

            migrationBuilder.DropColumn(
                name: "ApprovalState",
                table: "PurchaseRequests");
        }
    }
}
