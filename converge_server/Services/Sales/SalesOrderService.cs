using converge_server.Data;
using converge_server.Models.DTOs.Sales;
using converge_server.Models.Entities;
using converge_server.Services.Interfaces;
using Microsoft.EntityFrameworkCore;

namespace converge_server.Services.Sales
{
    public class SalesOrderService : ISalesOrderService
    {
        private readonly AppDbContext _context;
        private readonly IAuditService _auditService;
        private readonly IUserNotificationService _notifications;
        private readonly ILogger<SalesOrderService> _logger;

        public SalesOrderService(
            AppDbContext context,
            IAuditService auditService,
            IUserNotificationService notifications,
            ILogger<SalesOrderService> logger)
        {
            _context = context;
            _auditService = auditService;
            _notifications = notifications;
            _logger = logger;
        }

        /* Forward-only, one step at a time, with Cancelled reachable from any
           open state. Skipping straight from Confirmed to Completed would leave
           the order with no record of when it actually went out. */
        private static readonly Dictionary<SalesOrderStatus, SalesOrderStatus[]> AllowedTransitions = new()
        {
            [SalesOrderStatus.Confirmed] = new[] { SalesOrderStatus.InProgress, SalesOrderStatus.Cancelled },
            [SalesOrderStatus.InProgress] = new[] { SalesOrderStatus.Delivered, SalesOrderStatus.Cancelled },
            [SalesOrderStatus.Delivered] = new[] { SalesOrderStatus.Completed, SalesOrderStatus.Cancelled },
            [SalesOrderStatus.Completed] = Array.Empty<SalesOrderStatus>(),
            [SalesOrderStatus.Cancelled] = Array.Empty<SalesOrderStatus>()
        };

        /* SO-{year}-{sequence}, the same scheme and the same zero-padding caveat
           as quotation numbers: ordering by the string only works while the
           sequence is fixed-width. */
        private async Task<string> NextOrderNumberAsync()
        {
            var prefix = $"SO-{DateTime.UtcNow.Year}-";
            var last = await _context.SalesOrders
                .Where(o => o.OrderNumber.StartsWith(prefix))
                .OrderByDescending(o => o.OrderNumber)
                .Select(o => o.OrderNumber)
                .FirstOrDefaultAsync();

            var next = 1;
            if (last != null && int.TryParse(last.Split('-').Last(), out var seq)) next = seq + 1;
            return $"{prefix}{next:0000}";
        }

        private IQueryable<SalesOrder> WithDetails() => _context.SalesOrders
            .AsNoTracking()
            .Include(o => o.Client)
            .Include(o => o.Items)
            .Include(o => o.Quotation)
                .ThenInclude(q => q!.PurchaseRequest);

        private async Task<List<SalesOrderResponseDto>> MapAsync(List<SalesOrder> orders)
        {
            var quotationIds = orders.Select(o => o.QuotationId).ToList();

            // Invoices hang off the quotation, not the order (the invoicing module
            // predates orders), so they are gathered by quotation id in one query.
            var invoices = await _context.Invoices
                .AsNoTracking()
                .Where(i => i.QuotationId != null && quotationIds.Contains(i.QuotationId.Value))
                .Select(i => new
                {
                    QuotationId = i.QuotationId!.Value,
                    Dto = new SalesOrderInvoiceDto
                    {
                        Id = i.Id,
                        InvoiceNumber = i.InvoiceNumber,
                        Status = i.Status.ToString(),
                        Total = i.Total,
                        Paid = i.Payments.Sum(p => (decimal?)p.Amount) ?? 0m,
                        DueDate = i.DueDate
                    }
                })
                .ToListAsync();

            return orders.Select(o => new SalesOrderResponseDto
            {
                Id = o.Id,
                OrderNumber = o.OrderNumber,
                ClientId = o.ClientId,
                ClientName = o.Client?.Name ?? string.Empty,
                QuotationId = o.QuotationId,
                QuotationNumber = o.Quotation?.QuotationNumber ?? string.Empty,
                QuotationName = o.Quotation?.QuotationName ?? string.Empty,
                PurchaseRequestId = o.Quotation?.PurchaseRequestId,
                PurchaseRequestNumber = o.Quotation?.PurchaseRequest?.PRNumber,
                Status = o.Status.ToString(),
                CustomerPoNumber = o.CustomerPoNumber,
                ExpectedDeliveryDate = o.ExpectedDeliveryDate,
                Notes = o.Notes,
                MaterialsTotal = o.MaterialsTotal,
                LaborTotal = o.LaborTotal,
                Total = o.Total,
                CreatedBy = o.CreatedBy,
                CreatedAt = o.CreatedAt,
                UpdatedAt = o.UpdatedAt,
                Items = o.Items.OrderBy(i => i.SortOrder).Select(i => new SalesOrderItemResponseDto
                {
                    Id = i.Id,
                    Kind = i.Kind,
                    Description = i.Description,
                    Quantity = i.Quantity,
                    Unit = i.Unit,
                    UnitPrice = i.UnitPrice,
                    LineTotal = i.LineTotal
                }).ToList(),
                Invoices = invoices.Where(x => x.QuotationId == o.QuotationId).Select(x => x.Dto).ToList()
            }).ToList();
        }

