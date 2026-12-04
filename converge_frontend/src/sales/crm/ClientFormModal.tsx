import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { X } from 'lucide-react';
import { apiFetch } from '../../shared/api';
import ClientFormFields, { ClientFormValues, emptyClientFormValues } from './ClientFormFields';
/* This dialog is built from shared.css classes — modal-backdrop above all,
   which is what makes it a centred overlay instead of an ordinary block.
   The stylesheet used to arrive only because some OTHER component on the
   page imported it (PageHeader / Breadcrumbs do). The CRM board uses
   neither and every route is lazy-loaded into its own chunk, so on
   /sales/crm the classes resolved to nothing: position:fixed was never
   applied, the backdrop stayed in flow as a flex item of the page's root
   row, and the dialog opened in the right-hand column beside the activity
   rail. Import what this file uses rather than depending on a neighbour. */
import '../../shared/shared.css';

export interface ClientSummary {
  id: number;
  name: string;
  address: string;
  contactNumber?: string;
  contactPerson?: string;
  email?: string;
  notes?: string;
  stage: string;
  siteSurveyEndorsedAt?: string | null;
  siteSurveyCompletedAt?: string | null;
  engineeringDesignEndorsedAt?: string | null;
  engineeringDesignCompletedAt?: string | null;
  rfqBomEndorsedAt?: string | null;
  rfqBomCompletedAt?: string | null;
  quoteEndorsedAt?: string | null;
  quoteSubmittedAt?: string | null;
  negoReviewStartedAt?: string | null;
  negoReviewCompletedAt?: string | null;
  firstFollowUpAt?: string | null;
  lastFollowUpAt?: string | null;
  wonAt?: string | null;
  lostAt?: string | null;
  lossReason?: string | null;
  // Chosen kanban card colour as a CSS hex string, set on the client profile.
  // Null/undefined means the board falls back to a colour derived from the
  // client's name. See clientAccent().
  accentColor?: string | null;
  quotationCount: number;
  /* Two distinct money figures — see ClientResponseDto on the server.
     totalSales         = everything this client has already bought (approved).
     currentOpportunity = the deal on the table right now (latest quotation). */
  totalSales: number;
  currentOpportunity?: number | null;
  // Latest quotation's name, e.g. "CCTV + Solar Installation".
  currentService?: string | null;
  /* Sign-off state of the newest quotation: NotRequired / Pending / Approved /
     Rejected. Drives the badge on the kanban card. */
  approvalState?: string | null;
  /** Due date of the soonest open follow-up task (UTC-midnight calendar date). */
  nextFollowUpAt?: string | null;
  stageEnteredAt?: string | null;
  lastUpdated: string;
  /** Newest audit entry for the client or its quotations (server-computed). */
  lastActivityAt?: string;
  /** Current project (newest open quotation) — the milestone dates above are its own. */
  currentProjectId?: number | null;
  currentProjectNumber?: string | null;
  /** Newest quotation's service-request number and quotation number. */
  srNo?: string | null;
  currentQuotationNumber?: string | null;
  /** Who created the client's first quotation (audit log). */
  salesOwner?: string | null;
  createdAt: string;
}

export default function ClientFormModal({
  onClose,
  onSaved
}: {
  onClose: () => void;
  onSaved: (client: ClientSummary) => void;
}) {
  const [values, setValues] = useState<ClientFormValues>(emptyClientFormValues());
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!values.name.trim() || !values.address.trim()) {
      setErrorMessage('Client name and address are required.');
      return;
    }

    try {
      setIsSaving(true);
      const res = await apiFetch('/api/clients', {
        method: 'POST',
        body: JSON.stringify({
          name: values.name.trim(),
          address: values.address.trim(),
          contactPerson: values.contactPerson.trim() || null,
          contactNumber: values.contactNumber.trim() || null,
          email: values.email.trim() || null,
          notes: values.notes.trim() || null
        })
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to create client.');
      }
      const created: ClientSummary = await res.json();
      onSaved(created);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to create client.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <motion.div
      className="modal-backdrop"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onClose}
    >
      <motion.div
        className="card modal-panel"
        style={{ maxWidth: '440px' }}
        initial={{ opacity: 0, y: 20, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 12, scale: 0.98 }}
        transition={{ type: 'spring', stiffness: 320, damping: 30 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="panel-header">
          <h2>New Client</h2>
          <button className="btn-remove-item" type="button" onClick={onClose}>
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          {/* Follow-ups are scheduled from the client's profile once the client
              exists — they are tasks with their own list, not a form field. */}
          <ClientFormFields values={values} onChange={setValues} />

          {errorMessage && (
            <div className="toast toast--error" style={{ position: 'static', marginBottom: '12px' }}>
              {errorMessage}
            </div>
          )}

          <div className="action-bar">
            <button className="btn" type="button" onClick={onClose}>
              Cancel
            </button>
            <button className="btn btn--primary" type="submit" disabled={isSaving}>
              {isSaving ? 'Creating…' : 'Create Client'}
            </button>
          </div>
        </form>
      </motion.div>
    </motion.div>
  );
}
