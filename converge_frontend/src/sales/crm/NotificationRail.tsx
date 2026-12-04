import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  Bell,
  CalendarClock,
  CheckCheck,
  Hourglass,
  Inbox,
  PanelRightClose,
  ReceiptText,
  RefreshCw,
  Search
} from 'lucide-react';
import { apiFetch } from '../../shared/api';
import { queryCache, CACHE_KEYS } from '../../shared/queryCache';
import { useAuth } from '../../app/AuthContext';
import { useNotifications } from '../../shared/NotificationsContext';
import { UserNotificationItem } from '../../shared/useNotificationHub';
import { ActivityEntry, activityTarget, describe, SCOPE_TYPES } from '../../shared/ActivityFeed';
import { FOLLOW_UPS_CHANGED } from '../followUps';
import './NotificationRail.css';

/* The CRM's right rail: the sales department's notification bar AND its history.

   It replaces the activity log that used to sit here, and the header bell that
   used to sit above it. One list answers both "what came in" and "what did we
   do": RECEIVED rows are the role's stored notifications (purchase orders from
   purchasing, follow-ups falling due, quotations about to lapse, orders
   confirmed), DONE rows are the department's audit trail (stage moves,
   quotations created, follow-ups completed). Both are kept, so scrolling back is
   the history.

   There is no pinned "Follow-ups due" block any more (removed at the user's
   request). Due follow-ups still arrive here as FollowUpDue notifications from
   the reminder worker, still show as a chip on the board's cards, and are
   managed on the client's profile. */

type Tab = 'all' | 'received' | 'done';

interface RailItem {
  key: string;
  kind: 'received' | 'done';
  at: string;
  title: string;
  sub?: string;
  unread: boolean;
  link: string | null;
  icon: 'followup' | 'expiry' | 'order' | 'inbox' | 'activity';
  notification?: UserNotificationItem;
}

const ACTIVITY_LIMIT = 50;

/* Stored titles open with an emoji ("📦 New PR…", "⌛ QTN… has expired") — the
   header ticker had no icons, so the emoji was the only marker. Here every row
   already has an icon chip, so the leading emoji is dropped rather than shown
   twice. */
const stripLeadingEmoji = (s: string) => s.replace(/^[\p{Extended_Pictographic}️‍\s]+/u, '');

// Picks the row icon from the notification's machine-readable type.
const iconForType = (type: string): RailItem['icon'] => {
  if (type === 'FollowUpDue') return 'followup';
  if (type === 'QuotationExpiring' || type === 'QuotationExpired') return 'expiry';
  if (type === 'SalesOrderCreated') return 'order';
  return 'inbox';
};

const ICONS = {
  followup: CalendarClock,
  expiry: Hourglass,
  order: ReceiptText,
  inbox: Inbox,
  activity: Activity
} as const;

/* Day buckets for the history: "Today", "Yesterday", then the date. Keyed on the
   LOCAL calendar day — these are real instants, unlike follow-up due dates. */
