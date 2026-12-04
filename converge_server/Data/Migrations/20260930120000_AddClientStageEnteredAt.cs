using System;
using converge_server.Data;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace converge_server.Data.Migrations
{
    [DbContext(typeof(AppDbContext))]
    [Migration("20260930120000_AddClientStageEnteredAt")]
    public partial class AddClientStageEnteredAt : Migration
    {
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<DateTime>(
                name: "StageEnteredAt",
                table: "Clients",
                type: "timestamp with time zone",
                nullable: true);
        }

        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "StageEnteredAt",
                table: "Clients");
        }
    }
}