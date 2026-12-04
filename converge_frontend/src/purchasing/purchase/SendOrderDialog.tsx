import { useState } from 'react';
import { Mail, Paperclip, X } from 'lucide-react';

/* "Send by Email" / "Send PO by Email": the composer Odoo opens, with the
   RFQ / PO PDF attached. Recipients start at the vendor's email; the message
   starts at Odoo's wording and can be edited. */
export default function SendOrderDialog({
  isRfq,
  poNumber,
  vendorName,
  vendorEmail,
  total,
  expectedArrival,
  companyName,
  busy,
  onPreview,
  onCancel,
  onSend
}: {
  isRfq: boolean;
  poNumber: string;
  vendorName: string | null;
  vendorEmail: string | null;
  total: string;
  expectedArrival: string | null;
  companyName: string;
  busy: boolean;
  onPreview: () => void;
  onCancel: () => void;
  onSend: (emails: string[], subject: string, message: string) => void;
}) {
  const [to, setTo] = useState(vendorEmail ?? '');
  const [subject, setSubject] = useState(`${companyName} ${isRfq ? 'Request for Quotation' : 'Order'} (Ref ${poNumber})`);
  const [message, setMessage] = useState(
    isRfq
      ? `Dear ${vendorName ?? 'Sir/Madam'},\n\nHere is in attachment a request for quotation ${poNumber} from ${companyName}.\n\nIf you have any questions, please do not hesitate to contact us.\n\nBest regards,`
      : `Dear ${vendorName ?? 'Sir/Madam'},\n\nHere is in attachment a purchase order ${poNumber} amounting in ${total} from ${companyName}.` +
          (expectedArrival ? `\n\nThe receipt is expected for ${expectedArrival}.` : '') +
          `\n\nCould you please acknowledge the receipt of this order?\n\nBest regards,`
  );
  const emails = to.split(/[,;\s]+/).filter((e) => e.includes('@'));

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-zinc-50/40 p-6" onClick={onCancel}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="send-po-title"
        className="flex max-h-[calc(100vh-3rem)] w-full max-w-2xl flex-col border border-zinc-700 bg-zinc-900 shadow-[0_16px_48px_-12px_rgba(15,35,64,0.22)]"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === 'Escape' && onCancel()}
      >
        <div className="flex items-start gap-3 border-b border-zinc-700 px-6 py-4">
          <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center bg-blue-50 text-blue-700">
            <Mail className="h-4 w-4" />
          </span>
          <h2 id="send-po-title" className="min-w-0 flex-1 text-[15px] font-bold text-zinc-50">
            {isRfq ? 'Send RFQ by email' : 'Send PO by email'} · {poNumber}
          </h2>
          <button type="button" aria-label="Close" onClick={onCancel} className="p-1 text-zinc-400 hover:text-zinc-50">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-6 py-4">
          <label className="block text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
            Recipients
            <input
              value={to}
              onChange={(e) => setTo(e.target.value)}
              placeholder="vendor@example.com, other@example.com"
              className="mt-1 h-9 w-full border border-zinc-700 bg-zinc-900 px-2 text-[13px] normal-case tracking-normal text-zinc-50 focus:border-blue-600 focus:outline-none"
            />
            {!vendorEmail && (
              <span className="mt-1 block text-[11px] normal-case tracking-normal text-orange-700">
                This vendor has no email on file — add it on the Vendors page to have it filled in next time.
              </span>
            )}
          </label>
          <label className="block text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
            Subject
            <input
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="mt-1 h-9 w-full border border-zinc-700 bg-zinc-900 px-2 text-[13px] normal-case tracking-normal text-zinc-50 focus:border-blue-600 focus:outline-none"
            />
          </label>
          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            rows={9}
            className="w-full border border-zinc-700 bg-zinc-900 px-2.5 py-2 text-[13px] leading-relaxed text-zinc-50 focus:border-blue-600 focus:outline-none"
          />
          <button
            type="button"
            onClick={onPreview}
            className="inline-flex items-center gap-1.5 border border-zinc-700 bg-[#f2f6fb] px-2.5 py-1.5 text-[12px] text-zinc-200 hover:border-blue-600"
            title="Preview the attachment"
          >
            <Paperclip className="h-3.5 w-3.5" /> {poNumber}.pdf
          </button>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-zinc-700 px-6 py-3">
          <button
            type="button"
            onClick={onCancel}
            className="border border-zinc-700 bg-zinc-900 px-4 py-2 text-[12px] font-bold uppercase tracking-wide text-zinc-200 hover:bg-zinc-800"
          >
            Discard
          </button>
          <button
            type="button"
            disabled={busy || emails.length === 0}
            onClick={() => onSend(emails, subject, message)}
            className="border border-orange-500 bg-orange-500 px-4 py-2 text-[12px] font-bold uppercase tracking-wide text-white hover:bg-orange-600 disabled:opacity-50"
          >
            {busy ? 'Sending…' : 'Send'}
          </button>
        </div>
      </div>
    </div>
  );
}