function dayBucket(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((startOf(today) - startOf(d)) / 86_400_000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

const clock = (iso: string) =>
  new Date(iso)
    .toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
    .replace(/\s/g, '')
    .toLowerCase();

export default function NotificationRail({ onCollapse }: { onCollapse: () => void }) {
  const navigate = useNavigate();
  const { username } = useAuth();
  const { userNotifications, unreadCount, markAllRead, markOneRead } = useNotifications();

  const [tab, setTab] = useState<Tab>('all');
  const [query, setQuery] = useState('');
  const [activity, setActivity] = useState<ActivityEntry[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isLoaded, setIsLoaded] = useState(false);
  const [clientNames, setClientNames] = useState<Map<string, string>>(new Map());

  const loadActivity = useCallback(async () => {
    try {
      const params = new URLSearchParams({
        limit: String(ACTIVITY_LIMIT),
        entityTypes: SCOPE_TYPES.sales.join(',')
      });
      const res = await apiFetch(`/api/audit-logs/recent?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setActivity(Array.isArray(data) ? data : []);
      }
    } catch (err) {
      console.error('Failed to load sales activity:', err);
    }
  }, []);

  const refresh = useCallback(async (silent = false) => {
    if (!silent) setIsRefreshing(true);
    await loadActivity();
    setIsLoaded(true);
    setIsRefreshing(false);
  }, [loadActivity]);

  // Activity has no live push, so it is polled; a follow-up added or completed
  // anywhere also refreshes it, since that is logged activity.
  useEffect(() => {
    void refresh(true);
    const interval = window.setInterval(() => void refresh(true), 30_000);
    const onChanged = () => void refresh(true);
    window.addEventListener(FOLLOW_UPS_CHANGED, onChanged);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener(FOLLOW_UPS_CHANGED, onChanged);
    };
  }, [refresh]);

  // A new notification usually means something was just done somewhere —
  // pull the history at the same moment so the two halves stay in step.
  useEffect(() => {
    if (isLoaded) void loadActivity();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userNotifications.length]);

  // Audit rows name clients by id; resolve them from the board's cached list.
  useEffect(() => {
    void (async () => {
      let list = queryCache.get<{ id: number; name: string }[]>(CACHE_KEYS.clients);
      if (!list) {
        try {
          const res = await apiFetch('/api/clients');
          if (!res.ok) return;
          list = await res.json();
          if (list) queryCache.set(CACHE_KEYS.clients, list);
        } catch {
          return;
        }
      }
      setClientNames(new Map((list ?? []).map((c) => [String(c.id), c.name])));
    })();
  }, [activity.length]);

  const items = useMemo<RailItem[]>(() => {
    const received: RailItem[] = userNotifications.map((n) => ({
      key: `n-${n.id}`,
      kind: 'received',
      at: n.createdAt,
      title: stripLeadingEmoji(n.title),
      sub: n.details ?? undefined,
      unread: !n.isRead,
      link: n.linkUrl ?? null,
      icon: iconForType(n.type),
      notification: n
    }));

    const done: RailItem[] = activity.map((entry) => {
      const name = entry.entityType === 'Client' ? clientNames.get(entry.entityId) : undefined;
      const d = describe(entry, name);
      const record = d.record?.replace(/^Client:\s*/, '');
      const actor = !entry.changedBy || entry.changedBy === 'system'
        ? null
        : entry.changedBy === username ? 'you' : entry.changedBy;
      return {
        key: `a-${entry.id}`,
        kind: 'done',
        at: entry.changedAt,
        title: record ? `${d.title}: ${record}` : d.title,
        sub: [d.change, actor ? `by ${actor}` : null].filter(Boolean).join(' · ') || undefined,
        unread: false,
        link: activityTarget(entry),
        icon: 'activity'
      };
    });

    return [...received, ...done].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  }, [userNotifications, activity, clientNames, username]);

  const q = query.trim().toLowerCase();
  const visible = items.filter((item) => {
    if (tab === 'received' && item.kind !== 'received') return false;
    if (tab === 'done' && item.kind !== 'done') return false;
    if (!q) return true;
    return `${item.title} ${item.sub ?? ''}`.toLowerCase().includes(q);
  });

  const handleOpen = (item: RailItem) => {
    if (item.notification && !item.notification.isRead) void markOneRead(item.notification.id);
    if (item.link) navigate(item.link);
  };

  // Day dividers are inserted while rendering, between rows of different days.
  let lastBucket = '';

  return (
    <div className="nrail">
      <div className="nrail__header">
        <div className="nrail__title">
          <Bell className="h-3.5 w-3.5" />
          <span>Notifications</span>
          {unreadCount > 0 && <span className="nrail__badge">{unreadCount}</span>}
        </div>
        <div className="nrail__header-actions">
          <button
            type="button"
            className="nrail__icon-btn"
            onClick={() => void markAllRead()}
            disabled={unreadCount === 0}
            title="Mark all read"
            aria-label="Mark all notifications read"
          >
            <CheckCheck className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            className="nrail__icon-btn"
            onClick={() => void refresh()}
            disabled={isRefreshing}
            title="Refresh"
            aria-label="Refresh notifications"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'nrail__spin' : ''}`} />
          </button>
          <button
            type="button"
            className="nrail__icon-btn"
            onClick={onCollapse}
            title="Collapse notifications"
            aria-label="Collapse notifications"
          >
            <PanelRightClose className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="nrail__toolbar">
        <div className="nrail__tabs" role="tablist" aria-label="Show">
          {(
            [
              ['all', 'All'],
              ['received', 'Received'],
              ['done', 'Activity']
            ] as [Tab, string][]
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={tab === value}
              className={`nrail__tab ${tab === value ? 'nrail__tab--active' : ''}`}
              onClick={() => setTab(value)}
            >
              {label}
              {value === 'received' && unreadCount > 0 && <span className="nrail__tab-dot" aria-hidden="true" />}
            </button>
          ))}
        </div>
        <div className="nrail__search">
          <Search className="nrail__search-icon h-3.5 w-3.5" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search history…"
            className="nrail__search-input"
          />
        </div>
      </div>

      <div className="nrail__list">
        {!isLoaded && items.length === 0 ? (
          <p className="nrail__placeholder">Loading…</p>
        ) : visible.length === 0 ? (
          <p className="nrail__placeholder">
            {q ? 'Nothing matches your search' : tab === 'received' ? 'Nothing received yet' : 'No activity yet'}
          </p>
        ) : (
          visible.map((item) => {
            const bucket = dayBucket(item.at);
            const divider = bucket !== lastBucket ? bucket : null;
            lastBucket = bucket;
            const Icon = ICONS[item.icon];
            return (
              <div key={item.key}>
                {divider && <div className="nrail__day">{divider}</div>}
                <button
                  type="button"
                  className={`nrail__item ${item.unread ? 'nrail__item--unread' : ''} ${
                    item.link ? '' : 'nrail__item--static'
                  }`}
                  onClick={() => handleOpen(item)}
                  title={item.link ? 'Open record' : item.unread ? 'Mark as read' : undefined}
                >
                  <span className={`nrail__icon nrail__icon--${item.kind === 'received' ? item.icon : 'activity'}`}>
                    <Icon className="h-3 w-3" />
                  </span>
                  <span className="nrail__body">
                    <span className="nrail__item-title">{item.title}</span>
                    {item.sub && <span className="nrail__item-sub">{item.sub}</span>}
                  </span>
                  <span className="nrail__time">
                    {clock(item.at)}
                    {item.unread && <span className="nrail__unread" aria-label="Unread" />}
                  </span>
                </button>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
