import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, CheckCircle2, Save, Trash2, Undo2, X } from 'lucide-react';
import { apiFetch } from '../../shared/api';
import '../../shared/shared.css';
import PurchasingNav from './PurchasingNav';
import Chatter from './Chatter';
import {
  BILL_STATUS_LABEL,
  VendorBillDetail,
  billStatusClass,
  errorText,
  fmtDateTime,
  fromDateInput,
  peso,
  toDateInput
} from './purchaseTypes';

/* One vendor bill, after Odoo's bill form: Confirm (post) a draft, Register
   Payment on a posted bill, Reset to Draft, Cancel. Lines show the three-way
   match against the purchase order — ordered, received, and what other bills
   already bill — with a warning where this bill goes beyond what arrived. */

interface DraftLine {
  id: number;
  description: string;
  quantity: number;
  unitPrice: number;
  taxPercent: number;
  discountAmount: number;
}

interface Draft {
  vendorReference: string;
  billDate: string;
  dueDate: string;
  notes: string;
  lines: DraftLine[];
}

const toDraft = (b: VendorBillDetail): Draft => ({
  vendorReference: b.vendorReference ?? '',
  billDate: toDateInput(b.billDate),
  dueDate: toDateInput(b.dueDate),
  notes: b.notes ?? '',
  lines: b.lines.map((l) => ({
    id: l.id,
    description: l.description,
    quantity: l.quantity,
    unitPrice: l.unitPrice,
    taxPercent: l.taxPercent,
    discountAmount: l.discountAmount
  }))
});

const toPayload = (d: Draft) => ({
  vendorReference: d.vendorReference || null,
  billDate: fromDateInput(d.billDate),
  dueDate: fromDateInput(d.dueDate),
  notes: d.notes || null,
  lines: d.lines
});

const gross = (l: DraftLine) => Math.round(l.quantity * l.unitPrice * 100) / 100;

const cellCls =
  'h-8 w-full min-w-0 border border-transparent bg-transparent px-1.5 text-right text-[13px] tabular-nums text-zinc-50 hover:border-zinc-700 focus:border-blue-600 focus:bg-zinc-900 focus:outline-none disabled:hover:border-transparent';
const fieldCls =
  'h-9 w-full min-w-0 border-b border-zinc-700 bg-transparent px-1 text-[13px] text-zinc-50 focus:border-blue-600 focus:outline-none disabled:text-zinc-300';

