import { useState } from 'react';
import { motion } from 'framer-motion';
import { BadgeCheck } from 'lucide-react';
import { peso } from './crmFormat';
import ApprovalRequestFields, { Approver } from './ApprovalRequestFields';

export type { Approver };

export interface EndorseQuotation {
  id: number;
  number: string;
  amount: number;
  /** NotRequired | Pending | Approved | Rejected */
  approvalState: string | null;
}

export interface EndorseChoice {
  needsApproval: boolean;
  emailUserIds: number[];
  smsUserIds: number[];
  isPriority: boolean;
}

/* Shown when a card is dropped into Endorsed: the quotation is ready for the
   admin to sign off. Replaces the salesperson messaging the admin themselves —
   the request goes onto the approval dashboard and out by SMS and/or email.

   Three decisions, in the order they matter:
     1. Does this quotation need admin approval at all? (Some don't; then the
        card just moves.)
     2. Who is notified, and how — SMS and email ticked separately per approver,
        because not everyone has both and some only want one.
     3. Is it a priority? (Sorts first on the dashboard, flagged in the message.)

   Cancel puts the card back; nothing has been sent or saved at that point. */
export default function EndorseDialog({
  clientName,
  quotation,
  approvers,
  onConfirm,
  onCancel,
  requireApproval = false
}: {
  clientName: string;
  quotation: EndorseQuotation | null;
  approvers: Approver[];
  /** Endorse button on a project (client profile): approval is the whole point —
      the project moves to Endorsed only once admin approves. */
  requireApproval?: boolean;
  onConfirm: (choice: EndorseChoice) => void;
  onCancel: () => void;
}) {
  const alreadyPending = quotation?.approvalState === 'Pending';
  const alreadyApproved = quotation?.approvalState === 'Approved';
  // Approval can only be requested for an existing quotation that isn't
  // already waiting or approved.
  const canRequest = !!quotation && !alreadyPending && !alreadyApproved;

  const [needsApproval, setNeedsApproval] = useState(canRequest || requireApproval);
  const [isPriority, setIsPriority] = useState(false);
  // Every reachable channel ticked by default: the common case is "tell them".
  const [emailIds, setEmailIds] = useState<number[]>(() => approvers.filter((a) => a.email).map((a) => a.id));
  const [smsIds, setSmsIds] = useState<number[]>(() => approvers.filter((a) => a.phone).map((a) => a.id));


  return (
    <motion.div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-zinc-50/40 p-6"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onCancel}
    >
      <motion.div
        className="w-full max-w-lg border border-zinc-700 bg-zinc-900 shadow-[0_16px_48px_-12px_rgba(15,35,64,0.22)]"
        initial={{ opacity: 0, y: 12, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 8, scale: 0.98 }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="endorse-title"
      >
        <div className="flex items-start gap-3 border-b border-zinc-700 px-6 py-4">
          <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center bg-blue-50 text-blue-700">
            <BadgeCheck className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h2 id="endorse-title" className="text-[15px] font-bold text-zinc-50">
              Endorse {clientName}
            </h2>
            <p className="mt-0.5 text-[12px] text-zinc-400">
              {quotation ? (
                <>
                  <span className="font-semibold text-zinc-200">{quotation.number}</span> · {peso(quotation.amount)}
                </>
              ) : (
                'No quotation yet'
              )}
            </p>
          </div>
        </div>

        <div className="space-y-4 px-6 py-4">
          {/* 1. Approval needed? (fixed to yes when endorsing from a project) */}
          {requireApproval ? (
            <p className="text-[12px] text-zinc-400">
              {canRequest
                ? 'Sent to admin for approval. Once approved, the project moves to Endorsed.'
                : alreadyPending
                  ? 'Already awaiting approval.'
                  : 'This quotation is already approved.'}
            </p>
          ) : (
          <label className={`flex items-start gap-2.5 ${canRequest ? 'cursor-pointer' : 'cursor-not-allowed opacity-60'}`}>
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 accent-orange-500"
              checked={needsApproval}
              disabled={!canRequest}
              onChange={(e) => setNeedsApproval(e.target.checked)}
            />
            <span className="min-w-0">
              <span className="block text-[13px] font-semibold text-zinc-100">Needs admin approval</span>
              <span className="block text-[12px] text-zinc-500">
                {!quotation
                  ? 'Create a quotation first — there is nothing to approve yet.'
                  : alreadyPending
                    ? 'Already awaiting approval — the approvers were notified when it was submitted.'
                    : alreadyApproved
                      ? 'This quotation is already approved.'
                      : 'Sends it to the approval dashboard and notifies the approvers below.'}
              </span>
            </span>
          </label>
          )}

          {/* 2. Who and how, 3. priority */}
          {needsApproval && (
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
            disabled={requireApproval && !canRequest}
            onClick={() => onConfirm({ needsApproval, emailUserIds: emailIds, smsUserIds: smsIds, isPriority })}
            className="border border-orange-500 bg-orange-500 px-4 py-2 text-[12px] font-bold uppercase tracking-wide text-white transition-colors hover:bg-orange-600 disabled:opacity-50"
          >
            {requireApproval ? 'Request approval' : needsApproval ? 'Endorse & request approval' : 'Move to Endorsed'}
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}
