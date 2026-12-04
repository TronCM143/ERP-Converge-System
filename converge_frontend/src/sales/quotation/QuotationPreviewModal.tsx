import { Mail, Send } from 'lucide-react';
import PdfPreview from '../../shared/PdfPreview';

/* Preview of the quotation exactly as it will be downloaded or sent.

   It shows the REAL PDF — the bytes from GET /api/quotations/{id}/pdf, the same
   ones Download saves and Email attaches — rather than an HTML re-creation of
   the layout, so there is only one renderer and you are looking at its output.

   Every PDF action goes through here: the editor's Download and Email buttons
   open this first, and the file is saved only by the Download button in its top
   bar (see PdfPreview for why nothing downloads on open any more). Email opens
   the recipient picker from the "Send by email" button in the same bar, so the
   last thing seen before a quotation leaves is the quotation itself. */
export default function QuotationPreviewModal({
  quotationId,
  quotationNumber,
  onClose,
  onEmail,
  onSubmitForApproval,
  canSubmitForApproval = false,
  isSubmitting = false,
  emphasizeDownload = false,
  inline = false,
  closeOnEscape = true
}: {
  quotationId: number;
  quotationNumber: string;
  onClose: () => void;
  /** Shows "Send by email" in the top bar; opens the recipient picker. */
  onEmail?: () => void;
  onSubmitForApproval?: () => void;
  /** Hidden for roles that cannot submit (the engineer is reading, not sending). */
  canSubmitForApproval?: boolean;
  isSubmitting?: boolean;
  emphasizeDownload?: boolean;
  inline?: boolean;
  closeOnEscape?: boolean;
}) {
  return (
    <PdfPreview
      src={`/api/quotations/${quotationId}/pdf`}
      fileName={`${quotationNumber}.pdf`}
      title={`Preview — ${quotationNumber}`}
      subtitle={inline ? undefined : 'This is the document that will be downloaded, printed or emailed. Nothing is saved until you click Download.'}
      onClose={onClose}
      inline={inline}
      emphasizeDownload={emphasizeDownload}
      closeOnEscape={closeOnEscape}
      actions={
        <>
          {onEmail && (
            <button
              type="button"
              onClick={onEmail}
              className={
                emphasizeDownload
                  ? 'inline-flex items-center gap-1.5 border border-zinc-700 px-3 py-1.5 text-[12px] text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-zinc-50'
                  : 'inline-flex items-center gap-1.5 border border-orange-500 bg-orange-500 px-3 py-1.5 text-[12px] font-medium text-white transition-colors hover:bg-orange-600'
              }
            >
              <Mail className="h-3.5 w-3.5" /> Send by email
            </button>
          )}
          {canSubmitForApproval && onSubmitForApproval && (
            <button
              type="button"
              onClick={onSubmitForApproval}
              disabled={isSubmitting}
              className="inline-flex items-center gap-1.5 border border-zinc-700 px-3 py-1.5 text-[12px] text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-zinc-50 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" /> {isSubmitting ? 'Sending…' : 'Submit for Approval'}
            </button>
          )}
        </>
      }
    />
  );
}