export default function VendorBillFormPage() {
  const navigate = useNavigate();
  const { billId } = useParams<{ billId: string }>();
  const [bill, setBill] = useState<VendorBillDetail | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [baseline, setBaseline] = useState('');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [chatterKey, setChatterKey] = useState(0);
  const [payOpen, setPayOpen] = useState(false);
  const [payment, setPayment] = useState({ date: toDateInput(new Date().toISOString()), reference: '' });

  const editable = bill?.status === 'Draft';
  const dirty = draft != null && JSON.stringify(toPayload(draft)) !== baseline;

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), toast.kind === 'error' ? 6000 : 3500);
    return () => window.clearTimeout(t);
  }, [toast]);

  const adopt = (b: VendorBillDetail) => {
    setBill(b);
    const d = toDraft(b);
    setDraft(d);
    setBaseline(JSON.stringify(toPayload(d)));
    setChatterKey((k) => k + 1);
  };

  useEffect(() => {
    void (async () => {
      try {
        const res = await apiFetch(`/api/vendor-bills/${billId}`);
        if (!res.ok) throw new Error(await errorText(res, `Request failed (${res.status})`));
        adopt(await res.json());
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : 'Could not load this bill.');
      }
    })();
  }, [billId]);

  const save = async () => {
    if (!draft || !dirty) return true;
    setBusy(true);
    try {
      const res = await apiFetch(`/api/vendor-bills/${billId}`, { method: 'PUT', body: JSON.stringify(toPayload(draft)) });
      if (!res.ok) throw new Error(await errorText(res, 'Could not save the bill.'));
      adopt(await res.json());
      return true;
    } catch (err) {
      setToast({ kind: 'error', text: err instanceof Error ? err.message : 'Could not save the bill.' });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const act = async (path: string, ok: string, body?: unknown) => {
    if (!(await save())) return;
    setBusy(true);
    try {
      const res = await apiFetch(`/api/vendor-bills/${billId}/${path}`, {
        method: 'POST',
        body: body === undefined ? undefined : JSON.stringify(body)
      });
      if (!res.ok) throw new Error(await errorText(res, 'That did not work.'));
      adopt(await res.json());
      setToast({ kind: 'success', text: ok });
    } catch (err) {
      setToast({ kind: 'error', text: err instanceof Error ? err.message : 'That did not work.' });
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    const res = await apiFetch(`/api/vendor-bills/${billId}`, { method: 'DELETE' });
    if (!res.ok) {
      setToast({ kind: 'error', text: await errorText(res, 'Could not delete the bill.') });
      return;
    }
    navigate(bill?.purchaseOrderId ? `/purchasing/purchase-orders/${bill.purchaseOrderId}` : '/purchasing/bills');
  };

  const totals = useMemo(() => {
    if (!draft) return { untaxed: 0, tax: 0, total: 0 };
    const untaxed = draft.lines.reduce((s, l) => s + gross(l) - Math.min(l.discountAmount, gross(l)), 0);
    const tax = draft.lines.reduce((s, l) => s + Math.round(gross(l) * l.taxPercent) / 100, 0);
    return { untaxed, tax, total: untaxed + tax };
  }, [draft]);

  if (loadError) {
    return (
      <div className="h-[calc(100vh-36px)] app-wallpaper p-6">
        <div className="mx-auto max-w-lg border border-rose-300 bg-zinc-900 p-8 text-center">
          <AlertTriangle className="mx-auto mb-3 h-8 w-8 text-rose-600" />
          <p className="font-semibold text-rose-700">This bill could not be loaded</p>
          <p className="mt-1 text-sm text-zinc-500">{loadError}</p>
        </div>
      </div>
    );
  }
  if (!bill || !draft) return <div className="h-[calc(100vh-36px)] app-wallpaper" />;

  const btn = (primary: boolean) =>
    `inline-flex h-8 items-center gap-1.5 px-3 text-[11px] font-bold uppercase tracking-[0.06em] transition-colors disabled:opacity-50 ${
      primary ? 'border border-orange-500 bg-orange-500 text-white hover:bg-orange-600' : 'border border-zinc-700 bg-zinc-900 text-zinc-200 hover:bg-zinc-800'
    }`;
  const steps = bill.status === 'Cancelled' ? ['Draft', 'Cancelled'] : ['Draft', 'Posted', 'Paid'];

  return (
    <div className="h-[calc(100vh-36px)] app-wallpaper flex flex-col overflow-hidden pt-[2.5vh]">
      <div className="shrink-0 px-4">
        <PurchasingNav />
      </div>

      <div className="shrink-0 flex flex-wrap items-center gap-3 border-b border-zinc-700 px-4 py-2.5">
        <div className="min-w-0">
          <button type="button" onClick={() => navigate('/purchasing/bills')} className="block text-[12px] font-semibold text-blue-600 hover:underline">
            Vendor Bills
          </button>
          <span className="text-[13px] font-semibold text-zinc-100">{bill.billNumber}</span>
        </div>
        {dirty && editable && (
          <div className="flex items-center gap-1">
            <button type="button" disabled={busy} onClick={() => void save()} className={btn(true)}>
              <Save className="h-3.5 w-3.5" /> Save
            </button>
            <button type="button" disabled={busy} onClick={() => adopt(bill)} className={btn(false)}>
              <Undo2 className="h-3.5 w-3.5" /> Discard
            </button>
          </div>
        )}
        {bill.purchaseOrderId && (
          <button
            type="button"
            onClick={() => navigate(`/purchasing/purchase-orders/${bill.purchaseOrderId}`)}
            className="ml-auto inline-flex h-10 items-center border border-zinc-700 bg-zinc-900 px-3 text-left hover:bg-zinc-800"
          >
            <span className="leading-tight">
              <span className="block text-[11px] text-zinc-400">Purchase Order</span>
              <span className="block text-[13px] font-semibold text-zinc-100">{bill.poNumber}</span>
            </span>
          </button>
        )}
      </div>

      <div className="shrink-0 flex flex-wrap items-center gap-2 border-b border-zinc-700 bg-zinc-900/60 px-4 py-2">
        {bill.status === 'Draft' && (
          <button type="button" disabled={busy} className={btn(true)} onClick={() => void act('post', 'Bill confirmed')}>
            Confirm
          </button>
        )}
        {bill.status === 'Posted' && (
          <button type="button" disabled={busy} className={btn(true)} onClick={() => setPayOpen(true)}>
            Register Payment
          </button>
        )}
        {(bill.status === 'Posted' || bill.status === 'Cancelled') && (
          <button type="button" disabled={busy} className={btn(false)} onClick={() => void act('draft', 'Reset to draft')}>
            Reset to Draft
          </button>
        )}
        {(bill.status === 'Draft' || bill.status === 'Posted') && (
          <button type="button" disabled={busy} className={btn(false)} onClick={() => void act('cancel', 'Bill cancelled')}>
            Cancel
          </button>
        )}
        {(bill.status === 'Draft' || bill.status === 'Cancelled') && (
          <button type="button" disabled={busy} className={btn(false)} onClick={() => void remove()}>
            <Trash2 className="h-3.5 w-3.5" /> Delete
          </button>
        )}
        <ol className="ml-auto flex items-center" aria-label="Status">
          {steps.map((s, i) => (
            <li key={s} className="flex items-center">
              {i > 0 && <span className="px-0.5 text-zinc-600">›</span>}
              <span
                className={`px-2.5 py-1 text-[12px] ${
                  s === bill.status ? (s === 'Cancelled' ? 'bg-rose-600 font-semibold text-white' : 'bg-blue-600 font-semibold text-white') : 'text-zinc-400'
                }`}
              >
                {BILL_STATUS_LABEL[s as keyof typeof BILL_STATUS_LABEL]}
              </span>
            </li>
          ))}
        </ol>
      </div>

      <div className="flex min-h-0 flex-1">
        <div className="min-w-0 flex-1 overflow-y-auto px-4 py-4">
          <div className="mx-auto max-w-[1100px] border border-zinc-700 bg-zinc-900 px-6 py-5">
            <p className="text-[12px] font-semibold text-zinc-400">Vendor Bill</p>
            <div className="mt-0.5 flex flex-wrap items-center gap-2">
              <h1 className="text-[28px] font-bold leading-tight text-zinc-50">{bill.billNumber}</h1>
              <span className={`px-2 py-0.5 text-[11px] font-medium ${billStatusClass(bill.status)}`}>{BILL_STATUS_LABEL[bill.status]}</span>
              {bill.isOverdue && <span className="bg-rose-500/10 px-2 py-0.5 text-[11px] font-semibold uppercase text-rose-700">Overdue</span>}
            </div>

            <div className="mt-5 grid grid-cols-1 gap-x-12 gap-y-2 lg:grid-cols-2">
              <div className="space-y-2">
                <div className="grid grid-cols-[150px_minmax(0,1fr)] items-center gap-3">
                  <span className="text-[13px] font-semibold text-zinc-200">Vendor</span>
                  <span className="px-1 text-[13px] font-semibold text-blue-600">{bill.vendorName ?? '—'}</span>
                </div>
                <div className="grid grid-cols-[150px_minmax(0,1fr)] items-center gap-3">
                  <span className="text-[13px] font-semibold text-zinc-200">Bill Reference</span>
                  <input
                    value={draft.vendorReference}
                    disabled={!editable}
                    placeholder="The vendor's invoice number"
                    onChange={(e) => setDraft({ ...draft, vendorReference: e.target.value })}
                    className={fieldCls}
                  />
                </div>
              </div>
              <div className="space-y-2">
                <div className="grid grid-cols-[150px_minmax(0,1fr)] items-center gap-3">
                  <span className="text-[13px] font-semibold text-zinc-200">Bill Date</span>
                  <input type="date" value={draft.billDate} disabled={!editable} onChange={(e) => setDraft({ ...draft, billDate: e.target.value })} className={fieldCls} />
                </div>
                <div className="grid grid-cols-[150px_minmax(0,1fr)] items-center gap-3">
                  <span className="text-[13px] font-semibold text-zinc-200">Due Date</span>
                  <input type="date" value={draft.dueDate} disabled={!editable} onChange={(e) => setDraft({ ...draft, dueDate: e.target.value })} className={fieldCls} />
                </div>
                {bill.paidAt && (
                  <div className="grid grid-cols-[150px_minmax(0,1fr)] items-center gap-3">
                    <span className="text-[13px] font-semibold text-zinc-200">Paid</span>
                    <span className="px-1 text-[13px] text-emerald-700">
                      {fmtDateTime(bill.paidAt)}
                      {bill.paymentReference ? ` · ${bill.paymentReference}` : ''}
                    </span>
                  </div>
                )}
              </div>
            </div>

            <div className="mt-6 overflow-x-auto">
              <table className="w-full min-w-[860px] text-[13px]">
                <thead>
                  <tr className="border-b border-zinc-700 text-left text-[12px] font-semibold text-zinc-300">
                    <th className="px-1.5 py-2">Product</th>
                    <th className="w-28 whitespace-nowrap px-1.5 py-2 text-right" title="Ordered / received on the purchase order">
                      Ordered / Rcvd
                    </th>
                    <th className="w-20 px-1.5 py-2 text-right">Quantity</th>
                    <th className="w-28 px-1.5 py-2 text-right">Price</th>
                    <th className="w-16 px-1.5 py-2 text-right">Taxes %</th>
                    <th className="w-24 px-1.5 py-2 text-right">Discount</th>
                    <th className="w-28 px-1.5 py-2 text-right">Amount</th>
                    <th className="w-8" />
                  </tr>
                </thead>
                <tbody>
                  {draft.lines.map((l) => {
                    const meta = bill.lines.find((x) => x.id === l.id);
                    const overReceived = meta?.received != null && l.quantity + (meta.billedElsewhere ?? 0) > meta.received;
                    const overOrdered = meta?.ordered != null && l.quantity + (meta.billedElsewhere ?? 0) > meta.ordered;
                    return (
                      <tr key={l.id} className="border-b border-zinc-800">
                        <td className="py-1">
                          <input
                            value={l.description}
                            disabled={!editable}
                            onChange={(e) => setDraft({ ...draft, lines: draft.lines.map((x) => (x.id === l.id ? { ...x, description: e.target.value } : x)) })}
                            className="h-8 w-full min-w-0 border border-transparent bg-transparent px-1.5 text-[13px] text-zinc-50 hover:border-zinc-700 focus:border-blue-600 focus:outline-none disabled:hover:border-transparent"
                          />
                          {(overOrdered || overReceived) && (
                            <p className={`px-1.5 text-[11px] ${overOrdered ? 'text-rose-600' : 'text-orange-700'}`}>
                              {overOrdered ? 'More than ordered' : 'Billing more than has been received'}
                            </p>
                          )}
                        </td>
                        <td className="px-1.5 py-2.5 text-right text-[12px] tabular-nums text-zinc-400">
                          {meta?.ordered != null ? `${meta.ordered} / ${meta.received ?? 0}` : '—'}
                        </td>
                        {(['quantity', 'unitPrice', 'taxPercent', 'discountAmount'] as const).map((field) => (
                          <td key={field} className="py-1">
                            <input
                              type="number"
                              min={0}
                              step={field === 'quantity' || field === 'taxPercent' ? 1 : 0.01}
                              value={l[field]}
                              disabled={!editable}
                              onChange={(e) => {
                                const raw = Math.max(0, Number(e.target.value) || 0);
                                const value = field === 'quantity' ? Math.floor(raw) : field === 'taxPercent' ? Math.min(100, raw) : raw;
                                setDraft({ ...draft, lines: draft.lines.map((x) => (x.id === l.id ? { ...x, [field]: value } : x)) });
                              }}
                              className={cellCls}
                            />
                          </td>
                        ))}
                        <td className="px-1.5 py-2.5 text-right font-semibold tabular-nums text-zinc-100">
                          {peso(gross(l) - Math.min(l.discountAmount, gross(l)))}
                        </td>
                        <td className="text-center">
                          {editable && draft.lines.length > 1 && (
                            <button
                              type="button"
                              aria-label="Remove line"
                              onClick={() => setDraft({ ...draft, lines: draft.lines.filter((x) => x.id !== l.id) })}
                              className="p-1 text-zinc-500 hover:text-rose-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="mt-4 flex flex-col-reverse gap-6 lg:flex-row lg:items-start lg:justify-between">
              <textarea
                value={draft.notes}
                disabled={!editable}
                rows={3}
                placeholder="Notes"
                onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                className="w-full max-w-xl border border-transparent bg-transparent px-1.5 py-1 text-[13px] text-zinc-300 hover:border-zinc-700 focus:border-blue-600 focus:outline-none"
              />
              <dl className="ml-auto grid w-full max-w-xs grid-cols-[1fr_auto] gap-x-6 gap-y-1 text-[13px]">
                <dt className="text-right text-zinc-400">Untaxed Amount:</dt>
                <dd className="text-right tabular-nums text-zinc-100">{peso(totals.untaxed)}</dd>
                <dt className="text-right text-zinc-400">Taxes:</dt>
                <dd className="text-right tabular-nums text-zinc-100">{peso(totals.tax)}</dd>
                <dt className="border-t border-zinc-700 pt-1 text-right font-semibold text-zinc-200">Total:</dt>
                <dd className="border-t border-zinc-700 pt-1 text-right text-[17px] font-bold tabular-nums text-zinc-50">{peso(totals.total)}</dd>
                {bill.status === 'Paid' && (
                  <>
                    <dt className="text-right text-emerald-700">Paid:</dt>
                    <dd className="text-right tabular-nums text-emerald-700">{peso(bill.total)}</dd>
                    <dt className="text-right font-semibold text-zinc-200">Amount Due:</dt>
                    <dd className="text-right font-semibold tabular-nums text-zinc-100">{peso(0)}</dd>
                  </>
                )}
              </dl>
            </div>
          </div>
        </div>

        <aside className="hidden w-[380px] shrink-0 border-l border-zinc-700 bg-zinc-900 xl:block">
          <Chatter entityType="VendorBill" entityId={String(bill.id)} refreshKey={chatterKey} onError={(text) => setToast({ kind: 'error', text })} />
        </aside>
      </div>

      {payOpen && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-zinc-50/40 p-6" onClick={() => setPayOpen(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="pay-title"
            className="w-full max-w-sm border border-zinc-700 bg-zinc-900 shadow-[0_16px_48px_-12px_rgba(15,35,64,0.22)]"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.key === 'Escape' && setPayOpen(false)}
          >
            <div className="flex items-center justify-between border-b border-zinc-700 px-5 py-3">
              <h2 id="pay-title" className="text-[15px] font-bold text-zinc-50">
                Register payment
              </h2>
              <button type="button" aria-label="Close" onClick={() => setPayOpen(false)} className="p-1 text-zinc-400 hover:text-zinc-50">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 px-5 py-4 text-[13px]">
              <p className="text-zinc-300">
                Amount: <span className="font-semibold tabular-nums text-zinc-50">{peso(bill.total)}</span>
              </p>
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
                Payment date
                <input
                  type="date"
                  value={payment.date}
                  onChange={(e) => setPayment({ ...payment, date: e.target.value })}
                  className="mt-1 h-9 w-full border border-zinc-700 bg-zinc-900 px-2 text-[13px] text-zinc-50"
                />
              </label>
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
                Reference
                <input
                  value={payment.reference}
                  onChange={(e) => setPayment({ ...payment, reference: e.target.value })}
                  placeholder="Check no., transfer ref…"
                  className="mt-1 h-9 w-full border border-zinc-700 bg-zinc-900 px-2 text-[13px] normal-case text-zinc-50"
                />
              </label>
            </div>
            <div className="flex justify-end gap-2 border-t border-zinc-700 px-5 py-3">
              <button type="button" onClick={() => setPayOpen(false)} className={btn(false)}>
                Cancel
              </button>
              <button
                type="button"
                autoFocus
                disabled={busy}
                onClick={() => {
                  setPayOpen(false);
                  void act('pay', 'Payment registered', { paidAt: fromDateInput(payment.date), paymentReference: payment.reference || null });
                }}
                className={btn(true)}
              >
                Create payment
              </button>
            </div>
          </div>
        </div>
      )}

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
              {toast.kind === 'success' ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <AlertTriangle className="h-4 w-4 shrink-0" />}
              {toast.text}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
