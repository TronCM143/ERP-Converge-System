import { ReactNode, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Download, Printer, X } from 'lucide-react';
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { apiFetch } from './api';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

/* Preview a server-generated PDF before anything is saved or sent.

   Pages are drawn onto <canvas> with pdf.js instead of handing the file to the
   browser in an <iframe>. That is the whole point of this component: a browser
   set to "download PDFs instead of opening them" (a Chrome/Edge setting, and
   the default wherever the built-in viewer is unavailable) treats a PDF in an
   iframe as a download — so the old preview saved a file the moment it OPENED,
   before anyone chose to. Rendering the pages ourselves means the browser never
   sees a PDF document, and the ONLY way a file reaches disk is the Download
   button in this bar.

   Print works the same way: the rendered pages are printed as images from a
   hidden frame, so printing never routes through the PDF viewer either. */
export default function PdfPreview({
  src,
  fileName,
  title,
  subtitle,
  onClose,
  actions,
  emphasizeDownload = false,
  inline = false,
  closeOnEscape = true,
  onDownloaded
}: {
  /** API path that returns the PDF, e.g. /api/quotations/12/pdf. */
  src: string;
  fileName: string;
  title: string;
  subtitle?: string;
  onClose: () => void;
  /** Extra buttons for the top bar (e.g. "Send by email"), shown before Download. */
  actions?: ReactNode;
  /** Opened from a Download button: make Download the primary action. */
  emphasizeDownload?: boolean;
  /** Embedded in another screen rather than a full-screen overlay. */
  inline?: boolean;
  /** Off while a dialog is stacked on top, so Escape closes only that dialog. */
  closeOnEscape?: boolean;
  onDownloaded?: () => void;
}) {
  const [blob, setBlob] = useState<Blob | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const pagesRef = useRef<HTMLDivElement>(null);

  // Fetch + render. Each page becomes a canvas appended to the scroll area.
  useEffect(() => {
    let cancelled = false;
    let doc: pdfjs.PDFDocumentProxy | null = null;
    const container = pagesRef.current;

    void (async () => {
      try {
        setError(null);
        const res = await apiFetch(src);
        if (!res.ok) throw new Error(`Preview failed with ${res.status}`);
        const data = await res.blob();
        if (cancelled) return;
        setBlob(data);

        doc = await pdfjs.getDocument({ data: new Uint8Array(await data.arrayBuffer()), isEvalSupported: false }).promise;
        if (cancelled || !container) return;
        setPageCount(doc.numPages);

        // Fit the page width to the column (max 900px), sharp on HiDPI screens.
        const cssWidth = Math.min(container.clientWidth - 32, 900);
        const dpr = window.devicePixelRatio || 1;
        container.replaceChildren();

        for (let n = 1; n <= doc.numPages; n++) {
          const page = await doc.getPage(n);
          if (cancelled) return;
          const base = page.getViewport({ scale: 1 });
          const viewport = page.getViewport({ scale: (cssWidth / base.width) * dpr });
          const canvas = document.createElement('canvas');
          canvas.width = Math.floor(viewport.width);
          canvas.height = Math.floor(viewport.height);
          // Drawn at device resolution, displayed at CSS width; max-width keeps
          // a page inside the column if the window is narrowed afterwards.
          canvas.style.cssText = `width:${cssWidth}px;max-width:100%;height:auto;background:#fff;box-shadow:0 4px 18px -6px rgba(15,35,64,.35);`;
          canvas.setAttribute('aria-label', `Page ${n} of ${doc.numPages}`);
          container.appendChild(canvas);
          await page.render({ canvasContext: canvas.getContext('2d')!, viewport }).promise;
        }
      } catch (err) {
        console.error('Failed to render PDF preview:', err);
        if (!cancelled) setError('Could not load the preview.');
      }
    })();

    return () => {
      cancelled = true;
      void doc?.destroy();
      container?.replaceChildren();
    };
  }, [src]);

  useEffect(() => {
    if (!closeOnEscape) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, closeOnEscape]);

  // The one place a file is saved: an explicit click on Download.
  const handleDownload = () => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    onDownloaded?.();
  };

  const handlePrint = () => {
    const canvases = [...(pagesRef.current?.querySelectorAll('canvas') ?? [])];
    if (canvases.length === 0) return;
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
    document.body.appendChild(frame);
    const d = frame.contentDocument!;
    d.open();
    d.write(
      `<!doctype html><title>${fileName}</title><style>@page{margin:0}body{margin:0}img{display:block;width:100%;page-break-after:always}img:last-child{page-break-after:auto}</style>` +
        canvases.map((c) => `<img src="${c.toDataURL('image/png')}">`).join('')
    );
    d.close();
    const imgs = [...d.images];
    void Promise.all(imgs.map((img) => (img.complete ? Promise.resolve() : new Promise((r) => (img.onload = r))))).then(() => {
      frame.contentWindow?.focus();
      frame.contentWindow?.print();
      window.setTimeout(() => frame.remove(), 1000);
    });
  };

  const ready = !!blob && pageCount > 0 && !error;
  const secondary =
    'inline-flex items-center gap-1.5 border border-zinc-700 px-3 py-1.5 text-[12px] text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-zinc-50 disabled:opacity-40';
  const primary =
    'inline-flex items-center gap-1.5 border border-orange-500 bg-orange-500 px-3 py-1.5 text-[12px] font-medium text-white transition-colors hover:bg-orange-600 disabled:opacity-50';

  return (
    <motion.div
      className={inline ? 'flex min-h-0 flex-1 flex-col' : 'fixed inset-0 z-[80] bg-zinc-50/40'}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
    >
      <motion.div
        className={inline ? 'flex min-h-0 flex-1 flex-col bg-zinc-950' : 'absolute inset-0 flex flex-col bg-zinc-950'}
        initial={{ opacity: 0, y: 16, scale: 0.99 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 10, scale: 0.99 }}
        transition={{ type: 'spring', stiffness: 320, damping: 30 }}
        role={inline ? undefined : 'dialog'}
        aria-modal={inline ? undefined : true}
        aria-label={title}
      >
        {/* Top bar: title left, every action right. Wraps rather than
            overlapping when the window is narrow. */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-zinc-800 px-4 py-2">
          <div className="min-w-0">
            <h2 className="truncate text-[15px] font-bold text-zinc-50">{title}</h2>
            <p className="text-[11px] text-zinc-500">
              {subtitle ?? 'Nothing is saved until you click Download.'}
              {pageCount > 1 ? ` · ${pageCount} pages` : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {actions}
            <button
              type="button"
              onClick={handleDownload}
              disabled={!ready}
              className={emphasizeDownload ? primary : secondary}
            >
              <Download className="h-3.5 w-3.5" /> Download PDF
            </button>
            <button type="button" onClick={handlePrint} disabled={!ready} className={secondary}>
              <Printer className="h-3.5 w-3.5" /> Print
            </button>
            {!inline && (
              <>
                <span className="mx-0.5 h-4 w-px bg-zinc-700" aria-hidden="true" />
                <button
                  type="button"
                  onClick={onClose}
                  title="Close"
                  aria-label="Close preview"
                  className="p-2 text-zinc-400 transition-colors hover:text-zinc-50"
                >
                  <X className="h-5 w-5" />
                </button>
              </>
            )}
          </div>
        </div>

        {/* Pages scroll here, centred on a grey desk. */}
        <div className="min-h-0 flex-1 overflow-auto bg-zinc-800">
          {error ? (
            <p className="p-10 text-center text-[13px] text-red-600">{error}</p>
          ) : (
            !ready && <p className="p-10 text-center text-[13px] italic text-zinc-500">Rendering the document…</p>
          )}
          <div ref={pagesRef} className="flex flex-col items-center gap-4 px-4 py-4" />
        </div>
      </motion.div>
    </motion.div>
  );
}
