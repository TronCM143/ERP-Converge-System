import { useEffect, useRef, useState } from 'react';
import { PenLine, X } from 'lucide-react';

/* One signature block of the purchase order — Prepared by / Noted by /
   Approved by, as on the company's Odoo form: a name, and a signature drawn
   with the mouse or a finger (saved as a PNG data URL, printed on the PDF). */
export default function SignatureBlock({
  label,
  name,
  signature,
  disabled,
  onChange
}: {
  label: string;
  name: string;
  signature: string | null;
  disabled?: boolean;
  onChange: (name: string, signature: string | null) => void;
}) {
  const [drawing, setDrawing] = useState(false);

  return (
    <div className="grid grid-cols-[110px_minmax(0,1fr)] items-start gap-3">
      <p className="pt-2 text-[13px] font-semibold text-zinc-200">{label}:</p>
      <div className="min-w-0">
        <button
          type="button"
          disabled={disabled}
          onClick={() => setDrawing(true)}
          className="group relative grid h-24 w-full max-w-[480px] place-items-center border border-zinc-700 bg-zinc-900 transition-colors enabled:hover:border-blue-600 disabled:cursor-default"
          title={disabled ? undefined : signature ? 'Redraw the signature' : 'Draw a signature'}
        >
          {signature ? (
            <img src={signature} alt={`${label} signature`} className="max-h-20 max-w-[90%] object-contain" />
          ) : (
            <span className="inline-flex items-center gap-1.5 text-[12px] uppercase tracking-wide text-zinc-500">
              <PenLine className="h-3.5 w-3.5" /> Signature
            </span>
          )}
        </button>
        <input
          value={name}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value, signature)}
          placeholder="Name"
          className="mt-1 h-8 w-full max-w-[480px] border-b border-zinc-700 bg-transparent px-1 text-[13px] text-zinc-50 focus:border-blue-600 focus:outline-none disabled:text-zinc-300"
        />
      </div>
      {drawing && (
        <SignaturePadDialog
          label={label}
          onCancel={() => setDrawing(false)}
          onClear={() => {
            onChange(name, null);
            setDrawing(false);
          }}
          onSave={(png) => {
            onChange(name, png);
            setDrawing(false);
          }}
        />
      )}
    </div>
  );
}

function SignaturePadDialog({
  label,
  onCancel,
  onClear,
  onSave
}: {
  label: string;
  onCancel: () => void;
  onClear: () => void;
  onSave: (png: string) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawingRef = useRef(false);
  const [hasInk, setHasInk] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = canvas.offsetWidth * ratio;
    canvas.height = canvas.offsetHeight * ratio;
    const ctx = canvas.getContext('2d')!;
    ctx.scale(ratio, ratio);
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#1b2f4c';
  }, []);

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-zinc-50/40 p-6" onClick={onCancel}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${label} signature`}
        className="w-full max-w-lg border border-zinc-700 bg-zinc-900 shadow-[0_16px_48px_-12px_rgba(15,35,64,0.22)]"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === 'Escape' && onCancel()}
      >
        <div className="flex items-center justify-between border-b border-zinc-700 px-5 py-3">
          <h2 className="text-[14px] font-bold text-zinc-50">{label} — draw the signature</h2>
          <button type="button" aria-label="Close" onClick={onCancel} className="p-1 text-zinc-400 hover:text-zinc-50" autoFocus>
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="p-5">
          <canvas
            ref={canvasRef}
            className="h-44 w-full touch-none border border-dashed border-zinc-600 bg-white"
            onPointerDown={(e) => {
              const ctx = e.currentTarget.getContext('2d')!;
              const p = point(e);
              drawingRef.current = true;
              e.currentTarget.setPointerCapture(e.pointerId);
              ctx.beginPath();
              ctx.moveTo(p.x, p.y);
            }}
            onPointerMove={(e) => {
              if (!drawingRef.current) return;
              const ctx = e.currentTarget.getContext('2d')!;
              const p = point(e);
              ctx.lineTo(p.x, p.y);
              ctx.stroke();
              setHasInk(true);
            }}
            onPointerUp={() => {
              drawingRef.current = false;
            }}
          />
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-zinc-700 px-5 py-3">
          <button type="button" onClick={onClear} className="text-[12px] text-zinc-400 underline underline-offset-2 hover:text-rose-600">
            Remove signature
          </button>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onCancel}
              className="border border-zinc-700 bg-zinc-900 px-4 py-2 text-[12px] font-bold uppercase tracking-wide text-zinc-200 hover:bg-zinc-800"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!hasInk}
              onClick={() => canvasRef.current && onSave(canvasRef.current.toDataURL('image/png'))}
              className="border border-orange-500 bg-orange-500 px-4 py-2 text-[12px] font-bold uppercase tracking-wide text-white hover:bg-orange-600 disabled:opacity-50"
            >
              Use signature
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
