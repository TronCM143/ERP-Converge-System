using System.ComponentModel.DataAnnotations;

namespace converge_server.Models.DTOs.Products
{
    public class ProductUpsertDto
    {
        /* Lengths match the database columns, so an over-long value is refused
           here with a message saying which field, instead of failing inside the
           INSERT as a bare 500 (which is what "Add to Inventory" from the
           quotation editor did with a long product name).

           ProductName is held to 200, not the column's 300: the name is copied
           onto purchase-request, BOM and purchase-order lines, whose ItemName
           columns are 200, so a 201–300 character name would save here and then
           break "Send to Purchasing" later. */
        [Required]
        [MaxLength(100, ErrorMessage = "Category can be at most 100 characters.")]
        public string Category { get; set; } = string.Empty;

        [MaxLength(100, ErrorMessage = "Subcategory can be at most 100 characters.")]
        public string? Subcategory { get; set; }

        [Required]
        [MaxLength(150, ErrorMessage = "Brand can be at most 150 characters.")]
        public string Brand { get; set; } = string.Empty;

        [MaxLength(150, ErrorMessage = "Model can be at most 150 characters.")]
        public string? Model { get; set; }

        [Required]
        [MaxLength(200, ErrorMessage = "Product name can be at most 200 characters — put the rest in the description or specs.")]
        public string ProductName { get; set; } = string.Empty;

        public string? Specs { get; set; }

        [Range(0, double.MaxValue)]
        public decimal Price { get; set; }

        /// <summary>What we pay. Null means not known, not zero.</summary>
        [Range(0, double.MaxValue)]
        public decimal? Cost { get; set; }

        public bool IsActive { get; set; } = true;

        // All optional reference data - see Product for why it lives there.
        [MaxLength(2000)]
        public string? Description { get; set; }

        [MaxLength(150)]
        public string? Manufacturer { get; set; }

        [MaxLength(500)]
        public string? DatasheetUrl { get; set; }

        [MaxLength(500)]
        public string? ProductUrl { get; set; }
    }
}
