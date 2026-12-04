using converge_server.Models.Entities;
using Microsoft.EntityFrameworkCore;

namespace converge_server.Data
{
    public class AppDbContext : DbContext
    {
        public AppDbContext(DbContextOptions<AppDbContext> options)
            : base(options)
        {
        }
        public DbSet<Product> Products { get; set; }
        public DbSet<PurchaseRequest> PurchaseRequests { get; set; }
        public DbSet<PurchaseRequestItem> PurchaseRequestItems { get; set; }
        public DbSet<BillOfMaterial> BillOfMaterials { get; set; }
        public DbSet<BillOfMaterialItem> BillOfMaterialItems { get; set; }
        public DbSet<PurchaseOrder> PurchaseOrders { get; set; }
        public DbSet<PurchaseOrderItem> PurchaseOrderItems { get; set; }
        public DbSet<User> Users { get; set; }
        public DbSet<QuoteApproval> QuoteApprovals { get; set; }
        public DbSet<AppSetting> AppSettings { get; set; }
        public DbSet<ProductAttachment> ProductAttachments { get; set; }
        public DbSet<Supplier> Suppliers { get; set; }
        public DbSet<Invoice> Invoices { get; set; }
        public DbSet<InvoiceItem> InvoiceItems { get; set; }
        public DbSet<Payment> Payments { get; set; }
        public DbSet<Client> Clients { get; set; }
        public DbSet<Quotation> Quotations { get; set; }
        public DbSet<QuotationMaterialItem> QuotationMaterialItems { get; set; }
        public DbSet<QuotationLaborItem> QuotationLaborItems { get; set; }
        public DbSet<AuditLog> AuditLogs { get; set; }
        public DbSet<NotificationRecipient> NotificationRecipients { get; set; }
        public DbSet<NotificationPreference> NotificationPreferences { get; set; }
        public DbSet<DepartmentEmail> DepartmentEmails { get; set; }
        public DbSet<UserNotification> UserNotifications { get; set; }
        public DbSet<GoogleOAuthCredential> GoogleOAuthCredentials { get; set; }
        public DbSet<InventoryTransaction> InventoryTransactions { get; set; }
        public DbSet<FollowUpTask> FollowUpTasks { get; set; }
        public DbSet<SalesOrder> SalesOrders { get; set; }
        public DbSet<SalesOrderItem> SalesOrderItems { get; set; }
        // Purchase (Odoo-style): receipts, vendor bills, and the document chatter.
        public DbSet<PurchaseReceipt> PurchaseReceipts { get; set; }
        public DbSet<PurchaseReceiptLine> PurchaseReceiptLines { get; set; }
        public DbSet<VendorBill> VendorBills { get; set; }
        public DbSet<VendorBillLine> VendorBillLines { get; set; }
        public DbSet<RecordMessage> RecordMessages { get; set; }
        public DbSet<RecordActivity> RecordActivities { get; set; }

        protected override void OnModelCreating(ModelBuilder modelBuilder)
        {
            base.OnModelCreating(modelBuilder);

            modelBuilder.Entity<User>()
                .HasIndex(u => u.Username)
                .IsUnique();

            modelBuilder.Entity<AuditLog>()
                .HasIndex(a => new { a.EntityType, a.EntityId });

            modelBuilder.Entity<DepartmentEmail>()
                .HasIndex(d => d.Department)
                .IsUnique();

            modelBuilder.Entity<UserNotification>()
                .HasIndex(n => new { n.TargetRole, n.IsRead });

            modelBuilder.Entity<InventoryTransaction>()
                .HasIndex(t => new { t.ProductId, t.OccurredAt });

            // The reminder sweep and the CRM rail both ask "open tasks by due date".
            modelBuilder.Entity<FollowUpTask>()
                .HasIndex(t => new { t.IsDone, t.DueAt });

            modelBuilder.Entity<SalesOrder>()
                .HasIndex(o => o.OrderNumber)
                .IsUnique();

            // One order per quotation: winning the same quote twice must not
            // produce two orders for one job.
            modelBuilder.Entity<SalesOrder>()
                .HasOne(o => o.Quotation)
                .WithOne(q => q.SalesOrder)
                .HasForeignKey<SalesOrder>(o => o.QuotationId);

            /* Purchase. Documents keep their history: deleting a vendor, product
               or BOM line only unlinks the orders and bills that used it, and a
               received order line cannot be deleted at all (the service also
               refuses it with a message). */
            modelBuilder.Entity<PurchaseOrder>()
                .HasIndex(p => p.PONumber)
                .IsUnique();
            modelBuilder.Entity<PurchaseOrder>()
                .HasIndex(p => new { p.Status, p.CreatedAt });
            modelBuilder.Entity<PurchaseOrder>()
                .HasOne(p => p.Vendor)
                .WithMany()
                .HasForeignKey(p => p.VendorId)
                .OnDelete(DeleteBehavior.SetNull);
            modelBuilder.Entity<PurchaseOrder>()
                .HasOne(p => p.BillOfMaterial)
                .WithMany()
                .HasForeignKey(p => p.BillOfMaterialId)
                .OnDelete(DeleteBehavior.SetNull);
            modelBuilder.Entity<PurchaseOrderItem>()
                .HasOne(i => i.BillOfMaterialItem)
                .WithMany()
                .HasForeignKey(i => i.BillOfMaterialItemId)
                .OnDelete(DeleteBehavior.SetNull);
            modelBuilder.Entity<PurchaseOrderItem>()
                .HasOne(i => i.Product)
                .WithMany()
                .HasForeignKey(i => i.ProductId)
                .OnDelete(DeleteBehavior.SetNull);

            modelBuilder.Entity<PurchaseReceipt>()
                .HasIndex(r => r.ReceiptNumber)
                .IsUnique();
            modelBuilder.Entity<PurchaseReceipt>()
                .HasOne(r => r.PurchaseOrder)
                .WithMany(p => p.Receipts)
                .HasForeignKey(r => r.PurchaseOrderId)
                .OnDelete(DeleteBehavior.Cascade);
            modelBuilder.Entity<PurchaseReceiptLine>()
                .HasOne(l => l.PurchaseOrderItem)
                .WithMany()
                .HasForeignKey(l => l.PurchaseOrderItemId)
                .OnDelete(DeleteBehavior.Restrict);

            modelBuilder.Entity<VendorBill>()
                .HasIndex(b => b.BillNumber)
                .IsUnique();
            modelBuilder.Entity<VendorBill>()
                .HasOne(b => b.PurchaseOrder)
                .WithMany(p => p.Bills)
                .HasForeignKey(b => b.PurchaseOrderId)
                .OnDelete(DeleteBehavior.SetNull);
            modelBuilder.Entity<VendorBill>()
                .HasOne(b => b.Vendor)
                .WithMany()
                .HasForeignKey(b => b.VendorId)
                .OnDelete(DeleteBehavior.SetNull);
            modelBuilder.Entity<VendorBillLine>()
                .HasOne(l => l.PurchaseOrderItem)
                .WithMany()
                .HasForeignKey(l => l.PurchaseOrderItemId)
                .OnDelete(DeleteBehavior.SetNull);

            modelBuilder.Entity<RecordMessage>()
                .HasIndex(m => new { m.EntityType, m.EntityId });
            modelBuilder.Entity<RecordActivity>()
                .HasIndex(a => new { a.EntityType, a.EntityId });
            modelBuilder.Entity<RecordActivity>()
                .HasIndex(a => new { a.AssignedTo, a.DoneAt });
        }
    }
}

