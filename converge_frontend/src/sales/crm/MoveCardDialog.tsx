import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { AlertTriangle, ArrowRightLeft } from 'lucide-react';
import ApprovalRequestFields, { Approver } from './ApprovalRequestFields';
import { EndorseChoice, EndorseQuotation } from './EndorseDialog';
import { peso } from './crmFormat';

export type MoveChoice = EndorseChoice;

/* Shown for every card move on the board (a new column, or another sub-column
   of an expanded group) except into Won, Lost and Endorsed, which have their
   own dialogs. A move is never made by an accidental drag: it waits here.

   "Needs admin approval" is optional. Ticked, the card does NOT move now — the
   move goes to the approval dashboard, and is made when an approver approves
   it. Cancel puts the card back; nothing has been saved at that point. */
export default function MoveCardDialog({
  clientName,
  fromLabel,
  toLabel,
  clears,
  quotation,
  approvers,
  allowApproval,
  approvalSuggested = false,
  onConfirm,
  onCancel
}: {
  clientName: string;
  fromLabel: string;
  toLabel: string;
  /** Milestone dates a backward move clears, by sub-column label. */
  clears: string[];
  /** The client's newest quotation — what an approval is filed against.
      undefined while loading, null when there is none. */
  quotation: EndorseQuotation | null | undefined;
  approvers: Approver[];
  /** Only sales can file approval requests (admin is an approver). */
  allowApproval: boolean;
  /** The server's Nego / Review gate already says this move needs sign-off. */
  approvalSuggested?: boolean;
  onConfirm: (choice: MoveChoice) => void;
  onCancel: () => void;
}) {
  const loading = quotation === undefined;
  const alreadyPending = quotation?.approvalState === 'Pending';
  const canRequest = allowApproval && !!quotation && !alreadyPending;

  const [needsApproval, setNeedsApproval] = useState(false);
  const [isPriority, setIsPriority] = useState(false);
  const [emailIds, setEmailIds] = useState<number[]>([]);
  const [smsIds, setSmsIds] = useState<number[]>([]);

  // Approvers arrive after the dialog opens; every reachable channel starts
  // ticked, as in the Endorse dialog — the common case is "tell them".
  useEffect(() => {
    setEmailIds(approvers.filter((a) => a.email).map((a) => a.id));
    setSmsIds(approvers.filter((a) => a.phone).map((a) => a.id));
  }, [approvers]);

  useEffect(() => {
    if (approvalSuggested && canRequest) setNeedsApproval(true);
  }, [approvalSuggested, canRequest]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  const approving = needsApproval && canRequest;
  const approvalNote = loading
    ? 'Checking the quotation…'
    : !quotation
      ? 'Create a quotation first — there is nothing to approve yet.'
      : alreadyPending
        ? 'This quotation is already awaiting approval.'
        : approvalSuggested
          ? 'Above the approval threshold. The card moves once an approver approves it.'
          : 'The card moves once an approver approves it.';

  return (
    <motion.div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-zinc-50/40 p-6"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onCancel}
    >
      <motion.div
        className="max-h-[calc(100vh-3rem)] w-full max-w-lg overflow-y-auto border border-zinc-700 bg-zinc-900 shadow-[0_16px_48px_-12px_rgba(15,35,64,0.22)]"
        initial={{ opacity: 0, y: 12, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 8, scale: 0.98 }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="move-card-title"
      >
        <div className="flex items-start gap-3 border-b border-zinc-700 px-6 py-4">
          <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center bg-blue-50 text-blue-700">
            <ArrowRightLeft className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h2 id="move-card-title" className="truncate text-[15px] font-bold text-zinc-50">
              Move {clientName}?
            </h2>
            {quotation && (
              <p className="mt-0.5 text-[12px] text-zinc-400">
                <span className="font-semibold text-zinc-200">{quotation.number}</span> · {peso(quotation.amount)}
              </p>
            )}
          </div>
        </div>

        <div className="space-y-4 px-6 py-4">
          <dl className="grid grid-cols-[40px_minmax(0,1fr)] gap-x-3 gap-y-1 text-[13px]">
            <dt className="text-[11px] font-bold uppercase tracking-wide text-zinc-500">From</dt>
            <dd className="truncate text-zinc-300">{fromLabel}</dd>
            <dt className="text-[11px] font-bold uppercase tracking-wide text-zinc-500">To</dt>
            <dd className="truncate font-semibold text-zinc-50">{toLabel}</dd>
          </dl>

          {clears.length > 0 && (
            <p className="flex items-start gap-1.5 text-[12px] text-orange-700">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              Clears the {clears.join(', ')} {clears.length === 1 ? 'date' : 'dates'}.
            </p>
          )}

          {allowApproval && (
            <label className={`flex items-start gap-2.5 ${canRequest ? 'cursor-pointer' : 'cursor-not-allowed opacity-60'}`}>
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 accent-orange-500"
                checked={approving}
                disabled={!canRequest}
                onChange={(e) => setNeedsApproval(e.target.checked)}
              />
              <span className="min-w-0">
                <span className="block text-[13px] font-semibold text-zinc-100">Needs admin approval</span>
                <span className="block text-[12px] text-zinc-500">{approvalNote}</span>
              </span>
            </label>
          )}

          {approving && (
            <ApprovalRequestFields
              approvers={approvers}
              emailIds={emailIds}
              smsIds={smsIds}
              isPriority={isPriority}
              onEmailIds={setEmailIds}
              onSmsIds={setSmsIds}
              onPriority={setIsPriority}
            />
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-zinc-700 px-6 py-3">
          <button
            type="button"
            onClick={onCancel}
            className="border border-zinc-700 bg-zinc-900 px-4 py-2 text-[12px] font-bold uppercase tracking-wide text-zinc-200 transition-colors hover:bg-zinc-800"
          >
            Cancel
          </button>
          <button
            type="button"
            autoFocus
            onClick={() =>
              onConfirm({ needsApproval: approving, emailUserIds: emailIds, smsUserIds: smsIds, isPriority })
            }
            className="border border-orange-500 bg-orange-500 px-4 py-2 text-[12px] font-bold uppercase tracking-wide text-white transition-colors hover:bg-orange-600"
          >
            {approving ? 'Request approval' : 'Move'}
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}
