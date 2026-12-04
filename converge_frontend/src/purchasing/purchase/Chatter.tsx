import { useEffect, useState } from 'react';
import { CalendarClock, Check, Mail, MessageSquare, StickyNote, X } from 'lucide-react';
import { apiFetch } from '../../shared/api';
import { useAuth } from '../../app/AuthContext';
import { errorText, fmtDateTime, relativeDue, toDateInput } from './purchaseTypes';

/* The chatter beside a purchase document, after Odoo's:
     Send message — emailed (to the vendor by default) and kept here;
     Log note     — internal, never sent;
     Activities   — a to-do / call / email / meeting due on a date, assigned
                    to someone; marking it done logs a note.
   Below that, the timeline: what people wrote and what the system did
   (status changes, receipts, bills — read from the audit log), newest first. */

interface Entry {
  id: string;
  kind: 'message' | 'note' | 'system';
  author: string;
  createdAt: string;
  body: string;
  action?: string | null;
  oldValue?: string | null;
  newValue?: string | null;
  emailedTo?: string | null;
}

interface Activity {
  id: number;
  activityType: string;
  summary: string;
  note: string | null;
  dueDate: string;
  assignedTo: string;
  createdBy: string;
  createdAt: string;
}

type Composer = null | 'message' | 'note' | 'activity';

const initial = (name: string) => (name || '?').charAt(0).toUpperCase();

