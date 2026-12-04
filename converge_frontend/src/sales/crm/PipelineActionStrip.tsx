import { X } from 'lucide-react';
import {
  ALERT_COLORS,
  compactPeso,
  EXPIRING_WINDOW_DAYS,
  PipelineFocus,
  PipelineStats,
  STALE_AFTER_DAYS
} from './usePipelineStats';

interface PipelineActionStripProps {
  stats: PipelineStats;
  /** False until /api/quotations has answered — the expiry count shows "—" until then. */
  quotesLoaded: boolean;
  active: PipelineFocus | null;
  onToggle: (focus: PipelineFocus) => void;
}

interface StripButton {
  key: PipelineFocus;
  label: string;
  /** Hover text: what the button covers, with the current figures. */
  hint: string;
  /** Dot colour when there is something to act on — the same dot the matching
      deal cards carry, so the strip doubles as the legend. */
  dot: string | null;
}

/* Compact, left-aligned filter buttons above the board. Clicking one rings its
   deals and dims the rest; clicking it again (or Escape) resets. Deliberately
   plain: label only (the counts/values were removed at the user's request —
   they are still in each button's hover text), no coloured bars, and a small
   dot at the top-right when there is something to act on. Figures come from
   usePipelineStats; this file is presentation. */
export default function PipelineActionStrip({ stats, quotesLoaded, active, onToggle }: PipelineActionStripProps) {
  const buttons: StripButton[] = [
    {
      key: 'approval',
      label: 'Awaiting approval',
      hint: `Deals whose newest quotation is waiting for sign-off (${stats.approval.count}${
        stats.approval.count > 0 ? ` · ${compactPeso(stats.approval.value)}` : ''
      })`,
      dot: stats.approval.count > 0 ? ALERT_COLORS.approval : null
    },
    {
      key: 'expiring',
      label: 'Expiring quotes',
      hint: `Open quotes expiring within ${EXPIRING_WINDOW_DAYS} days (${stats.expiring.soon}) or already expired (${stats.expiring.expired})`,
      dot: quotesLoaded && stats.expiring.count > 0 ? ALERT_COLORS.expiring : null
    },
    {
      key: 'stale',
      label: 'Stale deals',
      hint: `Open deals with no activity in ${STALE_AFTER_DAYS}+ days (${stats.stale.count})`,
      dot: stats.stale.count > 0 ? ALERT_COLORS.stale : null
    },
    {
      key: 'open',
      label: 'Open pipeline',
      hint: `${stats.open.count} open ${stats.open.count === 1 ? 'deal' : 'deals'} (not Won / Lost) · ${compactPeso(stats.open.value)}`,
      dot: null
    }
  ];

  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Pipeline focus">
      {buttons.map((b) => {
        const isActive = active === b.key;
        return (
          <button
            key={b.key}
            type="button"
            aria-pressed={isActive}
            onClick={() => onToggle(b.key)}
            title={isActive ? 'Click again to show all deals' : b.hint}
            className={`relative inline-flex h-8 items-center gap-2 border pl-2.5 pr-3.5 transition-colors duration-150 ${
              isActive ? 'border-zinc-50 bg-zinc-800' : 'border-zinc-700 bg-zinc-900 hover:bg-zinc-950'
            }`}
          >
            <span className="whitespace-nowrap text-[10px] font-bold uppercase tracking-[0.08em] text-zinc-400">
              {b.label}
            </span>
            {isActive && <X className="h-3 w-3 shrink-0 text-zinc-400" aria-hidden="true" />}
            {b.dot && (
              <span
                className="absolute right-1 top-1 h-1.5 w-1.5"
                // Round on purpose: rounded-full is squared app-wide (tailwind config).
                style={{ backgroundColor: b.dot, borderRadius: 9999 }}
                aria-hidden="true"
              />
            )}
          </button>
        );
      })}
    </div>
  );
}
