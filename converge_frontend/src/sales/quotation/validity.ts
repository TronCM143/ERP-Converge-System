import { daysBetween, dateKey, todayKey } from '../followUps';

/* Where a quotation's offer stands against its ValidUntil date.

   Only an offer still on the table can expire: Draft or Sent, not yet an order.
   Approved / Rejected quotations, ones raised before validity existed (no
   date), and ones already converted return 'none' — they have nothing to warn
   about. Expiry is derived here, never stored, matching the server. */
export type ValidityState = 'none' | 'valid' | 'expiring' | 'expired';

// Same window the server's reminder worker uses for "expires in N days".
export const EXPIRY_WARNING_DAYS = 3;

export interface ValidityInfo {
  state: ValidityState;
  /** Short label for a table cell: "Expired 2d ago", "Expires today", "Valid to Oct 30". */
  label: string;
}

export function quotationValidity(q: {
  status: string;
  validUntil?: string | null;
  salesOrderId?: number | null;
}): ValidityInfo {
  if (!q.validUntil || q.salesOrderId || (q.status !== 'Draft' && q.status !== 'Sent')) {
    return { state: 'none', label: '' };
  }

  const diff = daysBetween(todayKey(), dateKey(q.validUntil));
  if (diff < 0) {
    return { state: 'expired', label: diff === -1 ? 'Expired yesterday' : `Expired ${-diff}d ago` };
  }
  if (diff <= EXPIRY_WARNING_DAYS) {
    return {
      state: 'expiring',
      label: diff === 0 ? 'Expires today' : diff === 1 ? 'Expires tomorrow' : `Expires in ${diff}d`
    };
  }
  const date = new Date(`${dateKey(q.validUntil)}T00:00:00`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric'
  });
  return { state: 'valid', label: `Valid to ${date}` };
}

export const validityClass = (state: ValidityState) =>
  state === 'expired' ? 'text-rose-600' : state === 'expiring' ? 'text-orange-700' : 'text-zinc-500';
