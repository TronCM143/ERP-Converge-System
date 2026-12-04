import { useEffect, useRef, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { Download, FileSpreadsheet, FileText, Presentation } from 'lucide-react';
import { apiErrorMessage, apiFetch } from '../../shared/api';
import PdfPreview from '../../shared/PdfPreview';

/* The project list's two output buttons, side by side:

   EXPORT — the project tracker as a styled Excel workbook (colour-coded column
   groups, formatted dates and money, totals) or the same table as a PDF.
   REPORT — a slide-deck PDF for presenting: KPIs, monthly trend, pipeline, won
   vs lost, top sales, largest clients, new clients, approved projects, pending
   work and the project list.

   Both are generated server-side (/api/reports/*) for a date range. PDFs open in
   the preview first, like every other PDF in the app; the Excel file downloads
   on click (there is nothing to preview in a spreadsheet). */

type Preset = 'thisMonth' | 'lastMonth' | 'thisQuarter' | 'ytd' | 'last12' | 'custom';

const PRESETS: [Preset, string][] = [
  ['thisMonth', 'This month'],
  ['lastMonth', 'Last month'],
  ['thisQuarter', 'This quarter'],
  ['ytd', 'Year to date'],
  ['last12', 'Last 12 months']
];

const key = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function presetRange(p: Preset): { from: string; to: string } {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  switch (p) {
    case 'thisMonth':
      return { from: key(new Date(y, m, 1)), to: key(now) };
    case 'lastMonth':
      return { from: key(new Date(y, m - 1, 1)), to: key(new Date(y, m, 0)) };
    case 'thisQuarter':
      return { from: key(new Date(y, Math.floor(m / 3) * 3, 1)), to: key(now) };
    case 'last12':
      return { from: key(new Date(y, m - 11, 1)), to: key(now) };
    default:
      return { from: key(new Date(y, 0, 1)), to: key(now) };
  }
}

function RangePicker({
  preset,
  from,
  to,
  onPreset,
  onFrom,
  onTo
}: {
  preset: Preset;
  from: string;
  to: string;
  onPreset: (p: Preset) => void;
  onFrom: (v: string) => void;
  onTo: (v: string) => void;
}) {
  return (
    <>
      <p className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.1em] text-zinc-500">Period</p>
      <div className="mb-2 flex flex-wrap gap-1">
        {PRESETS.map(([value, label]) => (
          <button
            key={value}
            type="button"
            onClick={() => onPreset(value)}
            className={`border px-2 py-0.5 text-[11px] font-semibold transition-colors ${
              preset === value
                ? 'border-blue-600 bg-blue-50 text-blue-700'
                : 'border-zinc-700 text-zinc-400 hover:text-zinc-100'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-[11px] text-zinc-500">
          From
          <input
            type="date"
            value={from}
            max={to || undefined}
            onChange={(e) => onFrom(e.target.value)}
            className="mt-1 w-full border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-200 focus:border-blue-600 focus:outline-none"
          />
        </label>
        <label className="text-[11px] text-zinc-500">
          To
          <input
            type="date"
            value={to}
            min={from || undefined}
            onChange={(e) => onTo(e.target.value)}
            className="mt-1 w-full border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-200 focus:border-blue-600 focus:outline-none"
          />
        </label>
      </div>
    </>
  );
}

function useRange(initial: Preset) {
  const [preset, setPreset] = useState<Preset>(initial);
  const [range, setRange] = useState(() => presetRange(initial));
  return {
    preset,
    from: range.from,
    to: range.to,
    query: `from=${range.from}&to=${range.to}`,
    onPreset: (p: Preset) => {
      setPreset(p);
      setRange(presetRange(p));
    },
    onFrom: (v: string) => {
      setPreset('custom');
      setRange((r) => ({ ...r, from: v }));
    },
    onTo: (v: string) => {
      setPreset('custom');
      setRange((r) => ({ ...r, to: v }));
    }
  };
}

const panelCls = 'absolute right-0 top-full z-30 mt-2 w-[300px] max-w-[calc(100vw-2rem)] border border-zinc-700 bg-zinc-900 p-3 shadow-xl';
const actionCls =
  'inline-flex flex-1 items-center justify-center gap-1.5 border px-2 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50';

export default function ReportMenus() {
  const [open, setOpen] = useState<'export' | 'report' | null>(null);
  const exportRange = useRange('ytd');
  const reportRange = useRange('thisMonth');
  const [preview, setPreview] = useState<{ src: string; fileName: string; title: string } | null>(null);
  const [isDownloading, setIsDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  // Click-away closes whichever popover is open.
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(null);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);

  const downloadExcel = async () => {
    setIsDownloading(true);
    setError(null);
    try {
      const res = await apiFetch(`/api/reports/projects.xlsx?${exportRange.query}`);
      if (!res.ok) {
        setError(apiErrorMessage(await res.json().catch(() => null), 'Could not build the Excel file.'));
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `Converge-Projects-${exportRange.from}-to-${exportRange.to}.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setOpen(null);
    } catch {
      setError('Could not build the Excel file.');
    } finally {
      setIsDownloading(false);
    }
  };

  const btnCls = (active: boolean) =>
    `inline-flex items-center gap-1.5 px-3 py-2 text-sm font-semibold transition-colors ${
      active ? 'text-zinc-50' : 'text-zinc-200 hover:text-zinc-50'
    }`;

  return (
    <div className="flex items-center" ref={rootRef}>
      {/* Export */}
      <div className="relative">
        <button type="button" onClick={() => setOpen((o) => (o === 'export' ? null : 'export'))} className={btnCls(open === 'export')}>
          <Download className="h-4 w-4" /> Export
        </button>
        {open === 'export' && (
          <div className={panelCls}>
            <RangePicker {...exportRange} />
            <p className="mt-2 text-[11px] text-zinc-500">
              The full project tracker — 35 columns in colour-coded groups, by quotation date.
            </p>
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                disabled={isDownloading}
                onClick={() => void downloadExcel()}
                className={`${actionCls} border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700`}
              >
                <FileSpreadsheet className="h-3.5 w-3.5" /> {isDownloading ? 'Building…' : 'Excel (.xlsx)'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPreview({
                    src: `/api/reports/projects.pdf?${exportRange.query}`,
                    fileName: `Converge-Projects-${exportRange.from}-to-${exportRange.to}.pdf`,
                    title: 'Project list'
                  });
                  setOpen(null);
                }}
                className={`${actionCls} border-zinc-600 text-zinc-200 hover:bg-zinc-800`}
              >
                <FileText className="h-3.5 w-3.5" /> PDF
              </button>
            </div>
            {error && <p className="mt-2 text-[11px] text-rose-600">{error}</p>}
          </div>
        )}
      </div>

      {/* Report */}
      <div className="relative">
        <button type="button" onClick={() => setOpen((o) => (o === 'report' ? null : 'report'))} className={btnCls(open === 'report')}>
          <Presentation className="h-4 w-4" /> Report
        </button>
        {open === 'report' && (
          <div className={panelCls}>
            <RangePicker {...reportRange} />
            <p className="mt-2 text-[11px] leading-snug text-zinc-500">
              A presentation PDF: summary KPIs, monthly trend, pipeline, won vs lost, top sales, largest clients, new
              clients, approved projects, pending work and the project list.
            </p>
            <button
              type="button"
              onClick={() => {
                setPreview({
                  src: `/api/reports/sales-presentation.pdf?${reportRange.query}`,
                  fileName: `Converge-Sales-Report-${reportRange.from}-to-${reportRange.to}.pdf`,
                  title: 'Sales report'
                });
                setOpen(null);
              }}
              className={`${actionCls} mt-3 w-full border-orange-500 bg-orange-500 text-white hover:bg-orange-600`}
            >
              <Presentation className="h-3.5 w-3.5" /> Generate report
            </button>
          </div>
        )}
      </div>

      <AnimatePresence>
        {preview && (
          <PdfPreview
            src={preview.src}
            fileName={preview.fileName}
            title={preview.title}
            emphasizeDownload
            onClose={() => setPreview(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
