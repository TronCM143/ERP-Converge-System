import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  CollisionDetection,
  DndContext,
  DragEndEvent,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  rectIntersection,
  useSensor,
  useSensors
} from '@dnd-kit/core';
import { SortableContext, arrayMove, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import NotificationRail from './NotificationRail';
import { FOLLOW_UPS_CHANGED } from '../followUps';
import { useNotifications } from '../../shared/NotificationsContext';
import SalesOverview from './SalesOverview';
import PipelineActionStrip from './PipelineActionStrip';
import { ALERT_COLORS, boardStage, PipelineFocus, PipelineQuote, usePipelineStats } from './usePipelineStats';
import { MilestoneKey, milestoneApiName, PIPELINE, stageDisplay, subIndexFor } from './pipeline';
import { CrmSummary, opportunityValue, peso } from './crmFormat';
import { apiFetch } from '../../shared/api';
// toast-container / toast at the bottom of this file come from here too.
import '../../shared/shared.css';
import { queryCache, CACHE_KEYS } from '../../shared/queryCache';
import ClientFormModal, { ClientSummary } from './ClientFormModal';
import KanbanCard from './KanbanCard';
import KanbanCardOverlay from './KanbanCardOverlay';
import KanbanColumn from './KanbanColumn';
import WonEmailDialog, { WonEmailCandidate } from './WonEmailDialog';
import LossReasonDialog from './LossReasonDialog';
import EndorseDialog, { Approver, EndorseChoice, EndorseQuotation } from './EndorseDialog';
import MoveCardDialog, { MoveChoice } from './MoveCardDialog';
import { useAuth } from '../../app/AuthContext';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  ChevronRight,
  PanelRightOpen,
  Plus,
  Search,
  Users
} from 'lucide-react';

// Border colour for cards matching the active strip button — the same colour as
// that button's dot; Open pipeline (no dot) uses the brand blue.
const FOCUS_COLORS: Record<PipelineFocus, string> = { ...ALERT_COLORS, open: '#2563eb' };

interface NotificationRecipientPreference {
  type: number;
  emailEnabled: boolean;
}

interface NotificationRecipient {
  id: number;
  name: string;
  email: string | null;
  isActive: boolean;
  preferences: NotificationRecipientPreference[];
}

// Matches the backend's NotificationType enum ordinal.
const WON_APPROVAL_TYPE = 1;

/* Board columns, sub-stage groups and legacy-stage mapping: see pipeline.ts.
   Groups (Site Survey, Eng'g Design, RFQ / Quote, Nego / Review) collapse to one
   column by default and expand into their milestone sub-columns. */
const GROUP_STAGES = PIPELINE.filter((c) => c.subs).map((c) => c.stage);
const EXPANDED_KEY = 'converge_crm_expanded_groups';

// A column ("Quote") or an expanded group's sub-column ("Quote::2").
const parseDropTarget = (id: string): { stage: string; subIndex: number | null } | null => {
  const [stage, sub] = id.split('::');
  if (!PIPELINE.some((c) => c.stage === stage)) return null;
  return { stage, subIndex: sub === undefined ? null : Number(sub) };
};

/* Milestone dates a drop into a sub-column changes: `key` is recorded (only
   if empty), `clear` are the group's later dates, erased by a backward move. */
type MilestoneTarget = { clientId: number; key: MilestoneKey | null; clear: MilestoneKey[] };

/* 'manual' is the board's own order — the one you get by dragging cards around,
   persisted server-side as Client.SortOrder and returned in that order by
   /api/clients. It has to be the default: every other key re-sorts the column
   on each render, which silently threw away a within-column drag the moment it
   happened (the card snapped straight back). Dragging while a different sort is
   active now switches back to 'manual' so the drop actually sticks. */
type SortKey = 'manual' | 'updated' | 'value' | 'lowestValue' | 'oldest' | 'newest' | 'name';

// closestCorners compares whole-rect geometry, which misfires here: empty
// columns stretch to match the tallest column (CSS grid row-stretch), so
// their corners sit far from a small dragged card and lose to a nearby card
// in a different column. Checking the pointer position directly (falling
// back to rect overlap only if the pointer is briefly outside everything)
// makes the drop follow the cursor.
const collisionDetection: CollisionDetection = (args) => {
  const pointerCollisions = pointerWithin(args);
  if (pointerCollisions.length > 0) return pointerCollisions;
  return rectIntersection(args);
};