export default function Chatter({
  entityType,
  entityId,
  defaultEmail,
  refreshKey = 0,
  onError
}: {
  entityType: 'PurchaseOrder' | 'VendorBill';
  entityId: string;
  /** Pre-filled recipient for Send message (the vendor's email). */
  defaultEmail?: string | null;
  /** Bump to reload after the page itself changed the document. */
  refreshKey?: number;
  onError?: (message: string) => void;
}) {
  const { username } = useAuth();
  const [entries, setEntries] = useState<Entry[]>([]);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [composer, setComposer] = useState<Composer>(null);
  const [body, setBody] = useState('');
  const [emails, setEmails] = useState('');
  const [busy, setBusy] = useState(false);
  const [options, setOptions] = useState<{ users: { username: string; role: string }[]; activityTypes: string[] } | null>(null);
  const [activity, setActivity] = useState({ activityType: 'To-Do', summary: '', note: '', dueDate: '', assignedTo: '' });

  const base = `/api/chatter/${entityType}/${encodeURIComponent(entityId)}`;

  const load = async () => {
    try {
      const res = await apiFetch(base);
      if (!res.ok) return;
      const data = await res.json();
      setEntries(data.entries ?? []);
      setActivities(data.activities ?? []);
    } catch {
      /* the document is still usable without its chatter */
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entityType, entityId, refreshKey]);

  const open = async (which: Composer) => {
    if (composer === which) {
      setComposer(null);
      return;
    }
    setComposer(which);
    setBody('');
    if (which === 'message') setEmails(defaultEmail ?? '');
    if (which === 'activity') {
      const week = new Date();
      week.setDate(week.getDate() + 3);
      setActivity({ activityType: 'To-Do', summary: '', note: '', dueDate: toDateInput(week.toISOString()), assignedTo: username ?? '' });
      if (!options) {
        try {
          const res = await apiFetch('/api/chatter/options');
          if (res.ok) setOptions(await res.json());
        } catch {
          /* falls back to assigning yourself */
        }
      }
    }
  };

  const submit = async () => {
    setBusy(true);
    try {
      let res: Response;
      if (composer === 'activity') {
        res = await apiFetch(`${base}/activities`, {
          method: 'POST',
          body: JSON.stringify({
            ...activity,
            dueDate: `${activity.dueDate}T00:00:00Z`,
            note: activity.note || null
          })
        });
      } else {
        res = await apiFetch(`${base}/messages`, {
          method: 'POST',
          body: JSON.stringify({
            kind: composer,
            body,
            emails: composer === 'message' ? emails.split(/[,;\s]+/).filter(Boolean) : undefined
          })
        });
      }
      if (!res.ok) throw new Error(await errorText(res, 'Could not save that.'));
      const data = await res.json();
      setEntries(data.entries ?? []);
      setActivities(data.activities ?? []);
      setComposer(null);
      setBody('');
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Could not save that.');
    } finally {
      setBusy(false);
    }
  };

  const markDone = async (a: Activity) => {
    const res = await apiFetch(`/api/chatter/activities/${a.id}/done`, { method: 'POST', body: JSON.stringify({}) });
    if (!res.ok) onError?.(await errorText(res, 'Could not mark it done.'));
    void load();
  };

  const cancelActivity = async (a: Activity) => {
    const res = await apiFetch(`/api/chatter/activities/${a.id}`, { method: 'DELETE' });
    if (!res.ok) onError?.(await errorText(res, 'Could not cancel the activity.'));
    void load();
  };

  const canSubmit =
    !busy &&
    (composer === 'activity'
      ? activity.summary.trim() !== '' && activity.dueDate !== '' && activity.assignedTo !== ''
      : body.trim() !== '' && (composer !== 'message' || emails.trim() !== ''));

  const tabCls = (which: Composer) =>
    `inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold transition-colors ${
      composer === which ? 'bg-zinc-100 text-zinc-950' : 'border border-zinc-700 bg-zinc-900 text-zinc-300 hover:bg-zinc-800'
    }`;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-1.5 border-b border-zinc-700 px-4 py-3">
        <button type="button" className={tabCls('message')} onClick={() => void open('message')}>
          <Mail className="h-3.5 w-3.5" /> Send message
        </button>
        <button type="button" className={tabCls('note')} onClick={() => void open('note')}>
          <StickyNote className="h-3.5 w-3.5" /> Log note
        </button>
        <button type="button" className={tabCls('activity')} onClick={() => void open('activity')}>
          <CalendarClock className="h-3.5 w-3.5" /> Activities
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {composer && (
          <div className="space-y-2 border-b border-zinc-700 bg-[#f7f9fc] px-4 py-3">
            {composer === 'activity' ? (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-[11px] text-zinc-500">
                    Type
                    <select
                      value={activity.activityType}
                      onChange={(e) => setActivity({ ...activity, activityType: e.target.value })}
                      className="mt-0.5 h-8 w-full border border-zinc-700 bg-zinc-900 px-2 text-[12px] text-zinc-50"
                    >
                      {(options?.activityTypes ?? ['To-Do', 'Email', 'Call', 'Meeting', 'Upload Document']).map((t) => (
                        <option key={t}>{t}</option>
                      ))}
                    </select>
                  </label>
                  <label className="text-[11px] text-zinc-500">
                    Due date
                    <input
                      type="date"
                      value={activity.dueDate}
                      onChange={(e) => setActivity({ ...activity, dueDate: e.target.value })}
                      className="mt-0.5 h-8 w-full border border-zinc-700 bg-zinc-900 px-2 text-[12px] text-zinc-50"
                    />
                  </label>
                </div>
                <label className="block text-[11px] text-zinc-500">
                  Summary
                  <input
                    value={activity.summary}
                    onChange={(e) => setActivity({ ...activity, summary: e.target.value })}
                    placeholder="e.g. Follow up on delivery"
                    className="mt-0.5 h-8 w-full border border-zinc-700 bg-zinc-900 px-2 text-[12px] text-zinc-50"
                  />
                </label>
                <label className="block text-[11px] text-zinc-500">
                  Assigned to
                  <select
                    value={activity.assignedTo}
                    onChange={(e) => setActivity({ ...activity, assignedTo: e.target.value })}
                    className="mt-0.5 h-8 w-full border border-zinc-700 bg-zinc-900 px-2 text-[12px] text-zinc-50"
                  >
                    {(options?.users ?? (username ? [{ username, role: '' }] : [])).map((u) => (
                      <option key={u.username} value={u.username}>
                        {u.username}
                        {u.role ? ` (${u.role})` : ''}
                      </option>
                    ))}
                  </select>
                </label>
                <textarea
                  value={activity.note}
                  onChange={(e) => setActivity({ ...activity, note: e.target.value })}
                  rows={2}
                  placeholder="Note (optional)"
                  className="w-full border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-[12px] text-zinc-50"
                />
              </>
            ) : (
              <>
                {composer === 'message' && (
                  <label className="block text-[11px] text-zinc-500">
                    To
                    <input
                      value={emails}
                      onChange={(e) => setEmails(e.target.value)}
                      placeholder="vendor@example.com"
                      className="mt-0.5 h-8 w-full border border-zinc-700 bg-zinc-900 px-2 text-[12px] text-zinc-50"
                    />
                  </label>
                )}
                <textarea
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  rows={3}
                  autoFocus
                  placeholder={composer === 'message' ? 'Write to the vendor…' : 'Log an internal note…'}
                  className="w-full border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-[13px] text-zinc-50"
                />
              </>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setComposer(null)}
                className="border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-[11px] font-bold uppercase tracking-wide text-zinc-300 hover:bg-zinc-800"
              >
                Discard
              </button>
              <button
                type="button"
                disabled={!canSubmit}
                onClick={() => void submit()}
                className="border border-orange-500 bg-orange-500 px-3 py-1.5 text-[11px] font-bold uppercase tracking-wide text-white hover:bg-orange-600 disabled:opacity-50"
              >
                {busy ? 'Saving…' : composer === 'message' ? 'Send' : composer === 'note' ? 'Log' : 'Schedule'}
              </button>
            </div>
          </div>
        )}

        {activities.length > 0 && (
          <div className="border-b border-zinc-700 px-4 py-3">
            <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.1em] text-zinc-500">Planned activities</p>
            <ul className="space-y-2">
              {activities.map((a) => {
                const due = relativeDue(a.dueDate);
                return (
                  <li key={a.id} className="flex items-start gap-2">
                    <span
                      className={`mt-0.5 shrink-0 px-1.5 py-0.5 text-[10px] font-bold ${
                        due.tone === 'overdue'
                          ? 'bg-rose-500/15 text-rose-700'
                          : due.tone === 'today'
                            ? 'bg-orange-500/15 text-orange-700'
                            : 'bg-emerald-500/15 text-emerald-700'
                      }`}
                    >
                      {due.label}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[12px] text-zinc-100">
                        <span className="font-semibold">{a.activityType}</span>: {a.summary}
                      </p>
                      <p className="text-[11px] text-zinc-500">for {a.assignedTo}</p>
                      {a.note && <p className="mt-0.5 whitespace-pre-line text-[11px] text-zinc-400">{a.note}</p>}
                    </div>
                    <button
                      type="button"
                      title="Mark done"
                      aria-label="Mark done"
                      onClick={() => void markDone(a)}
                      className="p-1 text-emerald-700 hover:bg-emerald-50"
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Cancel activity"
                      aria-label="Cancel activity"
                      onClick={() => void cancelActivity(a)}
                      className="p-1 text-zinc-500 hover:bg-zinc-800 hover:text-rose-600"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        <ul className="px-4 py-2">
          {entries.length === 0 && <li className="py-6 text-center text-[12px] italic text-zinc-500">No activity yet.</li>}
          {entries.map((e) => (
            <li key={e.id} className="flex gap-2.5 py-2.5">
              <span
                className={`grid h-7 w-7 shrink-0 place-items-center text-[12px] font-bold text-white ${
                  e.kind === 'system' ? 'bg-zinc-500' : e.kind === 'note' ? 'bg-amber-500' : 'bg-blue-600'
                }`}
                aria-hidden="true"
              >
                {initial(e.author)}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[12px]">
                  <span className="font-semibold text-zinc-100">{e.author}</span>
                  <span className="ml-1.5 text-[11px] text-zinc-500">{fmtDateTime(e.createdAt)}</span>
                  {e.kind === 'note' && <span className="ml-1.5 text-[10px] font-semibold uppercase text-amber-600">Note</span>}
                </p>
                {e.kind === 'system' && e.action === 'StatusChanged' && e.oldValue && e.newValue ? (
                  <p className="text-[12px] text-zinc-400">
                    {e.oldValue} <span className="text-zinc-500">→</span>{' '}
                    <span className="font-semibold text-blue-600">{e.newValue}</span>
                    <span className="ml-1 italic text-zinc-500">(Status)</span>
                  </p>
                ) : (
                  <div
                    className={`mt-0.5 whitespace-pre-line text-[12px] ${
                      e.kind === 'message' ? 'border border-blue-200 bg-blue-50 px-2.5 py-2 text-zinc-200' : 'text-zinc-300'
                    }`}
                  >
                    {e.emailedTo && (
                      <span className="mb-1 flex items-center gap-1 text-[11px] text-zinc-500">
                        <MessageSquare className="h-3 w-3" /> To {e.emailedTo}
                      </span>
                    )}
                    {e.body}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

