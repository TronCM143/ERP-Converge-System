import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileText,
  Lock,
  MoreVertical,
  PackageCheck,
  Printer,
  ReceiptText,
  Save,
  Star,
  Trash2,
  Truck,
  Undo2,
  Unlock,
  X
} from 'lucide-react';
import { apiFetch } from '../../shared/api';
import { useAuth } from '../../app/AuthContext';
import { formatProductName } from '../../shared/formatProductName';
import PdfPreview from '../../shared/PdfPreview';
import '../../shared/shared.css';
import PurchasingNav from './PurchasingNav';
import Chatter from './Chatter';
import ProductPicker, { PickedProduct } from './ProductPicker';
import SignatureBlock from './SignatureBlock';
import ReceiveDialog from './ReceiveDialog';
import SendOrderDialog from './SendOrderDialog';
import {
  BILLING_LABEL,
  BILL_STATUS_LABEL,
  PoStatus,
  PurchaseOrderDetail,
  RECEIPT_LABEL,
  Vendor,
  errorText,
  fmtDate,
  fmtDateTime,
  fromDateInput,
  peso,
  toDateInput
} from './purchaseTypes';

/* One RFQ / purchase order, laid out like Odoo's purchase form:
     control panel — breadcrumb, the record pager (3 / 80), smart buttons
                     (receipts, bills) and Save / Discard while edited;
     button bar    — the actions this state allows, and the status bar
                     RFQ › RFQ Sent › Purchase Order on the right;
     sheet         — vendor and dates, the Products / Other Information tabs,
                     totals, terms, and the Prepared / Noted / Approved by
                     signature blocks;
     chatter       — messages, notes, activities and the system history.
   Like Odoo, a button that needs the record saved saves the pending edits
   first. /purchasing/purchase-orders/new is a blank RFQ until first saved. */

const COMPANY_NAME = 'Converge.IT Solutions, Inc.';

interface DraftLine {
  key: string;
  id: string | null;
  lineType: 'product' | 'section' | 'note';
  productId: number | null;
  itemName: string;
  description: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  taxPercent: number;
  discountAmount: number;
  quantityReceived: number;
  quantityBilled: number;
  productStock: number | null;
  priceSource?: string;
}

interface Draft {
  vendorId: number | null;
  vendorReference: string;
  currency: string;
  orderDeadline: string;
  expectedArrivalDate: string;
  askConfirmation: boolean;
  isPriority: boolean;
  shippingAddress: string;
  projectName: string;
  buyer: string;
  paymentTerms: string;
  notes: string;
  preparedByName: string;
  preparedBySignature: string | null;
  notedByName: string;
  notedBySignature: string | null;
  approvedByName: string;
  approvedBySignature: string | null;
  lines: DraftLine[];
}

let keySeq = 0;
const newKey = () => `k${++keySeq}`;

const toDraft = (d: PurchaseOrderDetail): Draft => ({
  vendorId: d.vendorId,
  vendorReference: d.vendorReference ?? '',
  currency: d.currency || 'PHP',
  orderDeadline: toDateInput(d.orderDeadline),
  expectedArrivalDate: toDateInput(d.expectedArrivalDate),
  askConfirmation: d.askConfirmation,
  isPriority: d.isPriority,
  shippingAddress: d.shippingAddress ?? '',
  projectName: d.projectName ?? '',
  buyer: d.buyer ?? '',
  paymentTerms: d.paymentTerms ?? '',
  notes: d.notes ?? '',
  preparedByName: d.preparedByName ?? '',
  preparedBySignature: d.preparedBySignature,
  notedByName: d.notedByName ?? '',
  notedBySignature: d.notedBySignature,
  approvedByName: d.approvedByName ?? '',
  approvedBySignature: d.approvedBySignature,
  lines: d.lines.map((l) => ({
    key: l.id,
    id: l.id,
    lineType: l.lineType,
    productId: l.productId,
    itemName: l.itemName,
    description: l.description ?? '',
    quantity: l.quantity,
    unit: l.unit,
    unitPrice: l.unitPrice,
    taxPercent: l.taxPercent,
    discountAmount: l.discountAmount,
    quantityReceived: l.quantityReceived,
    quantityBilled: l.quantityBilled,
    productStock: l.productStock
  }))
});

const emptyDraft = (username: string | null): Draft => ({
  vendorId: null,
  vendorReference: '',
  currency: 'PHP',
  orderDeadline: '',
  expectedArrivalDate: '',
  askConfirmation: false,
  isPriority: false,
  shippingAddress: '',
  projectName: '',
  buyer: username ?? '',
  paymentTerms: '',
  notes: '',
  preparedByName: username ?? '',
  preparedBySignature: null,
  notedByName: '',
  notedBySignature: null,
  approvedByName: '',
  approvedBySignature: null,
  lines: []
});

const toPayload = (d: Draft) => ({
  vendorId: d.vendorId,
  vendorReference: d.vendorReference || null,
  currency: d.currency || 'PHP',
  orderDeadline: fromDateInput(d.orderDeadline),
  expectedArrivalDate: fromDateInput(d.expectedArrivalDate),
  askConfirmation: d.askConfirmation,
  isPriority: d.isPriority,
  shippingAddress: d.shippingAddress || null,
  projectName: d.projectName || null,
  buyer: d.buyer || null,
  paymentTerms: d.paymentTerms || null,
  notes: d.notes || null,
  preparedByName: d.preparedByName || null,
  preparedBySignature: d.preparedBySignature,
  notedByName: d.notedByName || null,
  notedBySignature: d.notedBySignature,
  approvedByName: d.approvedByName || null,
  approvedBySignature: d.approvedBySignature,
  lines: d.lines.map((l) => ({
    id: l.id,
    lineType: l.lineType,
    productId: l.lineType === 'product' ? l.productId : null,
    itemName: l.itemName.trim() || (l.lineType === 'section' ? 'Section' : l.lineType === 'note' ? 'Note' : 'Item'),
    description: l.description || null,
    quantity: l.lineType === 'product' ? l.quantity : 0,
    unit: l.unit || 'pcs',
    unitPrice: l.lineType === 'product' ? l.unitPrice : 0,
    taxPercent: l.lineType === 'product' ? l.taxPercent : 0,
    discountAmount: l.lineType === 'product' ? l.discountAmount : 0
  }))
});

