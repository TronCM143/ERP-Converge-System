import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, CheckCircle2, ExternalLink, ReceiptText, Search, X } from 'lucide-react';
import { apiFetch } from '../shared/api';
import { useAuth } from '../app/AuthContext';
import '../shared/shared.css';
import PurchasingNav from './purchase/PurchasingNav';

/* Sales orders, in the PURCHASING module: the won deals purchasing has to
   fulfil.

   Sales hands an order over (automatically when a deal is won, or with "Create
   Order" on a won quotation) and purchasing takes it from there: moves it
   through Confirmed → In progress → Delivered → Completed, records the client's
   PO number and the promised delivery date. Invoices are shown read-only —
   raising them is a sales/admin permission on the invoices API.

   A list with a detail drawer, the same pattern as the notifications drawer —
   an order is looked at in the context of the others, not navigated away to.
   Client and quotation are shown as plain text because purchasing has no access
   to the sales pages they would link to; the purchase request IS linked. */

interface OrderItem {
  id: number;
  kind: string;
  description: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  lineTotal: number;
}

interface OrderInvoice {
  id: number;
  invoiceNumber: string;
  status: string;
  total: number;
  paid: number;
  dueDate?: string | null;
}

interface SalesOrder {
  id: number;
  orderNumber: string;
  clientId: number;
  clientName: string;
  quotationId: number;
  quotationNumber: string;
  quotationName: string;
  purchaseRequestId?: string | null;
  purchaseRequestNumber?: string | null;
  status: string;
  customerPoNumber?: string | null;
  expectedDeliveryDate?: string | null;
  notes?: string | null;
  materialsTotal: number;
  laborTotal: number;
  total: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  items: OrderItem[];
  invoices: OrderInvoice[];
}

type Filter = 'open' | 'closed' | 'all';

const FLOW = ['Confirmed', 'InProgress', 'Delivered', 'Completed'] as const;

const STATUS_LABEL: Record<string, string> = {
  Confirmed: 'Confirmed',
  InProgress: 'In progress',
  Delivered: 'Delivered',
  Completed: 'Completed',
  Cancelled: 'Cancelled'
};

// The one forward step each open status offers, phrased as the action.
const NEXT_ACTION: Record<string, { to: string; label: string } | undefined> = {
  Confirmed: { to: 'InProgress', label: 'Start fulfilment' },
  InProgress: { to: 'Delivered', label: 'Mark delivered' },
  Delivered: { to: 'Completed', label: 'Mark completed' }
};

const isOpen = (s: string) => s !== 'Completed' && s !== 'Cancelled';

const statusClass = (s: string) => {
  switch (s) {
    case 'Completed':
      return 'bg-emerald-500/10 text-emerald-700';
    case 'Delivered':
      return 'bg-blue-500/10 text-blue-700';
    case 'InProgress':
      return 'bg-orange-500/10 text-orange-700';
    case 'Cancelled':
      return 'bg-rose-500/10 text-rose-600';
    default:
      return 'bg-zinc-800 text-zinc-200';
  }
};

const peso = (n: number) =>
  `₱${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// Calendar dates (UTC midnight on the server) shown without a timezone shift.
const dayKey = (iso?: string | null) => (iso ? iso.slice(0, 10) : '');
const fmtDay = (iso?: string | null) =>
  iso
    ? new Date(`${dayKey(iso)}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
    : '—';

const localTodayKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export default function SalesOrdersPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { role } = useAuth();
  // Purchasing advances orders; admin reads them for oversight.
  const canManage = role === 'purchasing';

  const [orders, setOrders] = useState<SalesOrder[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('open');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [toast, setToast] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const fetchOrders = async () => {
    try {
      setLoadError(null);
      const res = await apiFetch('/api/sales-orders?status=all');
      if (!res.ok) throw new Error(`Request failed (${res.status})`);
      setOrders(await res.json());
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Could not load sales orders.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void fetchOrders();
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(t);
  }, [toast]);

  /* "?order=12" (from a notification or the quotation list) opens that order.
     Guarded to fire once; closing the drawer also drops the param so a refresh
     doesn't pop it open again. */
  const deepLinked = useRef(false);
  useEffect(() => {
    const raw = searchParams.get('order');
    if (!raw || deepLinked.current || orders.length === 0) return;
    const id = parseInt(raw, 10);
    const match = orders.find((o) => o.id === id);
    deepLinked.current = true;
    if (match) {
      setSelectedId(id);
      // A linked closed order would otherwise open behind an "Open" filter.
      if (!isOpen(match.status)) setFilter('all');
    }
  }, [searchParams, orders]);

  const closeDrawer = () => {
    setSelectedId(null);
    if (searchParams.has('order')) {
      searchParams.delete('order');
      setSearchParams(searchParams, { replace: true });
    }
  };

  const today = localTodayKey();
  const weekAhead = (() => {
    const d = new Date();
    d.setDate(d.getDate() + 7);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  })();

  const kpis = useMemo(() => {
    const open = orders.filter((o) => isOpen(o.status));
    return {
      openCount: open.length,
      openValue: open.reduce((sum, o) => sum + o.total, 0),
      dueSoon: open.filter((o) => o.expectedDeliveryDate && dayKey(o.expectedDeliveryDate) <= weekAhead).length,
      notInvoiced: orders.filter((o) => o.status !== 'Cancelled' && o.invoices.length === 0).length
    };
  }, [orders, weekAhead]);

  const q = query.trim().toLowerCase();
  const visible = orders.filter((o) => {
    if (filter === 'open' && !isOpen(o.status)) return false;
    if (filter === 'closed' && isOpen(o.status)) return false;
    if (!q) return true;
    return [o.orderNumber, o.clientName, o.quotationNumber, o.quotationName, o.customerPoNumber]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
      .includes(q);
  });

  const selected = orders.find((o) => o.id === selectedId) ?? null;

  const replaceOrder = (updated: SalesOrder) =>
    setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));

  return (
    <div className="h-[calc(100vh-36px)] app-wallpaper flex flex-col overflow-hidden pt-[2.5vh]">
      {/* The purchasing sections, then the page title. */}
      <div className="shrink-0 px-4">
        <PurchasingNav />
      </div>
      <div className="shrink-0 flex flex-wrap items-center gap-3 border-b border-zinc-800 px-4 py-3">
        <h1 className="text-[15px] font-bold uppercase tracking-wide text-zinc-200">Sales Orders</h1>
        <p className="text-[12px] text-zinc-500">Won deals to fulfil</p>
      </div>

      <div className="shrink-0 px-4 pt-4">
        {/* KPI strip. Four equal tiles that wrap to two-by-two on narrow screens. */}
        <div className="grid grid-cols-2 gap-px border border-zinc-700 bg-zinc-700 sm:grid-cols-4">
          {[
            ['Open orders', String(kpis.openCount)],
            ['Open value', peso(kpis.openValue)],
            ['Delivery due ≤ 7 days', String(kpis.dueSoon)],
            ['Not yet invoiced', String(kpis.notInvoiced)]
          ].map(([label, value]) => (
            <div key={label} className="min-w-0 bg-zinc-900 px-4 py-3">
              <p className="truncate text-[10px] font-bold uppercase tracking-[0.08em] text-zinc-500">{label}</p>
              <p className="mt-0.5 truncate text-[18px] font-semibold tabular-nums text-zinc-50">{value}</p>
            </div>
          ))}
        </div>

        {/* Toolbar */}
        <div className="mt-4 flex flex-wrap items-center gap-3 pb-3">
          <div className="flex border border-zinc-700" role="tablist" aria-label="Filter orders">
            {(
              [
                ['open', 'Open'],
                ['closed', 'Closed'],
                ['all', 'All']
              ] as [Filter, string][]
            ).map(([value, label]) => (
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
              placeholder="Search orders, clients, PO numbers…"
              className="h-9 w-full border border-zinc-700 bg-zinc-900 pl-8 pr-2 text-[13px] text-zinc-50 placeholder:text-zinc-500 focus:border-blue-600 focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Only the table scrolls; its header row is sticky. */}
      <div className="min-h-0 flex-1 px-4 pb-4">
        {loadError ? (
          <div className="border border-rose-300 bg-zinc-900 p-8 text-center">
            <AlertTriangle className="mx-auto mb-3 h-8 w-8 text-rose-600" />
            <p className="font-semibold text-rose-700">Sales orders could not be loaded</p>
            <p className="mt-1 text-sm text-zinc-500">{loadError}</p>
            <button
              type="button"
              onClick={() => void fetchOrders()}
              className="mt-4 border border-zinc-700 px-4 py-2 text-[12px] font-bold uppercase tracking-wide text-zinc-200 hover:bg-zinc-800"
            >
              Retry
            </button>
          </div>
        ) : isLoading ? (
          <p className="py-10 text-center text-sm italic text-zinc-500">Loading…</p>
        ) : visible.length === 0 ? (
          <div className="border border-zinc-700 bg-zinc-900 py-12 text-center">
            <ReceiptText className="mx-auto mb-3 h-9 w-9 text-zinc-600" />
            <p className="text-sm italic text-zinc-400">
              {q
                ? 'No orders match your search.'
                : filter === 'open'
                  ? 'No open orders. They arrive here when sales wins a deal.'
                  : 'No orders yet.'}
            </p>
          </div>
        ) : (
          <div className="h-full overflow-auto border border-zinc-700 bg-zinc-900">
            <table className="w-full min-w-[820px] text-sm">
              <thead className="sticky top-0 z-10">
                <tr className="bg-blue-600 text-left text-[11px] font-bold uppercase tracking-wider text-white">
                  <th className="px-4 py-2.5">Order #</th>
                  <th className="px-4 py-2.5">Client</th>
                  <th className="px-4 py-2.5">Quotation</th>
                  <th className="px-4 py-2.5">Delivery</th>
                  <th className="px-4 py-2.5 text-right">Total</th>
                  <th className="px-4 py-2.5">Invoiced</th>
                  <th className="px-4 py-2.5 text-right">Status</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((o, i) => {
                  const invoiced = o.invoices
                    .filter((inv) => inv.status !== 'Cancelled')
                    .reduce((sum, inv) => sum + inv.total, 0);
                  const lateDelivery =
                    isOpen(o.status) &&
                    o.status !== 'Delivered' &&
                    o.expectedDeliveryDate &&
                    dayKey(o.expectedDeliveryDate) < today;
                  return (
                    <tr
                      key={o.id}
                      onClick={() => setSelectedId(o.id)}
                      className={`cursor-pointer border-b border-zinc-800 transition-colors last:border-b-0 hover:bg-blue-100 ${
                        selectedId === o.id ? 'bg-blue-50' : i % 2 === 0 ? 'bg-zinc-900' : 'bg-[#f2f6fb]'
                      }`}
                    >
                      <td className="whitespace-nowrap px-4 py-2.5 font-semibold text-blue-600">{o.orderNumber}</td>
                      <td className="max-w-[220px] truncate px-4 py-2.5 text-zinc-100">{o.clientName}</td>
                      <td className="max-w-[240px] px-4 py-2.5">
                        <span className="block truncate text-zinc-300">{o.quotationName}</span>
                        <span className="block text-[11px] text-zinc-500">{o.quotationNumber}</span>
                      </td>
                      <td className={`whitespace-nowrap px-4 py-2.5 text-xs ${lateDelivery ? 'font-bold text-rose-600' : 'text-zinc-500'}`}>
                        {fmtDay(o.expectedDeliveryDate)}
                        {lateDelivery && <span className="ml-1 text-[10px] uppercase">late</span>}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-right font-semibold tabular-nums text-zinc-100">
                        {peso(o.total)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-xs tabular-nums text-zinc-500">
                        {o.invoices.length === 0 ? '—' : `${Math.round((invoiced / (o.total || 1)) * 100)}%`}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ${statusClass(o.status)}`}>
                          {STATUS_LABEL[o.status] ?? o.status}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <AnimatePresence>
        {selected && (
          <OrderDrawer
            key={selected.id}
            order={selected}
            canManage={canManage}
            onClose={closeDrawer}
            onUpdated={replaceOrder}
            onToast={setToast}
          />
        )}
      </AnimatePresence>

      <div className="toast-container" aria-live="polite" aria-atomic="true">
        <AnimatePresence>
          {toast && (
            <motion.div
              className={`toast ${toast.kind === 'success' ? 'toast--success' : 'toast--error'} flex items-center gap-2`}
              role="status"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 10 }}
            >
              {toast.kind === 'success' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              ) : (
                <AlertTriangle className="h-4 w-4 shrink-0" />
              )}
              {toast.text}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

function OrderDrawer({
  order,
  canManage,
  onClose,
  onUpdated,
  onToast
}: {
  order: SalesOrder;
  canManage: boolean;
  onClose: () => void;
  onUpdated: (o: SalesOrder) => void;
  onToast: (t: { kind: 'success' | 'error'; text: string }) => void;
}) {
  const navigate = useNavigate();
  const editable = canManage && isOpen(order.status);
  const [poNumber, setPoNumber] = useState(order.customerPoNumber ?? '');
  const [delivery, setDelivery] = useState(dayKey(order.expectedDeliveryDate));
  const [notes, setNotes] = useState(order.notes ?? '');
  const [isSaving, setIsSaving] = useState(false);
  const [isConfirmingCancel, setIsConfirmingCancel] = useState(false);

  // Escape closes the drawer, like any dialog.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const dirty =
    poNumber !== (order.customerPoNumber ?? '') ||
    delivery !== dayKey(order.expectedDeliveryDate) ||
    notes !== (order.notes ?? '');

  const patch = async (body: Record<string, unknown>, success: string) => {
    setIsSaving(true);
    try {
      const res = await apiFetch(`/api/sales-orders/${order.id}`, { method: 'PATCH', body: JSON.stringify(body) });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        onToast({ kind: 'error', text: err.error || 'Could not update the order.' });
        return;
      }
      onUpdated(await res.json());
      onToast({ kind: 'success', text: success });
    } catch {
      onToast({ kind: 'error', text: 'Server connection error.' });
    } finally {
      setIsSaving(false);
    }
  };

  const saveDetails = () =>
    void patch(
      {
        customerPoNumber: poNumber,
        notes,
        expectedDeliveryDate: delivery ? `${delivery}T00:00:00Z` : null,
        clearExpectedDeliveryDate: !delivery
      },
      `${order.orderNumber} saved.`
    );

  const advance = (to: string) =>
    void patch({ status: to }, `${order.orderNumber} is now ${STATUS_LABEL[to].toLowerCase()}.`);

  const next = NEXT_ACTION[order.status];
  const stepIndex = FLOW.indexOf(order.status as (typeof FLOW)[number]);
  const invoicedTotal = order.invoices
    .filter((inv) => inv.status !== 'Cancelled')
    .reduce((sum, inv) => sum + inv.total, 0);
  const fieldClass =
    'w-full border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-[13px] text-zinc-50 placeholder:text-zinc-500 focus:border-blue-600 focus:outline-none disabled:bg-zinc-950 disabled:text-zinc-400';

  return (
    <motion.div
      className="fixed inset-0 z-[70] bg-zinc-50/30"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onClose}
    >
      <motion.aside
        className="fixed inset-y-0 right-0 flex w-[460px] max-w-full flex-col border-l border-zinc-700 bg-zinc-900 shadow-[0_0_48px_-12px_rgba(22,58,95,0.28)]"
        initial={{ x: '100%' }}
        animate={{ x: 0 }}
        exit={{ x: '100%' }}
        transition={{ type: 'tween', duration: 0.2 }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={`Sales order ${order.orderNumber}`}
      >
        {/* Header */}
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-zinc-700 px-5 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[16px] font-bold text-zinc-50">{order.orderNumber}</h2>
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${statusClass(order.status)}`}>
                {STATUS_LABEL[order.status] ?? order.status}
              </span>
            </div>
            <p className="mt-1 truncate text-[13px] text-zinc-300">{order.clientName}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close order"
            className="shrink-0 p-1 text-zinc-400 transition-colors hover:text-zinc-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {/* Progress. Four equal steps; a cancelled order shows the steps it
              reached greyed, with the cancellation stated beneath. */}
          <section>
            <ol className="grid grid-cols-4 gap-1">
              {FLOW.map((step, i) => {
                const reached = order.status !== 'Cancelled' && stepIndex >= i;
                return (
                  <li key={step} className="min-w-0">
                    <div className={`h-1 ${reached ? 'bg-orange-500' : 'bg-zinc-700'}`} />
                    <p
                      className={`mt-1 truncate text-[10px] font-bold uppercase tracking-wide ${
                        reached ? 'text-zinc-100' : 'text-zinc-500'
                      }`}
                    >
                      {STATUS_LABEL[step]}
                    </p>
                  </li>
                );
              })}
            </ol>
            {order.status === 'Cancelled' && (
              <p className="mt-2 text-[12px] font-semibold text-rose-600">This order was cancelled.</p>
            )}

            {canManage && isOpen(order.status) && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {next && (
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => advance(next.to)}
                    className="border border-orange-500 bg-orange-500 px-3 py-1.5 text-[11px] font-bold uppercase tracking-wide text-white transition-colors hover:bg-orange-600 disabled:opacity-50"
                  >
                    {next.label}
                  </button>
                )}
                {!isConfirmingCancel ? (
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => setIsConfirmingCancel(true)}
                    className="px-2 py-1.5 text-[11px] font-semibold text-zinc-500 underline underline-offset-2 transition-colors hover:text-rose-600"
                  >
                    Cancel order
                  </button>
                ) : (
                  <span className="flex flex-wrap items-center gap-2 text-[12px] text-zinc-400">
                    Cancel {order.orderNumber}?
                    <button
                      type="button"
                      onClick={() => {
                        setIsConfirmingCancel(false);
                        advance('Cancelled');
                      }}
                      className="border border-red-700 bg-red-700 px-2.5 py-1 text-[11px] font-bold uppercase text-white hover:bg-red-600"
                    >
                      Yes, cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsConfirmingCancel(false)}
                      className="border border-zinc-700 px-2.5 py-1 text-[11px] font-bold uppercase text-zinc-300 hover:bg-zinc-800"
                    >
                      Keep
                    </button>
                  </span>
                )}
              </div>
            )}
          </section>

          {/* Details */}
          <section className="space-y-2.5">
            <h3 className="text-[10px] font-bold uppercase tracking-[0.1em] text-zinc-500">Order details</h3>
            <div className="grid grid-cols-2 gap-3">
              <label className="block min-w-0">
                <span className="mb-1 block text-[11px] text-zinc-400">Client PO #</span>
                <input
                  type="text"
                  value={poNumber}
                  onChange={(e) => setPoNumber(e.target.value)}
                  disabled={!editable}
                  maxLength={100}
                  placeholder="—"
                  className={fieldClass}
                />
              </label>
              <label className="block min-w-0">
                <span className="mb-1 block text-[11px] text-zinc-400">Expected delivery</span>
                <input
                  type="date"
                  value={delivery}
                  onChange={(e) => setDelivery(e.target.value)}
                  disabled={!editable}
                  className={fieldClass}
                />
              </label>
            </div>
            <label className="block">
              <span className="mb-1 block text-[11px] text-zinc-400">Notes</span>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                disabled={!editable}
                rows={2}
                maxLength={2000}
                placeholder="Delivery instructions, site contact…"
                className={`${fieldClass} resize-none`}
              />
            </label>
            {editable && (
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={!dirty || isSaving}
                  onClick={saveDetails}
                  className="bg-zinc-100 px-3 py-1.5 text-[11px] font-bold uppercase tracking-wide text-zinc-950 transition-colors hover:bg-zinc-200 disabled:opacity-40"
                >
                  {isSaving ? 'Saving…' : 'Save details'}
                </button>
              </div>
            )}
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 border-t border-zinc-800 pt-2.5 text-[12px]">
              <dt className="text-zinc-500">Quotation</dt>
              <dd className="min-w-0 truncate text-zinc-200" title={`${order.quotationNumber} · ${order.quotationName}`}>
                {order.quotationNumber} · {order.quotationName}
              </dd>
              <dt className="text-zinc-500">Purchase request</dt>
              <dd className="min-w-0">
                {order.purchaseRequestId && order.purchaseRequestNumber ? (
                  <button
                    type="button"
                    onClick={() => navigate(`/purchasing/purchase-requests/${order.purchaseRequestId}`)}
                    className="inline-flex max-w-full items-center gap-1 text-left text-blue-600 hover:underline"
                  >
                    <span className="truncate">{order.purchaseRequestNumber}</span>
                    <ExternalLink className="h-3 w-3 shrink-0" />
                  </button>
                ) : (
                  <span className="text-zinc-500">Not sent to purchasing</span>
                )}
              </dd>
              <dt className="text-zinc-500">Confirmed</dt>
              <dd className="text-zinc-200">
                {new Date(order.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                {order.createdBy && order.createdBy !== 'system' ? ` · ${order.createdBy}` : ''}
              </dd>
            </dl>
          </section>

          {/* Lines */}
          <section>
            <h3 className="mb-2 text-[10px] font-bold uppercase tracking-[0.1em] text-zinc-500">
              Items ({order.items.length})
            </h3>
            <div className="border border-zinc-700">
              {order.items.map((item) => (
                <div
                  key={item.id}
                  className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 border-b border-zinc-800 px-3 py-2 last:border-b-0"
                >
                  <div className="min-w-0">
                    <p className="truncate text-[12px] text-zinc-100" title={item.description}>
                      {item.description.replace(/_/g, ' ')}
                    </p>
                    <p className="text-[11px] tabular-nums text-zinc-500">
                      {item.kind === 'Labor' ? 'Labor' : `${item.quantity} ${item.unit} × ${peso(item.unitPrice)}`}
                    </p>
                  </div>
                  <p className="text-right text-[12px] font-semibold tabular-nums text-zinc-100">{peso(item.lineTotal)}</p>
                </div>
              ))}
            </div>
            <dl className="mt-2 space-y-0.5 text-[12px]">
              <div className="flex justify-between">
                <dt className="text-zinc-500">Materials (incl. tax)</dt>
                <dd className="tabular-nums text-zinc-300">{peso(order.total - order.laborTotal)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-zinc-500">Labor</dt>
                <dd className="tabular-nums text-zinc-300">{peso(order.laborTotal)}</dd>
              </div>
              <div className="flex justify-between border-t border-zinc-800 pt-1 text-[13px] font-bold">
                <dt className="text-zinc-100">Order total</dt>
                <dd className="tabular-nums text-zinc-50">{peso(order.total)}</dd>
              </div>
            </dl>
          </section>

          {/* Invoicing — read-only here; sales raises invoices. */}
          <section>
            <h3 className="mb-2 text-[10px] font-bold uppercase tracking-[0.1em] text-zinc-500">
              Invoices · {peso(invoicedTotal)} of {peso(order.total)}
            </h3>
            {order.invoices.length === 0 ? (
              <p className="text-[12px] italic text-zinc-500">Not invoiced yet — invoicing is handled by sales.</p>
            ) : (
              <ul className="border border-zinc-700">
                {order.invoices.map((inv) => (
                  <li
                    key={inv.id}
                    className="flex items-center justify-between gap-3 border-b border-zinc-800 px-3 py-2 last:border-b-0"
                  >
                    <div className="min-w-0">
                      <p className="text-[12px] font-semibold text-zinc-100">{inv.invoiceNumber}</p>
                      <p className="text-[11px] text-zinc-500">
                        {inv.status === 'PartiallyPaid' ? 'Partially paid' : inv.status}
                        {inv.paid > 0 ? ` · ${peso(inv.paid)} paid` : ''}
                        {inv.dueDate ? ` · due ${fmtDay(inv.dueDate)}` : ''}
                      </p>
                    </div>
                    <span className="shrink-0 text-[12px] font-semibold tabular-nums text-zinc-100">{peso(inv.total)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </motion.aside>
    </motion.div>
  );
}
