import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, BarChart3 } from 'lucide-react';
import { apiFetch } from '../../shared/api';
import PurchasingNav from './PurchasingNav';
import { errorText, peso } from './purchaseTypes';

/* Purchase analysis (Odoo Purchase › Reporting): confirmed orders over a
   period, grouped by vendor, product, month or buyer — what was ordered, how
   much of it arrived and was billed, and what it cost.

   One measure, one hue (validated #2563eb on the light surface): horizontal
   bars for named groups, columns for months. Every bar has a hover tooltip and
   the table below carries every figure, so nothing is read from colour or
   bar length alone. */

type GroupBy = 'vendor' | 'product' | 'month' | 'buyer';

interface Row {
  key: string;
  label: string;
  orders: number;
  qtyOrdered: number;
  qtyReceived: number;
  qtyBilled: number;
  untaxed: number;
  total: number;
}

const BAR = '#2563eb';
const compact = (n: number) =>
  n >= 1_000_000 ? `₱${(n / 1_000_000).toFixed(2)}M` : n >= 1_000 ? `₱${(n / 1_000).toFixed(1)}K` : `₱${n.toFixed(0)}`;

export default function PurchaseReportingPage() {
  const [groupBy, setGroupBy] = useState<GroupBy>('vendor');
  const [months, setMonths] = useState(12);
  const [rows, setRows] = useState<Row[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [hover, setHover] = useState<{ row: Row; x: number; y: number } | null>(null);

  useEffect(() => {
    void (async () => {
      setIsLoading(true);
      try {
        const res = await apiFetch(`/api/purchase-orders/report?groupBy=${groupBy}&months=${months}`);
        if (!res.ok) throw new Error(await errorText(res, `Request failed (${res.status})`));
        setRows(await res.json());
        setLoadError(null);
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : 'Could not load the report.');
      } finally {
        setIsLoading(false);
      }
    })();
  }, [groupBy, months]);

  const max = useMemo(() => Math.max(1, ...rows.map((r) => r.total)), [rows]);
  const sum = useMemo(
    () =>
      rows.reduce(
        (s, r) => ({
          orders: s.orders + r.orders,
          qtyOrdered: s.qtyOrdered + r.qtyOrdered,
          qtyReceived: s.qtyReceived + r.qtyReceived,
          qtyBilled: s.qtyBilled + r.qtyBilled,
          untaxed: s.untaxed + r.untaxed,
          total: s.total + r.total
        }),
        { orders: 0, qtyOrdered: 0, qtyReceived: 0, qtyBilled: 0, untaxed: 0, total: 0 }
      ),
    [rows]
  );
  // Orders are counted per group; one order spans several products, so the
  // product view's sum would double count — the total row says so.
  const ordersTotalNote = groupBy === 'product' ? 'Orders counted per product' : undefined;
  const chartRows = groupBy === 'month' ? rows : rows.slice(0, 12);

  const segment = <T extends string | number>(value: T, options: [T, string][], set: (v: T) => void, label: string) => (
    <div className="flex border border-zinc-700" role="tablist" aria-label={label}>
      {options.map(([v, text]) => (
        <button
          key={String(v)}
          type="button"
          role="tab"
          aria-selected={value === v}
          onClick={() => set(v)}
          className={`px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.08em] transition-colors ${
            value === v ? 'bg-zinc-100 text-zinc-950' : 'bg-zinc-900 text-zinc-400 hover:text-zinc-50'
          }`}
        >
          {text}
        </button>
      ))}
    </div>
  );

  const showTip = (row: Row, e: React.MouseEvent) => setHover({ row, x: e.clientX, y: e.clientY });

  return (
    <div className="h-[calc(100vh-36px)] app-wallpaper flex flex-col overflow-hidden pt-[2.5vh]">
      <div className="shrink-0 px-4">
        <PurchasingNav />
      </div>

      <div className="shrink-0 flex flex-wrap items-center gap-3 px-4 pb-3 pt-4">
        <h1 className="mr-2 text-[15px] font-bold uppercase tracking-wide text-zinc-200">Purchase Analysis</h1>
        {segment<GroupBy>(groupBy, [['vendor', 'Vendor'], ['product', 'Product'], ['month', 'Month'], ['buyer', 'Buyer']], setGroupBy, 'Group by')}
        {segment<number>(months, [[3, '3 mo'], [6, '6 mo'], [12, '12 mo'], [24, '24 mo']], setMonths, 'Period')}
        <span className="ml-auto text-[12px] text-zinc-500">Confirmed purchase orders · total incl. tax</span>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pb-6">
        {loadError ? (
          <div className="border border-rose-300 bg-zinc-900 p-8 text-center">
            <AlertTriangle className="mx-auto mb-3 h-8 w-8 text-rose-600" />
            <p className="font-semibold text-rose-700">The report could not be loaded</p>
            <p className="mt-1 text-sm text-zinc-500">{loadError}</p>
          </div>
        ) : isLoading && rows.length === 0 ? (
          <p className="py-10 text-center text-sm italic text-zinc-500">Loading…</p>
        ) : rows.length === 0 ? (
          <div className="border border-zinc-700 bg-zinc-900 py-12 text-center">
            <BarChart3 className="mx-auto mb-3 h-9 w-9 text-zinc-600" />
            <p className="text-sm italic text-zinc-400">No confirmed purchase orders in this period.</p>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-px border border-zinc-700 bg-zinc-700 sm:grid-cols-4">
              {[
                ['Purchased', peso(sum.total)],
                ['Untaxed', peso(sum.untaxed)],
                ['Qty received', `${sum.qtyReceived} / ${sum.qtyOrdered}`],
                ['Qty billed', `${sum.qtyBilled} / ${sum.qtyOrdered}`]
              ].map(([label, value]) => (
                <div key={label} className="min-w-0 bg-zinc-900 px-4 py-2.5">
                  <p className="truncate text-[10px] font-bold uppercase tracking-[0.08em] text-zinc-500">{label}</p>
                  <p className="mt-0.5 truncate text-[17px] font-semibold tabular-nums text-zinc-50">{value}</p>
                </div>
              ))}
            </div>

            <section className="border border-zinc-700 bg-zinc-900 p-4" aria-label="Purchased by group">
              <p className="mb-3 text-[12px] font-semibold text-zinc-300">
                Purchased by {groupBy}
                {groupBy !== 'month' && rows.length > 12 ? ' · top 12' : ''}
              </p>
              {groupBy === 'month' ? (
                <div className="flex h-56 items-end gap-2 border-b border-zinc-700 pb-px" onMouseLeave={() => setHover(null)}>
                  {chartRows.map((r) => (
                    <div key={r.key} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end">
                      <div
                        className="w-full max-w-[48px] cursor-default"
                        style={{ height: `${Math.max(2, (r.total / max) * 100)}%`, background: BAR, borderRadius: '4px 4px 0 0' }}
                        onMouseMove={(e) => showTip(r, e)}
                        role="img"
                        aria-label={`${r.label}: ${peso(r.total)}`}
                      />
                    </div>
                  ))}
                </div>
              ) : (
                <ul className="space-y-1.5" onMouseLeave={() => setHover(null)}>
                  {chartRows.map((r) => (
                    <li key={r.key} className="grid grid-cols-[minmax(0,220px)_minmax(0,1fr)_90px] items-center gap-3" onMouseMove={(e) => showTip(r, e)}>
                      <span className="truncate text-[12px] text-zinc-300" title={r.label}>
                        {r.label}
                      </span>
                      <span className="h-4">
                        <span
                          className="block h-full"
                          style={{ width: `${Math.max(0.5, (r.total / max) * 100)}%`, background: BAR, borderRadius: '0 4px 4px 0' }}
                          role="img"
                          aria-label={`${r.label}: ${peso(r.total)}`}
                        />
                      </span>
                      <span className="text-right text-[12px] tabular-nums text-zinc-400">{compact(r.total)}</span>
                    </li>
                  ))}
                </ul>
              )}
              {groupBy === 'month' && (
                <div className="mt-1 flex gap-2">
                  {chartRows.map((r) => (
                    <span key={r.key} className="min-w-0 flex-1 truncate text-center text-[10px] text-zinc-500">
                      {r.label}
                    </span>
                  ))}
                </div>
              )}
            </section>

            <section className="overflow-x-auto border border-zinc-700 bg-zinc-900" aria-label="Purchase analysis table">
              <table className="w-full min-w-[760px] text-sm">
                <thead>
                  <tr className="bg-blue-600 text-left text-[11px] font-bold uppercase tracking-wider text-white">
                    <th className="px-4 py-2.5">{groupBy}</th>
                    <th className="px-4 py-2.5 text-right">Orders</th>
                    <th className="px-4 py-2.5 text-right">Qty Ordered</th>
                    <th className="px-4 py-2.5 text-right">Qty Received</th>
                    <th className="px-4 py-2.5 text-right">Qty Billed</th>
                    <th className="px-4 py-2.5 text-right">Untaxed</th>
                    <th className="px-4 py-2.5 text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={r.key} className={`border-b border-zinc-800 ${i % 2 === 1 ? 'bg-[#f2f6fb]' : ''}`}>
                      <td className="max-w-[320px] truncate px-4 py-2 text-zinc-100">{r.label}</td>
                      <td className="px-4 py-2 text-right tabular-nums text-zinc-400">{r.orders}</td>
                      <td className="px-4 py-2 text-right tabular-nums text-zinc-400">{r.qtyOrdered}</td>
                      <td className={`px-4 py-2 text-right tabular-nums ${r.qtyReceived < r.qtyOrdered ? 'text-orange-700' : 'text-zinc-400'}`}>{r.qtyReceived}</td>
                      <td className={`px-4 py-2 text-right tabular-nums ${r.qtyBilled < r.qtyOrdered ? 'text-orange-700' : 'text-zinc-400'}`}>{r.qtyBilled}</td>
                      <td className="px-4 py-2 text-right tabular-nums text-zinc-300">{peso(r.untaxed)}</td>
                      <td className="px-4 py-2 text-right font-semibold tabular-nums text-zinc-100">{peso(r.total)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-zinc-700 font-semibold">
                    <td className="px-4 py-2 text-zinc-200">Total</td>
                    <td className="px-4 py-2 text-right tabular-nums text-zinc-300" title={ordersTotalNote}>
                      {groupBy === 'product' ? '—' : sum.orders}
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums text-zinc-300">{sum.qtyOrdered}</td>
                    <td className="px-4 py-2 text-right tabular-nums text-zinc-300">{sum.qtyReceived}</td>
                    <td className="px-4 py-2 text-right tabular-nums text-zinc-300">{sum.qtyBilled}</td>
                    <td className="px-4 py-2 text-right tabular-nums text-zinc-200">{peso(sum.untaxed)}</td>
                    <td className="px-4 py-2 text-right tabular-nums text-zinc-50">{peso(sum.total)}</td>
                  </tr>
                </tfoot>
              </table>
            </section>
          </>
        )}
      </div>

      {hover && (
        <div
          className="pointer-events-none fixed z-[90] border border-zinc-700 bg-zinc-900 px-3 py-2 text-[12px] shadow-[0_8px_24px_-10px_rgba(27,47,76,0.35)]"
          style={{ left: Math.min(hover.x + 14, window.innerWidth - 240), top: hover.y + 14 }}
        >
          <p className="font-semibold text-zinc-50">{hover.row.label}</p>
          <p className="tabular-nums text-zinc-300">Total {peso(hover.row.total)}</p>
          <p className="tabular-nums text-zinc-400">Untaxed {peso(hover.row.untaxed)}</p>
          <p className="tabular-nums text-zinc-400">
            {hover.row.orders} {hover.row.orders === 1 ? 'order' : 'orders'} · received {hover.row.qtyReceived}/{hover.row.qtyOrdered}
          </p>
        </div>
      )}
    </div>
  );
}
