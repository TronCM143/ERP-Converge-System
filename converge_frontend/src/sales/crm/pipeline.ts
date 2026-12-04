import { ClientSummary } from './ClientFormModal';

/* The CRM pipeline as the board shows it — one definition for the columns,
   their expandable sub-stages and colours, so the board, the cards and the
   reports can't disagree.

   A COLUMN is a real stage (Client.Stage on the server). A SUB-STAGE inside an
   expandable group is NOT a stage: it is where the client's milestone dates put
   it (SiteSurveyCompletedAt, QuoteSubmittedAt, …). Expanding a group only
   changes the view; dropping a card into a sub-column records that milestone
   date if it isn't recorded yet (never overwrites one). */

export type MilestoneKey =
  | 'siteSurveyCompletedAt'
  | 'siteSurveyEndorsedAt'
  | 'engineeringDesignEndorsedAt'
  | 'engineeringDesignCompletedAt'
  | 'rfqBomEndorsedAt'
  | 'rfqBomCompletedAt'
  | 'quoteEndorsedAt'
  | 'quoteSubmittedAt'
  | 'negoReviewStartedAt'
  | 'negoReviewCompletedAt';

export interface SubStage {
  /** Short label for the sub-column header. */
  label: string;
  /** Milestone date that places a card here; null = the group's entry column. */
  milestone: MilestoneKey | null;
}

export type StageCategory = 'sales' | 'engineering' | 'quotation' | 'negotiation' | 'won' | 'lost';

export interface PipelineColumn {
  /** Server stage value. */
  stage: string;
  label: string;
  category: StageCategory;
  /** Present on expandable groups. */
  subs?: SubStage[];
}

export const PIPELINE: PipelineColumn[] = [
  { stage: 'Leads', label: 'Leads', category: 'sales' },
  {
    stage: 'SiteSurvey',
    label: 'Site Survey',
    category: 'engineering',
    subs: [
      { label: 'Site survey', milestone: null },
      { label: 'Completed', milestone: 'siteSurveyCompletedAt' },
      { label: 'Endorsed', milestone: 'siteSurveyEndorsedAt' }
    ]
  },
  {
    stage: 'EngineeringDesign',
    label: "Eng'g Design",
    category: 'engineering',
    subs: [
      { label: 'Endorsed', milestone: 'engineeringDesignEndorsedAt' },
      { label: 'Completed', milestone: 'engineeringDesignCompletedAt' }
    ]
  },
  {
    stage: 'Quote',
    label: 'RFQ / Quote',
    category: 'quotation',
    subs: [
      { label: 'RFQ/BOM endorsed', milestone: 'rfqBomEndorsedAt' },
      { label: 'RFQ/BOM completed', milestone: 'rfqBomCompletedAt' },
      { label: 'Quote endorsed', milestone: 'quoteEndorsedAt' },
      { label: 'Quote submitted', milestone: 'quoteSubmittedAt' }
    ]
  },
  // Dropping here opens the endorse / needs-approval dialog (see the board).
  { stage: 'Endorsed', label: 'Endorsed', category: 'quotation' },
  { stage: 'Started', label: 'Started', category: 'quotation' },
  {
    stage: 'NegoReview',
    label: 'Nego / Review',
    category: 'negotiation',
    subs: [
      { label: 'Started', milestone: 'negoReviewStartedAt' },
      { label: 'Nego / Review', milestone: 'negoReviewCompletedAt' }
    ]
  },
  { stage: 'Followup', label: 'Follow-up', category: 'sales' },
  { stage: 'Won', label: 'Won', category: 'won' },
  { stage: 'Lost', label: 'Lost', category: 'lost' }
];

/* Legacy stage values still accepted by the API, shown in the column that
   replaced them: Proposal/Pending → Nego / Review, Cancelled → Lost, and the
   retired Completed column → Started. Nothing is rewritten in the database. */
export const boardStage = (stage: string) => {
  if (stage === 'Proposal' || stage === 'Pending') return 'NegoReview';
  if (stage === 'Cancelled') return 'Lost';
  if (stage === 'Completed') return 'Started';
  return stage;
};

export const columnFor = (stage: string) => PIPELINE.find((c) => c.stage === boardStage(stage));

/** Which sub-column of its group a card sits in: the furthest milestone reached. */
export function subIndexFor(client: ClientSummary, column: PipelineColumn): number {
  if (!column.subs) return 0;
  for (let i = column.subs.length - 1; i >= 0; i--) {
    const m = column.subs[i].milestone;
    if (m && client[m]) return i;
  }
  return 0;
}

/** "RFQ / Quote · Quote submitted", or just the column label outside groups. */
export function stageDisplay(client: ClientSummary): string {
  const column = columnFor(client.stage);
  if (!column) return client.stage;
  if (!column.subs) return column.label;
  return `${column.label} · ${column.subs[subIndexFor(client, column)].label}`;
}

/* Restrained, one hue per kind of work — used as a thin left edge on cards and
   a small mark on headers, never as a fill. */
export const CATEGORY_COLORS: Record<StageCategory, string> = {
  sales: '#2563eb',
  engineering: '#0f766e',
  quotation: '#e87516',
  negotiation: '#b45309',
  won: '#16a34a',
  lost: '#dc2626'
};

export const categoryColor = (stage: string) => CATEGORY_COLORS[columnFor(stage)?.category ?? 'sales'];

// Server property name for a milestone (the reorder API's `milestone`).
export const milestoneApiName = (m: MilestoneKey) => m.charAt(0).toUpperCase() + m.slice(1);

/* Turnaround in days: from the lead date to the quote being submitted, or —
   until then — to the deal closing, or today. Same rule as the sales report. */
export function turnaroundDays(client: ClientSummary): number {
  const start = Date.parse(client.createdAt);
  const endIso = client.quoteSubmittedAt ?? client.wonAt ?? client.lostAt ?? null;
  const end = endIso ? Date.parse(endIso) : Date.now();
  return Math.max(0, Math.round((end - start) / 86_400_000));
}
