import { useEffect, useState } from 'react';
import { apiFetch } from './api';
import './HistoryTimeline.css';

export interface AuditLogResponseDto {
  id: number;
  action: string;
  changedBy: string;
  changedAt: string;
  oldValue?: string;
  newValue?: string;
  details?: string;
}

interface Props {
  entityType: string;
  entityId: string | number;
}

/* A record's history as three plain columns: WHEN, WHAT CHANGED, WHO.

   "What changed" is the actual data — "Dahua camera: qty 5 → 8", "Grand total
   ₱… → ₱…" — written by the server at save time (one line per change, in the
   audit entry's Details). There is no "View changes" toggle any more: the
   change IS the row.

   Edits saved before change tracking existed carry no details. Rather than a
   stack of identical empty "Updated" rows, a run of them collapses into one
   row that says so. */

const ACTION_TEXT: Record<string, string> = {
  Created: 'Created',
  Updated: 'Edited',
  SentToPurchasing: 'Sent to purchasing',
  SubmittedForApproval: 'Submitted for approval',
  ApprovalGranted: 'Approval granted',
  ApprovalRejected: 'Approval rejected',
  ApprovalSkipped: 'Moved on without approval',
  ApprovalInvalidated: 'Approval reset',
  Approved: 'Won — quotation approved',
  Rejected: 'Lost — quotation rejected',
  Renewed: 'Renewed',
  PdfSent: 'PDF emailed',
  Deleted: 'Deleted'
};

const actionText = (a: string) => ACTION_TEXT[a] ?? a.replace(/([a-z])([A-Z])/g, '$1 $2');

type Row =
  | { kind: 'entry'; log: AuditLogResponseDto }
  | { kind: 'legacy-edits'; first: AuditLogResponseDto; last: AuditLogResponseDto; count: number };

const isLegacyEdit = (l: AuditLogResponseDto) => l.action === 'Updated' && !l.details?.trim();

function toRows(logs: AuditLogResponseDto[]): Row[] {
  const rows: Row[] = [];
  for (const log of logs) {
    const prev = rows[rows.length - 1];
    if (isLegacyEdit(log)) {
      if (prev?.kind === 'legacy-edits' && prev.first.changedBy === log.changedBy) {
        prev.count += 1;
        prev.last = log; // logs are newest-first, so this is the oldest so far
        continue;
      }
      rows.push({ kind: 'legacy-edits', first: log, last: log, count: 1 });
      continue;
    }
    rows.push({ kind: 'entry', log });
  }
  return rows;
}

const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const time = (iso: string) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const who = (u: string) => (!u || u === 'system' ? 'System' : u);

/* The change lines for one entry. Edits list every change; other events show
   what happened, plus the server's sentence when it adds something. */
function changeLines(log: AuditLogResponseDto): { title: string; lines: string[] } {
  const detailLines = (log.details ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (log.action === 'Updated') return { title: 'Edited', lines: detailLines };
  return { title: actionText(log.action), lines: detailLines };
}

export default function HistoryTimeline({ entityType, entityId }: Props) {
  const [logs, setLogs] = useState<AuditLogResponseDto[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        setIsLoading(true);
        const res = await apiFetch(
          `/api/audit-logs?entityType=${encodeURIComponent(entityType)}&entityId=${encodeURIComponent(String(entityId))}`
        );
        if (res.ok && !cancelled) {
          const data = await res.json();
          setLogs(Array.isArray(data) ? data : []);
        }
      } catch (err) {
        console.error('Failed to load audit history:', err);
        if (!cancelled) setLogs([]);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [entityType, entityId]);

  /* A record is created once, so everything older than its most recent
     "Created" entry belongs to an EARLIER record that had the same id (ids were
     reused after the database was reset — QTN-2026-0001's history otherwise
     ends with a July "Deleted" for a different quotation). Logs arrive
     newest-first, so cut after the first "Created". */
  const createdAt = logs.findIndex((l) => l.action === 'Created');
  const ownLogs = createdAt >= 0 ? logs.slice(0, createdAt + 1) : logs;

  if (isLoading) return <div className="history-timeline__loading">Loading history…</div>;
  if (ownLogs.length === 0) return <div className="history-timeline__empty">No activity yet</div>;

  return (
    <div className="history-table" role="table" aria-label="Change history">
      <div className="history-table__head" role="row">
        <span role="columnheader">Date</span>
        <span role="columnheader">Changes</span>
        <span role="columnheader" className="history-table__who-head">By</span>
      </div>

      {toRows(ownLogs).map((row) => {
        if (row.kind === 'legacy-edits') {
          return (
            <div key={`legacy-${row.first.id}`} className="history-table__row history-table__row--muted" role="row">
              <span className="history-table__when" role="cell">
                {day(row.first.changedAt)}
                <small>{row.count > 1 && day(row.last.changedAt) !== day(row.first.changedAt) ? `from ${day(row.last.changedAt)}` : time(row.first.changedAt)}</small>
              </span>
              <span className="history-table__what" role="cell">
                <strong>{row.count > 1 ? `Edited ${row.count} times` : 'Edited'}</strong>
                <span className="history-table__line history-table__line--note">
                  Details weren&rsquo;t recorded for edits made before change tracking.
                </span>
              </span>
              <span className="history-table__who" role="cell">{who(row.first.changedBy)}</span>
            </div>
          );
        }

        const { log } = row;
        const { title, lines } = changeLines(log);
        return (
          <div key={log.id} className="history-table__row" role="row">
            <span className="history-table__when" role="cell">
              {day(log.changedAt)}
              <small>{time(log.changedAt)}</small>
            </span>
            <span className="history-table__what" role="cell">
              <strong>{title}</strong>
              {lines.map((line, i) => (
                <span key={i} className="history-table__line">
                  {line}
                </span>
              ))}
            </span>
            <span className="history-table__who" role="cell" title={log.changedBy}>
              {who(log.changedBy)}
            </span>
          </div>
        );
      })}
    </div>
  );
}
