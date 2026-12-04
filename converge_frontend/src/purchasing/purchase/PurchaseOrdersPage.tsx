import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, Clock, Plus, Search, ShoppingCart, Star, X } from 'lucide-react';
import { apiFetch } from '../../shared/api';
import PurchasingNav from './PurchasingNav';
import {
  BILLING_LABEL,
  PO_STATUS_LABEL,
  PurchaseDashboard,
  PurchaseOrderRow,
  RECEIPT_LABEL,
  errorText,
  fmtDate,
  peso,
  poStatusClass,
  relativeDue
} from './purchaseTypes';

/* Requests for quotation and purchase orders — the Odoo Purchase list.

   The dashboard strip across the top is Odoo's purchase overview (RFQs to
   send, waiting for the vendor, late; plus order value and lead time); each
   count tile is also a shortcut to that filter. Filters and search run on the
   server. ?vendor=ID (from the Vendors page) and ?request=ID (from an approved
   purchase request's notification) narrow the list to one vendor / request. */

type Filter = 'all' | 'to-send' | 'waiting' | 'rfq' | 'purchase' | 'to-receive' | 'to-bill' | 'late' | 'cancelled';

const FILTERS: [Filter, string][] = [
  ['all', 'All'],
  ['rfq', 'RFQs'],
  ['purchase', 'Purchase Orders'],
  ['to-receive', 'To Receive'],
  ['to-bill', 'To Bill'],
  ['late', 'Late'],
  ['cancelled', 'Cancelled']
];

