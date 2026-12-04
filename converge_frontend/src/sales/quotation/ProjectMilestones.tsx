import { useEffect, useState } from 'react';
import { apiFetch } from '../../shared/api';

/* One project's (quotation's) pipeline milestones — shown in the client
   profile's expandable project rows and on the right side of the quotation
   generator. Milestones are per project, so each quotation has its own set.

   Editable for sales (any status — milestones track the work, not the offer);
   read-only otherwise. Each change saves straight away. */

export type ProjectMilestoneKey =
  | 'siteSurveyCompletedAt'
  | 'siteSurveyEndorsedAt'
  | 'engineeringDesignEndorsedAt'
  | 'engineeringDesignCompletedAt'
  | 'rfqBomEndorsedAt'
  | 'rfqBomCompletedAt'
  | 'quoteEndorsedAt'
  | 'quoteSubmittedAt'
  | 'negoReviewStartedAt'
  | 'negoReviewCompletedAt';

export type ProjectMilestoneValues = Partial<Record<ProjectMilestoneKey, string | null>>;

// Pipeline order, grouped the way the CRM board groups them.
export const MILESTONE_GROUPS: { title: string; steps: { key: ProjectMilestoneKey; label: string }[] }[] = [
  { title: 'Site survey', steps: [{ key: 'siteSurveyCompletedAt', label: 'Completed' }, { key: 'siteSurveyEndorsedAt', label: 'Endorsed' }] },
  { title: "Eng'g design", steps: [{ key: 'engineeringDesignEndorsedAt', label: 'Endorsed' }, { key: 'engineeringDesignCompletedAt', label: 'Completed' }] },
  { title: 'RFQ / BOM', steps: [{ key: 'rfqBomEndorsedAt', label: 'Endorsed' }, { key: 'rfqBomCompletedAt', label: 'Completed' }] },
  { title: 'Quote', steps: [{ key: 'quoteEndorsedAt', label: 'Endorsed' }, { key: 'quoteSubmittedAt', label: 'Submitted' }] },
  { title: 'Nego / Review', steps: [{ key: 'negoReviewStartedAt', label: 'Started' }, { key: 'negoReviewCompletedAt', label: 'Completed' }] }
];

const ALL_STEPS = MILESTONE_GROUPS.flatMap((g) => g.steps.map((s) => ({ ...s, group: g.title })));

const dateOnly = (v?: string | null) => (v ? v.slice(0, 10) : '');
const shortDate = (v: string) =>
  new Date(`${v.slice(0, 10)}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

/** "Quote · Submitted · Oct 20, 2026" — the furthest milestone reached, or null. */
export function projectProgress(values: ProjectMilestoneValues): { label: string; done: number; total: number } | null {
  const done = ALL_STEPS.filter((s) => values[s.key]).length;
  for (let i = ALL_STEPS.length - 1; i >= 0; i--) {
    const s = ALL_STEPS[i];
    const v = values[s.key];
    if (v) return { label: `${s.group} · ${s.label} · ${shortDate(v)}`, done, total: ALL_STEPS.length };
  }
  return null;
}

export function pickMilestones(source: object): ProjectMilestoneValues {
  const out: ProjectMilestoneValues = {};
  for (const s of ALL_STEPS) out[s.key] = ((source as Record<string, unknown>)[s.key] as string | null | undefined) ?? null;
  return out;
}

export default function ProjectMilestones({
  quotationId,
  initial,
  canEdit,
  layout = 'row',
  onSaved
}: {
  quotationId: number;
  initial: ProjectMilestoneValues;
  canEdit: boolean;
  /** 'grid' = groups in up to three columns (the ⋮ dialog); 'row' = five side
      by side (wide containers); 'column' = stacked (generator side panel). */
  layout?: 'grid' | 'row' | 'column';
  onSaved?: (values: ProjectMilestoneValues) => void;
}) {
  const [values, setValues] = useState<ProjectMilestoneValues>(initial);
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');

  // A different project (or fresh data for this one) resets the form.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setValues(initial), [quotationId, JSON.stringify(initial)]);

  const save = async (key: ProjectMilestoneKey, date: string) => {
    const next = { ...values, [key]: date ? new Date(date).toISOString() : null };
    setValues(next);
    setState('saving');
    try {
      const res = await apiFetch(`/api/quotations/${quotationId}/milestones`, { method: 'PUT', body: JSON.stringify(next) });
      if (!res.ok) throw new Error();
      const saved = pickMilestones(await res.json());
      setValues(saved);
      setState('saved');
      onSaved?.(saved);
    } catch {
      setState('error');
    }
  };

  const progress = projectProgress(values);

  return (
    <div className="text-[12px]">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <p className="min-w-0 truncate text-zinc-300">
          {progress ? (
            <>
              <span className="font-semibold text-zinc-50">{progress.label}</span>
              <span className="text-zinc-500"> · {progress.done}/{progress.total}</span>
            </>
          ) : (
            <span className="italic text-zinc-500">No milestones yet</span>
          )}
        </p>
        <span className="shrink-0 text-[11px] italic text-zinc-500">
          {state === 'saving' ? 'Saving…' : state === 'saved' ? 'Saved' : state === 'error' ? <span className="text-rose-600">Not saved</span> : ''}
        </span>
      </div>
      <div
        className={
          layout === 'grid'
            ? 'grid grid-cols-1 gap-x-8 gap-y-3 sm:grid-cols-2 md:grid-cols-3'
            : layout === 'row'
              ? 'grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-5'
              : 'space-y-2'
        }
      >
        {MILESTONE_GROUPS.map((g) => (
          <div key={g.title} className="min-w-0">
            <p className="mb-0.5 text-[10px] font-bold uppercase tracking-[0.08em] text-zinc-500">{g.title}</p>
            {g.steps.map((s) => (
              <label key={s.key} className="flex items-center justify-between gap-2 py-0.5">
                <span className={values[s.key] ? 'text-zinc-200' : 'text-zinc-500'}>{s.label}</span>
                {canEdit ? (
                  <input
                    type="date"
                    value={dateOnly(values[s.key])}
                    onChange={(e) => void save(s.key, e.target.value)}
                    onClick={(e) => e.stopPropagation()}
                    className="h-6 w-[118px] border border-zinc-700 bg-zinc-900 px-1 text-[11px] tabular-nums text-zinc-50 focus:border-blue-600 focus:outline-none"
                  />
                ) : (
                  <span className="tabular-nums text-zinc-200">{values[s.key] ? shortDate(values[s.key]!) : '—'}</span>
                )}
              </label>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
