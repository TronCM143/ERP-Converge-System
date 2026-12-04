import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { apiFetch } from '../../shared/api';
import ClientFormFields, { ClientFormValues } from './ClientFormFields';
import ClientAccentPicker from './ClientAccentPicker';
import { ClientSummary } from './ClientFormModal';
import { queryCache, CACHE_KEYS } from '../../shared/queryCache';
import QuotationsPage from '../quotation/QuotationsPage';
import FollowUpsPanel from './FollowUpsPanel';
import { useAuth } from '../../app/AuthContext';
import { AlertTriangle, ArrowLeft, Edit2, Save, Search, Trash2, X } from 'lucide-react';

/* Pipeline milestones are per PROJECT now (the ⋮ on each quotation row), so the
   client panel no longer lists or edits them. */

export default function ClientProfilePage() {
  const { clientId } = useParams<{ clientId: string }>();
  const navigate = useNavigate();
  const { role } = useAuth();
  const [searchParams] = useSearchParams();
  // Set when arriving from the "Quotation Generator" button on the
  // all-quotations page: opens the new-quotation modal immediately.
  const autoOpenNewQuotation = searchParams.get('newQuotation') === '1';

  const [client, setClient] = useState<ClientSummary | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editValues, setEditValues] = useState<ClientFormValues | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  // Non-404 load failures (500, network, auth). Tracked separately from
  // `notFound` so the page can offer a retry rather than claiming the client
  // doesn't exist.
  const [loadError, setLoadError] = useState<string | null>(null);

  const fetchClient = async () => {
    // No id in the URL (e.g. someone landed on /sales/clients/) — there is
    // nothing to fetch, and requesting /api/clients/undefined just 404s.
    if (!clientId) {
      setNotFound(true);
      return;
    }

    try {
      setIsLoading(true);
      setLoadError(null);
      const res = await apiFetch(`/api/clients/${clientId}`);
      if (res.status === 404) {
        setNotFound(true);
        return;
      }
      if (!res.ok) {
        // Anything that isn't a 404 used to fall through here silently, leaving
        // `client` null and the page rendering absolutely nothing.
        throw new Error(`Request failed (${res.status})`);
      }
      setClient(await res.json());
    } catch (err) {
      console.error('Failed to load client:', err);
      setLoadError(err instanceof Error ? err.message : 'Could not load this client.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchClient();
  }, [clientId]);

  /* Arriving from a notification link like "?quotation=34" opens that quotation
     in the generator. The id is handed to the quotations list rather than opened
     here: the generator needs the whole quotation record, and the list is what
     fetches it. */
  const deepLinkQuotationId = (() => {
    const q = searchParams.get('quotation');
    if (!q) return undefined;
    const id = parseInt(q, 10);
    return Number.isNaN(id) ? undefined : id;
  })();

  const toFormValues = (c: ClientSummary): ClientFormValues => ({
    name: c.name,
    address: c.address,
    contactPerson: c.contactPerson || '',
    contactNumber: c.contactNumber || '',
    email: c.email || '',
    notes: c.notes || '',
    siteSurveyEndorsedAt: dateInputValue(c.siteSurveyEndorsedAt),
    siteSurveyCompletedAt: dateInputValue(c.siteSurveyCompletedAt),
    engineeringDesignEndorsedAt: dateInputValue(c.engineeringDesignEndorsedAt),
    engineeringDesignCompletedAt: dateInputValue(c.engineeringDesignCompletedAt),
    rfqBomEndorsedAt: dateInputValue(c.rfqBomEndorsedAt),
    rfqBomCompletedAt: dateInputValue(c.rfqBomCompletedAt),
    quoteEndorsedAt: dateInputValue(c.quoteEndorsedAt),
    quoteSubmittedAt: dateInputValue(c.quoteSubmittedAt),
    negoReviewStartedAt: dateInputValue(c.negoReviewStartedAt),
    negoReviewCompletedAt: dateInputValue(c.negoReviewCompletedAt),
    firstFollowUpAt: dateInputValue(c.firstFollowUpAt),
    lastFollowUpAt: dateInputValue(c.lastFollowUpAt)
  });

  const dateInputValue = (value?: string | null) => value ? value.slice(0, 10) : '';
  const formatMilestoneDate = (value?: string | null) => value
    ? new Date(`${value.slice(0, 10)}T00:00:00`).toLocaleDateString()
    : '—';

  const startEditing = () => {
    if (!client) return;
    setEditValues(toFormValues(client));
    setIsEditing(true);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!client || !editValues) return;

    if (!editValues.name.trim() || !editValues.address.trim()) {
      return;
    }

    try {
      setIsLoading(true);
      const res = await apiFetch(`/api/clients/${client.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: editValues.name.trim(),
          address: editValues.address.trim(),
          contactPerson: editValues.contactPerson.trim() || null,
          contactNumber: editValues.contactNumber.trim() || null,
          email: editValues.email.trim() || null,
          notes: editValues.notes.trim() || null
        })
      });
      if (!res.ok) {
        throw new Error('Failed to update client.');
      }
      setClient(await res.json());
      setIsEditing(false);
    } catch (err) {
      console.error(err);
    } finally {
      setIsLoading(false);
    }
  };

  const handleDeleteClient = async () => {
    if (!client) return;
    if (!window.confirm(`Delete "${client.name}"? This can't be undone.`)) return;

    setDeleteError(null);
    try {
      setIsDeleting(true);
      const res = await apiFetch(`/api/clients/${client.id}`, { method: 'DELETE' });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to delete client.');
      }
      navigate('/sales/crm', { replace: true });
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Failed to delete client.');
    } finally {
      setIsDeleting(false);
    }
  };

  if (notFound) {
    return (
      <div className="min-h-screen app-surface p-6">
        <Card className="p-12 text-center max-w-md mx-auto">
          <Search className="h-10 w-10 mx-auto mb-4 text-zinc-600" />
          <p className="text-zinc-400 mb-6">Client not found.</p>
          <Link to="/sales/crm">
            <Button variant="secondary" className="gap-2">
              <ArrowLeft className="h-4 w-4" />
              Back to CRM
            </Button>
          </Link>
        </Card>
      </div>
    );
  }

  /* Everything below replaces a bare `return null`, which rendered a blank
     page during loading AND on every non-404 failure — with no spinner, no
     message and no way back. */
  if (loadError) {
    return (
      <div className="min-h-screen app-surface p-6">
        <Card className="p-10 text-center max-w-md mx-auto">
          <AlertTriangle className="h-10 w-10 mx-auto mb-4 text-rose-600" />
          <p className="text-zinc-100 font-semibold mb-1">Could not load this client.</p>
          <p className="text-[12px] text-zinc-500 mb-6">{loadError}</p>
          <div className="flex gap-2 justify-center">
            <Button variant="secondary" onClick={() => void fetchClient()}>
              Try again
            </Button>
            <Link to="/sales/crm">
              <Button variant="secondary" className="gap-2">
                <ArrowLeft className="h-4 w-4" />
                Back to CRM
              </Button>
            </Link>
          </div>
        </Card>
      </div>
    );
  }

  if (!client) {
    return (
      <div className="min-h-screen app-surface p-6">
        <Card className="p-10 text-center max-w-md mx-auto">
          <p className="text-[13px] text-zinc-500 italic">
            {isLoading ? 'Loading client…' : 'No client to show.'}
          </p>
          {!isLoading && (
            <Link to="/sales/crm" className="inline-block mt-5">
              <Button variant="secondary" className="gap-2">
                <ArrowLeft className="h-4 w-4" />
                Back to CRM
              </Button>
            </Link>
          )}
        </Card>
      </div>
    );
  }

  return (
    /* The 20px gap under the logo is padding, not a translate: a translate moved
       the whole fixed-height page 20px below the screen, which added an outer
       scrollbar and hid the bottom of both columns behind it. */
    <div className="h-[calc(100vh-36px)] overflow-hidden app-surface pt-5">
      {/* Fixed-height page: nothing here scrolls except the quotation rows.
          flex-col so the back link takes its own height and the grid below
          claims the rest — h-full on the grid alone would have overflowed by
          exactly the height of the link. */}
      <div className="px-4 py-3 h-full flex flex-col ">
        {/* Top row: navigation on the left, the one destructive action on the
            far right. Delete used to live in the Client Information header
            beside Edit; the left column is only 23% wide, so no amount of
            spacing in there kept a destructive control clear of a routine one.
            Out here it is in the page corner, nowhere near Edit. */}
        <div className="mb-3 flex items-start justify-between gap-3">
          {/* There was no way back to the board from here except the browser
              button — this page is reached both from a card and from a
              notification link. */}
          <Link
            to="/sales/crm"
            className="inline-flex items-center gap-1.5 text-[13px] text-zinc-400 hover:text-zinc-100 transition-colors"
          >
            <ArrowLeft className="h-4 w-4" /> Return to CRM
          </Link>

          {!isEditing && (
            /* The error reads under the button that caused it rather than in
               the card the button no longer belongs to. */
            <div className="flex flex-col items-end gap-1">
              <Button
                variant="ghost"
                size="sm"
                disabled={isDeleting}
                onClick={handleDeleteClient}
                className="text-red-600 hover:bg-red-50 hover:text-red-700"
                title="Delete client"
              >
                <Trash2 className="h-4 w-4" />
              </Button>
              {deleteError && <p className="text-xs text-red-600">{deleteError}</p>}
            </div>
          )}
        </div>

        {/* Client details were a third of the width; they are ~30% narrower now
            (33% -> 23%), which is both what the panel needs once it is compact
            and what the five-column quotation table was short of. */}
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(200px,23%)_1fr] gap-4 flex-1 min-h-0">
          {/* Left Column - follow-ups, then Client Information (static; scrolls
              only itself if long). Follow-ups sit first because they are the
              one thing in this column you act on rather than read. */}
          <div className="min-h-0 overflow-y-auto space-y-3 pb-3">
            <FollowUpsPanel clientId={client.id} canManage={role === 'quotation'} onChanged={fetchClient} />
            <Card className="border-0">
              {/* Edit is the only control left in here — Delete moved to the
                  page's top-right corner so the two are never mistaken for
                  each other. */}
              <CardHeader className="flex flex-row items-center gap-1 space-y-0">
                <CardTitle className="text-lg font-semibold text-zinc-100">Client Information</CardTitle>
                {!isEditing && (
                  <Button variant="ghost" size="sm" onClick={startEditing} title="Edit client">
                    <Edit2 className="h-4 w-4" />
                  </Button>
                )}
              </CardHeader>
              <CardContent>
                {isEditing && editValues ? (
                  <form onSubmit={handleSaveEdit} className="space-y-4">
                    <ClientFormFields values={editValues} onChange={setEditValues} />
                    <div className="flex gap-2 pt-4">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setIsEditing(false)}
                        className="flex-1"
                      >
                        <X className="h-4 w-4" />
                      </Button>
                      <Button
                        type="submit"
                        disabled={isLoading}
                        size="sm"
                        className="flex-1"
                      >
                        <Save className="h-4 w-4" />
                      </Button>
                    </div>
                  </form>
                ) : (
                  /* Compact: the name, then one tight label/value grid, then the
                     note only if there is one. Milestones moved to each project. */
                  <div className="space-y-2.5">
                    <p className="text-[16px] font-semibold leading-tight text-zinc-50">{client.name}</p>
                    <dl className="grid grid-cols-[64px_minmax(0,1fr)] gap-x-2 gap-y-1 text-[12px] leading-snug">
                      <dt className="text-zinc-500">Contact</dt>
                      <dd className="truncate text-zinc-200">{client.contactPerson || '—'}</dd>
                      <dt className="text-zinc-500">Phone</dt>
                      <dd className="truncate text-zinc-200">{client.contactNumber || '—'}</dd>
                      <dt className="text-zinc-500">Email</dt>
                      <dd className="break-words text-zinc-200">{client.email || '—'}</dd>
                      <dt className="text-zinc-500">Address</dt>
                      <dd className="text-zinc-200">{client.address}</dd>
                      <dt className="text-zinc-500">Lead</dt>
                      <dd className="text-zinc-200">{formatMilestoneDate(client.createdAt)}</dd>
                    </dl>
                    {client.notes && (
                      <p className="whitespace-pre-wrap text-[12px] italic leading-snug text-zinc-400">{client.notes}</p>
                    )}

                    {/* Card colour lives with the client, not on the board:
                        a picker on every kanban card was noisy and fought with
                        drag for the same pointer events. */}
                    <div className="flex items-center justify-between gap-2 border-t border-zinc-800 pt-2">
                      <label className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider">
                        Card colour
                      </label>
                      <div>
                        <ClientAccentPicker
                          clientId={client.id}
                          clientName={client.name}
                          value={client.accentColor}
                          onSaved={(accentColor) => {
                            setClient((prev) => (prev ? { ...prev, accentColor } : prev));
                            // The board renders from this cache first; patch it so
                            // the new colour shows the moment you go back.
                            const cached = queryCache.get<ClientSummary[]>(CACHE_KEYS.clients);
                            if (cached) {
                              queryCache.set(
                                CACHE_KEYS.clients,
                                cached.map((c) => (c.id === client.id ? { ...c, accentColor } : c))
                              );
                            }
                          }}
                        />
                      </div>
                    </div>

                    {/* Approved quotations only — a Sent quotation is not a sale. */}
                    <div className="flex items-baseline justify-between gap-2 border-t border-zinc-800 pt-2" title="From approved quotations only">
                      <label className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider">Total sales</label>
                      <p className="text-[15px] font-bold text-zinc-100 tabular-nums">
                        {new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(client.totalSales)}
                      </p>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Right Column - Quotations (header/columns static, rows scroll) */}
          <div className="min-h-0 h-full">
            {/* Quotations open in the quotation generator, which the list owns
                itself — this page no longer holds a separate detail modal. */}
            <QuotationsPage
              client={client}
              autoOpenModal={autoOpenNewQuotation}
              openQuotationId={deepLinkQuotationId}
              onQuotationChanged={fetchClient}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
