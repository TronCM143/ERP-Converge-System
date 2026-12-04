import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ReceiptText, Search, X } from 'lucide-react';
import { apiFetch } from '../../shared/api';
import PurchasingNav from './PurchasingNav';
import { BILL_STATUS_LABEL, VendorBillRow, billStatusClass, errorText, fmtDate, peso } from './purchaseTypes';

/* Vendor bills (Odoo "Bills"). Bills are created from a purchase order's
   "Create Bill"; this list is where accounts payable is followed: drafts to
   check, posted bills to pay, overdue ones. ?po=ID narrows it to one order
   (the order's "Vendor Bills" smart button). */

type Filter = 'all' | 'draft' | 'unpaid' | 'overdue' | 'paid' | 'cancelled';

const FILTERS: [Filter, string][] = [
  ['all', 'All'],
  ['draft', 'Draft'],
  ['unpaid', 'To Pay'],
  ['overdue', 'Overdue'],
  ['paid', 'Paid'],
  ['cancelled', 'Cancelled']
];

export default function VendorBillsPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const poParam = searchParams.get('po');
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [rows, setRows] = useState<VendorBillRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(query.trim()), 250);
    return () => window.clearTimeout(t);
  }, [query]);

  const load = async () => {
    setIsLoading(true);
    try {
      const params = new URLSearchParams();
      if (filter !== 'all') params.set('filter', filter);
      if (debounced) params.set('search', debounced);
      if (poParam) params.set('purchaseOrderId', poParam);
      const res = await apiFetch(`/api/vendor-bills?${params.toString()}`);
      if (!res.ok) throw new Error(await errorText(res, `Request failed (${res.status})`));
      setRows(await res.json());
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Could not load vendor bills.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, debounced, poParam]);

  const kpis = useMemo(() => {
    const live = rows.filter((r) => r.status !== 'Cancelled');
    return {
      draft: live.filter((r) => r.status === 'Draft').length,
      toPay: live.filter((r) => r.status === 'Posted').reduce((s, r) => s + r.total, 0),
      overdue: live.filter((r) => r.isOverdue).reduce((s, r) => s + r.total, 0),
      paid: live.filter((r) => r.status === 'Paid').reduce((s, r) => s + r.total, 0)
    };
  }, [rows]);

  return (
    <div className="h-[calc(100vh-36px)] app-wallpaper flex flex-col overflow-hidden pt-[2.5vh]">
      <div className="shrink-0 px-4">
        <PurchasingNav />
      </div>

      <div className="shrink-0 px-4 pt-4">
        <div className="grid grid-cols-2 gap-px border border-zinc-700 bg-zinc-700 sm:grid-cols-4">
          {[
            ['Drafts to check', String(kpis.draft), false],
            ['To pay', peso(kpis.toPay), false],
            ['Overdue', peso(kpis.overdue), kpis.overdue > 0],
            ['Paid', peso(kpis.paid), false]
          ].map(([label, value, warn]) => (
            <div key={label as string} className="min-w-0 bg-zinc-900 px-4 py-2.5">
              <p className="truncate text-[10px] font-bold uppercase tracking-[0.08em] text-zinc-500">{label}</p>
              <p className={`mt-0.5 truncate text-[17px] font-semibold tabular-nums ${warn ? 'text-rose-600' : 'text-zinc-50'}`}>{value}</p>
            </div>
          ))}
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3 pb-3">
          <div className="flex flex-wrap border border-zinc-700" role="tablist" aria-label="Filter bills">
            {FILTERS.map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={filter === value}
                onClick={() => setFilter(value)}
                className={`px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.08em] transition-colors ${
                  filter === value ? 'bg-zinc-100 text-zinc-950' : 'bg-zinc-900 text-zinc-400 hover:text-zinc-50'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="relative min-w-[180px] max-w-[360px] flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search bill, vendor, reference, PO…"
              className="h-9 w-full border border-zinc-700 bg-zinc-900 pl-8 pr-2 text-[13px] text-zinc-50 placeholder:text-zinc-500 focus:border-blue-600 focus:outline-none"
            />
          </div>
          {poParam && (
            <span className="inline-flex items-center gap-1 bg-blue-50 px-2 py-1 text-[12px] text-blue-700">
              One purchase order
              <button
                type="button"
                aria-label="Clear order filter"
                onClick={() => {
                  searchParams.delete('po');
                  setSearchParams(searchParams, { replace: true });
                }}
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 px-4 pb-4">
        {loadError ? (
          <div className="border border-rose-300 bg-zinc-900 p-8 text-center">
            <AlertTriangle className="mx-auto mb-3 h-8 w-8 text-rose-600" />
            <p className="font-semibold text-rose-700">Vendor bills could not be loaded</p>
            <p className="mt-1 text-sm text-zinc-500">{loadError}</p>
          </div>
        ) : isLoading && rows.length === 0 ? (
          <p className="py-10 text-center text-sm italic text-zinc-500">Loading…</p>
        ) : rows.length === 0 ? (
          <div className="border border-zinc-700 bg-zinc-900 py-12 text-center">
            <ReceiptText className="mx-auto mb-3 h-9 w-9 text-zinc-600" />
            <p className="text-sm italic text-zinc-400">
              {debounced || filter !== 'all' || poParam ? 'No bills match.' : 'No vendor bills yet. Create one from a confirmed purchase order.'}
            </p>
          </div>
        ) : (
          <div className="h-full overflow-auto border border-zinc-700 bg-zinc-900">
            <table className="w-full min-w-[820px] text-sm">
              <thead className="sticky top-0 z-10">
                <tr className="bg-blue-600 text-left text-[11px] font-bold uppercase tracking-wider text-white">
                  <th className="px-4 py-2.5">Number</th>
                  <th className="px-4 py-2.5">Vendor</th>
                  <th className="px-4 py-2.5">Bill Date</th>
                  <th className="px-4 py-2.5">Due Date</th>
                  <th className="px-4 py-2.5">Source</th>
                  <th className="px-4 py-2.5 text-right">Total</th>
                  <th className="px-4 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr
                    key={r.id}
                    onClick={() => navigate(`/purchasing/bills/${r.id}`)}
                    className={`cursor-pointer border-b border-zinc-800 transition-colors last:border-b-0 hover:bg-blue-100 ${
                      i % 2 === 0 ? 'bg-zinc-900' : 'bg-[#f2f6fb]'
                    } ${r.status === 'Cancelled' ? 'opacity-60' : ''}`}
                  >
                    <td className="whitespace-nowrap px-4 py-2.5 font-semibold text-blue-600">{r.billNumber}</td>
                    <td className="max-w-[240px] px-4 py-2.5">
                      <span className="block truncate text-zinc-100">{r.vendorName ?? '—'}</span>
                      {r.vendorReference && <span className="block truncate text-[11px] text-zinc-500">{r.vendorReference}</span>}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-xs text-zinc-500">{fmtDate(r.billDate)}</td>
                    <td className={`whitespace-nowrap px-4 py-2.5 text-xs ${r.isOverdue ? 'font-bold text-rose-600' : 'text-zinc-500'}`}>
                      {r.dueDate ? fmtDate(r.dueDate) : '—'}
                      {r.isOverdue && <span className="ml-1 text-[10px] uppercase">overdue</span>}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-xs text-zinc-400">{r.poNumber ?? '—'}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right font-semibold tabular-nums text-zinc-100">{peso(r.total)}</td>
                    <td className="px-4 py-2.5">
                      <span className={`whitespace-nowrap px-2 py-0.5 text-[11px] font-medium ${billStatusClass(r.status)}`}>
                        {BILL_STATUS_LABEL[r.status]}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
