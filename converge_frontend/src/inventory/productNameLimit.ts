/* Product names are capped at 200 characters (server: ProductUpsertDto). Not the
   database column's 300 — the name is copied onto purchase-request, BOM and
   purchase-order lines, whose columns hold 200.

   Text typed into a quotation row can be far longer than a name (an AI-extracted
   line, a pasted web title), so instead of refusing it, callers shorten the NAME
   and keep the full text elsewhere (the product description). */
export const PRODUCT_NAME_MAX = 200;
export const PRODUCT_DESCRIPTION_MAX = 2000;

/** Cuts at the last word boundary that fits, so a name never ends mid-word. */
export function shortenProductName(text: string, max = PRODUCT_NAME_MAX): string {
  const t = text.trim().replace(/\s+/g, ' ');
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const lastSpace = cut.lastIndexOf(' ');
  return (lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).replace(/[\s,;:\-–(]+$/, '');
}