export default function PurchaseOrdersPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const vendorParam = searchParams.get('vendor');
  const requestParam = searchParams.get('request');

  const [filter, setFilter] = useState<Filter>(() => (searchParams.get('filter') as Filter) || 'all');
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [rows, setRows] = useState<PurchaseOrderRow[]>([]);
  const [dashboard, setDashboard] = useState<PurchaseDashboard | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [vendorName, setVendorName] = useState<string | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(query.trim()), 250);
    return () => window.clearTimeout(t);
  }, [query]);

  useEffect(() => {
    void (async () => {
      try {
        const res = await apiFetch('/api/purchase-orders/dashboard');
        if (res.ok) setDashboard(await res.json());
      } catch {
        /* the list still works without the strip */
      }
    })();
  }, []);

  const load = async () => {
    setIsLoading(true);
    try {
      const params = new URLSearchParams();
      if (filter !== 'all') params.set('filter', filter);
      if (debounced) params.set('search', debounced);
      if (vendorParam) params.set('vendorId', vendorParam);
      if (requestParam) params.set('purchaseRequestId', requestParam);
      const res = await apiFetch(`/api/purchase-orders?${params.toString()}`);
      if (!res.ok) throw new Error(await errorText(res, `Request failed (${res.status})`));
      const data: PurchaseOrderRow[] = await res.json();
      setRows(data);
      if (vendorParam) setVendorName(data[0]?.vendorName ?? null);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Could not load purchase orders.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, debounced, vendorParam, requestParam]);

  // The vendor's name for the chip even when the filtered list is empty.
  useEffect(() => {
    if (!vendorParam) return;
    void (async () => {
      try {
        const res = await apiFetch('/api/suppliers?includeInactive=true');
        if (!res.ok) return;
        const list: { id: number; name: string }[] = await res.json();
        setVendorName(list.find((v) => String(v.id) === vendorParam)?.name ?? null);
      } catch {
        /* chip falls back to "Vendor" */
      }
    })();
  }, [vendorParam]);

  const clearParam = (key: string) => {
    searchParams.delete(key);
    setSearchParams(searchParams, { replace: true });
  };

  const openOrder = (id: string) =>
    navigate(`/purchasing/purchase-orders/${id}`, { state: { ids: rows.map((r) => r.id) } });

  const totals = useMemo(() => rows.reduce((sum, r) => sum + (r.status === 'Cancelled' ? 0 : r.total), 0), [rows]);

  const tiles: { label: string; value: string; filter?: Filter; tone?: 'warn' }[] = dashboard
    ? [
        { label: 'To Send', value: String(dashboard.toSend), filter: 'to-send' },
        { label: 'Waiting', value: String(dashboard.waiting), filter: 'waiting' },
        { label: 'Late', value: String(dashboard.late + dashboard.lateReceipts), filter: 'late', tone: dashboard.late + dashboard.lateReceipts > 0 ? 'warn' : undefined },
        { label: 'To Receive', value: String(dashboard.toReceive), filter: 'to-receive' },
        { label: 'To Bill', value: String(dashboard.toBill), filter: 'to-bill' },
        { label: 'Avg Order Value', value: peso(dashboard.avgOrderValue) },
        { label: 'Purchased · 7 Days', value: peso(dashboard.purchasedLast7Days) },
        { label: 'Lead Time', value: `${dashboard.leadTimeDays} days` }
      ]
    : [];

  return (
    <div className="h-[calc(100vh-36px)] app-wallpaper flex flex-col overflow-hidden pt-[2.5vh]">
      <div className="shrink-0 px-4">
        <PurchasingNav />
      </div>

      <div className="shrink-0 px-4 pt-4">
        {tiles.length > 0 && (
          <div className="grid grid-cols-2 gap-px border border-zinc-700 bg-zinc-700 sm:grid-cols-4 xl:grid-cols-8">
            {tiles.map((t) => {
              const active = t.filter && filter === t.filter;
              const content = (
                <>
                  <p className="truncate text-[10px] font-bold uppercase tracking-[0.08em] text-zinc-500">{t.label}</p>
                  <p className={`mt-0.5 truncate text-[17px] font-semibold tabular-nums ${t.tone === 'warn' ? 'text-rose-600' : 'text-zinc-50'}`}>
                    {t.value}
                  </p>
                </>
              );
              return t.filter ? (
                <button
                  key={t.label}
                  type="button"
                  onClick={() => setFilter(active ? 'all' : t.filter!)}
                  aria-pressed={!!active}
                  title={active ? 'Show all orders' : `Show: ${t.label}`}
                  className={`min-w-0 px-4 py-2.5 text-left transition-colors ${active ? 'bg-blue-50' : 'bg-zinc-900 hover:bg-zinc-800'}`}
                >
                  {content}
                </button>
              ) : (
                <div key={t.label} className="min-w-0 bg-zinc-900 px-4 py-2.5">
                  {content}
                </div>
              );
            })}
          </div>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-3 pb-3">
          <button
            type="button"
            onClick={() => navigate('/purchasing/purchase-orders/new')}
            className="inline-flex h-9 items-center gap-1.5 border border-orange-500 bg-orange-500 px-3 text-[11px] font-bold uppercase tracking-[0.08em] text-white transition-colors hover:bg-orange-600"
          >
            <Plus className="h-3.5 w-3.5" /> New RFQ
          </button>

          <div className="flex flex-wrap border border-zinc-700" role="tablist" aria-label="Filter orders">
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
              placeholder="Search reference, vendor, product…"
              className="h-9 w-full border border-zinc-700 bg-zinc-900 pl-8 pr-2 text-[13px] text-zinc-50 placeholder:text-zinc-500 focus:border-blue-600 focus:outline-none"
            />
          </div>

          {vendorParam && (
            <span className="inline-flex items-center gap-1 bg-blue-50 px-2 py-1 text-[12px] text-blue-700">
              Vendor: {vendorName ?? '…'}
              <button type="button" aria-label="Clear vendor filter" onClick={() => clearParam('vendor')}>
                <X className="h-3 w-3" />
              </button>
            </span>
          )}
          {requestParam && (
            <span className="inline-flex items-center gap-1 bg-blue-50 px-2 py-1 text-[12px] text-blue-700">
              From one purchase request
              <button type="button" aria-label="Clear request filter" onClick={() => clearParam('request')}>
                <X className="h-3 w-3" />
              </button>
            </span>
          )}

          <span className="ml-auto text-[12px] tabular-nums text-zinc-500">
            {rows.length} {rows.length === 1 ? 'order' : 'orders'} · {peso(totals)}
          </span>
        </div>
      </div>

      <div className="min-h-0 flex-1 px-4 pb-4">
        {loadError ? (
          <div className="border border-rose-300 bg-zinc-900 p-8 text-center">
            <AlertTriangle className="mx-auto mb-3 h-8 w-8 text-rose-600" />
            <p className="font-semibold text-rose-700">Purchase orders could not be loaded</p>
            <p className="mt-1 text-sm text-zinc-500">{loadError}</p>
            <button
              type="button"
              onClick={() => void load()}
              className="mt-4 border border-zinc-700 px-4 py-2 text-[12px] font-bold uppercase tracking-wide text-zinc-200 hover:bg-zinc-800"
            >
              Retry
            </button>
          </div>
        ) : isLoading && rows.length === 0 ? (
          <p className="py-10 text-center text-sm italic text-zinc-500">Loading…</p>
        ) : rows.length === 0 ? (
          <div className="border border-zinc-700 bg-zinc-900 py-12 text-center">
            <ShoppingCart className="mx-auto mb-3 h-9 w-9 text-zinc-600" />
            <p className="text-sm italic text-zinc-400">
              {debounced || filter !== 'all' || vendorParam ? 'No orders match.' : 'No purchase orders yet.'}
            </p>
          </div>
        ) : (
          <div className="h-full overflow-auto border border-zinc-700 bg-zinc-900">
            <table className="w-full min-w-[980px] text-sm">
              <thead className="sticky top-0 z-10">
                <tr className="bg-blue-600 text-left text-[11px] font-bold uppercase tracking-wider text-white">
                  <th className="w-8 px-2 py-2.5" aria-label="Priority" />
                  <th className="px-3 py-2.5">Reference</th>
                  <th className="px-3 py-2.5">Vendor</th>
                  <th className="px-3 py-2.5">Buyer</th>
                  <th className="px-3 py-2.5">Deadline / Arrival</th>
                  <th className="px-3 py-2.5">Source</th>
                  <th className="px-3 py-2.5 text-right">Total</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">Receipt · Billing</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => {
                  const isRfq = r.status === 'RFQ' || r.status === 'RFQSent';
                  const date = isRfq ? r.orderDeadline : r.expectedArrivalDate;
                  const due = r.nextActivityDue ? relativeDue(r.nextActivityDue) : null;
                  return (
                    <tr
                      key={r.id}
                      onClick={() => openOrder(r.id)}
                      className={`cursor-pointer border-b border-zinc-800 transition-colors last:border-b-0 hover:bg-blue-100 ${
                        i % 2 === 0 ? 'bg-zinc-900' : 'bg-[#f2f6fb]'
                      } ${r.status === 'Cancelled' ? 'opacity-60' : ''}`}
                    >
                      <td className="px-2 py-2.5 text-center">
                        <Star className={`mx-auto h-3.5 w-3.5 ${r.isPriority ? 'fill-amber-400 text-amber-500' : 'text-zinc-600'}`} />
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        <span className="font-semibold text-blue-600">{r.poNumber}</span>
                        {due && (
                          <span
                            title={`Next activity: ${r.nextActivitySummary}`}
                            className={`ml-2 inline-flex items-center gap-0.5 text-[10px] font-semibold ${
                              due.tone === 'overdue' ? 'text-rose-600' : due.tone === 'today' ? 'text-orange-700' : 'text-emerald-700'
                            }`}
                          >
                            <Clock className="h-3 w-3" />
                            {due.label}
                          </span>
                        )}
                      </td>
                      <td className="max-w-[220px] px-3 py-2.5">
                        <span className={`block truncate ${r.vendorName ? 'text-zinc-100' : 'italic text-zinc-500'}`}>
                          {r.vendorName ?? 'No vendor'}
                        </span>
                        {r.vendorReference && <span className="block truncate text-[11px] text-zinc-500">{r.vendorReference}</span>}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-zinc-400">{r.buyer ?? '—'}</td>
                      <td
                        className={`whitespace-nowrap px-3 py-2.5 text-xs ${r.isLate ? 'font-bold text-rose-600' : 'text-zinc-500'}`}
                      >
                        {date ? fmtDate(date) : '—'}
                        {r.isLate && <span className="ml-1 text-[10px] uppercase">late</span>}
                      </td>
                      <td className="max-w-[200px] px-3 py-2.5">
                        <span className="block truncate text-xs text-zinc-400">{r.sourceDocument ?? '—'}</span>
                        {r.projectName && <span className="block truncate text-[11px] text-zinc-500">{r.projectName}</span>}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums text-zinc-100">
                        {peso(r.total)}
                      </td>
                      <td className="px-3 py-2.5">
                        <span className={`whitespace-nowrap px-2 py-0.5 text-[11px] font-medium ${poStatusClass(r.status)}`}>
                          {PO_STATUS_LABEL[r.status] ?? r.status}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-[11px] text-zinc-500">
                        {r.receiptStatus ? (
                          <>
                            <span className={r.receiptStatus === 'full' ? 'text-emerald-700' : ''}>{RECEIPT_LABEL[r.receiptStatus]}</span>
                            {' · '}
                            <span className={r.billingStatus === 'billed' ? 'text-emerald-700' : r.billingStatus === 'to bill' ? 'text-orange-700' : ''}>
                              {BILLING_LABEL[r.billingStatus]}
                            </span>
                          </>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
