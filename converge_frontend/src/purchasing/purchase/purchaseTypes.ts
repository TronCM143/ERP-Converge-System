/* Types and helpers shared by the Purchase pages (RFQs / purchase orders,
   vendor bills, reporting). Shapes mirror converge_server's PurchaseDtos.cs. */

export type PoStatus = 'RFQ' | 'RFQSent' | 'Purchase' | 'Done' | 'Cancelled';
export type BillStatusValue = 'Draft' | 'Posted' | 'Paid' | 'Cancelled';

export interface PurchaseOrderRow {
  id: string;
  poNumber: string;
  status: PoStatus;
  vendorId: number | null;
  vendorName: string | null;
  vendorReference: string | null;
  buyer: string | null;
  createdAt: string;
  orderDeadline: string | null;
  confirmedAt: string | null;
  expectedArrivalDate: string | null;
  sourceDocument: string | null;
  projectName: string | null;
  untaxedAmount: number;
  total: number;
  currency: string;
  isPriority: boolean;
  receiptStatus: 'none' | 'partial' | 'full' | null;
  billingStatus: 'no' | 'to bill' | 'billed';
  isLate: boolean;
  nextActivityDue: string | null;
  nextActivitySummary: string | null;
}

export interface PurchaseOrderLine {
  id: string;
  lineType: 'product' | 'section' | 'note';
  sequence: number;
  productId: number | null;
  productSku: string | null;
  productStock: number | null;
  billOfMaterialItemId: string | null;
  itemName: string;
  description: string | null;
  quantity: number;
  unit: string;
  unitPrice: number;
  taxPercent: number;
  discountAmount: number;
  subtotal: number;
  taxAmount: number;
  quantityReceived: number;
  quantityBilled: number;
}

export interface PurchaseReceipt {
  id: number;
  receiptNumber: string;
  receivedAt: string;
  receivedBy: string;
  notes: string | null;
  lines: { purchaseOrderItemId: string; itemName: string; quantity: number; unit: string }[];
}

export interface PurchaseOrderDetail {
  id: string;
  poNumber: string;
  status: PoStatus;
  vendorId: number | null;
  vendorName: string | null;
  vendorEmail: string | null;
  vendorAddress: string | null;
  vendorReference: string | null;
  currency: string;
  createdAt: string;
  orderDeadline: string | null;
  confirmedAt: string | null;
  sentAt: string | null;
  expectedArrivalDate: string | null;
  askConfirmation: boolean;
  isPriority: boolean;
  shippingAddress: string;
  projectName: string | null;
  sourceDocument: string | null;
  purchaseRequestId: string | null;
  buyer: string | null;
  paymentTerms: string | null;
  notes: string | null;
  preparedByName: string | null;
  preparedBySignature: string | null;
  notedByName: string | null;
  notedBySignature: string | null;
  approvedByName: string | null;
  approvedBySignature: string | null;
  untaxedAmount: number;
  discountAmount: number;
  taxAmount: number;
  total: number;
  receiptStatus: 'none' | 'partial' | 'full' | null;
  billingStatus: 'no' | 'to bill' | 'billed';
  isLate: boolean;
  lines: PurchaseOrderLine[];
  receipts: PurchaseReceipt[];
  bills: { id: number; billNumber: string; status: BillStatusValue; billDate: string; total: number }[];
  pager: { index: number; count: number; prevId: string | null; nextId: string | null };
}

export interface PurchaseDashboard {
  toSend: number;
  waiting: number;
  late: number;
  toReceive: number;
  lateReceipts: number;
  toBill: number;
  avgOrderValue: number;
  purchasedLast7Days: number;
  leadTimeDays: number;
  rfqsSentLast7Days: number;
}

export interface VendorBillRow {
  id: number;
  billNumber: string;
  status: BillStatusValue;
  vendorId: number | null;
  vendorName: string | null;
  vendorReference: string | null;
  billDate: string;
  dueDate: string | null;
  total: number;
  purchaseOrderId: string | null;
  poNumber: string | null;
  isOverdue: boolean;
}

