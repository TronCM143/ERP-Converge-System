import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { apiFetch } from '../../shared/api';
import { formatProductName } from '../../shared/formatProductName';

export interface PickedProduct {
  id: number;
  sku: string;
  productName: string;
  brand: string;
  price: number;
  cost: number | null;
  stockQuantity: number;
}

/* The product cell of an order line: type to search the catalog, pick a
   product, or keep the typed text as a non-catalog item (Odoo lets a line be
   any description). The suggestion list renders in a portal so the table's
   horizontal scroll container can't clip it. */
export default function ProductPicker({
  value,
  disabled,
  onTextChange,
  onPick,
  autoFocus
}: {
  value: string;
  disabled?: boolean;
  onTextChange: (text: string) => void;
  onPick: (product: PickedProduct) => void;
  autoFocus?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<PickedProduct[]>([]);
  const [highlight, setHighlight] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const searchSeq = useRef(0);

  useEffect(() => {
    if (!open) return;
    const term = value.trim();
    if (term.length < 2) {
      setResults([]);
      return;
    }
    const seq = ++searchSeq.current;
    const t = window.setTimeout(async () => {
      try {
        const res = await apiFetch(`/api/products?search=${encodeURIComponent(term)}`);
        if (!res.ok || seq !== searchSeq.current) return;
        const list: PickedProduct[] = await res.json();
        setResults(list.slice(0, 12));
        setHighlight(0);
      } catch {
        /* free text still works */
      }
    }, 200);
    return () => window.clearTimeout(t);
  }, [value, open]);

  useEffect(() => {
    if (!open) return;
    const place = () => inputRef.current && setRect(inputRef.current.getBoundingClientRect());
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [open]);

  const pick = (p: PickedProduct) => {
    onPick(p);
    setOpen(false);
  };

  return (
    <>
      <input
        ref={inputRef}
        value={value}
        disabled={disabled}
        autoFocus={autoFocus}
        onChange={(e) => {
          onTextChange(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (!open || results.length === 0) return;
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setHighlight((h) => Math.min(h + 1, results.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setHighlight((h) => Math.max(h - 1, 0));
          } else if (e.key === 'Enter') {
            e.preventDefault();
            pick(results[highlight]);
          } else if (e.key === 'Escape') {
            setOpen(false);
          }
        }}
        placeholder="Search a product…"
        className="h-8 w-full min-w-0 border border-transparent bg-transparent px-1.5 text-[13px] text-zinc-50 hover:border-zinc-700 focus:border-blue-600 focus:bg-zinc-900 focus:outline-none disabled:hover:border-transparent"
      />
      {open &&
        rect &&
        results.length > 0 &&
        createPortal(
          <ul
            role="listbox"
            className="fixed z-[95] max-h-72 overflow-y-auto border border-zinc-700 bg-zinc-900 shadow-[0_8px_24px_-10px_rgba(27,47,76,0.35)]"
            style={{ top: rect.bottom + 2, left: rect.left, width: Math.max(rect.width, 380) }}
          >
            {results.map((p, i) => (
              <li
                key={p.id}
                role="option"
                aria-selected={i === highlight}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(p);
                }}
                onMouseEnter={() => setHighlight(i)}
                className={`cursor-pointer px-3 py-1.5 ${i === highlight ? 'bg-blue-50' : ''}`}
              >
                <p className="truncate text-[13px] text-zinc-100">{formatProductName(p.productName)}</p>
                <p className="text-[11px] text-zinc-500">
                  {[p.sku, p.brand, `On hand ${p.stockQuantity}`].filter(Boolean).join(' · ')}
                </p>
              </li>
            ))}
          </ul>,
          document.body
        )}
    </>
  );
}