export default function CrmDashboardPage() {
  const navigate = useNavigate();
  // Seed from the session cache so returning to this page renders the board
  // instantly; the fetch below still runs and refreshes in the background.
  const [clients, setClients] = useState<ClientSummary[]>(
    () => queryCache.get<ClientSummary[]>(CACHE_KEYS.clients) ?? []
  );
  /* Every quotation, for the "Expiring quotes" card — the client list carries no
     validity date. Same endpoint and cache as the Sales page, so switching
     between the two tabs is instant both ways. null = not loaded yet. */
  const [quotes, setQuotes] = useState<PipelineQuote[] | null>(
    () => queryCache.get<PipelineQuote[]>(CACHE_KEYS.quotationsAll) ?? null
  );
  // Action-strip card currently highlighting deals on the board, if any.
  const [focus, setFocus] = useState<PipelineFocus | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [clientsLoadError, setClientsLoadError] = useState<string | null>(null);
  const [isClientFormOpen, setIsClientFormOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeId, setActiveId] = useState<number | null>(null);
  // Breadcrumb toast — e.g. confirms a Won deal was logged to the spreadsheet.
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [errorToastMessage, setErrorToastMessage] = useState<string | null>(null);
  // Pending "just dropped into Won" move, awaiting the recipient-picker dialog.
  const [wonDialogState, setWonDialogState] = useState<{
    stage: string;
    orderedClientIds: number[];
    clientName: string;
    candidates: WonEmailCandidate[];
  } | null>(null);
  // Pending "just dropped into Endorsed" move, awaiting the endorse dialog.
  const [endorseDialogState, setEndorseDialogState] = useState<{
    stage: string;
    orderedClientIds: number[];
    clientName: string;
    quotation: EndorseQuotation | null;
    approvers: Approver[];
  } | null>(null);
  // Pending "just dropped into Lost" move, awaiting the loss-reason dialog.
  const [lossDialogState, setLossDialogState] = useState<{
    stage: string;
    orderedClientIds: number[];
    clientName: string;
  } | null>(null);
  /* Any other move (new column, or another sub-column of a group), awaiting
     the move dialog: confirm it, or send it for approval. previousClients is
     the board before the drop, put back on Cancel / approval. quotation is
     undefined until the gate has answered (the dialog shows "checking"). */
  const [moveDialogState, setMoveDialogState] = useState<{
    stage: string;
    orderedClientIds: number[];
    clientId: number;
    clientName: string;
    fromLabel: string;
    toLabel: string;
    clears: string[];
    milestone: MilestoneTarget | null;
    previousClients: ClientSummary[];
    quotation: EndorseQuotation | null | undefined;
    approvers: Approver[];
    approvalSuggested: boolean;
  } | null>(null);
  // Only sales files approval requests; admin is an approver.
  const { role } = useAuth();
  // Set once a real drag starts, so the click that fires after dropping
  // a card doesn't also navigate to the client profile.
  const suppressClickRef = useRef(false);
  const [sortBy, setSortBy] = useState<SortKey>('manual');

  // Which groups are expanded. Remembered per browser; storage may be blocked.
  const [expanded, setExpanded] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(EXPANDED_KEY) ?? '[]'));
    } catch {
      return new Set();
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(EXPANDED_KEY, JSON.stringify([...expanded]));
    } catch {
      /* not persisted; fine */
    }
  }, [expanded]);
  const toggleGroup = (stage: string) =>
    setExpanded((prev) => {
      const nextSet = new Set(prev);
      if (nextSet.has(stage)) nextSet.delete(stage);
      else nextSet.add(stage);
      return nextSet;
    });
  const allExpanded = GROUP_STAGES.every((g) => expanded.has(g));
  const anyExpanded = GROUP_STAGES.some((g) => expanded.has(g));
  const totalTracks = PIPELINE.reduce((n, c) => n + (c.subs && expanded.has(c.stage) ? c.subs.length : 1), 0);
  const [summary, setSummary] = useState<CrmSummary | null>(null);

  // Collapsed state persists across visits — someone who works with the rail
  // shut shouldn't have to close it again every time they open the board.
  // Wrapped: storage can throw in private windows, and the rail must still work.
  const [isRailOpen, setIsRailOpen] = useState(() => {
    try {
      return localStorage.getItem('converge_crm_notification_rail') !== 'closed';
    } catch {
      return true;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem('converge_crm_notification_rail', isRailOpen ? 'open' : 'closed');
    } catch {
      /* not persisted; fine */
    }
  }, [isRailOpen]);
  // Unread count for the collapsed spine, so a shut rail still signals news.
  const { unreadCount } = useNotifications();

  // Toolbar filters. Only these two are offered because they are the only
  // opportunity attributes the API actually returns — see the Filter popover.

  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [minAmount, setMinAmount] = useState('');
  const [onlyWithQuotation, setOnlyWithQuotation] = useState(false);
  const filterRef = useRef<HTMLDivElement>(null);
  const boardScrollRef = useRef<HTMLDivElement>(null);
  const boardBottomScrollRef = useRef<HTMLDivElement>(null);

  const activeFilterCount = (minAmount.trim() !== '' ? 1 : 0) + (onlyWithQuotation ? 1 : 0);
  const isFilterActive = activeFilterCount > 0;

  /* What the Filter button reports. Sort now lives inside the same popover, so
     a non-default order has to be counted here or it becomes invisible the
     moment the panel closes — the standalone select used to show it at all
     times. Deliberately NOT folded into isFilterActive above: that flag also
     decides whether an empty board reads as "no clients yet" or "nothing
     matched", and sorting hides nothing. */
  const isSortActive = sortBy !== 'manual';
  // Click-away closes the filter popover.
  useEffect(() => {
    if (!isFilterOpen) return;
    const close = (e: PointerEvent) => {
      if (filterRef.current && !filterRef.current.contains(e.target as Node)) {
        setIsFilterOpen(false);
      }
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [isFilterOpen]);

  /* The trend/forecast/revenue charts that used to load here are gone — the
     dashboard is a workspace now, and that reporting lives on /sales/history.
     One crm-summary call replaces four analytics requests. */
  /* Extracted from the mount effect so a Won drop can re-run it. "Sales this
     month" is computed server-side from approved quotations, so once a drop
     approves one the tile is stale until this is called again. */
  /* A move into Nego / Review the server refused because the quotation needs
     engineer sign-off. Holds everything the dialog needs to explain itself and
     to submit, so the board never has to re-derive the rule the API applied. */
  const [approvalGate, setApprovalGate] = useState<{
    reason: string;
    message: string;
    quotationId: number | null;
    quotationNumber: string | null;
    amount: number;
    // The refused move, kept so Skip can re-issue exactly the same request
    // with the override rather than asking the user to drag the card again.
    stage: string;
    orderedClientIds: number[];
    milestone?: MilestoneTarget | null;
  } | null>(null);
  const [isSubmittingApproval, setIsSubmittingApproval] = useState(false);

  /* Approvers offered in the dialog, and which are ticked. Loaded when the
     dialog opens rather than with the board: the list changes in Settings and
     this is the only place it is read, so a stale copy would be worse than a
     one-off request. */
  const [approvers, setApprovers] = useState<
    { id: number; username: string; role: string; email: string | null; phone: string | null }[]
  >([]);
  const [notifyIds, setNotifyIds] = useState<number[]>([]);

  const refreshSummary = async () => {
    try {
      const res = await apiFetch('/api/analytics/crm-summary');
      if (res.ok) setSummary(await res.json());
    } catch (err) {
      console.error('Failed to load CRM summary:', err);
    }
  };

  useEffect(() => {
    void refreshSummary();
  }, []);

  // Escape clears the strip's focus, like clicking the active card again.
  useEffect(() => {
    if (!focus) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFocus(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [focus]);

  useEffect(() => {
    if (!toastMessage) return;
    const t = window.setTimeout(() => setToastMessage(null), 3000);
    return () => window.clearTimeout(t);
  }, [toastMessage]);

  useEffect(() => {
    if (!errorToastMessage) return;
    const t = window.setTimeout(() => setErrorToastMessage(null), 4000);
    return () => window.clearTimeout(t);
  }, [errorToastMessage]);

  // A plain click activates immediately; dragging only starts after the
  // pointer moves 8px, so cards stay clickable AND draggable.
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } })
  );

  const fetchQuotes = async () => {
    try {
      const res = await apiFetch('/api/quotations');
      if (!res.ok) return;
      const data: PipelineQuote[] = await res.json();
      setQuotes(data);
      queryCache.set(CACHE_KEYS.quotationsAll, data);
    } catch (err) {
      console.error('Failed to load quotations for the action strip:', err);
    }
  };

  const fetchClients = async () => {
    // Quotation statuses move with the board (Won approves, Lost rejects, a
    // new quote lands in Quote), so every board refresh re-reads them too.
    void fetchQuotes();
    // Only show the loading state on a true cold start (nothing cached);
    // otherwise revalidate silently behind the already-rendered board.
    const hasCache = queryCache.get<ClientSummary[]>(CACHE_KEYS.clients) !== undefined;
    try {
      if (!hasCache) setIsLoading(true);
      const res = await apiFetch('/api/clients');
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || body.title || `Request failed (${res.status})`);
      }
      const data: ClientSummary[] = await res.json();
      setClients(data);
      queryCache.set(CACHE_KEYS.clients, data);
      setClientsLoadError(null);
    } catch (err) {
      console.error(err);
      setClientsLoadError(err instanceof Error ? err.message : 'Could not load clients.');
    } finally {
      setIsLoading(false);
    }
  };

  /* An approval decided in another session changes this board, and nothing here
     would hear about it. Refreshing when the tab is focused again covers the
     actual workflow: submit, go and do something else, come back once the
     engineer has decided. Cheaper and less surprising than polling. */
  useEffect(() => {
    const onFocus = () => {
      if (document.visibilityState === 'visible') void fetchClients();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    fetchClients();
  }, []);

  // A follow-up done from the rail changes a card's due chip; re-read the board.
  useEffect(() => {
    const onChanged = () => void fetchClients();
    window.addEventListener(FOLLOW_UPS_CHANGED, onChanged);
    return () => window.removeEventListener(FOLLOW_UPS_CHANGED, onChanged);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleClientCreated = (client: ClientSummary) => {
    setIsClientFormOpen(false);
    setClients((prev) => {
      const next = [...prev, client];
      queryCache.set(CACHE_KEYS.clients, next);
      return next;
    });
    navigate(`/sales/clients/${client.id}`);
  };

  const handleDragStart = (event: any) => {
    suppressClickRef.current = true;
    setActiveId(parseInt(event.active.id as string));
  };

  const releaseClickSuppression = () => {
    // The browser fires the click right after the drop; clear the flag
    // just after so the NEXT click on a card navigates normally.
    window.setTimeout(() => {
      suppressClickRef.current = false;
    }, 100);
  };

  const handleCardClick = (clientId: number) => {
    if (suppressClickRef.current) return;
    navigate(`/sales/clients/${clientId}`);
  };

  const handleDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event;
    setActiveId(null);
    releaseClickSuppression();

    if (!over) return;

    const activeIdStr = active.id as string;
    const overId = over.id as string;
    if (activeIdStr === overId) return;

    const clientId = parseInt(activeIdStr);
    const activeIndex = clients.findIndex((c) => c.id === clientId);
    if (activeIndex === -1) return;

    // The drop target is a column / sub-column (see parseDropTarget) or another
    // card (id = that client's id).
    const columnTarget = parseDropTarget(overId);
    const overClient = columnTarget ? null : clients.find((c) => c.id.toString() === overId);
    if (!columnTarget && !overClient) return;

    const draggedClient = clients[activeIndex];
    const requestedStage = columnTarget ? columnTarget.stage : boardStage(overClient!.stage);
    const newStage = boardStage(draggedClient.stage) === requestedStage
      ? draggedClient.stage
      : requestedStage;

    /* Expanded group: the sub-column dropped into (or the one holding the card
       dropped onto) decides the milestones. A card sits in the furthest
       sub-column it has a date for, so the target's own date is recorded (if
       empty) and, on a backward move, the group's later dates are cleared —
       moving back is allowed; the move dialog says which dates it clears. */
    const targetColumn = PIPELINE.find((c) => c.stage === requestedStage);
    const targetSub =
      targetColumn?.subs && expanded.has(requestedStage)
        ? columnTarget
          ? columnTarget.subIndex
          : subIndexFor(overClient!, targetColumn)
        : null;
    const subs = targetColumn?.subs && targetSub != null ? targetColumn.subs : null;
    const stampKey = subs ? subs[targetSub!].milestone : null;
    const stamp = stampKey && !draggedClient[stampKey] ? stampKey : null;
    const clearKeys = subs
      ? subs
          .slice(targetSub! + 1)
          .map((s) => s.milestone)
          .filter((m): m is MilestoneKey => m != null && !!draggedClient[m])
      : [];
    const milestone: MilestoneTarget | null =
      stamp || clearKeys.length > 0 ? { clientId, key: stamp, clear: clearKeys } : null;
    const withMove = (c: ClientSummary): ClientSummary => {
      const moved: ClientSummary = { ...c, stage: newStage };
      if (milestone?.key) moved[milestone.key] = new Date().toISOString();
      milestone?.clear.forEach((k) => {
        moved[k] = null;
      });
      return moved;
    };
    // A new column, or another sub-column of the same group. Anything else is
    // a reorder within one column, which needs no confirmation.
    const changesColumn = boardStage(draggedClient.stage) !== requestedStage;
    const isMove = changesColumn || milestone != null;

    // A drag expresses an explicit order, so it has to win over whatever sort
    // key is active — otherwise the re-sort discards the drop and the card
    // snaps back. Switching to 'manual' makes the drop visible immediately.
    if (sortBy !== 'manual') setSortBy('manual');

    // Reorder the flat list so per-column order (a filter over it) reflects
    // exactly where the card was dropped — top, middle, or bottom.
    let next: ClientSummary[];
    if (overClient) {
      const overIndex = clients.findIndex((c) => c.id === overClient.id);
      next = arrayMove(clients, activeIndex, overIndex).map((c) => (c.id === clientId ? withMove(c) : c));
    } else {
      // Dropped on the column's empty area: place at the bottom.
      next = [...clients];
      const [moved] = next.splice(activeIndex, 1);
      next.push(withMove(moved));
    }

    setClients(next);
    queryCache.set(CACHE_KEYS.clients, next);

    const orderedClientIds = next.filter((c) => c.stage === newStage).map((c) => c.id);
    const previousStage = clients[activeIndex].stage;

    // Entering Won for the first time: hold off on the API call and let the
    // user pick who gets the "deal won" email first.
    if (newStage === 'Won' && previousStage !== 'Won') {
      const movedClientName = clients[activeIndex].name;
      let candidates: WonEmailCandidate[] = [];
      try {
        const res = await apiFetch('/api/admin/notification-recipients');
        if (res.ok) {
          const recipients: NotificationRecipient[] = await res.json();
          candidates = recipients
            .filter((r) => r.isActive && !!r.email)
            .map((r) => {
              const pref = r.preferences.find((p) => p.type === WON_APPROVAL_TYPE);
              return {
                id: r.id,
                name: r.name,
                email: r.email as string,
                defaultChecked: pref?.emailEnabled ?? true
              };
            });
        }
      } catch (err) {
        console.error('Failed to load notification recipients:', err);
      }

      setWonDialogState({ stage: newStage, orderedClientIds, clientName: movedClientName, candidates });
      return;
    }

    // Entering Endorsed: hold the move and ask whether it needs admin approval,
    // who to notify (SMS / email) and whether it is a priority.
    if (newStage === 'Endorsed' && previousStage !== 'Endorsed') {
      let quotation: EndorseQuotation | null = null;
      let approverList: Approver[] = [];
      try {
        const [gateRes, whoRes] = await Promise.all([
          apiFetch(`/api/approvals/gate/${clientId}`),
          apiFetch('/api/approvals/approvers')
        ]);
        if (gateRes.ok) {
          const g = await gateRes.json();
          if (g.quotationId) {
            quotation = { id: g.quotationId, number: g.quotationNumber, amount: g.amount ?? 0, approvalState: g.approvalState ?? null };
          }
        }
        if (whoRes.ok) {
          const list = await whoRes.json();
          approverList = Array.isArray(list) ? list : [];
        }
      } catch (err) {
        console.error('Failed to prepare the endorse dialog:', err);
      }
      setEndorseDialogState({
        stage: newStage,
        orderedClientIds,
        clientName: clients[activeIndex].name,
        quotation,
        approvers: approverList
      });
      return;
    }

    // Entering Lost for the first time: hold the API call and ask why first,
    // so the reason is captured with the move.
    if (newStage === 'Lost' && previousStage !== 'Lost') {
      setLossDialogState({ stage: newStage, orderedClientIds, clientName: clients[activeIndex].name });
      return;
    }

    if (!isMove) {
      await performReorder(newStage, orderedClientIds);
      return;
    }

    /* Every other move waits for the move dialog, so a careless drag never
       moves a deal. `clients` is still the board from before this drop. */
    setMoveDialogState({
      stage: newStage,
      orderedClientIds,
      clientId,
      clientName: draggedClient.name,
      fromLabel: stageDisplay(draggedClient),
      toLabel: subs ? `${targetColumn!.label} · ${subs[targetSub!].label}` : targetColumn?.label ?? newStage,
      clears: subs ? subs.filter((s) => s.milestone && clearKeys.includes(s.milestone)).map((s) => s.label) : [],
      milestone,
      previousClients: clients,
      quotation: undefined,
      approvers: [],
      approvalSuggested: false
    });
    void loadMoveApprovalInfo(clientId, changesColumn && boardStage(newStage) === 'NegoReview');
  };

  /* What the move dialog needs for "Needs admin approval": the client's newest
     quotation (approvals are filed against it), the approvers, and — for a move
     into Nego / Review — whether the server's gate already requires sign-off,
     in which case the box starts ticked. Loaded after the dialog opens so the
     confirmation itself is instant. */
  const loadMoveApprovalInfo = async (clientId: number, gateApplies: boolean) => {
    let quotation: EndorseQuotation | null = null;
    let approverList: Approver[] = [];
    let suggested = false;
    try {
      const [gateRes, whoRes] = await Promise.all([
        apiFetch(`/api/approvals/gate/${clientId}`),
        apiFetch('/api/approvals/approvers')
      ]);
      if (gateRes.ok) {
        const g = await gateRes.json();
        if (g.quotationId) {
          quotation = { id: g.quotationId, number: g.quotationNumber, amount: g.amount ?? 0, approvalState: g.approvalState ?? null };
        }
        suggested = gateApplies && g.allowed === false;
      }
      if (whoRes.ok) {
        const list = await whoRes.json();
        approverList = Array.isArray(list) ? list : [];
      }
    } catch (err) {
      console.error('Failed to prepare the move dialog:', err);
    }
    setMoveDialogState((cur) =>
      cur && cur.clientId === clientId ? { ...cur, quotation, approvers: approverList, approvalSuggested: suggested } : cur
    );
  };

  // Puts the board back as it was before a drop that was not saved.
  const restoreClients = (previous: ClientSummary[]) => {
    setClients(previous);
    queryCache.set(CACHE_KEYS.clients, previous);
  };

  /* Confirmed: make the move. With "Needs admin approval" ticked the card goes
     back where it was instead, and the move is filed for approval — the server
     makes it when an approver approves (approval purpose "Move"). */
  const handleMoveConfirm = async (choice: MoveChoice) => {
    if (!moveDialogState) return;
    const { stage, orderedClientIds, milestone, quotation, toLabel, previousClients } = moveDialogState;
    setMoveDialogState(null);

    if (!choice.needsApproval || !quotation) {
      await performReorder(stage, orderedClientIds, undefined, undefined, undefined, milestone);
      return;
    }

    restoreClients(previousClients);
    try {
      const res = await apiFetch(`/api/approvals/submit/${quotation.id}`, {
        method: 'POST',
        body: JSON.stringify({
          emailUserIds: choice.emailUserIds,
          smsUserIds: choice.smsUserIds,
          isPriority: choice.isPriority,
          purpose: 'Move',
          targetStage: stage,
          targetMilestone: milestone?.key ? milestoneApiName(milestone.key) : null,
          clearMilestones: milestone ? milestone.clear.map(milestoneApiName) : []
        })
      });
      if (res.ok) {
        setToastMessage(`Move to ${toLabel} sent for approval${choice.isPriority ? ' (priority)' : ''}`);
        await fetchClients();
      } else {
        const err = await res.json().catch(() => ({}));
        setErrorToastMessage(err.error || 'The approval request failed — the card was not moved.');
      }
    } catch {
      setErrorToastMessage('The approval request failed — the card was not moved.');
    }
  };

  // Cancel puts the card back; nothing was saved for this drop.
  const handleMoveCancel = () => {
    if (!moveDialogState) return;
    restoreClients(moveDialogState.previousClients);
    setMoveDialogState(null);
  };

  // Fire-and-forget on purpose: the caller closes its dialog/UI immediately
  // and this keeps running in the background so the board stays usable
  // instead of blocking on the email send.
  const performReorder = async (
    stage: string,
    orderedClientIds: number[],
    wonNotifyEmails?: string[],
    lossReason?: string,
    skipApproval?: boolean,
    milestone?: MilestoneTarget | null
  ) => {
    try {
      const res = await apiFetch('/api/clients/reorder', {
        method: 'PUT',
        body: JSON.stringify({
          stage,
          orderedClientIds,
          wonNotifyEmails,
          lossReason,
          skipApproval,
          // Recorded by the server only after the move itself succeeds.
          milestoneClientId: milestone?.clientId,
          milestone: milestone?.key ? milestoneApiName(milestone.key) : undefined,
          // Backward move into an earlier sub-column: the later dates to clear.
          clearMilestones: milestone && milestone.clear.length > 0 ? milestone.clear.map(milestoneApiName) : undefined
        })
      });

      /* 409 is the approval gate, not a failure: the server refused a move into
         Nego / Review because the quotation needs sign-off. The card is put back and
         the dialog offers the one action that helps — sending it for approval.
         The rule itself is never evaluated here; the board only reacts to what
         the API decided, so the two can't drift apart. */
      if (res.status === 409) {
        const gate = await res.json().catch(() => ({}));
        await fetchClients();

        // Everyone contactable is ticked by default: the common case is "tell
        // the approvers", and un-ticking is a deliberate act.
        try {
          const who = await apiFetch('/api/approvals/approvers');
          if (who.ok) {
            const list = await who.json();
            setApprovers(Array.isArray(list) ? list : []);
            setNotifyIds(Array.isArray(list) ? list.map((a: { id: number }) => a.id) : []);
          }
        } catch (err) {
          console.error('Failed to load approvers:', err);
        }

        setApprovalGate({
          reason: gate.reason ?? 'approval-required',
          message: gate.error ?? 'This quotation requires.',
          quotationId: gate.quotationId ?? null,
          quotationNumber: gate.quotationNumber ?? null,
          amount: gate.amount ?? 0,
          stage,
          orderedClientIds,
          milestone
        });
        return;
      }

      if (!res.ok) throw new Error(`Reorder failed with ${res.status}`);

      /* Card just landed in Won. The backend now also approves the client's
         latest SENT quotation, which is what actually books the revenue — every
         money figure in the app (Sales this month, Total Sales, the analytics
         page) is derived from approved quotations, so without that a card in
         Won contributed nothing anywhere.

         The booking outcome is reported first because it's the consequential
         one; the spreadsheet/email confirmations are secondary. */
      if (stage === 'Lost') {
        const data = await res.json().catch(() => null);
        if (data?.rejectedQuotationNumber) {
          setToastMessage(
            `${data.rejectedQuotationNumber} rejected — ${peso(data.rejectedAmount ?? 0)} recorded as lost`
          );
        } else {
          // Same courtesy as the Won path: say why nothing moved rather than
          // leaving the chart looking stuck.
          setErrorToastMessage('Moved to Lost, but there was no sent quotation to reject');
        }
        void refreshSummary();
      }

      if (stage === 'Won') {
        const data = await res.json().catch(() => null);

        if (data?.approvedQuotationNumber) {
          setToastMessage(
            `${data.approvedQuotationNumber} approved — ${peso(data.approvedAmount ?? 0)} booked`
          );
          // The monthly figure is server-computed, so it has to be refetched.
          void refreshSummary();
        } else {
          // Nothing was approvable: the client has no quotation sitting at
          // "Sent". Saying so beats leaving the sales figure unchanged with no
          // explanation.
          setErrorToastMessage(
            'Moved to Won, but no sent quotation to approve — sales figures unchanged'
          );
        }

        if (data?.wonSheetSaved) {
          setToastMessage('Deal logged to spreadsheet');
        }
        if (wonNotifyEmails && wonNotifyEmails.length > 0) {
          setToastMessage(`Deal-won email sent to ${wonNotifyEmails.length} recipient(s)`);
        }
      }
      /* Re-read the board from the server after every successful move.

         The optimistic update only knows what THIS tab changed - it copies the
         card and swaps its stage. Anything decided elsewhere is invisible to
         it, and approval is decided elsewhere by definition: the engineer
         approves in their own session, so the salesperson's copy still says
         Pending and the card keeps an "Awaiting approval" badge long after it
         has been approved. The server is the only thing that knows both. */
      await fetchClients();
    } catch (err) {
      console.error('Failed to save card position:', err);
      await fetchClients();
    }
  };

  const handleSendForApproval = async () => {
    if (!approvalGate?.quotationId) return;
    setIsSubmittingApproval(true);
    try {
      const res = await apiFetch(`/api/approvals/submit/${approvalGate.quotationId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ notifyUserIds: notifyIds })
      });
      if (res.ok) {
        setToastMessage(`${approvalGate.quotationNumber} sent for approval.`);
        setApprovalGate(null);
        await fetchClients();
      } else {
        const err = await res.json().catch(() => ({}));
        setErrorToastMessage(err.error || 'Could not send that quotation for approval.');
      }
    } catch (err) {
      console.error('Failed to submit for approval:', err);
      setErrorToastMessage('Server connection error.');
    } finally {
      setIsSubmittingApproval(false);
    }
  };

  /* Move anyway, without sign-off. The server allows it only because the flag
     is sent explicitly, and records who did it against the quotation. */
  const handleSkipApproval = async () => {
    if (!approvalGate) return;
    const { stage, orderedClientIds, quotationNumber, milestone } = approvalGate;
    setApprovalGate(null);
    await performReorder(stage, orderedClientIds, undefined, undefined, true, milestone);
    setToastMessage(`${quotationNumber ?? 'Quotation'} moved to Nego / Review without approval.`);
  };

  const handleWonEmailConfirm = (emails: string[]) => {
    if (!wonDialogState) return;
    const { stage, orderedClientIds } = wonDialogState;
    setWonDialogState(null);
    void performReorder(stage, orderedClientIds, emails);
  };

  const handleWonEmailSkip = () => {
    if (!wonDialogState) return;
    const { stage, orderedClientIds } = wonDialogState;
    setWonDialogState(null);
    void performReorder(stage, orderedClientIds, []);
  };

  // Unlike Skip, Cancel undoes the move entirely — the reorder API was never
  // called for this pending drop, so the card just needs to snap back.
  const handleWonEmailCancel = () => {
    setWonDialogState(null);
    void fetchClients();
  };

  /* Move first, then file the approval request: if the request fails the card
     is still endorsed and the toast says the approval didn't go through, which
     is easier to retry (Send for Approval in the quotation) than a card that
     snapped back. */
  const handleEndorseConfirm = async (choice: EndorseChoice) => {
    if (!endorseDialogState) return;
    const { stage, orderedClientIds, quotation } = endorseDialogState;
    setEndorseDialogState(null);
    await performReorder(stage, orderedClientIds);

    if (!choice.needsApproval || !quotation) {
      setToastMessage('Moved to Endorsed.');
      return;
    }
    try {
      const res = await apiFetch(`/api/approvals/submit/${quotation.id}`, {
        method: 'POST',
        body: JSON.stringify({
          emailUserIds: choice.emailUserIds,
          smsUserIds: choice.smsUserIds,
          isPriority: choice.isPriority,
          // An endorsement request: approving it keeps / puts the card in
          // Endorsed (not the Nego / Review gate's move to Proposal).
          purpose: 'Endorse'
        })
      });
      if (res.ok) {
        const channels = choice.emailUserIds.length + choice.smsUserIds.length;
        setToastMessage(
          `${quotation.number} endorsed${choice.isPriority ? ' as PRIORITY' : ''} — approval requested` +
            (channels > 0 ? ` (${choice.smsUserIds.length} SMS, ${choice.emailUserIds.length} email)` : '')
        );
        await fetchClients();
      } else {
        const err = await res.json().catch(() => ({}));
        setErrorToastMessage(err.error || 'Moved to Endorsed, but the approval request failed.');
      }
    } catch {
      setErrorToastMessage('Moved to Endorsed, but the approval request failed.');
    }
  };

  // Cancel snaps the card back — nothing was saved or sent for this drop.
  const handleEndorseCancel = () => {
    setEndorseDialogState(null);
    void fetchClients();
  };

  const handleLossConfirm = (reason: string) => {
    if (!lossDialogState) return;
    const { stage, orderedClientIds } = lossDialogState;
    setLossDialogState(null);
    void performReorder(stage, orderedClientIds, undefined, reason);
  };

  // Cancel snaps the card back — the reorder API was never called for this drop.
  const handleLossCancel = () => {
    setLossDialogState(null);
    void fetchClients();
  };

  const handleDragCancel = () => {
    setActiveId(null);
    releaseClickSuppression();
  };

  const activeDraggedClient = clients.find((c) => c.id === activeId);

  // Search across client name and contact person, then sort. Stage isn't
  // filtered here — the board's columns already do that.
  const query = searchQuery.trim().toLowerCase();
  const minAmountValue = minAmount.trim() === '' ? null : Number(minAmount);

  const filteredClients = clients
    .filter((c) => {
      if (
        query &&
        !c.name.toLowerCase().includes(query) &&
        !(c.contactPerson ?? '').toLowerCase().includes(query)
      ) {
        return false;
      }
      if (minAmountValue != null && !Number.isNaN(minAmountValue)) {
        if (opportunityValue(c) < minAmountValue) return false;
      }
      if (onlyWithQuotation && c.quotationCount === 0) return false;
      return true;
    })
    .sort((a, b) => {
      switch (sortBy) {
        // Array.prototype.sort is stable, so returning 0 preserves the order
        // `clients` already has — which is the server's SortOrder, i.e. the
        // manual board order.
        case 'manual':
          return 0;
        case 'value':
          return opportunityValue(b) - opportunityValue(a);
        case 'lowestValue':
          return opportunityValue(a) - opportunityValue(b);
        case 'oldest':
          return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
        case 'newest':
          return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        case 'name':
          return a.name.localeCompare(b.name);
        default:
          return new Date(b.lastUpdated).getTime() - new Date(a.lastUpdated).getTime();
      }
    });

  // Action-strip figures, from the same filtered list the columns show.
  const stats = usePipelineStats(filteredClients, quotes ?? []);
  const focusIds = focus ? stats[focus].clientIds : null;

  return (
    <div className="h-[calc(100vh-36px)] app-wallpaper flex items-stretch overflow-hidden">
      {/* Left column is its own scroll container (fixed height, overflow-y-auto)
          so the sticky search+columns bar below actually pins — the app's
          <main> grows to fit content and never scrolls internally, which would
          otherwise leave position:sticky with nothing to stick to. */}
      <div className="flex-1 min-w-0 overflow-x-hidden overflow-y-auto">
        {/* Module tabs + page heading. Scrolls away normally (not pinned).
            pt-7 rather than pt-4: the app header is only 36px tall, so at pt-4
            the tab row sat ~8px off it and read as part of the header rather
            than as the page's own navigation. */}
        <div className="px-6 pt-7">
          {/* Rectangular tabs, not pills. The active section is marked by a
              2px orange underline rather than a filled block, so it reads as
              "you are here" without competing with the New Lead button — the
              only other orange element on screen. */}
          <nav className="mb-2 flex items-end gap-6" aria-label="Sales sections">
            {[
              { label: 'CRM', to: '/sales/crm', active: true },
              { label: 'Sales', to: '/sales/quotations', active: false },
              // Public page (no app menu); its "Create quotation" brings a sized
              // solar package back into the quotation generator.
              { label: 'Solar Calculator', to: '/solarCalculator', active: false }
            ].map((tab) => (
              <button
                key={tab.label}
                type="button"
                onClick={() => !tab.active && navigate(tab.to)}
                aria-current={tab.active ? 'page' : undefined}
                className={`-mb-px border-b-2 px-0.5 pb-2 text-[12px] font-bold uppercase tracking-[0.1em] transition-colors duration-150 ${
                  tab.active
                    ? 'border-orange-500 text-zinc-50'
                    : 'border-transparent text-zinc-400 hover:text-zinc-50'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </nav>

          {/* "Pipeline Management" label, the board's controls 20px under it
              (mt-5), then the action strip. The monthly chart that sat to the
              right is gone, so all three span the board's full width. The
              search box is capped at lg so it doesn't stretch across the page. */}
          <div className="mb-3">
            <div className="min-w-0">
              <p className="mt-0.5 text-[12px] font-medium text-zinc-400">Pipeline Management</p>
              <div className="mt-5 flex flex-wrap items-center gap-2">
                {/* Primary action, and the only filled orange control on the page. */}
                <Button onClick={() => setIsClientFormOpen(true)} size="sm" className="order-1 gap-1.5">
                  <Plus className="h-3.5 w-3.5" /> New Lead
                </Button>

                {/* Search: square input with a leading icon. */}
                <div className="relative order-2 min-w-[150px] flex-1 lg:max-w-[420px]">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
                  <input
                    type="text"
                    placeholder="Search clients..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="h-9 w-full border border-zinc-700 bg-zinc-900 pl-8 pr-2 text-[13px] text-zinc-50 placeholder:not-italic placeholder:text-zinc-500 focus:border-blue-600 focus:outline-none"
                  />
                </div>

                {/* Filter — the board's only view control, holding both what is
                    shown and the order it is shown in. Board order was a separate
                    select sitting next to this button; the two were one decision
                    ("which cards, arranged how") split across two widgets, and a
                    permanently-open select spent toolbar width on a setting that
                    is left alone most of the day.

                    ml-auto parks it at the far right, so the strip reads
                    action -> search on the left, view controls on the right, and
                    the popover opens from `right-0` — anchored left it would hang
                    off the edge of the page.

                    Only fields the API actually returns are offered — salesperson,
                    priority and follow-up date exist in the frontend model but are
                    not persisted server-side, so filtering on them would silently
                    match nothing. */}
                {/* Opens or closes every stage group at once; each group's own
                    header toggles it alone. */}
                <button
                  type="button"
                  onClick={() => setExpanded(allExpanded ? new Set() : new Set(GROUP_STAGES))}
                  className="order-3 ml-auto inline-flex h-9 items-center gap-1 border border-zinc-700 bg-zinc-900 px-3 text-[11px] font-bold uppercase tracking-[0.08em] text-zinc-50 transition-colors duration-150 hover:bg-zinc-950"
                >
                  <ChevronRight className={`h-3.5 w-3.5 transition-transform duration-150 ${allExpanded ? 'rotate-90' : ''}`} />
                  {allExpanded ? 'Collapse all' : 'Expand all'}
                </button>

                <div className="relative order-4" ref={filterRef}>
                  <button
                    type="button"
                    onClick={() => setIsFilterOpen((v) => !v)}
                    className={`inline-flex h-9 items-center gap-1.5 border px-3 text-[11px] font-bold uppercase tracking-[0.08em] transition-colors duration-150 ${
                      (isFilterActive || isSortActive)
                        ? 'border-orange-500 bg-orange-50 text-orange-700'
                        : 'border-zinc-700 bg-zinc-900 text-zinc-50 hover:bg-zinc-950'
                    }`}
                  >
                    Filter
                  </button>

                  {isFilterOpen && (
                    <div className="absolute right-0 top-full z-40 mt-1 w-[min(240px,calc(100vw-2rem))] border border-zinc-700 bg-zinc-900 p-3 shadow-[0_8px_24px_-10px_rgba(27,47,76,0.3)]">
                      <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.1em] text-zinc-400">
                        Filter opportunities
                      </p>

                      <label className="mb-1 block text-[11px] text-zinc-400">Minimum amount</label>
                      <input
                        type="number"
                        min={0}
                        value={minAmount}
                        onChange={(e) => setMinAmount(e.target.value)}
                        placeholder="0"
                        className="mb-3 h-8 w-full border border-zinc-700 bg-zinc-900 px-2 text-[12px] text-zinc-50 tabular-nums focus:border-blue-600 focus:outline-none"
                      />

                      <label className="mb-3 flex items-center gap-2 text-[12px] text-zinc-300">
                        <input
                          type="checkbox"
                          checked={onlyWithQuotation}
                          onChange={(e) => setOnlyWithQuotation(e.target.checked)}
                          className="h-3.5 w-3.5 accent-orange-500"
                        />
                        Only with a quotation
                      </label>

                      {/* Order. Still a native select — a custom listbox here would
                          add a second dropdown pattern for no gain. */}
                      <div className="mb-3 border-t border-zinc-700 pt-3">
                        <label
                          htmlFor="crm-board-order"
                          className="mb-1 block text-[10px] font-bold uppercase tracking-[0.1em] text-zinc-400"
                        >
                          Order
                        </label>
                        <select
                          id="crm-board-order"
                          value={sortBy}
                          onChange={(e) => setSortBy(e.target.value as SortKey)}
                          className="h-8 w-full border border-zinc-700 bg-zinc-900 px-2 text-[12px] font-medium text-zinc-50 focus:border-blue-600 focus:outline-none"
                        >
                          <option value="manual">Board order</option>
                          <option value="updated">Recently updated</option>
                          <option value="value">Highest value</option>
                          <option value="lowestValue">Lowest value</option>
                          <option value="oldest">Oldest first</option>
                          <option value="newest">Newest first</option>
                          <option value="name">Client name</option>
                        </select>
                      </div>

                      {/* Resets the order along with the filters: it is one of this
                          panel's settings now, and a reset that left the board
                          sorted by value would look like it had not worked. */}
                      <button
                        type="button"
                        onClick={() => {
                          setMinAmount('');
                          setOnlyWithQuotation(false);
                          setSortBy('manual');
                        }}
                        className="w-full border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-[10px] font-bold uppercase tracking-[0.08em] text-zinc-50 transition-colors hover:bg-zinc-800"
                      >
                        Reset all
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Action strip: four compact, left-aligned filter buttons under the
                toolbar. Replaces the monthly chart (SalesTrendChart is kept
                for the Sales page). */}
            <div className="mt-3">
              <PipelineActionStrip
                stats={stats}
                quotesLoaded={quotes !== null}
                active={focus}
                onToggle={(key) => setFocus((cur) => (cur === key ? null : key))}
              />
            </div>
          </div>
        </div>

        {/* <div className="mb-2 grid grid-cols-2 gap-x-5 gap-y-1 border-b border-zinc-800/70 px-6 pb-2 pt-1 sm:grid-cols-5">
          {[
            ['Pipeline Value', summary ? peso(summary.openQuotationValue) : '—'],
            ['Open Deals', summary ? String(summary.openDeals) : '—'],
            ['Awaiting Approval', summary ? String(summary.pendingProposals) : '—'],
            ['Won This Month', summary ? peso(summary.salesThisMonth) : '—'],
            ['Win Rate', summary ? `${summary.winRate}%` : '—']
          ].map(([label, value]) => (
            <div key={label} className="min-w-0">
              <p className="truncate text-[9px] font-bold uppercase tracking-[0.08em] text-zinc-500">{label}</p>
              <p className="truncate text-[15px] font-semibold tabular-nums text-zinc-100">{value}</p>
            </div>
          ))}
        </div> */}


        <div className="px-6 pb-10 pt-2">
          {clientsLoadError ? (
            <Card className="p-8 text-center border border-rose-300">
              <AlertTriangle className="h-8 w-8 mx-auto mb-3 text-rose-600" />
              <p className="font-semibold text-rose-700">Clients could not be loaded</p>
              <p className="mt-1 text-sm text-zinc-600">{clientsLoadError}</p>
              <Button variant="secondary" className="mt-4" onClick={() => void fetchClients()}>
                Retry
              </Button>
            </Card>
          ) : !isLoading && filteredClients.length === 0 && searchQuery === '' && !isFilterActive ? (
            <Card className="p-12 text-center">
              <Users className="h-10 w-10 mx-auto mb-4 text-zinc-600" />
              <p className="text-zinc-400">
                No clients yet. Add your first one to get started.
              </p>
            </Card>
          ) : (
            <DndContext
              sensors={sensors}
              collisionDetection={collisionDetection}
              onDragStart={handleDragStart}
              onDragEnd={handleDragEnd}
              onDragCancel={handleDragCancel}
            >
              {/* No frame and no fill: the cards sit directly on the page, so
                  the wave band shows through the whole card area. The only
                  chrome left on the board is the stage header row, which keeps
                  its own fill and dividers (see KanbanColumn). */}
              {/* One row, always: every stage is a column at every width, and
                  the columns share the space equally (minmax(0,1fr) — the 0
                  minimum is what lets them go narrower than their contents and
                  truncate instead of pushing the row wider). The old
                  grid-cols-2 / md:grid-cols-3 responsive wrap is gone; it put
                  half the stage headers on a second line, which stopped the
                  board reading as a pipeline at all.

                  Count comes from STAGES via a CSS variable — a Tailwind
                  `grid-cols-N` class would have to be a literal, so it could not
                  follow the stage list. See .crm-board in globals.css. */}
              <div
                ref={boardScrollRef}
                className="crm-board-viewport overflow-x-auto overscroll-x-contain"
                onScroll={(event) => {
                  if (boardBottomScrollRef.current) {
                    boardBottomScrollRef.current.scrollLeft = event.currentTarget.scrollLeft;
                  }
                }}
              >
                <div
                  className="crm-board grid"
                  style={{ ['--crm-columns' as string]: totalTracks }}
                >
                  {PIPELINE.map((column, columnIndex) => {
                    const isLastColumn = columnIndex === PIPELINE.length - 1;
                    const isExpanded = Boolean(column.subs) && expanded.has(column.stage);
                    const columnClients = filteredClients.filter((c) => boardStage(c.stage) === column.stage);
                    const renderCards = (list: ClientSummary[]) => (
                      <SortableContext items={list.map((c) => c.id.toString())} strategy={verticalListSortingStrategy}>
                        {list.map((client) => (
                          <KanbanCard
                            key={client.id}
                            client={client}
                            isLegacyCancelled={client.stage === 'Cancelled'}
                            highlightColor={focus ? FOCUS_COLORS[focus] : undefined}
                            focus={focusIds ? (focusIds.has(client.id) ? 'match' : 'dim') : undefined}
                            onClick={() => handleCardClick(client.id)}
                          />
                        ))}
                      </SortableContext>
                    );
                    // Groups get a chevron toggle and their project count; plain
                    // stages just their name.
                    const title = column.subs ? (
                      <button
                        type="button"
                        onClick={() => toggleGroup(column.stage)}
                        aria-expanded={isExpanded}
                        title={isExpanded ? 'Collapse' : 'Show sub-stages'}
                        className="flex min-w-0 items-center gap-1 text-[10px] font-bold uppercase tracking-[0.02em] text-zinc-50 transition-colors hover:text-blue-700"
                      >
                        <ChevronRight
                          className={`h-3 w-3 shrink-0 transition-transform duration-150 ${isExpanded ? 'rotate-90' : ''}`}
                        />
                        <span className="truncate">{column.label}</span>
                        <span className="shrink-0 font-semibold tabular-nums text-zinc-500">· {columnClients.length}</span>
                      </button>
                    ) : (
                      <span className="truncate text-[10px] font-bold uppercase tracking-[0.02em] text-zinc-50">
                        {column.label}
                      </span>
                    );

                    if (column.subs && isExpanded) {
                      const subs = column.subs;
                      return (
                        <div
                          key={column.stage}
                          className="min-w-0 self-start"
                          style={{ gridColumn: `span ${subs.length}` }}
                        >
                          <div
                            className={`flex h-8 items-center justify-center border-b border-zinc-700 bg-zinc-950/90 px-2 ${
                              isLastColumn ? '' : 'border-r'
                            }`}
                          >
                            {title}
                          </div>
                          <motion.div
                            className="grid"
                            style={{ gridTemplateColumns: `repeat(${subs.length}, minmax(0, 1fr))` }}
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            transition={{ duration: 0.15 }}
                          >
                            {subs.map((sub, subIndex) => (
                              <KanbanColumn
                                key={sub.label}
                                droppableId={`${column.stage}::${subIndex}`}
                                subHeader={sub.label}
                                isLast={isLastColumn && subIndex === subs.length - 1}
                              >
                                {renderCards(columnClients.filter((c) => subIndexFor(c, column) === subIndex))}
                              </KanbanColumn>
                            ))}
                          </motion.div>
                        </div>
                      );
                    }

                    return (
                      <KanbanColumn
                        key={column.stage}
                        droppableId={column.stage}
                        header={title}
                        showSubRow={anyExpanded}
                        isLast={isLastColumn}
                      >
                        {renderCards(columnClients)}
                      </KanbanColumn>
                    );
                  })}
                </div>
              </div>

              <DragOverlay>
                {activeDraggedClient ? <KanbanCardOverlay client={activeDraggedClient} /> : null}
              </DragOverlay>
            </DndContext>
          )}

          {/* Fills what was empty space below the board. Both sections are
              derived from data already on this page, so they cost no requests. */}
          {/* <SalesOverview clients={clients} summary={summary} /> */}
        </div>

        <div
          ref={boardBottomScrollRef}
          className={`crm-board-bottom-scrollbar fixed bottom-0 left-6 z-30 h-4 overflow-x-auto ${
            isRailOpen ? 'right-6 xl:right-72' : 'right-6 xl:right-9'
          }`}
          aria-label="Scroll CRM columns horizontally"
          onScroll={(event) => {
            if (boardScrollRef.current) {
              boardScrollRef.current.scrollLeft = event.currentTarget.scrollLeft;
            }
          }}
        >
          {/* 1px tall, in a 16px bar with a 14px scrollbar: a zero-height
              spacer doesn't count as overflow, and the thumb then fills the
              whole track. */}
          <div aria-hidden="true" style={{ width: `${totalTracks * 176}px`, minWidth: '100%', height: 1 }} />
        </div>

      </div>

      {/* Right rail: the department's notification bar and history (see
          NotificationRail). w-72 gives the due-follow-up rows room for a check,
          a title and a due label without truncating everything; the bottom
          scrollbar above is offset by the same width (xl:right-72) so the two
          never overlap. Collapsible to a 36px spine, and only from xl up —
          below that it would squeeze the columns into an unusable width. */}
      {isRailOpen ? (
        <aside className="hidden xl:flex w-72 shrink-0 flex-col border-l border-zinc-700 bg-[#f2f6fb]">
          <div className="min-h-0 flex-1">
            <NotificationRail onCollapse={() => setIsRailOpen(false)} />
          </div>
        </aside>
      ) : (
        <aside className="hidden xl:flex w-9 shrink-0 flex-col items-center border-l border-zinc-700 bg-[#f2f6fb] py-2">
          <button
            type="button"
            onClick={() => setIsRailOpen(true)}
            title="Show notifications"
            aria-label="Show notifications"
            className="p-1 text-zinc-500 transition-colors hover:text-zinc-50"
          >
            <PanelRightOpen className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setIsRailOpen(true)}
            title={unreadCount > 0 ? `${unreadCount} unread` : 'Notifications'}
            aria-label="Show notifications"
            className="relative mt-1 p-1 text-zinc-500 transition-colors hover:text-zinc-50"
          >
            <Bell className="h-3.5 w-3.5" />
            {unreadCount > 0 && (
              <span className="absolute -right-0.5 -top-0.5 h-2 w-2 bg-orange-500" aria-hidden="true" />
            )}
          </button>
          {/* Vertical label so the collapsed spine still says what it is. */}
          <span
            className="mt-3 text-[10px] font-bold uppercase tracking-[0.1em] text-blue-600"
            style={{ writingMode: 'vertical-rl' }}
          >
            Notifications
          </span>
        </aside>
      )}

        {/* Approval gate. Shown only after the API has refused the move, so the
            wording matches what actually happened: "requires approval" the first
            time, and the awaiting/rejected variants when there is already a
            request in flight or a decision to act on. */}
        {approvalGate && (
          <motion.div
            className="fixed inset-0 z-[60] flex items-center justify-center bg-zinc-50/40 p-6"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setApprovalGate(null)}
          >
            <motion.div
              className="w-full max-w-md border border-zinc-700 bg-zinc-900 p-6 shadow-[0_16px_48px_-12px_rgba(15,35,64,0.22)]"
              initial={{ opacity: 0, y: 12, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.98 }}
              onClick={(e) => e.stopPropagation()}
            >
              <h2 className="text-[15px] font-bold text-zinc-50">
                {approvalGate.reason === 'awaiting-approval'
                  ? 'Awaiting approval'
                  : approvalGate.reason === 'rejected'
                    ? 'Approval was rejected'
                    : 'Approval required'}
              </h2>
              <p className="mt-2 text-[13px] text-zinc-400">{approvalGate.message}</p>
              {approvalGate.quotationNumber && (
                <p className="mt-2 text-[12px] text-zinc-500">
                  <span className="font-semibold text-zinc-300">{approvalGate.quotationNumber}</span>
                  {' · '}
                  {peso(approvalGate.amount)}
                </p>
              )}

              {/* Who to notify. Only accounts that can actually decide an
                  approval AND are contactable appear here — an approver with no
                  email and no phone cannot be reached, so offering the tick box
                  would be a lie. Managed in Settings > Users. */}
              {approvalGate.reason !== 'awaiting-approval' && approvers.length > 0 && (
                <div className="mt-4 border-t border-zinc-700 pt-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
                    Notify
                  </p>
                  <div className="mt-1.5 max-h-40 space-y-1 overflow-y-auto">
                    {approvers.map((a) => {
                      const checked = notifyIds.includes(a.id);
                      return (
                        <label
                          key={a.id}
                          className="flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 hover:bg-zinc-800"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setNotifyIds((prev) =>
                                checked ? prev.filter((id) => id !== a.id) : [...prev, a.id]
                              )
                            }
                          />
                          <span className="min-w-0 flex-1 truncate text-[12px] text-zinc-200">
                            {a.username}
                            <span className="ml-1.5 text-[11px] text-zinc-500">({a.role})</span>
                          </span>
                          {/* Says HOW each one will be reached, so an approver
                              with no phone is visibly email-only rather than
                              silently missing the SMS. */}
                          <span className="shrink-0 text-[10px] text-zinc-500">
                            {[a.phone ? 'SMS' : null, a.email ? 'email' : null].filter(Boolean).join(' · ')}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                  {notifyIds.length === 0 && (
                    <p className="mt-1 text-[11px] italic text-zinc-500">
                      Nobody selected — the request will still appear on the approval dashboard.
                    </p>
                  )}
                </div>
              )}

              {/* Three ways out, in increasing order of consequence: leave the
                  card where it is, move it without sign-off, or ask for sign-off.
                  Skip is styled as a plain control rather than a primary one —
                  it is allowed, but it is not the recommended path, and the
                  server records who used it. */}
              <div className="mt-5 flex items-center justify-end gap-2">
                <button
                  type="button"
                  className="border border-zinc-700 bg-zinc-900 px-4 py-2 text-[13px] text-zinc-200 transition-colors hover:bg-zinc-800"
                  onClick={() => setApprovalGate(null)}
                >
                  Cancel
                </button>

                <button
                  type="button"
                  title="Move to Nego / Review without approval — this is recorded against the quotation"
                  className="px-4 py-2 text-[13px] text-zinc-400 underline underline-offset-2 transition-colors hover:text-zinc-200"
                  onClick={() => void handleSkipApproval()}
                >
                  Skip
                </button>

                {/* Only offered when sending is the action that helps. A request
                    already pending needs patience, not a second submission. */}
                {approvalGate.reason !== 'awaiting-approval' && approvalGate.quotationId && (
                  <button
                    type="button"
                    disabled={isSubmittingApproval}
                    className="border border-orange-500 bg-orange-500 px-4 py-2 text-[13px] font-medium text-white transition-colors hover:bg-orange-600 disabled:opacity-50"
                    onClick={() => void handleSendForApproval()}
                  >
                    {isSubmittingApproval ? 'Sending…' : 'Send for Approval'}
                  </button>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}

      <AnimatePresence>
        {isClientFormOpen && (
          <ClientFormModal
            onClose={() => setIsClientFormOpen(false)}
            onSaved={handleClientCreated}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {wonDialogState && (
          <WonEmailDialog
            clientName={wonDialogState.clientName}
            candidates={wonDialogState.candidates}
            onConfirm={handleWonEmailConfirm}
            onSkip={handleWonEmailSkip}
            onCancel={handleWonEmailCancel}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {endorseDialogState && (
          <EndorseDialog
            clientName={endorseDialogState.clientName}
            quotation={endorseDialogState.quotation}
            approvers={endorseDialogState.approvers}
            onConfirm={(choice) => void handleEndorseConfirm(choice)}
            onCancel={handleEndorseCancel}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {moveDialogState && (
          <MoveCardDialog
            clientName={moveDialogState.clientName}
            fromLabel={moveDialogState.fromLabel}
            toLabel={moveDialogState.toLabel}
            clears={moveDialogState.clears}
            quotation={moveDialogState.quotation}
            approvers={moveDialogState.approvers}
            allowApproval={role === 'quotation'}
            approvalSuggested={moveDialogState.approvalSuggested}
            onConfirm={(choice) => void handleMoveConfirm(choice)}
            onCancel={handleMoveCancel}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {lossDialogState && (
          <LossReasonDialog
            clientName={lossDialogState.clientName}
            onConfirm={handleLossConfirm}
            onCancel={handleLossCancel}
          />
        )}
      </AnimatePresence>

      <div className="toast-container" aria-live="polite" aria-atomic="true">
        <AnimatePresence>
          {toastMessage && (
            <motion.div
              className="toast toast--success flex items-center gap-2"
              role="status"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 10 }}
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" /> {toastMessage}
            </motion.div>
          )}
          {errorToastMessage && (
            <motion.div
              className="toast toast--error flex items-center gap-2"
              role="status"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 10 }}
            >
              <AlertTriangle className="h-4 w-4 shrink-0" /> {errorToastMessage}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
