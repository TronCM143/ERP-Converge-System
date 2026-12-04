using Microsoft.EntityFrameworkCore;

namespace converge_server.Services
{
    /* Document numbers for quotations, purchase requests and purchase orders:

         S26001   quotation        (S = sales)
         PR26001  purchase request
         PO26001  purchase order

       prefix + 2-digit year + 3-digit sequence, restarting at 001 each calendar
       year. PDFs, Drive files and emails are named after these, so the number IS
       the file name.

       The sequence is read NUMERICALLY rather than by sorting the strings: past
       999 the number simply grows a digit (S261000), and "S261000" sorts before
       "S26999" as text, which would hand out a number that already exists.

       Older records keep the numbers they were issued under (QTN-2026-0001,
       PR-2026-000001, PO-260924…): those don't start with the new prefix, so
       they never interfere with the new series. */
    public static class DocumentNumbers
    {
        public const string Quotation = "S";
        public const string PurchaseRequest = "PR";
        public const string PurchaseOrder = "PO";

        /// <summary>The prefix plus this year's two digits, e.g. "S26".</summary>
        public static string YearPrefix(string series, DateTime? now = null) =>
            $"{series}{(now ?? DateTime.UtcNow):yy}";

        /// <summary>Next number in the series, given a query over that table's number column.</summary>
        public static async Task<string> NextAsync(IQueryable<string> existingNumbers, string series)
        {
            var prefix = YearPrefix(series);
            var issued = await existingNumbers.Where(n => n.StartsWith(prefix)).ToListAsync();

            var last = 0;
            foreach (var number in issued)
            {
                // Only all-digit tails count: guards against any other code that
                // happens to start with the same letters.
                var tail = number.Substring(prefix.Length);
                if (tail.Length > 0 && tail.All(char.IsDigit) && int.TryParse(tail, out var seq) && seq > last)
                {
                    last = seq;
                }
            }

            return $"{prefix}{last + 1:000}";
        }
    }
}
