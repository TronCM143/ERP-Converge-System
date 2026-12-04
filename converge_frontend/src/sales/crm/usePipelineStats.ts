import { useMemo } from 'react';
import { ClientSummary } from './ClientFormModal';
import { opportunityValue } from './crmFormat';
import { dateKey, daysBetween, todayKey } from '../followUps';

/* Pipeline figures for the CRM board's action strip and column headers, kept
   out of the page so the Sales report can compute the same numbers from the
   same rules. Everything is derived from the lists passed in — pass the
   search/filter-narrowed client list and the figures follow the board. */

// Legacy-stage mapping lives with the pipeline definition.
import { boardStage } from './pipeline';
export { boardStage };

export const isClosedStage = (stage: string) => {
  const s = boardStage(stage);
  return s === 'Won' || s === 'Lost';
};

// "Expiring quotes" looks this far ahead (the spec's window, not the 3-day
// reminder window in validity.ts).
export const EXPIRING_WINDOW_DAYS = 7;
// "Stale deals" = no activity for this many days.
export const STALE_AFTER_DAYS = 14;

/** The slice of a /api/quotations row the stats need. */
export interface PipelineQuote {
  id: number;
  clientId: number;
  status: string;
  validUntil?: string | null;
  salesOrderId?: number | null;
  createdAt: string;
}

export type PipelineFocus = 'approval' | 'expiring' | 'stale' | 'open';

/* The three conditions a deal card flags on its own (a small dot at its top
   right), coloured the same as the dot on the matching strip button. */
export type DealAlert = 'approval' | 'expiring' | 'stale';
export const ALERT_COLORS: Record<DealAlert, string> = {
  approval: '#d97706',
  expiring: '#e11d48',
  stale: '#64748b'
};
export const ALERT_LABELS: Record<DealAlert, string> = {
  approval: 'Awaiting approval',
  expiring: `Quote expires within ${EXPIRING_WINDOW_DAYS} days or has expired`,
  stale: `No activity in ${STALE_AFTER_DAYS}+ days`
};

export function alertsFor(clientId: number, stats: PipelineStats): DealAlert[] {
  const out: DealAlert[] = [];
  if (stats.approval.clientIds.has(clientId)) out.push('approval');
  if (stats.expiring.clientIds.has(clientId)) out.push('expiring');
  if (stats.stale.clientIds.has(clientId)) out.push('stale');
  return out;
}

export interface StageTotal {
  count: number;
  value: number;
}

export interface PipelineStats {
  /** Per board stage (after boardStage mapping): deal count and summed value. */
  stages: Record<string, StageTotal>;
  /** Newest quotation awaiting sign-off, on an open deal. */
  approval: { count: number; value: number; clientIds: Set<number> };
  /** Open deal whose newest quote is still on the table and expires within the
      window (soon) or already has (expired). A renewal is a newer quotation, so
      a renewed quote drops out on its own. */
  expiring: { count: number; soon: number; expired: number; clientIds: Set<number> };
  /** Open deal with no audit activity in STALE_AFTER_DAYS. */
  stale: { count: number; clientIds: Set<number> };
  /** Open deals with a quote attached, and their total value. */
  open: { count: number; value: number; clientIds: Set<number> };
}

// Server-computed LastActivityAt; lastUpdated only if an old cached payload
// predates that field.
export const lastActivity = (c: ClientSummary) => c.lastActivityAt ?? c.lastUpdated;

export function computePipelineStats(
  clients: ClientSummary[],
  quotations: PipelineQuote[],
  now: Date = new Date()
): PipelineStats {
  const stages: Record<string, StageTotal> = {};
  const approval = { count: 0, value: 0, clientIds: new Set<number>() };
  const expiring = { count: 0, soon: 0, expired: 0, clientIds: new Set<number>() };
  const stale = { count: 0, clientIds: new Set<number>() };
  const open = { count: 0, value: 0, clientIds: new Set<number>() };

  // Newest quotation per client — the same "newest" the server uses for
  // currentOpportunity and approvalState.
  const newestQuote = new Map<number, PipelineQuote>();
  for (const q of quotations) {
    const prev = newestQuote.get(q.clientId);
    if (
      !prev ||
      Date.parse(q.createdAt) > Date.parse(prev.createdAt) ||
      (q.createdAt === prev.createdAt && q.id > prev.id)
    ) {
      newestQuote.set(q.clientId, q);
    }
  }

  const today = todayKey();
  const staleCutoff = now.getTime() - STALE_AFTER_DAYS * 86_400_000;

  for (const c of clients) {
    const stage = boardStage(c.stage);
    const value = opportunityValue(c);
    const total = (stages[stage] ??= { count: 0, value: 0 });
    total.count += 1;
    total.value += value;

    if (isClosedStage(c.stage)) continue;

    if (value > 0) {
      open.count += 1;
      open.value += value;
      open.clientIds.add(c.id);
    }

    if (c.approvalState === 'Pending') {
      approval.count += 1;
      approval.value += value;
      approval.clientIds.add(c.id);
    }

    const q = newestQuote.get(c.id);
    if (q?.validUntil && !q.salesOrderId && (q.status === 'Draft' || q.status === 'Sent')) {
      const diff = daysBetween(today, dateKey(q.validUntil));
      if (diff < 0) expiring.expired += 1;
      else if (diff <= EXPIRING_WINDOW_DAYS) expiring.soon += 1;
      if (diff <= EXPIRING_WINDOW_DAYS) {
        expiring.count += 1;
        expiring.clientIds.add(c.id);
      }
    }

    if (Date.parse(lastActivity(c)) <= staleCutoff) {
      stale.count += 1;
      stale.clientIds.add(c.id);
    }
  }

  return { stages, approval, expiring, stale, open };
}

export function usePipelineStats(clients: ClientSummary[], quotations: PipelineQuote[]): PipelineStats {
  return useMemo(() => computePipelineStats(clients, quotations), [clients, quotations]);
}

/* ₱950, ₱16K, ₱2.18M, ₱28.4M — three significant figures, trailing zeros
   dropped. Shared by the deal cards, column headers and the action strip so the
   same deal never reads as two different numbers. */
export function compactPeso(n: number): string {
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  const fmt = (v: number) => String(Number(v.toPrecision(3)));
  if (abs < 1_000) return `${sign}₱${Math.round(abs)}`;
  // Rounding can carry into the next unit (999,950 → "1000K"), so decide the
  // unit after rounding.
  const k = Number((abs / 1_000).toPrecision(3));
  if (k < 1_000) return `${sign}₱${fmt(k)}K`;
  const m = Number((abs / 1_000_000).toPrecision(3));
  if (m < 1_000) return `${sign}₱${fmt(m)}M`;
  return `${sign}₱${fmt(abs / 1_000_000_000)}B`;
}
