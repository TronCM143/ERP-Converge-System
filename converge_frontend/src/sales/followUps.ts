import { apiFetch } from '../shared/api';

export interface FollowUp {
  id: number;
  clientId: number;
  clientName: string;
  title: string;
  notes?: string | null;
  /** Calendar date as UTC midnight (see FollowUpTask on the server). */
  dueAt: string;
  isDone: boolean;
  completedAt?: string | null;
  completedBy?: string | null;
  createdBy: string;
  createdAt: string;
}

/* Fired after any follow-up is added, completed or removed, so every view that
   shows them (the CRM rail, a client profile, the board's card chips) can
   refresh without being wired to each other. Same window-event channel the app
   already uses for "new purchase request". */
export const FOLLOW_UPS_CHANGED = 'converge:follow-ups-changed';

export const announceFollowUpsChanged = () => window.dispatchEvent(new Event(FOLLOW_UPS_CHANGED));

/* Due dates are calendar days, so they are compared as yyyy-MM-dd strings and
   never pushed through the local timezone — new Date('2026-10-12') is UTC
   midnight, which would read as the 11th west of Greenwich. */
export const dateKey = (iso: string) => iso.slice(0, 10);

export const todayKey = () => {
  const d = new Date();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
};

export type DueState = 'overdue' | 'today' | 'upcoming';

export function dueState(iso: string, today = todayKey()): DueState {
  const key = dateKey(iso);
  if (key < today) return 'overdue';
  if (key === today) return 'today';
  return 'upcoming';
}

const DAY_MS = 86_400_000;

/** Whole days between two yyyy-MM-dd keys (b - a). */
export const daysBetween = (a: string, b: string) =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);

/** "Overdue 3d", "Today", "Tomorrow", "Oct 18". */
export function dueLabel(iso: string, today = todayKey()): string {
  const key = dateKey(iso);
  const diff = daysBetween(today, key);
  if (diff < 0) return `Overdue ${-diff}d`;
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  return new Date(`${key}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export async function fetchFollowUps(params: { clientId?: number; status?: 'open' | 'done' | 'all' } = {}) {
  const q = new URLSearchParams({ status: params.status ?? 'open' });
  if (params.clientId) q.set('clientId', String(params.clientId));
  const res = await apiFetch(`/api/follow-ups?${q.toString()}`);
  if (!res.ok) throw new Error(`Follow-ups failed to load (${res.status})`);
  return (await res.json()) as FollowUp[];
}

export async function completeFollowUp(id: number) {
  const res = await apiFetch(`/api/follow-ups/${id}/complete`, { method: 'POST' });
  if (!res.ok) throw new Error('Could not complete that follow-up.');
  announceFollowUpsChanged();
  return (await res.json()) as FollowUp;
}
