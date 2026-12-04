import { useEffect, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { FileText, RefreshCw } from 'lucide-react';
import { apiFetch } from '../shared/api';
import { formatProductName } from '../shared/formatProductName';
import PdfPreview from '../shared/PdfPreview';

/* Purchase-order approvals — the second queue on the approval dashboard.

   Purchasing's "Submit for approval" lands here. Approving creates the
   purchase order (and emails the PR PDF to whoever purchasing picked);
   rejecting sends it back with the reason. Everything needed to decide is on
   the card; the PDF is one click away. */

interface ApprovalItem {
  itemName: string;
  quantity: number;
  unit: string;
  status: string;
  unitPrice: number | null;
  supplier: string | null;
}

interface PurchaseApprovalRow {
  id: string;
  prNumber: string;
  clientName: string;
  projectName: string | null;
  shippingAddress: string;
  source: string | null;
  approvalState: 'Pending' | 'Approved' | 'Rejected';
  approvalAmount: number | null;
  approvalRequestedBy: string | null;
  approvalRequestedAt: string | null;
  approvalDecidedBy: string | null;
  approvalDecidedAt: string | null;
  approvalNote: string | null;
  quotationNumber: string | null;
  items: ApprovalItem[] | null;
}

type Tab = 'pending' | 'approved' | 'rejected';

const peso = (n: number) =>
  `₱${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';

export default function PurchaseApprovalsPanel({ onCountChange }: { onCountChange?: (pending: number) => void }) {
  const [tab, setTab] = useState<Tab>('pending');
  const [rows, setRows] = useState<PurchaseApprovalRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; error: boolean } | null>(null);
  const [rejecting, setRejecting] = useState<PurchaseApprovalRow | null>(null);
  const [reason, setReason] = useState('');
  const [previewing, setPreviewing] = useState<PurchaseApprovalRow | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const load = async (which: Tab = tab) => {
    setIsLoading(true);
    try {
      const res = await apiFetch(`/api/purchase-approvals?status=${which}`);
      if (res.ok) {
        const data: PurchaseApprovalRow[] = await res.json();
        setRows(data);
        if (which === 'pending') onCountChange?.(data.length);
      }
    } catch (err) {
      console.error('Failed to load purchase approvals:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void load(tab);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(t);
  }, [toast]);

  const decide = async (row: PurchaseApprovalRow, approve: boolean, note?: string) => {
    setBusyId(row.id);
    try {
      const res = await apiFetch(`/api/purchase-approvals/${row.id}/${approve ? 'approve' : 'reject'}`, {
        method: 'POST',
        body: JSON.stringify({ note: note ?? null })
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'That did not go through.');
      setToast({
        message: approve
          ? `${row.prNumber} approved${body.poNumber ? ` — ${body.poNumber} created` : ''}.`
          : `${row.prNumber} sent back to purchasing.`,
        error: false
      });
      setRejecting(null);
      setReason('');
      await load(tab);
      if (tab !== 'pending') {
        // keep the tab badge current
        const p = await apiFetch('/api/purchase-approvals?status=pending');
        if (p.ok) onCountChange?.((await p.json()).length);
      }
    } catch (err) {
      setToast({ message: err instanceof Error ? err.message : 'That did not go through.', error: true });
    } finally {
      setBusyId(null);
    }
  };

  const toggleItems = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div>
      <div className="mb-3 flex items-center gap-1">
        {(['pending', 'approved', 'rejected'] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`px-3 py-1.5 text-[12px] font-medium capitalize transition-colors ${
              tab === t ? 'bg-zinc-100 text-zinc-950' : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-50'
            }`}
          >
            {t}
          </button>
        ))}
        <button
          type="button"
          onClick={() => void load(tab)}
          disabled={isLoading}
          className="ml-auto inline-flex items-center gap-1.5 border border-zinc-700 px-3 py-1.5 text-[12px] text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-zinc-50 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      {isLoading ? (
        <p className="py-10 text-center text-[13px] italic text-zinc-500">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="py-10 text-center text-[13px] italic text-zinc-500">
          {tab === 'pending' ? 'No purchase requests waiting for approval.' : `No ${tab} purchase requests.`}
        </p>
      ) : (
        <div className="grid gap-2 lg:grid-cols-2">
          {rows.map((row) => {
            const items = row.items ?? [];
            const open = expanded.has(row.id);
            const shown = open ? items : items.slice(0, 4);
            return (
              <article key={row.id} className="border border-zinc-700 bg-zinc-900 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[15px] font-bold text-zinc-50">{row.prNumber}</p>
                    <p className="truncate text-[13px] text-zinc-200">
                      {row.clientName}
                      {row.projectName ? <span className="text-zinc-400"> · {row.projectName}</span> : null}
                    </p>
                    <p className="mt-0.5 text-[11px] text-zinc-500">
                      {row.quotationNumber ? `From ${row.quotationNumber} · ` : ''}
                      {tab === 'pending'
                        ? `Sent by ${row.approvalRequestedBy ?? 'purchasing'} ${when(row.approvalRequestedAt)}`
                        : `${row.approvalState} by ${row.approvalDecidedBy ?? '—'} ${when(row.approvalDecidedAt)}`}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-[17px] font-bold tabular-nums text-zinc-50">
                      {row.approvalAmount != null ? peso(row.approvalAmount) : '—'}
                    </p>
                    <p className="text-[11px] text-zinc-500">{items.length} item(s)</p>
                  </div>
                </div>

                {items.length > 0 && (
                  <table className="mt-3 w-full text-[12px]">
                    <tbody>
                      {shown.map((i, idx) => (
                        <tr key={idx} className="border-t border-zinc-800">
                          <td className="py-1 pr-2 text-zinc-200">
                            <span className="line-clamp-1" title={formatProductName(i.itemName)}>{formatProductName(i.itemName)}</span>
                            {i.supplier && <span className="block text-[10px] text-zinc-500">{i.supplier}</span>}
                          </td>
                          <td className="whitespace-nowrap py-1 pr-2 text-right tabular-nums text-zinc-400">
                            {i.quantity} {i.unit}
                          </td>
                          <td className="whitespace-nowrap py-1 text-right tabular-nums text-zinc-300">
                            {i.unitPrice != null ? peso(i.unitPrice * i.quantity) : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                {items.length > 4 && (
                  <button
                    type="button"
                    onClick={() => toggleItems(row.id)}
                    className="mt-1 text-[11px] text-blue-600 hover:text-blue-700"
                  >
                    {open ? 'Show less' : `Show all ${items.length}`}
                  </button>
                )}

                {row.approvalNote && tab !== 'pending' && (
                  <p className={`mt-2 text-[12px] ${row.approvalState === 'Rejected' ? 'text-rose-600' : 'text-zinc-400'}`}>
                    “{row.approvalNote}”
                  </p>
                )}

                <div className="mt-3 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setPreviewing(row)}
                    className="mr-auto inline-flex items-center gap-1.5 text-[12px] text-zinc-400 hover:text-zinc-50"
                  >
                    <FileText className="h-3.5 w-3.5" /> View PDF
                  </button>
                  {tab === 'pending' && (
                    <>
                      <button
                        type="button"
                        disabled={busyId === row.id}
                        onClick={() => {
                          setRejecting(row);
                          setReason('');
                        }}
                        className="border border-zinc-700 px-3 py-1.5 text-[12px] text-zinc-200 transition-colors hover:bg-zinc-800 disabled:opacity-50"
                      >
                        Reject
                      </button>
                      <button
                        type="button"
                        disabled={busyId === row.id}
                        onClick={() => void decide(row, true)}
                        className="border border-emerald-700 bg-emerald-700 px-3 py-1.5 text-[12px] font-medium text-emerald-50 transition-colors hover:bg-emerald-800 disabled:opacity-50"
                      >
                        {busyId === row.id ? 'Working…' : 'Approve & create PO'}
                      </button>
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {rejecting && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-zinc-50/40 p-4" onClick={() => setRejecting(null)}>
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-md border border-zinc-700 bg-zinc-900 p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-[15px] font-bold text-zinc-50">Reject {rejecting.prNumber}?</h2>
            <p className="mt-1 text-[12px] text-zinc-400">It goes back to purchasing with your reason.</p>
            <textarea
              autoFocus
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Reason"
              className="mt-3 w-full border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-[13px] text-zinc-50 focus:border-blue-600 focus:outline-none"
            />
            <div className="mt-3 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejecting(null)}
                className="border border-zinc-700 px-3 py-1.5 text-[12px] text-zinc-200 hover:bg-zinc-800"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!reason.trim() || busyId === rejecting.id}
                onClick={() => void decide(rejecting, false, reason.trim())}
                className="border border-rose-600 bg-rose-600 px-3 py-1.5 text-[12px] font-medium text-white hover:bg-rose-700 disabled:opacity-50"
              >
                Reject
              </button>
            </div>
          </div>
        </div>
      )}

      <AnimatePresence>
        {previewing && (
          <PdfPreview
            src={`/api/purchase-approvals/${previewing.id}/pdf`}
            fileName={`${previewing.prNumber}.pdf`}
            title={`Preview — ${previewing.prNumber}`}
            onClose={() => setPreviewing(null)}
          />
        )}
      </AnimatePresence>

      {toast && (
        <div className="toast-container" aria-live="polite">
          <div className={`toast ${toast.error ? 'toast--error' : 'toast--success'}`}>{toast.message}</div>
        </div>
      )}
    </div>
  );
}
