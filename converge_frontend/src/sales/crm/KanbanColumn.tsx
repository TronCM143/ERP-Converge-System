import React from 'react';
import { useDroppable } from '@dnd-kit/core';

interface KanbanColumnProps {
  /** Drag-and-drop target id: a stage ("Quote") or a sub-column ("Quote::2"). */
  droppableId: string;
  /** Top header row (stage / group title). Omitted for the sub-columns of an
      expanded group, whose title row is drawn once across all of them. */
  header?: React.ReactNode;
  /** Second header row: the sub-stage name inside an expanded group. */
  subHeader?: React.ReactNode;
  /** Draw the second row even without a label, so card tops line up with the
      sub-columns of any expanded group on the board. */
  showSubRow?: boolean;
  /** Rightmost column — drops the header's trailing divider. */
  isLast?: boolean;
  children: React.ReactNode;
}

/* One droppable column of the pipeline board: a plain stage, a collapsed
   group, or one sub-column of an expanded group.

   Only the header rows carry chrome (fill, bottom rule, divider between
   columns); the card area is unframed. Headers are fixed-height so every
   column's first card starts at the same line whatever mix of collapsed and
   expanded groups is showing. Columns size to their own contents. */
export const COLUMN_HEADER_H = 'h-8';
export const SUB_HEADER_H = 'h-[26px]';

export default function KanbanColumn({ droppableId, header, subHeader, showSubRow, isLast, children }: KanbanColumnProps) {
  const { setNodeRef, isOver } = useDroppable({ id: droppableId });
  const divider = isLast ? '' : 'border-r';

  return (
    <div
      ref={setNodeRef}
      className={`flex min-h-[120px] min-w-0 flex-col self-start transition-colors duration-150 ${
        // Drop target feedback: a wash rather than a border change, so the
        // column edges don't shift while a card is being dragged over them.
        isOver ? 'bg-zinc-800/40' : ''
      }`}
    >
      {header !== undefined && (
        <div className={`flex ${COLUMN_HEADER_H} items-center justify-center border-b border-zinc-700 bg-zinc-950/90 px-2 ${divider}`}>
          {header}
        </div>
      )}
      {(subHeader !== undefined || showSubRow) && (
        <div
          className={`flex ${SUB_HEADER_H} items-center justify-center border-b border-zinc-700 px-1.5 ${divider} ${
            subHeader !== undefined ? 'bg-zinc-900/90' : 'bg-zinc-950/40'
          }`}
        >
          {subHeader !== undefined && (
            <span className="truncate text-[9px] font-semibold uppercase tracking-[0.04em] text-zinc-400">{subHeader}</span>
          )}
        </div>
      )}

      {/* gap-px: cards sit one hairline apart so the column reads as a stack. */}
      <div className="flex flex-col gap-px p-1">{children}</div>
    </div>
  );
}
