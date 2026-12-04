using converge_server.Data;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace converge_server.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("20261204090000_AddTechOperations")]
public sealed class AddTechOperations : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder) => migrationBuilder.Sql("""
        CREATE TABLE techops_projects (
            id uuid PRIMARY KEY, title varchar(160) NOT NULL,
            status text NOT NULL DEFAULT 'Open' CHECK (status IN ('Open','In progress','Completed')),
            created_at timestamptz NOT NULL DEFAULT now()
        );
        CREATE TABLE techops_work_orders (
            id uuid PRIMARY KEY, project_id uuid NOT NULL REFERENCES techops_projects(id),
            title varchar(160) NOT NULL,
            status text NOT NULL DEFAULT 'Open' CHECK (status IN ('Open','In progress','Completed')),
            created_at timestamptz NOT NULL DEFAULT now()
        );
        CREATE INDEX techops_work_orders_project_id ON techops_work_orders(project_id);
        """);

    protected override void Down(MigrationBuilder migrationBuilder) =>
        migrationBuilder.Sql("DROP TABLE techops_work_orders; DROP TABLE techops_projects;");
}