const lineGross = (l: DraftLine) => Math.round(l.quantity * l.unitPrice * 100) / 100;
const lineSubtotal = (l: DraftLine) => (l.lineType === 'product' ? lineGross(l) - Math.min(l.discountAmount, lineGross(l)) : 0);
const lineTax = (l: DraftLine) => (l.lineType === 'product' ? Math.round(lineGross(l) * l.taxPercent) / 100 : 0);

const numberCls =
  'h-8 w-full min-w-0 border border-transparent bg-transparent px-1.5 text-right text-[13px] tabular-nums text-zinc-50 hover:border-zinc-700 focus:border-blue-600 focus:bg-zinc-900 focus:outline-none disabled:hover:border-transparent';
const textCls =
  'h-8 w-full min-w-0 border border-transparent bg-transparent px-1.5 text-[13px] text-zinc-50 hover:border-zinc-700 focus:border-blue-600 focus:bg-zinc-900 focus:outline-none disabled:hover:border-transparent';
const fieldCls =
  'h-9 w-full min-w-0 border-b border-zinc-700 bg-transparent px-1 text-[13px] text-zinc-50 focus:border-blue-600 focus:outline-none disabled:text-zinc-300';

function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <div className="grid grid-cols-[150px_minmax(0,1fr)] items-center gap-3">
      <span className="text-[13px] font-semibold text-zinc-200" title={hint}>
        {label}
      </span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export default function PurchaseOrderFormPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { purchaseOrderId } = useParams<{ purchaseOrderId: string }>();
  const isNew = !purchaseOrderId || purchaseOrderId === 'new';
  const { username } = useAuth();

  const [detail, setDetail] = useState<PurchaseOrderDetail | null>(null);
  const [draft, setDraft] = useState<Draft>(() => emptyDraft(username));
  const [baseline, setBaseline] = useState<string>(() => JSON.stringify(toPayload(emptyDraft(username))));
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<'products' | 'other'>('products');
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [chatterKey, setChatterKey] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const [dialog, setDialog] = useState<null | 'receive' | 'send' | 'receipts' | 'cancel' | 'delete'>(null);
  const [preview, setPreview] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const status: PoStatus = detail?.status ?? 'RFQ';
  const isRfq = status === 'RFQ' || status === 'RFQSent';
  const isConfirmed = status === 'Purchase' || status === 'Done';
  const readOnly = status === 'Done' || status === 'Cancelled';
  const dirty = JSON.stringify(toPayload(draft)) !== baseline;

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), toast.kind === 'error' ? 6000 : 3500);
    return () => window.clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    void (async () => {
      try {
        const res = await apiFetch('/api/suppliers');
        if (res.ok) setVendors(await res.json());
      } catch {
        /* vendor list can be retried by reloading */
      }
    })();
  }, []);

  const adopt = (d: PurchaseOrderDetail) => {
    setDetail(d);
    const next = toDraft(d);
    setDraft(next);
    setBaseline(JSON.stringify(toPayload(next)));
    setChatterKey((k) => k + 1);
  };

  useEffect(() => {
    if (isNew) {
      setDetail(null);
      const fresh = emptyDraft(username);
      setDraft(fresh);
      setBaseline(JSON.stringify(toPayload(fresh)));
      return;
    }
    void (async () => {
      try {
        const res = await apiFetch(`/api/purchase-orders/${purchaseOrderId}`);
        if (!res.ok) throw new Error(await errorText(res, `Request failed (${res.status})`));
        adopt(await res.json());
        setLoadError(null);
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : 'Could not load this order.');
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [purchaseOrderId]);

  // Unsaved edits: warn before the tab is closed.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  useEffect(() => {
    if (!menuOpen) return;
    const close = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [menuOpen]);

  /* Saves pending edits. Returns the order id (new orders get one here), or
     null when the save failed (the error is already on screen). */
  const save = async (): Promise<string | null> => {
    if (!dirty && !isNew) return purchaseOrderId!;
    setBusy(true);
    try {
      const res = await apiFetch(isNew ? '/api/purchase-orders' : `/api/purchase-orders/${purchaseOrderId}`, {
        method: isNew ? 'POST' : 'PUT',
        body: JSON.stringify(toPayload(draft))
      });
      if (!res.ok) throw new Error(await errorText(res, 'Could not save the order.'));
      const data = await res.json();
      if (isNew) {
        navigate(`/purchasing/purchase-orders/${data.id}`, { replace: true });
        return data.id as string;
      }
      adopt(data);
      return purchaseOrderId!;
    } catch (err) {
      setToast({ kind: 'error', text: err instanceof Error ? err.message : 'Could not save the order.' });
      return null;
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (!readOnly && (dirty || isNew)) void save();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const discard = () => {
    if (detail) adopt(detail);
    else navigate('/purchasing/purchase-orders');
  };

  // Navigating away saves first, as Odoo does.
  const go = async (path: string, state?: unknown) => {
    if (dirty && !readOnly) {
      const id = await save();
      if (!id) return;
    }
    navigate(path, state ? { state } : undefined);
  };

  /* Runs a state-changing action on the saved order. */
  const act = async (path: string, ok: string, body?: unknown) => {
    const id = await save();
    if (!id) return false;
    setBusy(true);
    try {
      const res = await apiFetch(`/api/purchase-orders/${id}/${path}`, {
        method: 'POST',
        body: body === undefined ? undefined : JSON.stringify(body)
      });
      if (!res.ok) throw new Error(await errorText(res, 'That did not work.'));
      const data = await res.json();
      adopt(data.order ?? data);
      setToast({ kind: 'success', text: ok });
      return true;
    } catch (err) {
      setToast({ kind: 'error', text: err instanceof Error ? err.message : 'That did not work.' });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const createBill = async () => {
    const id = await save();
    if (!id) return;
    setBusy(true);
    try {
      const res = await apiFetch(`/api/purchase-orders/${id}/bills`, { method: 'POST' });
      if (!res.ok) throw new Error(await errorText(res, 'Could not create the bill.'));
      const { billId } = await res.json();
      navigate(`/purchasing/bills/${billId}`);
    } catch (err) {
      setToast({ kind: 'error', text: err instanceof Error ? err.message : 'Could not create the bill.' });
    } finally {
      setBusy(false);
    }
  };

  const duplicate = async () => {
    setMenuOpen(false);
    const id = await save();
    if (!id) return;
    const res = await apiFetch(`/api/purchase-orders/${id}/duplicate`, { method: 'POST' });
    if (!res.ok) {
      setToast({ kind: 'error', text: await errorText(res, 'Could not duplicate the order.') });
      return;
    }
    const data = await res.json();
    navigate(`/purchasing/purchase-orders/${data.id}`);
    setToast({ kind: 'success', text: 'Duplicated as a new RFQ.' });
  };

  const remove = async () => {
    setDialog(null);
    const res = await apiFetch(`/api/purchase-orders/${purchaseOrderId}`, { method: 'DELETE' });
    if (!res.ok) {
      setToast({ kind: 'error', text: await errorText(res, 'Could not delete the order.') });
      return;
    }
    navigate('/purchasing/purchase-orders');
  };

  const send = async (emails: string[], subject: string, message: string) => {
    const done = await act('send', `Sent to ${emails.join(', ')}`, { emails, subject, message });
    if (done) setDialog(null);
  };

  const receive = async (lines: { itemId: string; quantity: number }[], notes: string) => {
    const done = await act('receive', 'Products received', { lines, notes });
    if (done) setDialog(null);
  };

  // ---------------------------------------------------------------- lines

  const setLine = (key: string, patch: Partial<DraftLine>) =>
    setDraft((d) => ({ ...d, lines: d.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) }));

  const addLine = (lineType: DraftLine['lineType']) =>
    setDraft((d) => ({
      ...d,
      lines: [
        ...d.lines,
        {
          key: newKey(),
          id: null,
          lineType,
          productId: null,
          itemName: '',
          description: '',
          quantity: lineType === 'product' ? 1 : 0,
          unit: 'pcs',
          unitPrice: 0,
          taxPercent: 0,
          discountAmount: 0,
          quantityReceived: 0,
          quantityBilled: 0,
          productStock: null
        }
      ]
    }));

  const removeLine = (key: string) => setDraft((d) => ({ ...d, lines: d.lines.filter((l) => l.key !== key) }));

  const moveLine = (key: string, delta: number) =>
    setDraft((d) => {
      const i = d.lines.findIndex((l) => l.key === key);
      const j = i + delta;
      if (i < 0 || j < 0 || j >= d.lines.length) return d;
      const lines = [...d.lines];
      [lines[i], lines[j]] = [lines[j], lines[i]];
      return { ...d, lines };
    });

  // Picking a product names the line and starts it at the vendor's price.
  const pickProduct = async (key: string, p: PickedProduct) => {
    setLine(key, { productId: p.id, itemName: formatProductName(p.productName), productStock: p.stockQuantity });
    try {
      const params = new URLSearchParams({ productId: String(p.id) });
      if (draft.vendorId) params.set('vendorId', String(draft.vendorId));
      const res = await apiFetch(`/api/purchase-orders/vendor-price?${params.toString()}`);
      if (res.ok) {
        const { price, source } = await res.json();
        setLine(key, { unitPrice: price, priceSource: source });
      }
    } catch {
      /* price stays editable */
    }
  };

  const totals = useMemo(() => {
    const untaxed = draft.lines.reduce((s, l) => s + lineSubtotal(l), 0);
    const tax = draft.lines.reduce((s, l) => s + lineTax(l), 0);
    return { untaxed, tax, total: untaxed + tax };
  }, [draft.lines]);

  const vendor = vendors.find((v) => v.id === draft.vendorId) ?? null;
  const vendorOptions = useMemo(() => {
    // A retired vendor still shows on its old orders.
    if (detail?.vendorId && !vendors.some((v) => v.id === detail.vendorId)) {
      return [...vendors, { id: detail.vendorId, name: detail.vendorName ?? 'Retired vendor' } as Vendor];
    }
    return vendors;
  }, [vendors, detail]);

  // Pager: the list's order when we came from it, else the server's default order.
  const listIds = (location.state as { ids?: string[] } | null)?.ids;
  const pager = useMemo(() => {
    if (!detail) return null;
    if (listIds && listIds.includes(detail.id)) {
      const i = listIds.indexOf(detail.id);
      return { index: i + 1, count: listIds.length, prevId: listIds[i - 1] ?? null, nextId: listIds[i + 1] ?? null };
    }
    return detail.pager;
  }, [detail, listIds]);

  if (loadError) {
    return (
      <div className="h-[calc(100vh-36px)] app-wallpaper p-6">
        <div className="mx-auto max-w-lg border border-rose-300 bg-zinc-900 p-8 text-center">
          <AlertTriangle className="mx-auto mb-3 h-8 w-8 text-rose-600" />
          <p className="font-semibold text-rose-700">This order could not be loaded</p>
          <p className="mt-1 text-sm text-zinc-500">{loadError}</p>
          <button
            type="button"
            onClick={() => navigate('/purchasing/purchase-orders')}
            className="mt-4 border border-zinc-700 px-4 py-2 text-[12px] font-bold uppercase tracking-wide text-zinc-200 hover:bg-zinc-800"
          >
            Back to purchase orders
          </button>
        </div>
      </div>
    );
  }

  const docLabel = isNew || isRfq || (status === 'Cancelled' && !detail?.confirmedAt) ? 'Request for Quotation' : 'Purchase Order';
  const title = detail?.poNumber ?? 'New';
  const productLines = draft.lines.filter((l) => l.lineType === 'product');
  const canReceive = isConfirmed && detail?.receiptStatus !== 'full' && productLines.length > 0;
  const canBill = isConfirmed && detail?.billingStatus === 'to bill';

  const btn = (primary: boolean) =>
    `inline-flex h-8 items-center gap-1.5 px-3 text-[11px] font-bold uppercase tracking-[0.06em] transition-colors disabled:opacity-50 ${
      primary
        ? 'border border-orange-500 bg-orange-500 text-white hover:bg-orange-600'
        : 'border border-zinc-700 bg-zinc-900 text-zinc-200 hover:bg-zinc-800'
    }`;

  const steps: { key: PoStatus; label: string }[] =
    status === 'Cancelled'
      ? [
          { key: 'RFQ', label: 'RFQ' },
          { key: 'Cancelled', label: 'Cancelled' }
        ]
      : [
          { key: 'RFQ', label: 'RFQ' },
          { key: 'RFQSent', label: 'RFQ Sent' },
          { key: 'Purchase', label: status === 'Done' ? 'Locked' : 'Purchase Order' }
        ];
  const currentStep = status === 'Done' ? 'Purchase' : status;

  return (
    <div className="h-[calc(100vh-36px)] app-wallpaper flex flex-col overflow-hidden pt-[2.5vh]">
      <div className="shrink-0 px-4">
        <PurchasingNav />
      </div>

      {/* Control panel */}
      <div className="shrink-0 flex flex-wrap items-center gap-3 border-b border-zinc-700 px-4 py-2.5">
        <button type="button" onClick={() => void go('/purchasing/purchase-orders/new')} className={btn(false)}>
          New
        </button>
        <div className="min-w-0">
          <button
            type="button"
            onClick={() => void go('/purchasing/purchase-orders')}
            className="block text-[12px] font-semibold text-blue-600 hover:underline"
          >
            {isRfq || isNew ? 'Requests for Quotation' : 'Purchase Orders'}
          </button>
          <div className="flex items-center gap-1.5">
            <span className="truncate text-[13px] font-semibold text-zinc-100">{title}</span>
            {!isNew && (
              <div className="relative" ref={menuRef}>
                <button
                  type="button"
                  aria-label="Actions"
                  title="Actions"
                  onClick={() => setMenuOpen((v) => !v)}
                  className="p-0.5 text-zinc-500 hover:text-zinc-50"
                >
                  <MoreVertical className="h-3.5 w-3.5" />
                </button>
                {menuOpen && (
                  <div className="absolute left-0 top-full z-40 mt-1 w-48 border border-zinc-700 bg-zinc-900 py-1 shadow-[0_8px_24px_-10px_rgba(27,47,76,0.3)]">
                    <button type="button" onClick={() => void duplicate()} className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12px] text-zinc-200 hover:bg-zinc-800">
                      <Copy className="h-3.5 w-3.5" /> Duplicate
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        setPreview(true);
                      }}
                      className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12px] text-zinc-200 hover:bg-zinc-800"
                    >
                      <Printer className="h-3.5 w-3.5" /> Print
                    </button>
                    {!isConfirmed && (
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          setDialog('delete');
                        }}
                        className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12px] text-rose-600 hover:bg-rose-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Delete
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {(dirty || isNew) && !readOnly && (
          <div className="flex items-center gap-1">
            <button type="button" disabled={busy} onClick={() => void save()} className={btn(true)} title="Save (Ctrl+S)">
              <Save className="h-3.5 w-3.5" /> Save
            </button>
            <button type="button" disabled={busy} onClick={discard} className={btn(false)}>
              <Undo2 className="h-3.5 w-3.5" /> Discard
            </button>
          </div>
        )}

        {/* Smart buttons */}
        {detail && isConfirmed && (
          <div className="ml-auto flex items-center gap-1">
            <button
              type="button"
              onClick={() => setDialog('receipts')}
              className="inline-flex h-10 items-center gap-2 border border-zinc-700 bg-zinc-900 px-3 text-left hover:bg-zinc-800"
            >
              <Truck className="h-4 w-4 text-zinc-400" />
              <span className="leading-tight">
                <span className="block text-[11px] text-zinc-400">Receipts</span>
                <span className="block text-[13px] font-semibold tabular-nums text-zinc-100">{detail.receipts.length}</span>
              </span>
            </button>
            <button
              type="button"
              onClick={() =>
                detail.bills.length === 1
                  ? void go(`/purchasing/bills/${detail.bills[0].id}`)
                  : void go(`/purchasing/bills?po=${detail.id}`)
              }
              className="inline-flex h-10 items-center gap-2 border border-zinc-700 bg-zinc-900 px-3 text-left hover:bg-zinc-800"
            >
              <ReceiptText className="h-4 w-4 text-zinc-400" />
              <span className="leading-tight">
                <span className="block text-[11px] text-zinc-400">Vendor Bills</span>
                <span className="block text-[13px] font-semibold tabular-nums text-zinc-100">{detail.bills.length}</span>
              </span>
            </button>
          </div>
        )}

        {pager && (
          <div className={`flex items-center gap-1 ${detail && isConfirmed ? '' : 'ml-auto'}`}>
            <span className="text-[12px] tabular-nums text-zinc-400">
              {pager.index} / {pager.count}
            </span>
            <button
              type="button"
              aria-label="Previous order"
              disabled={!pager.prevId || busy}
              onClick={() => pager.prevId && void go(`/purchasing/purchase-orders/${pager.prevId}`, listIds ? { ids: listIds } : undefined)}
              className="border border-zinc-700 bg-zinc-900 p-1 text-zinc-300 hover:bg-zinc-800 disabled:opacity-40"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              aria-label="Next order"
              disabled={!pager.nextId || busy}
              onClick={() => pager.nextId && void go(`/purchasing/purchase-orders/${pager.nextId}`, listIds ? { ids: listIds } : undefined)}
              className="border border-zinc-700 bg-zinc-900 p-1 text-zinc-300 hover:bg-zinc-800 disabled:opacity-40"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>

      {/* Button bar + status bar */}
      <div className="shrink-0 flex flex-wrap items-center gap-2 border-b border-zinc-700 bg-zinc-900/60 px-4 py-2">
        {status === 'RFQ' && (
          <button type="button" disabled={busy} className={btn(true)} onClick={() => setDialog('send')}>
            Send by Email
          </button>
        )}
        {isRfq && (
          <button type="button" disabled={busy} className={btn(status === 'RFQSent')} onClick={() => void act('confirm', 'Order confirmed')}>
            Confirm Order
          </button>
        )}
        {status === 'RFQSent' && (
          <button type="button" disabled={busy} className={btn(false)} onClick={() => setDialog('send')}>
            Send by Email
          </button>
        )}
        {canReceive && (
          <button type="button" disabled={busy} className={btn(true)} onClick={() => setDialog('receive')}>
            <PackageCheck className="h-3.5 w-3.5" /> Receive Products
          </button>
        )}
        {isConfirmed && (
          <button type="button" disabled={busy} className={btn(false)} onClick={() => setDialog('send')}>
            Send PO by Email
          </button>
        )}
        {canBill && (
          <button type="button" disabled={busy} className={btn(!canReceive)} onClick={() => void createBill()}>
            Create Bill
          </button>
        )}
        {!isNew && status !== 'Cancelled' && (
          <button type="button" disabled={busy} className={btn(false)} onClick={() => setPreview(true)}>
            <Printer className="h-3.5 w-3.5" /> Print {isRfq ? 'RFQ' : ''}
          </button>
        )}
        {!isNew && (isRfq || status === 'Purchase') && (
          <button type="button" disabled={busy} className={btn(false)} onClick={() => setDialog('cancel')}>
            Cancel
          </button>
        )}
        {status === 'Purchase' && (
          <button type="button" disabled={busy} className={btn(false)} onClick={() => void act('lock', 'Order locked')}>
            <Lock className="h-3.5 w-3.5" /> Lock
          </button>
        )}
        {status === 'Done' && (
          <button type="button" disabled={busy} className={btn(false)} onClick={() => void act('unlock', 'Order unlocked')}>
            <Unlock className="h-3.5 w-3.5" /> Unlock
          </button>
        )}
        {status === 'Cancelled' && (
          <button type="button" disabled={busy} className={btn(true)} onClick={() => void act('reset', 'Set back to RFQ')}>
            Set to RFQ
          </button>
        )}

        <ol className="ml-auto flex items-center" aria-label="Status">
          {steps.map((s, i) => {
            const active = s.key === currentStep;
            return (
              <li key={s.key} className="flex items-center">
                {i > 0 && <ChevronRight className="h-3.5 w-3.5 text-zinc-600" aria-hidden="true" />}
                <span
                  aria-current={active ? 'step' : undefined}
                  className={`px-2.5 py-1 text-[12px] ${
                    active ? (s.key === 'Cancelled' ? 'bg-rose-600 font-semibold text-white' : 'bg-blue-600 font-semibold text-white') : 'text-zinc-400'
                  }`}
                >
                  {s.label}
                </span>
              </li>
            );
          })}
        </ol>
      </div>

      <div className="flex min-h-0 flex-1">
        {/* Sheet */}
        <div className="min-w-0 flex-1 overflow-y-auto px-4 py-4">
          <div className="mx-auto max-w-[1200px] border border-zinc-700 bg-zinc-900 px-6 py-5 shadow-[0_1px_2px_rgba(15,35,64,0.06)]">
            <p className="text-[12px] font-semibold text-zinc-400">{docLabel}</p>
            <div className="mt-0.5 flex items-center gap-2">
              <button
                type="button"
                disabled={readOnly}
                onClick={() => setDraft((d) => ({ ...d, isPriority: !d.isPriority }))}
                aria-pressed={draft.isPriority}
                title={draft.isPriority ? 'Priority' : 'Mark as priority'}
                className="p-0.5"
              >
                <Star className={`h-6 w-6 ${draft.isPriority ? 'fill-amber-400 text-amber-500' : 'text-zinc-500'}`} />
              </button>
              <h1 className="text-[28px] font-bold leading-tight text-zinc-50">{title}</h1>
              {detail?.isLate && <span className="bg-rose-500/10 px-2 py-0.5 text-[11px] font-semibold uppercase text-rose-700">Late</span>}
            </div>

            <div className="mt-5 grid grid-cols-1 gap-x-12 gap-y-2 lg:grid-cols-2">
              <div className="space-y-2">
                <Field label="Vendor">
                  <select
                    value={draft.vendorId ?? ''}
                    disabled={readOnly || isConfirmed}
                    onChange={(e) => setDraft((d) => ({ ...d, vendorId: e.target.value ? Number(e.target.value) : null }))}
                    className={`${fieldCls} ${draft.vendorId ? 'font-semibold text-blue-600' : ''}`}
                  >
                    <option value="">Select a vendor…</option>
                    {vendorOptions.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                  {vendor && (vendor.email || vendor.contactNumber) && (
                    <p className="px-1 pt-0.5 text-[11px] text-zinc-500">{[vendor.contactPerson, vendor.email, vendor.contactNumber].filter(Boolean).join(' · ')}</p>
                  )}
                </Field>
                <Field label="Vendor Reference" hint="The vendor's own number for this order">
                  <input
                    value={draft.vendorReference}
                    disabled={readOnly}
                    onChange={(e) => setDraft((d) => ({ ...d, vendorReference: e.target.value }))}
                    className={fieldCls}
                  />
                </Field>
                <Field label="Currency">
                  <input
                    value={draft.currency}
                    disabled={readOnly}
                    maxLength={3}
                    onChange={(e) => setDraft((d) => ({ ...d, currency: e.target.value.toUpperCase() }))}
                    className={fieldCls}
                  />
                </Field>
                <Field label="Project">
                  <input
                    value={draft.projectName}
                    disabled={readOnly}
                    onChange={(e) => setDraft((d) => ({ ...d, projectName: e.target.value }))}
                    className={fieldCls}
                  />
                </Field>
              </div>

              <div className="space-y-2">
                {isRfq || isNew || !detail?.confirmedAt ? (
                  <Field label="Order Deadline" hint="The date the vendor should answer the RFQ by">
                    <input
                      type="date"
                      value={draft.orderDeadline}
                      disabled={readOnly}
                      onChange={(e) => setDraft((d) => ({ ...d, orderDeadline: e.target.value }))}
                      className={fieldCls}
                    />
                  </Field>
                ) : (
                  <Field label="Confirmation Date">
                    <p className="h-9 px-1 text-[13px] leading-9 text-zinc-300">{fmtDateTime(detail.confirmedAt)}</p>
                  </Field>
                )}
                <Field label="Expected Arrival">
                  <input
                    type="date"
                    value={draft.expectedArrivalDate}
                    disabled={readOnly}
                    onChange={(e) => setDraft((d) => ({ ...d, expectedArrivalDate: e.target.value }))}
                    className={fieldCls}
                  />
                </Field>
                <Field label="">
                  <label className="flex items-center gap-2 px-1 text-[13px] text-zinc-300">
                    <input
                      type="checkbox"
                      checked={draft.askConfirmation}
                      disabled={readOnly}
                      onChange={(e) => setDraft((d) => ({ ...d, askConfirmation: e.target.checked }))}
                      className="h-3.5 w-3.5 accent-orange-500"
                    />
                    Ask confirmation
                  </label>
                </Field>
                <Field label="Deliver To">
                  <textarea
                    value={draft.shippingAddress}
                    disabled={readOnly}
                    rows={2}
                    placeholder="Our company address"
                    onChange={(e) => setDraft((d) => ({ ...d, shippingAddress: e.target.value }))}
                    className="w-full border-b border-zinc-700 bg-transparent px-1 py-1 text-[13px] text-zinc-50 focus:border-blue-600 focus:outline-none disabled:text-zinc-300"
                  />
                </Field>
              </div>
            </div>

            {/* Tabs */}
            <div className="mt-6 flex border-b border-zinc-700" role="tablist">
              {(
                [
                  ['products', 'Products'],
                  ['other', 'Other Information']
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={tab === key}
                  onClick={() => setTab(key)}
                  className={`-mb-px border px-4 py-2 text-[13px] ${
                    tab === key ? 'border-zinc-700 border-b-zinc-900 bg-zinc-900 font-semibold text-zinc-50' : 'border-transparent text-zinc-400 hover:text-zinc-50'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {tab === 'products' ? (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[900px] text-[13px]">
                    <thead>
                      <tr className="border-b border-zinc-700 text-left text-[12px] font-semibold text-zinc-300">
                        <th className="w-6" />
                        <th className="px-1.5 py-2">Product</th>
                        <th className="w-20 px-1.5 py-2 text-right">Quantity</th>
                        {isConfirmed && <th className="w-20 px-1.5 py-2 text-right">Received</th>}
                        {isConfirmed && <th className="w-16 px-1.5 py-2 text-right">Billed</th>}
                        <th className="w-16 px-1.5 py-2">UoM</th>
                        <th className="w-28 px-1.5 py-2 text-right">Unit Price</th>
                        <th className="w-16 px-1.5 py-2 text-right">Taxes %</th>
                        <th className="w-24 px-1.5 py-2 text-right">Discount</th>
                        <th className="w-28 px-1.5 py-2 text-right">Amount</th>
                        <th className="w-8" />
                      </tr>
                    </thead>
                    <tbody>
                      {draft.lines.length === 0 && (
                        <tr>
                          <td colSpan={11} className="py-6 text-center text-[12px] italic text-zinc-500">
                            No lines yet — add a product below.
                          </td>
                        </tr>
                      )}
                      {draft.lines.map((l, i) => {
                        const floor = Math.max(l.quantityReceived, l.quantityBilled);
                        const locked = readOnly;
                        const arrows = !locked && (
                          <span className="flex flex-col leading-none">
                            <button type="button" aria-label="Move up" disabled={i === 0} onClick={() => moveLine(l.key, -1)} className="text-[9px] text-zinc-500 hover:text-zinc-50 disabled:opacity-30">
                              ▲
                            </button>
                            <button type="button" aria-label="Move down" disabled={i === draft.lines.length - 1} onClick={() => moveLine(l.key, 1)} className="text-[9px] text-zinc-500 hover:text-zinc-50 disabled:opacity-30">
                              ▼
                            </button>
                          </span>
                        );
                        const del = !locked && floor === 0 && (
                          <button type="button" aria-label="Remove line" onClick={() => removeLine(l.key)} className="p-1 text-zinc-500 hover:text-rose-600">
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        );
                        if (l.lineType !== 'product') {
                          return (
                            <tr key={l.key} className={`border-b border-zinc-800 ${l.lineType === 'section' ? 'bg-[#eef2f8]' : ''}`}>
                              <td className="px-1 align-middle">{arrows}</td>
                              <td colSpan={isConfirmed ? 8 : 6} className="py-1">
                                <input
                                  value={l.itemName}
                                  disabled={locked}
                                  autoFocus={!l.itemName && !l.id}
                                  placeholder={l.lineType === 'section' ? 'Section name' : 'Note'}
                                  onChange={(e) => setLine(l.key, { itemName: e.target.value })}
                                  className={`${textCls} ${l.lineType === 'section' ? 'font-bold' : 'italic text-zinc-300'}`}
                                />
                              </td>
                              <td />
                              <td className="text-center">{del}</td>
                            </tr>
                          );
                        }
                        return (
                          <tr key={l.key} className="border-b border-zinc-800 align-top">
                            <td className="px-1 pt-2">{arrows}</td>
                            <td className="py-1">
                              <ProductPicker
                                value={l.itemName}
                                disabled={locked || floor > 0}
                                autoFocus={!l.itemName && !l.id}
                                onTextChange={(text) => setLine(l.key, { itemName: text, productId: null, productStock: null })}
                                onPick={(p) => void pickProduct(l.key, p)}
                              />
                              <div className="flex items-center gap-2 px-1.5 text-[11px] text-zinc-500">
                                {l.productId ? <span>On hand {l.productStock ?? 0}</span> : l.itemName && <span>Not a catalog product</span>}
                                {l.priceSource && <span>· {l.priceSource}</span>}
                              </div>
                            </td>
                            <td className="py-1">
                              <input
                                type="number"
                                min={floor}
                                value={l.quantity}
                                disabled={locked}
                                onChange={(e) => setLine(l.key, { quantity: Math.max(0, Math.floor(Number(e.target.value) || 0)) })}
                                className={`${numberCls} ${l.quantity < floor ? 'text-rose-600' : ''}`}
                                title={floor > 0 ? `At least ${floor} (already received or billed)` : undefined}
                              />
                            </td>
                            {isConfirmed && (
                              <td className={`px-1.5 py-2.5 text-right tabular-nums ${l.quantityReceived >= l.quantity && l.quantity > 0 ? 'text-emerald-700' : 'text-zinc-400'}`}>
                                {l.quantityReceived}
                              </td>
                            )}
                            {isConfirmed && (
                              <td className={`px-1.5 py-2.5 text-right tabular-nums ${l.quantityBilled >= l.quantity && l.quantity > 0 ? 'text-emerald-700' : 'text-zinc-400'}`}>
                                {l.quantityBilled}
                              </td>
                            )}
                            <td className="py-1">
                              <input value={l.unit} disabled={locked} onChange={(e) => setLine(l.key, { unit: e.target.value })} className={textCls} />
                            </td>
                            <td className="py-1">
                              <input
                                type="number"
                                min={0}
                                step="0.01"
                                value={l.unitPrice}
                                disabled={locked}
                                onChange={(e) => setLine(l.key, { unitPrice: Math.max(0, Number(e.target.value) || 0), priceSource: undefined })}
                                className={numberCls}
                              />
                            </td>
                            <td className="py-1">
                              <input
                                type="number"
                                min={0}
                                max={100}
                                value={l.taxPercent}
                                disabled={locked}
                                onChange={(e) => setLine(l.key, { taxPercent: Math.min(100, Math.max(0, Number(e.target.value) || 0)) })}
                                className={numberCls}
                              />
                            </td>
                            <td className="py-1">
                              <input
                                type="number"
                                min={0}
                                step="0.01"
                                value={l.discountAmount}
                                disabled={locked}
                                onChange={(e) => setLine(l.key, { discountAmount: Math.max(0, Number(e.target.value) || 0) })}
                                className={numberCls}
                              />
                            </td>
                            <td className="px-1.5 py-2.5 text-right font-semibold tabular-nums text-zinc-100">{peso(lineSubtotal(l))}</td>
                            <td className="pt-1.5 text-center">{del}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {!readOnly && (
                  <div className="flex gap-4 border-b border-zinc-800 px-7 py-2 text-[13px]">
                    <button type="button" onClick={() => addLine('product')} className="text-blue-600 hover:underline">
                      Add a product
                    </button>
                    <button type="button" onClick={() => addLine('section')} className="text-blue-600 hover:underline">
                      Add a section
                    </button>
                    <button type="button" onClick={() => addLine('note')} className="text-blue-600 hover:underline">
                      Add a note
                    </button>
                  </div>
                )}

                <div className="mt-4 flex flex-col-reverse gap-6 lg:flex-row lg:items-start lg:justify-between">
                  <textarea
                    value={draft.notes}
                    disabled={readOnly}
                    rows={3}
                    placeholder="Define your terms and conditions…"
                    onChange={(e) => setDraft((d) => ({ ...d, notes: e.target.value }))}
                    className="w-full max-w-xl border border-transparent bg-transparent px-1.5 py-1 text-[13px] text-zinc-300 hover:border-zinc-700 focus:border-blue-600 focus:outline-none"
                  />
                  <dl className="ml-auto grid w-full max-w-xs grid-cols-[1fr_auto] gap-x-6 gap-y-1 text-[13px]">
                    <dt className="text-right text-zinc-400">Untaxed Amount:</dt>
                    <dd className="text-right tabular-nums text-zinc-100">{peso(totals.untaxed)}</dd>
                    <dt className="text-right text-zinc-400">Taxes:</dt>
                    <dd className="text-right tabular-nums text-zinc-100">{peso(totals.tax)}</dd>
                    <dt className="border-t border-zinc-700 pt-1 text-right font-semibold text-zinc-200">Total:</dt>
                    <dd className="border-t border-zinc-700 pt-1 text-right text-[17px] font-bold tabular-nums text-zinc-50">{peso(totals.total)}</dd>
                  </dl>
                </div>

                <div className="mt-6 space-y-4 border-t border-zinc-800 pt-5">
                  <SignatureBlock
                    label="Prepared by"
                    name={draft.preparedByName}
                    signature={draft.preparedBySignature}
                    disabled={readOnly}
                    onChange={(name, signature) => setDraft((d) => ({ ...d, preparedByName: name, preparedBySignature: signature }))}
                  />
                  <SignatureBlock
                    label="Noted by"
                    name={draft.notedByName}
                    signature={draft.notedBySignature}
                    disabled={readOnly}
                    onChange={(name, signature) => setDraft((d) => ({ ...d, notedByName: name, notedBySignature: signature }))}
                  />
                  <SignatureBlock
                    label="Approved by"
                    name={draft.approvedByName}
                    signature={draft.approvedBySignature}
                    disabled={readOnly}
                    onChange={(name, signature) => setDraft((d) => ({ ...d, approvedByName: name, approvedBySignature: signature }))}
                  />
                </div>
              </>
            ) : (
              <div className="grid grid-cols-1 gap-x-12 gap-y-2 pt-4 lg:grid-cols-2">
                <div className="space-y-2">
                  <Field label="Buyer">
                    <input
                      value={draft.buyer}
                      disabled={readOnly}
                      onChange={(e) => setDraft((d) => ({ ...d, buyer: e.target.value }))}
                      className={fieldCls}
                    />
                  </Field>
                  <Field label="Payment Terms" hint="e.g. 30 Days, Immediate Payment — sets the bill's due date">
                    <input
                      value={draft.paymentTerms}
                      disabled={readOnly}
                      list="payment-terms"
                      onChange={(e) => setDraft((d) => ({ ...d, paymentTerms: e.target.value }))}
                      className={fieldCls}
                    />
                    <datalist id="payment-terms">
                      <option value="Immediate Payment" />
                      <option value="15 Days" />
                      <option value="30 Days" />
                      <option value="45 Days" />
                      <option value="60 Days" />
                    </datalist>
                  </Field>
                </div>
                <div className="space-y-2 text-[13px]">
                  <Field label="Source Document">
                    {detail?.purchaseRequestId ? (
                      <button
                        type="button"
                        onClick={() => void go(`/purchasing/purchase-requests/${detail.purchaseRequestId}`)}
                        className="px-1 text-blue-600 hover:underline"
                      >
                        {detail.sourceDocument ?? 'Purchase request'}
                      </button>
                    ) : (
                      <p className="px-1 text-zinc-400">{detail?.sourceDocument ?? '—'}</p>
                    )}
                  </Field>
                  <Field label="Receipt Status">
                    <p className="px-1 text-zinc-300">{detail?.receiptStatus ? RECEIPT_LABEL[detail.receiptStatus] : '—'}</p>
                  </Field>
                  <Field label="Billing Status">
                    <p className="px-1 text-zinc-300">{detail ? BILLING_LABEL[detail.billingStatus] : '—'}</p>
                  </Field>
                  <Field label="Created">
                    <p className="px-1 text-zinc-400">{detail ? fmtDateTime(detail.createdAt) : '—'}</p>
                  </Field>
                  {detail?.sentAt && (
                    <Field label="Last Sent">
                      <p className="px-1 text-zinc-400">{fmtDateTime(detail.sentAt)}</p>
                    </Field>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Chatter */}
        {detail && (
          <aside className="hidden w-[380px] shrink-0 border-l border-zinc-700 bg-zinc-900 xl:block">
            <Chatter
              entityType="PurchaseOrder"
              entityId={detail.id}
              defaultEmail={detail.vendorEmail}
              refreshKey={chatterKey}
              onError={(text) => setToast({ kind: 'error', text })}
            />
          </aside>
        )}
      </div>

      {/* Dialogs */}
      {dialog === 'receive' && detail && (
        <ReceiveDialog poNumber={detail.poNumber} lines={detail.lines} busy={busy} onCancel={() => setDialog(null)} onValidate={(l, n) => void receive(l, n)} />
      )}
      {dialog === 'send' && (
        <SendOrderDialog
          isRfq={isRfq || isNew}
          poNumber={detail?.poNumber ?? 'New'}
          vendorName={vendor?.name ?? detail?.vendorName ?? null}
          vendorEmail={vendor?.email ?? detail?.vendorEmail ?? null}
          total={peso(totals.total)}
          expectedArrival={draft.expectedArrivalDate ? fmtDate(fromDateInput(draft.expectedArrivalDate)) : null}
          companyName={COMPANY_NAME}
          busy={busy}
          onPreview={() => setPreview(true)}
          onCancel={() => setDialog(null)}
          onSend={(emails, subject, message) => void send(emails, subject, message)}
        />
      )}
      {dialog === 'receipts' && detail && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-zinc-50/40 p-6" onClick={() => setDialog(null)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Receipts"
            className="flex max-h-[calc(100vh-3rem)] w-full max-w-xl flex-col border border-zinc-700 bg-zinc-900 shadow-[0_16px_48px_-12px_rgba(15,35,64,0.22)]"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.key === 'Escape' && setDialog(null)}
          >
            <div className="flex items-center justify-between border-b border-zinc-700 px-5 py-3">
              <h2 className="text-[15px] font-bold text-zinc-50">Receipts · {detail.poNumber}</h2>
              <button type="button" aria-label="Close" autoFocus onClick={() => setDialog(null)} className="p-1 text-zinc-400 hover:text-zinc-50">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-3">
              {detail.receipts.length === 0 ? (
                <p className="py-6 text-center text-[13px] italic text-zinc-500">Nothing received yet.</p>
              ) : (
                <ul className="space-y-3">
                  {detail.receipts.map((r) => (
                    <li key={r.id} className="border border-zinc-700 p-3">
                      <p className="text-[13px]">
                        <span className="font-semibold text-blue-600">{r.receiptNumber}</span>
                        <span className="ml-2 text-[12px] text-zinc-500">
                          {fmtDateTime(r.receivedAt)} · {r.receivedBy}
                        </span>
                        <span className="ml-2 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-emerald-700">Done</span>
                      </p>
                      <ul className="mt-1.5 text-[12px] text-zinc-300">
                        {r.lines.map((l) => (
                          <li key={l.purchaseOrderItemId} className="flex justify-between gap-3">
                            <span className="truncate">{l.itemName}</span>
                            <span className="shrink-0 tabular-nums">
                              {l.quantity} {l.unit}
                            </span>
                          </li>
                        ))}
                      </ul>
                      {r.notes && <p className="mt-1.5 whitespace-pre-line text-[11px] italic text-zinc-500">{r.notes}</p>}
                    </li>
                  ))}
                </ul>
              )}
              {detail.bills.length > 0 && (
                <div className="mt-4 border-t border-zinc-800 pt-3">
                  <p className="mb-1 text-[10px] font-bold uppercase tracking-[0.1em] text-zinc-500">Bills</p>
                  {detail.bills.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => void go(`/purchasing/bills/${b.id}`)}
                      className="flex w-full justify-between py-1 text-left text-[12px] hover:bg-zinc-800"
                    >
                      <span className="text-blue-600">{b.billNumber}</span>
                      <span className="text-zinc-400">
                        {BILL_STATUS_LABEL[b.status]} · {peso(b.total)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
      {(dialog === 'cancel' || dialog === 'delete') && detail && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-zinc-50/40 p-6" onClick={() => setDialog(null)}>
          <div
            role="alertdialog"
            aria-modal="true"
            className="w-full max-w-sm border border-zinc-700 bg-zinc-900 p-6 shadow-[0_16px_48px_-12px_rgba(15,35,64,0.22)]"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.key === 'Escape' && setDialog(null)}
          >
            <h2 className="text-[15px] font-bold text-zinc-50">
              {dialog === 'cancel' ? `Cancel ${detail.poNumber}?` : `Delete ${detail.poNumber}?`}
            </h2>
            <p className="mt-2 text-[13px] text-zinc-400">
              {dialog === 'cancel'
                ? 'The order stops counting as open. You can set it back to RFQ later.'
                : 'The RFQ and its lines are removed for good.'}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" autoFocus onClick={() => setDialog(null)} className={btn(false)}>
                Keep it
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  if (dialog === 'cancel') {
                    setDialog(null);
                    void act('cancel', 'Order cancelled');
                  } else void remove();
                }}
                className="inline-flex h-8 items-center px-3 text-[11px] font-bold uppercase tracking-[0.06em] border border-rose-600 bg-rose-600 text-white hover:bg-rose-700"
              >
                {dialog === 'cancel' ? 'Cancel order' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
      {preview && detail && (
        <PdfPreview
          src={`/api/purchase-orders/${detail.id}/pdf`}
          fileName={`${detail.poNumber}.pdf`}
          title={`${docLabel} ${detail.poNumber}`}
          subtitle={detail.vendorName ?? undefined}
          onClose={() => setPreview(false)}
          closeOnEscape
          actions={
            <span className="inline-flex items-center gap-1 text-[12px] text-zinc-400">
              <FileText className="h-3.5 w-3.5" /> {dirty ? 'Unsaved edits are not in this PDF' : ''}
            </span>
          }
        />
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