        public async Task<List<SalesOrderResponseDto>> GetAsync(int? clientId, string status)
        {
            var query = WithDetails();
            if (clientId.HasValue) query = query.Where(o => o.ClientId == clientId.Value);

            query = status?.ToLowerInvariant() switch
            {
                "open" => query.Where(o => o.Status != SalesOrderStatus.Completed && o.Status != SalesOrderStatus.Cancelled),
                "closed" => query.Where(o => o.Status == SalesOrderStatus.Completed || o.Status == SalesOrderStatus.Cancelled),
                _ => query
            };

            var orders = await query.OrderByDescending(o => o.CreatedAt).Take(300).ToListAsync();
            return await MapAsync(orders);
        }

        public async Task<SalesOrderResponseDto?> GetByIdAsync(int id)
        {
            var order = await WithDetails().FirstOrDefaultAsync(o => o.Id == id);
            return order == null ? null : (await MapAsync(new List<SalesOrder> { order })).Single();
        }

        private static DateTime? AsUtcDate(DateTime? value) =>
            value.HasValue ? DateTime.SpecifyKind(value.Value.Date, DateTimeKind.Utc) : null;

        public async Task<SalesOrderResponseDto> CreateFromQuotationAsync(int quotationId, string actorUsername, CreateSalesOrderDto? details = null)
        {
            var existing = await _context.SalesOrders.AsNoTracking().FirstOrDefaultAsync(o => o.QuotationId == quotationId);
            if (existing != null) return (await GetByIdAsync(existing.Id))!;

            var quotation = await _context.Quotations
                .Include(q => q.Client)
                .Include(q => q.MaterialItems)
                .Include(q => q.LaborItems)
                .FirstOrDefaultAsync(q => q.Id == quotationId)
                ?? throw new KeyNotFoundException("Quotation not found.");

            if (quotation.Status != QuotationStatus.Approved)
            {
                throw new InvalidOperationException("Only a won (approved) quotation can become a sales order.");
            }

            var order = new SalesOrder
            {
                OrderNumber = await NextOrderNumberAsync(),
                ClientId = quotation.ClientId,
                QuotationId = quotation.Id,
                Status = SalesOrderStatus.Confirmed,
                CustomerPoNumber = string.IsNullOrWhiteSpace(details?.CustomerPoNumber) ? null : details!.CustomerPoNumber.Trim(),
                ExpectedDeliveryDate = AsUtcDate(details?.ExpectedDeliveryDate),
                Notes = string.IsNullOrWhiteSpace(details?.Notes) ? null : details!.Notes.Trim(),
                // Totals copied, not recomputed: the order is what the client
                // agreed to, which is exactly the quotation's stored figures.
                MaterialsTotal = quotation.MaterialsTotal,
                LaborTotal = quotation.LaborTotal,
                Total = quotation.GrandTotal,
                CreatedBy = actorUsername,
                CreatedAt = DateTime.UtcNow,
                UpdatedAt = DateTime.UtcNow
            };

            var sort = 0;
            foreach (var m in quotation.MaterialItems.OrderBy(i => i.SortOrder))
            {
                order.Items.Add(new SalesOrderItem
                {
                    Kind = "Material",
                    Description = m.ItemName,
                    Quantity = m.Quantity,
                    Unit = m.Unit,
                    UnitPrice = m.UnitPrice,
                    LineTotal = m.LineTotal,
                    SortOrder = sort++
                });
            }
            foreach (var l in quotation.LaborItems.OrderBy(i => i.SortOrder))
            {
                order.Items.Add(new SalesOrderItem
                {
                    Kind = "Labor",
                    Description = string.IsNullOrWhiteSpace(l.Description) ? "Labor" : l.Description,
                    Quantity = 1,
                    Unit = "lot",
                    UnitPrice = l.LineTotal,
                    LineTotal = l.LineTotal,
                    SortOrder = sort++
                });
            }

            _context.SalesOrders.Add(order);
            await _context.SaveChangesAsync();

            await _auditService.LogAsync("SalesOrder", order.Id.ToString(), "Created", actorUsername,
                null, order.OrderNumber, $"{order.OrderNumber} confirmed from {quotation.QuotationNumber} - {order.Total:N2}");

            try
            {
                // Purchasing fulfils the order, so the news goes to them.
                await _notifications.AddAsync(
                    "purchasing",
                    "SalesOrderCreated",
                    $"🧾 New sales order {order.OrderNumber} — {quotation.Client?.Name}",
                    $"From {quotation.QuotationNumber} · ₱{order.Total:N2}",
                    $"/purchasing/orders?order={order.Id}");
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "Failed to notify about sales order {OrderNumber}", order.OrderNumber);
            }