export interface VendorBillLine {
  id: number;
  purchaseOrderItemId: string | null;
  description: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  taxPercent: number;
  discountAmount: number;
  amount: number;
  taxAmount: number;
  ordered: number | null;
  received: number | null;
  billedElsewhere: number | null;
}

export interface VendorBillDetail {
  id: number;
  billNumber: string;
  status: BillStatusValue;
  vendorId: number | null;
  vendorName: string | null;
  vendorReference: string | null;
  billDate: string;
  dueDate: string | null;
  postedAt: string | null;
  paidAt: string | null;
  paymentReference: string | null;
  notes: string | null;
  purchaseOrderId: string | null;
  poNumber: string | null;
  createdBy: string;
  createdAt: string;
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  total: number;
  isOverdue: boolean;
  lines: VendorBillLine[];
}

export interface Vendor {
  id: number;
  name: string;
  address: string | null;
  contactPerson: string | null;
  contactNumber: string | null;
  email: string | null;
  isActive: boolean;
}

export const PO_STATUS_LABEL: Record<PoStatus, string> = {
  RFQ: 'RFQ',
  RFQSent: 'RFQ Sent',
  Purchase: 'Purchase Order',
  Done: 'Locked',
  Cancelled: 'Cancelled'
};

export const poStatusClass = (s: PoStatus) => {
  switch (s) {
    case 'RFQ':
      return 'bg-zinc-800 text-zinc-300';
    case 'RFQSent':
      return 'bg-blue-500/10 text-blue-700';
    case 'Purchase':
      return 'bg-emerald-500/10 text-emerald-700';
    case 'Done':
      return 'bg-zinc-700 text-zinc-200';
    default:
      return 'bg-rose-500/10 text-rose-700';
  }
};

export const BILL_STATUS_LABEL: Record<BillStatusValue, string> = {
  Draft: 'Draft',
  Posted: 'Posted',
  Paid: 'Paid',
  Cancelled: 'Cancelled'
};

export const billStatusClass = (s: BillStatusValue) => {
  switch (s) {
    case 'Draft':
      return 'bg-zinc-800 text-zinc-300';
    case 'Posted':
      return 'bg-orange-500/10 text-orange-700';
    case 'Paid':
      return 'bg-emerald-500/10 text-emerald-700';
    default:
      return 'bg-rose-500/10 text-rose-700';
  }
};

export const RECEIPT_LABEL: Record<string, string> = {
  none: 'Not received',
  partial: 'Partially received',
  full: 'Fully received'
};

export const BILLING_LABEL: Record<string, string> = {
  no: 'Nothing to bill',
  'to bill': 'Waiting bills',
  billed: 'Fully billed'
};

export const peso = (n: number) =>
  `₱${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/* Dates: the API sends UTC instants; the pages show them in the user's local
   time. A date-only field round-trips through <input type="date"> as the
   local calendar day. */
export const fmtDate = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '';

export const fmtDateTime = (iso?: string | null) =>
  iso
    ? new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
    : '';

export const toDateInput = (iso?: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// Local midnight of the picked day, as an ISO instant.
export const fromDateInput = (value: string) => (value ? new Date(`${value}T00:00:00`).toISOString() : null);

export const relativeDue = (iso: string) => {
  const due = new Date(toDateInput(iso) + 'T00:00:00').getTime();
  const today = new Date(toDateInput(new Date().toISOString()) + 'T00:00:00').getTime();
  const days = Math.round((due - today) / 86_400_000);
  if (days === 0) return { label: 'Today', tone: 'today' as const };
  if (days < 0) return { label: `${-days}d overdue`, tone: 'overdue' as const };
  return { label: days === 1 ? 'Tomorrow' : `In ${days} days`, tone: 'future' as const };
};

export async function errorText(res: Response, fallback: string) {
  const body = await res.json().catch(() => ({}));
  return (body && (body.error || body.title)) || fallback;
}
