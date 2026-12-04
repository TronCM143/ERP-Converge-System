import React, { useCallback, useEffect, useState } from 'react';
import { Check, Plus, Trash2, X } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card';
import { apiFetch } from '../../shared/api';
import {
  announceFollowUpsChanged,
  completeFollowUp,
  dateKey,
  dueLabel,
  dueState,
  fetchFollowUps,
  FollowUp,
  FOLLOW_UPS_CHANGED,
  todayKey
} from '../followUps';

/* Follow-up tasks for one client, on the client's profile.

   Sized for the profile's narrow left column (~23%, 200px at the least):
   everything stacks vertically, the add form included, and every row truncates
   its title rather than letting it push the due label or the buttons out of the
   card. Completing a task stamps the client's "Follow-up 1st / Last" milestones
   server-side, so the parent re-reads the client afterwards (onChanged). */

const addDays = (key: string, days: number) => {
  const d = new Date(`${key}T00:00:00`);
  d.setDate(d.getDate() + days);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
};

const PRESETS: [string, number][] = [
  ['Today', 0],
  ['Tomorrow', 1],
  ['+3 days', 3],
  ['+1 week', 7]
];

export default function FollowUpsPanel({
  clientId,
  canManage,
  onChanged
}: {
  clientId: number;
  canManage: boolean;
  onChanged?: () => void;
}) {
  const [tasks, setTasks] = useState<FollowUp[]>([]);
  const [isAdding, setIsAdding] = useState(false);
  const [title, setTitle] = useState('');
  const [due, setDue] = useState(() => addDays(todayKey(), 1));
  const [isSaving, setIsSaving] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [showDone, setShowDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setTasks(await fetchFollowUps({ clientId, status: 'all' }));
    } catch (err) {
      console.error(err);
    }
  }, [clientId]);

  useEffect(() => {
    void load();
    const onChangedElsewhere = () => void load();
    window.addEventListener(FOLLOW_UPS_CHANGED, onChangedElsewhere);
    return () => window.removeEventListener(FOLLOW_UPS_CHANGED, onChangedElsewhere);
  }, [load]);

  const resetForm = () => {
    setTitle('');
    setDue(addDays(todayKey(), 1));
    setIsAdding(false);
    setError(null);
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !due) {
      setError('Add what to follow up on and when.');
      return;
    }
    setIsSaving(true);
    setError(null);
    try {
      const res = await apiFetch('/api/follow-ups', {
        method: 'POST',
        // Sent as an explicit UTC midnight: the server treats it as a calendar day.
        body: JSON.stringify({ clientId, title: title.trim(), dueAt: `${due}T00:00:00Z` })
      });
      if (!res.ok) throw new Error('Could not save that follow-up.');
      resetForm();
      announceFollowUpsChanged();
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save that follow-up.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleComplete = async (task: FollowUp) => {
    setBusyId(task.id);
    try {
      await completeFollowUp(task.id);
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not complete that follow-up.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (task: FollowUp) => {
    if (!window.confirm(`Remove the follow-up "${task.title}"?`)) return;
    setBusyId(task.id);
    try {
      const res = await apiFetch(`/api/follow-ups/${task.id}`, { method: 'DELETE' });
      if (!res.ok && res.status !== 404) throw new Error('Could not remove that follow-up.');
      announceFollowUpsChanged();
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove that follow-up.');
    } finally {
      setBusyId(null);
    }
  };

  const today = todayKey();
  const open = tasks.filter((t) => !t.isDone);
  const done = tasks.filter((t) => t.isDone);

  return (
    <Card className="border-0">
      <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
        <CardTitle className="flex items-center gap-2 text-lg font-semibold text-zinc-100">
          Follow-ups
          {open.length > 0 && (
            <span className="bg-zinc-800 px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-zinc-400">
              {open.length}
            </span>
          )}
        </CardTitle>
        {canManage && !isAdding && (
          <button
            type="button"
            onClick={() => setIsAdding(true)}
            className="inline-flex shrink-0 items-center gap-1 border border-orange-500 px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-orange-600 transition-colors hover:bg-orange-50"
          >
            <Plus className="h-3 w-3" /> Add
          </button>
        )}
      </CardHeader>

      <CardContent className="space-y-3">
        {isAdding && (
          <form onSubmit={handleAdd} className="space-y-2 border border-zinc-700 bg-zinc-950/60 p-2.5">
            <input
              type="text"
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Call about the revised quote"
              maxLength={200}
              className="w-full border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-[13px] text-zinc-50 placeholder:text-zinc-500 focus:border-blue-600 focus:outline-none"
            />
            <input
              type="date"
              value={due}
              min={today}
              onChange={(e) => setDue(e.target.value)}
              className="w-full border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-[13px] text-zinc-50 focus:border-blue-600 focus:outline-none"
            />
            {/* Presets wrap onto as many lines as the column needs. */}
            <div className="flex flex-wrap gap-1">
              {PRESETS.map(([label, days]) => {
                const value = addDays(today, days);
                return (
                  <button
                    key={label}
                    type="button"
                    onClick={() => setDue(value)}
                    className={`border px-1.5 py-0.5 text-[10px] font-semibold transition-colors ${
                      due === value
                        ? 'border-blue-600 bg-blue-50 text-blue-700'
                        : 'border-zinc-700 text-zinc-400 hover:text-zinc-100'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
            {error && <p className="text-[11px] text-rose-600">{error}</p>}
            <div className="flex gap-2 pt-0.5">
              <button
                type="button"
                onClick={resetForm}
                className="flex-1 border border-zinc-700 py-1.5 text-[11px] font-bold uppercase tracking-wide text-zinc-300 transition-colors hover:bg-zinc-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="flex-1 bg-zinc-100 py-1.5 text-[11px] font-bold uppercase tracking-wide text-zinc-950 transition-colors hover:bg-zinc-200 disabled:opacity-50"
              >
                {isSaving ? 'Saving…' : 'Save'}
              </button>
            </div>
          </form>
        )}

        {open.length === 0 && !isAdding ? (
          <p className="text-[12px] italic text-zinc-500">No follow-ups scheduled.</p>
        ) : (
          <ul className="space-y-1.5">
            {open.map((task) => {
              const state = dueState(task.dueAt, today);
              return (
                <li key={task.id} className="group flex items-start gap-2">
                  {canManage ? (
                    <button
                      type="button"
                      onClick={() => void handleComplete(task)}
                      disabled={busyId === task.id}
                      title="Mark done"
                      aria-label={`Mark "${task.title}" done`}
                      className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center border border-zinc-600 bg-zinc-900 text-transparent transition-colors hover:border-orange-500 hover:bg-orange-500 hover:text-white disabled:opacity-50"
                    >
                      <Check className="h-3 w-3" />
                    </button>
                  ) : (
                    <span className="mt-0.5 h-4 w-4 shrink-0 border border-zinc-700" aria-hidden="true" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium leading-tight text-zinc-100" title={task.title}>
                      {task.title}
                    </p>
                    <p
                      className={`mt-0.5 text-[10px] font-bold uppercase tracking-wide ${
                        state === 'overdue'
                          ? 'text-rose-600'
                          : state === 'today'
                            ? 'text-orange-700'
                            : 'text-zinc-500'
                      }`}
                    >
                      {dueLabel(task.dueAt, today)}
                    </p>
                  </div>
                  {canManage && (
                    <button
                      type="button"
                      onClick={() => void handleDelete(task)}
                      disabled={busyId === task.id}
                      title="Remove follow-up"
                      aria-label={`Remove "${task.title}"`}
                      className="shrink-0 p-0.5 text-zinc-600 opacity-0 transition-opacity hover:text-red-600 focus:opacity-100 group-hover:opacity-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {!isAdding && error && <p className="text-[11px] text-rose-600">{error}</p>}

        {done.length > 0 && (
          <div className="border-t border-zinc-800 pt-2">
            <button
              type="button"
              onClick={() => setShowDone((v) => !v)}
              className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-zinc-500 transition-colors hover:text-zinc-100"
            >
              {showDone ? <X className="h-3 w-3" /> : <Check className="h-3 w-3" />}
              {showDone ? 'Hide done' : `Done (${done.length})`}
            </button>
            {showDone && (
              <ul className="mt-1.5 space-y-1">
                {done.map((task) => (
                  <li key={task.id} className="min-w-0">
                    <p className="truncate text-[12px] text-zinc-500 line-through" title={task.title}>
                      {task.title}
                    </p>
                    <p className="text-[10px] text-zinc-600">
                      {task.completedAt
                        ? new Date(task.completedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
                        : dateKey(task.dueAt)}
                      {task.completedBy ? ` · ${task.completedBy}` : ''}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
