import { useState } from 'react';
import { PackageCheck, X } from 'lucide-react';
import { PurchaseOrderLine } from './purchaseTypes';

/* "Receive Products": what arrived from the vendor, per line. Starts at
   everything still to receive; lower a quantity for a partial delivery — the
   rest stays open (Odoo's backorder) and can be received later. Catalog
   products go into stock when this is validated. */
export default function ReceiveDialog({
  poNumber,
  lines,
  busy,
  onCancel,
  onValidate
}: {
  poNumber: string;
  lines: PurchaseOrderLine[];
  busy: boolean;
  onCancel: () => void;
  onValidate: (lines: { itemId: string; quantity: number }[], notes: string) => void;
}) {
  const open = lines.filter((l) => l.lineType === 'product' && l.quantity - l.quantityReceived > 0);
  const [qty, setQty] = useState<Record<string, number>>(() =>
    Object.fromEntries(open.map((l) => [l.id, l.quantity - l.quantityReceived]))
  );
  const [notes, setNotes] = useState('');
  const total = Object.values(qty).reduce((s, n) => s + (n || 0), 0);
  const invalid = open.some((l) => (qty[l.id] ?? 0) < 0 || (qty[l.id] ?? 0) > l.quantity - l.quantityReceived);

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-zinc-50/40 p-6" onClick={onCancel}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="receive-title"
        className="flex max-h-[calc(100vh-3rem)] w-full max-w-2xl flex-col border border-zinc-700 bg-zinc-900 shadow-[0_16px_48px_-12px_rgba(15,35,64,0.22)]"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === 'Escape' && onCancel()}
      >
        <div className="flex items-start gap-3 border-b border-zinc-700 px-6 py-4">
          <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center bg-emerald-50 text-emerald-700">
            <PackageCheck className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="receive-title" className="text-[15px] font-bold text-zinc-50">
              Receive products · {poNumber}
            </h2>
            <p className="text-[12px] text-zinc-400">Lower a quantity for a partial delivery; the rest stays to receive.</p>
          </div>
          <button type="button" aria-label="Close" onClick={onCancel} className="p-1 text-zinc-400 hover:text-zinc-50">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          <table className="w-full text-[13px]">
            <thead className="sticky top-0">
              <tr className="bg-blue-600 text-left text-[10px] font-bold uppercase tracking-wider text-white">
                <th className="px-4 py-2">Product</th>
                <th className="px-3 py-2 text-right">Ordered</th>
                <th className="px-3 py-2 text-right">Received</th>
                <th className="px-4 py-2 text-right">Receive now</th>
              </tr>
            </thead>
            <tbody>
              {open.map((l, i) => {
                const remaining = l.quantity - l.quantityReceived;
                return (
                  <tr key={l.id} className={i % 2 === 1 ? 'bg-[#f2f6fb]' : ''}>
                    <td className="px-4 py-2">
                      <span className="block truncate text-zinc-100">{l.itemName}</span>
                      {l.productId == null && <span className="text-[11px] text-zinc-500">Not a catalog product — no stock change</span>}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-zinc-400">
                      {l.quantity} {l.unit}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-zinc-400">{l.quantityReceived}</td>
                    <td className="px-4 py-2 text-right">
                      <input
                        type="number"
                        min={0}
                        max={remaining}
                        value={qty[l.id] ?? 0}
                        onChange={(e) => setQty({ ...qty, [l.id]: Math.max(0, Math.floor(Number(e.target.value) || 0)) })}
                        className={`h-8 w-20 border bg-zinc-900 px-2 text-right tabular-nums text-zinc-50 focus:outline-none ${
                          (qty[l.id] ?? 0) > remaining ? 'border-rose-500' : 'border-zinc-700 focus:border-blue-600'
                        }`}
                        aria-label={`Receive quantity for ${l.itemName}`}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="px-6 py-3">
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              placeholder="Delivery note (optional): DR number, condition, who received it…"
              className="w-full border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-[12px] text-zinc-50"
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-zinc-700 px-6 py-3">
          <button
            type="button"
            onClick={onCancel}
            className="border border-zinc-700 bg-zinc-900 px-4 py-2 text-[12px] font-bold uppercase tracking-wide text-zinc-200 hover:bg-zinc-800"
          >
            Cancel
          </button>
          <button
            type="button"
            autoFocus
            disabled={busy || total === 0 || invalid}
            onClick={() =>
              onValidate(
                Object.entries(qty)
                  .filter(([, n]) => n > 0)
                  .map(([itemId, quantity]) => ({ itemId, quantity })),
                notes
              )
            }
            className="border border-orange-500 bg-orange-500 px-4 py-2 text-[12px] font-bold uppercase tracking-wide text-white hover:bg-orange-600 disabled:opacity-50"
          >
            {busy ? 'Validating…' : 'Validate'}
          </button>
        </div>
      </div>
    </div>
  );
}