            return (await GetByIdAsync(order.Id))!;
        }

        public async Task<SalesOrderResponseDto?> TryCreateForWonQuotationAsync(int quotationId, string actorUsername)
        {
            /* Called from inside the Won flows. Creating the order is a
               consequence of winning, not a condition of it - a failure here
               must not undo a booked deal, so it is logged and swallowed. The
               quotation list offers "Create sales order" for any approved quote
               without one, which is the recovery path. */
            try
            {
                return await CreateFromQuotationAsync(quotationId, actorUsername);
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Automatic sales order creation failed for quotation {QuotationId}", quotationId);
                return null;
            }
        }

        public async Task<SalesOrderResponseDto?> UpdateAsync(int id, UpdateSalesOrderDto dto, string actorUsername)
        {
            var order = await _context.SalesOrders.FirstOrDefaultAsync(o => o.Id == id);
            if (order == null) return null;

            string? statusChange = null;
            if (!string.IsNullOrWhiteSpace(dto.Status))
            {
                if (!Enum.TryParse<SalesOrderStatus>(dto.Status, ignoreCase: true, out var next))
                {
                    throw new InvalidOperationException($"Unknown status '{dto.Status}'.");
                }

                if (next != order.Status)
                {
                    if (!AllowedTransitions[order.Status].Contains(next))
                    {
                        throw new InvalidOperationException($"A {order.Status} order can't move to {next}.");
                    }
                    statusChange = $"{order.Status}|{next}";
                    order.Status = next;
                }
            }

            // Closed orders are a record; only open ones take detail edits.
            var isOpen = order.Status != SalesOrderStatus.Completed && order.Status != SalesOrderStatus.Cancelled;
            if (isOpen || statusChange != null)
            {
                if (dto.CustomerPoNumber != null)
                {
                    order.CustomerPoNumber = string.IsNullOrWhiteSpace(dto.CustomerPoNumber) ? null : dto.CustomerPoNumber.Trim();
                }
                if (dto.ClearExpectedDeliveryDate)
                {
                    order.ExpectedDeliveryDate = null;
                }
                else if (dto.ExpectedDeliveryDate.HasValue)
                {
                    order.ExpectedDeliveryDate = AsUtcDate(dto.ExpectedDeliveryDate);
                }
                if (dto.Notes != null)
                {
                    order.Notes = string.IsNullOrWhiteSpace(dto.Notes) ? null : dto.Notes.Trim();
                }
            }

            order.UpdatedAt = DateTime.UtcNow;
            await _context.SaveChangesAsync();

            if (statusChange != null)
            {
                var parts = statusChange.Split('|');
                await _auditService.LogAsync("SalesOrder", order.Id.ToString(), "StatusChanged", actorUsername,
                    parts[0], parts[1], $"{order.OrderNumber} moved from {parts[0]} to {parts[1]}");
            }
            else
            {
                await _auditService.LogAsync("SalesOrder", order.Id.ToString(), "Updated", actorUsername,
                    null, order.OrderNumber);
            }

            return await GetByIdAsync(order.Id);
        }
    }
}
