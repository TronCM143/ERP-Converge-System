import { useState } from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ClientSummary } from './ClientFormModal';
import { clientAccent, shortDate } from './crmFormat';
import { dueState } from '../followUps';
import { turnaroundDays } from './pipeline';

interface KanbanCardProps {
  client: ClientSummary;
  isLegacyCancelled?: boolean;
  /** Border colour when the strip's focus matches this card (the button's colour). */
  highlightColor?: string;
  /** Action-strip focus: 'match' rings the card, 'dim' fades it, undefined = no focus active. */
  focus?: 'match' | 'dim';
  onClick: () => void;
}

/* Project card — compact and business-only:
     Project title · days
     Client
     Address
     Last / next follow-up (when there is one)
   (The owner · stage line was removed at the user's request — the column
   already says the stage.)

   Colour on a card:
   - the client's own Card Colour (picked on the client profile) tints the
     whole card and its border — only when one has been chosen; other cards
     stay white;
   - nothing else by default. Alerts (awaiting approval, expiring quote, stale)
     are NOT painted on the board any more (user: the red side bars were
     bothersome); clicking a strip button above the board gives the matching
     cards a border in that button's colour and fades the rest.
   Milestone dates are NOT listed here; they show as the sub-column a card sits
   in when its group is expanded, and per project on the client profile. */
export function CardBody({ client, isLegacyCancelled = false }: { client: ClientSummary; isLegacyCancelled?: boolean }) {
  const followUp = client.nextFollowUpAt ? dueState(client.nextFollowUpAt) : null;
  const title = client.currentService?.trim() || client.name;
  const showClient = title !== client.name;
  const rejected = client.approvalState === 'Rejected';
  const days = turnaroundDays(client);

  return (
    <>
      {/* Title with the turnaround on the same line. The SR / quotation number
          that used to sit above it was removed at the user's request. */}
      <div className="flex min-w-0 items-baseline justify-between gap-2">
        <p className="min-w-0 truncate text-[12px] font-semibold leading-tight text-zinc-50" title={title}>
          {title}
        </p>
        <span
          className="shrink-0 text-[10px] leading-tight tabular-nums text-zinc-500"
          title={`Turnaround: ${days} day(s) from lead date to quote submitted`}
        >
          {days}d
        </span>
      </div>
      {showClient && <p className="truncate text-[11px] leading-tight text-zinc-200" title={client.name}>{client.name}</p>}
      {client.address && <p className="truncate text-[10px] leading-tight text-zinc-500" title={client.address}>{client.address}</p>}

      {isLegacyCancelled && <p className="mt-0.5 text-[9px] font-bold uppercase text-zinc-500">Cancelled</p>}


      {rejected && (
        <p className="mt-1 inline-block bg-rose-500/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-rose-600">
          Approval rejected
        </p>
      )}

      {(client.nextFollowUpAt || client.lastFollowUpAt) && (
        <div className="mt-1 flex min-w-0 items-center justify-between gap-1.5 text-[10px] leading-tight">
          <span className="min-w-0 truncate text-zinc-500">
            {client.lastFollowUpAt ? `Last ${shortDate(client.lastFollowUpAt)}` : ''}
          </span>
          {client.nextFollowUpAt && (
            <span
              className={`shrink-0 px-1 py-px font-semibold ${
                followUp === 'overdue'
                  ? 'bg-rose-500/15 text-rose-600'
                  : followUp === 'today'
                    ? 'bg-orange-500/15 text-orange-700'
                    : 'text-zinc-400'
              }`}
              title="Next follow-up"
            >
              Next {shortDate(client.nextFollowUpAt)}
            </span>
          )}
        </div>
      )}
    </>
  );
}

export default function KanbanCard({ client, isLegacyCancelled = false, highlightColor, focus, onClick }: KanbanCardProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: client.id.toString()
  });

  // The profile's Card Colour, if one was chosen (not the name-derived fallback).
  const picked = client.accentColor ? clientAccent(client.name, client.accentColor) : null;
  const accent = picked?.isExplicit ? picked : null;
  const [isHovered, setIsHovered] = useState(false);

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    // Dimmed cards stay draggable and clickable — the strip is a lens, not a filter.
    opacity: isDragging ? 0.4 : focus === 'dim' ? 0.3 : 1
  };

  return (
    <div ref={setNodeRef} style={style} {...attributes} {...listeners}>
      <div
        onClick={onClick}
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
        style={{
          // Tint painted over the white base, so the card stays opaque.
          ...(accent
            ? {
                backgroundImage: `linear-gradient(${isHovered ? accent.fillHover : accent.fill}, ${
                  isHovered ? accent.fillHover : accent.fill
                })`,
                borderColor: accent.border
              }
            : {}),
          // Strip focus: a 2px border in the button's colour. The second pixel
          // is an inset shadow, so the card doesn't grow or overlap its neighbour.
          ...(focus === 'match'
            ? { borderColor: highlightColor ?? '#1b2f4c', boxShadow: `inset 0 0 0 1px ${highlightColor ?? '#1b2f4c'}` }
            : {})
        }}
        className="relative cursor-grab border border-zinc-700 bg-white/95 px-2 py-1.5 transition-colors duration-150 hover:bg-white active:cursor-grabbing"
      >
        <CardBody client={client} isLegacyCancelled={isLegacyCancelled} />
      </div>
    </div>
  );
}
