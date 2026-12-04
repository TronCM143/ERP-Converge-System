import { AlertTriangle, Mail, MessageSquare } from 'lucide-react';

export interface Approver {
  id: number;
  username: string;
  role: string;
  email: string | null;
  phone: string | null;
}

/* The "who is told, and how" part of an approval request: SMS and email ticked
   separately per approver (not everyone has both, some only want one), plus
   the priority flag. Shared by the Endorse dialog and the board's move dialog,
   which own the state; this file is presentation. */
export default function ApprovalRequestFields({
  approvers,
  emailIds,
  smsIds,
  isPriority,
  onEmailIds,
  onSmsIds,
  onPriority
}: {
  approvers: Approver[];
  emailIds: number[];
  smsIds: number[];
  isPriority: boolean;
  onEmailIds: (ids: number[]) => void;
  onSmsIds: (ids: number[]) => void;
  onPriority: (value: boolean) => void;
}) {
  const toggle = (list: number[], set: (v: number[]) => void, id: number) =>
    set(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const nobodyNotified = emailIds.length === 0 && smsIds.length === 0;
  const maskPhone = (p: string) => (p.length > 4 ? `•••${p.slice(-4)}` : p);

  return (
    <>
      <div className="border border-zinc-700">
        <div className="grid grid-cols-[minmax(0,1fr)_64px_64px] items-center gap-2 bg-blue-600 px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-white">
          <span>Notify</span>
          <span className="text-center">SMS</span>
          <span className="text-center">Email</span>
        </div>
        {approvers.length === 0 ? (
          <p className="px-3 py-3 text-[12px] italic text-zinc-500">
            No approver has an email or phone on file — the request will still appear on the approval dashboard.
            Add contact details in Settings › Users.
          </p>
        ) : (
          approvers.map((a, i) => (
            <div
              key={a.id}
              className={`grid grid-cols-[minmax(0,1fr)_64px_64px] items-center gap-2 px-3 py-2 ${
                i % 2 === 1 ? 'bg-[#f2f6fb]' : ''
              }`}
            >
              <span className="min-w-0">
                <span className="block truncate text-[13px] font-medium text-zinc-100">
                  {a.username} <span className="text-[11px] font-normal text-zinc-500">({a.role})</span>
                </span>
                <span className="block truncate text-[11px] text-zinc-500">
                  {[a.phone ? maskPhone(a.phone) : null, a.email].filter(Boolean).join(' · ')}
                </span>
              </span>
              <label className="flex justify-center" title={a.phone ? `Text ${a.username}` : 'No phone number on file'}>
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-orange-500"
                  disabled={!a.phone}
                  checked={smsIds.includes(a.id)}
                  onChange={() => toggle(smsIds, onSmsIds, a.id)}
                  aria-label={`SMS ${a.username}`}
                />
              </label>
              <label className="flex justify-center" title={a.email ? `Email ${a.username}` : 'No email on file'}>
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-orange-500"
                  disabled={!a.email}
                  checked={emailIds.includes(a.id)}
                  onChange={() => toggle(emailIds, onEmailIds, a.id)}
                  aria-label={`Email ${a.username}`}
                />
              </label>
            </div>
          ))
        )}
      </div>
      <p className="-mt-2 flex items-center gap-3 text-[11px] text-zinc-500">
        <span className="inline-flex items-center gap-1"><MessageSquare className="h-3 w-3" /> SMS: short text with an approve link</span>
        <span className="inline-flex items-center gap-1"><Mail className="h-3 w-3" /> Email: full details</span>
      </p>

      <label className="flex cursor-pointer items-start gap-2.5">
        <input
          type="checkbox"
          className="mt-0.5 h-4 w-4 accent-rose-600"
          checked={isPriority}
          onChange={(e) => onPriority(e.target.checked)}
        />
        <span className="min-w-0">
          <span className="block text-[13px] font-semibold text-zinc-100">Mark as priority</span>
          <span className="block text-[12px] text-zinc-500">
            Shown first on the approval dashboard and flagged [PRIORITY] in the SMS and email.
          </span>
        </span>
      </label>

      {nobodyNotified && (
        <p className="flex items-start gap-1.5 text-[12px] text-orange-700">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Nobody will be texted or emailed — the request will only appear on the approval dashboard.
        </p>
      )}
    </>
  );
}
