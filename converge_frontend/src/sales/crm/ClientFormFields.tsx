import React from 'react';

export interface ClientFormValues {
  name: string;
  address: string;
  // Kept in state (not rendered) so an existing client's contactPerson value
  // round-trips through edit-save untouched instead of being wiped to null -
  // the field was removed from the UI, not from what the form preserves.
  contactPerson: string;
  contactNumber: string;
  email: string;
  notes: string;
  siteSurveyEndorsedAt: string;
  siteSurveyCompletedAt: string;
  engineeringDesignEndorsedAt: string;
  engineeringDesignCompletedAt: string;
  rfqBomEndorsedAt: string;
  rfqBomCompletedAt: string;
  quoteEndorsedAt: string;
  quoteSubmittedAt: string;
  negoReviewStartedAt: string;
  negoReviewCompletedAt: string;
  firstFollowUpAt: string;
  lastFollowUpAt: string;
}

export const emptyClientFormValues = (): ClientFormValues => ({
  name: '',
  address: '',
  contactPerson: '',
  contactNumber: '',
  email: '',
  notes: '',
  siteSurveyEndorsedAt: '',
  siteSurveyCompletedAt: '',
  engineeringDesignEndorsedAt: '',
  engineeringDesignCompletedAt: '',
  rfqBomEndorsedAt: '',
  rfqBomCompletedAt: '',
  quoteEndorsedAt: '',
  quoteSubmittedAt: '',
  negoReviewStartedAt: '',
  negoReviewCompletedAt: '',
  firstFollowUpAt: '',
  lastFollowUpAt: ''
});

/* Shared by the New Client dialog and the edit form on a client's profile.

   The single "Follow-up" date box that used to live here is gone. The API never
   stored it — every date typed into it was silently dropped — and it is
   replaced by real follow-up tasks on the client's profile (FollowUpsPanel),
   which are saved, remind sales on the day, and feed the follow-up milestones. */
export default function ClientFormFields({
  values,
  onChange
}: {
  values: ClientFormValues;
  onChange: (values: ClientFormValues) => void;
}) {
  const set = (key: keyof ClientFormValues) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    onChange({ ...values, [key]: e.target.value });

  const fieldClass =
    'w-full px-3 py-2 bg-transparent text-zinc-50 placeholder-zinc-500 focus:outline-none focus:bg-zinc-700/40 transition-colors';

  return (
    <div className="space-y-3">
      <div className="border border-zinc-700/60 rounded-md overflow-hidden divide-y divide-zinc-700/60 bg-zinc-900/40">
        <input type="text" value={values.name} onChange={set('name')} placeholder="Client name" className={fieldClass} />
        <input type="text" value={values.address} onChange={set('address')} placeholder="Address" className={fieldClass} />
        <input
          type="text"
          value={values.contactNumber}
          onChange={set('contactNumber')}
          placeholder="Contact number"
          className={fieldClass}
        />
        <input type="text" value={values.email} onChange={set('email')} placeholder="Email address" className={fieldClass} />
      </div>

      <textarea
        value={values.notes}
        onChange={set('notes')}
        placeholder="Notes…"
        rows={3}
        className="w-full px-3 py-2 border border-zinc-700/60 rounded-md bg-zinc-900/40 text-zinc-50 text-sm italic placeholder-zinc-500 focus:outline-none focus:bg-zinc-700/40 transition-colors resize-none"
      />
    </div>
  );
}
