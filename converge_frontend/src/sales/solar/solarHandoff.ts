import type { SetupPrice, SolarSetup } from './solarMath';

/* Hand-off from the solar calculator to the quotation generator.

   The calculator sizes a package (panels, inverter, battery); "Create
   quotation" stores it here and opens the generator, which turns each part
   into a product line. Client, project name and every other detail are left
   for the salesperson to fill in — only the product list is pre-filled.

   sessionStorage, not the URL: it is a few objects of structured data, and it
   should not survive the browser tab or be bookmarkable. Read once (take) so a
   later visit to the generator doesn't refill an old package. */

export type SolarPartKind = 'panel' | 'inverter' | 'battery';

export interface SolarHandoffItem {
  kind: SolarPartKind;
  /** What the line says when no catalog product matches. */
  description: string;
  quantity: number;
  unit: string;
  /** The calculator's estimated unit price; a catalog match replaces it. */
  unitPrice?: number;
  spec: { watts?: number; kw?: number; inverterType?: 'on-grid' | 'hybrid' | 'off-grid'; kwh?: number };
}

export interface SolarHandoff {
  setupName: string;
  items: SolarHandoffItem[];
  createdAt: number;
}

const KEY = 'converge_solar_handoff';
const MAX_AGE_MS = 60 * 60 * 1000;

export function buildHandoff(
  setup: SolarSetup,
  panelWatts: number,
  batteryModuleKwh: number,
  price: SetupPrice
): SolarHandoff {
  const inverterType = setup.inverterType.toLowerCase().startsWith('hybrid')
    ? 'hybrid'
    : setup.inverterType.toLowerCase().startsWith('off')
      ? 'off-grid'
      : 'on-grid';
  const items: SolarHandoffItem[] = [
    {
      kind: 'panel',
      description: `Solar panel ${panelWatts}W monocrystalline`,
      quantity: setup.panels,
      unit: 'pcs',
      unitPrice: price.panelUnit,
      spec: { watts: panelWatts }
    },
    {
      kind: 'inverter',
      description: `${setup.inverterKw}kW ${inverterType} solar inverter`,
      quantity: 1,
      unit: 'unit',
      unitPrice: price.inverterUnit,
      spec: { kw: setup.inverterKw, inverterType }
    }
  ];
  if (setup.batteryModules > 0) {
    items.push({
      kind: 'battery',
      description: `LiFePO4 battery ${batteryModuleKwh}kWh (51.2V 100Ah)`,
      quantity: setup.batteryModules,
      unit: 'pcs',
      unitPrice: price.batteryUnit,
      spec: { kwh: batteryModuleKwh }
    });
  }
  return { setupName: setup.name, items, createdAt: Date.now() };
}

export function saveHandoff(h: SolarHandoff) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(h));
  } catch {
    /* storage unavailable — the generator just opens empty */
  }
}

/** Reads and clears the pending package; null if none or older than an hour. */
export function takeHandoff(): SolarHandoff | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    if (!raw) return null;
    const h = JSON.parse(raw) as SolarHandoff;
    return Date.now() - h.createdAt <= MAX_AGE_MS && Array.isArray(h.items) ? h : null;
  } catch {
    return null;
  }
}

/* Strict catalog matching — the same rule the AI quotation generator follows:
   a line is matched only when the product is unmistakably that part at that
   rating, otherwise it stays "not in catalog" for the salesperson to resolve.
   A 110 W panel is NOT a 550 W panel, and an inverter aircon is not an
   inverter. Guessing here would put the wrong item and price on a quotation. */
interface CatalogProduct {
  id: number;
  category: string;
  subcategory?: string | null;
  productName: string;
  specs?: string | null;
  price: number;
  isActive?: boolean;
}

const norm = (s: string) => s.toLowerCase().replace(/_/g, ' ');
const hasRating = (text: string, value: number, unit: string) => {
  // "550w", "550 w", "power_output=550w" — but not "5500w" or "1550w".
  const v = String(value).replace('.', '[._]');
  return new RegExp(`(^|[^0-9.])${v}\\s?${unit}(?![a-z0-9])`).test(text);
};

export function matchSolarItem<T extends CatalogProduct>(item: SolarHandoffItem, products: T[]): T | null {
  const candidates = products.filter((p) => {
    if (p.isActive === false) return false;
    const text = norm(`${p.productName} ${p.specs ?? ''} ${p.subcategory ?? ''} ${p.category}`);
    /* Whole systems and solar-powered devices mention panels, inverters and
       batteries in their names ("30 kW Hybrid Solar System Package • 36 pcs
       Solar Panels 620W • 30kW Hybrid Inverter…", "solar street light with
       100W panel"), but they are not the part. Never match a component to them. */
    if (/package|bundle|\bkit\b|\bset\b|system/.test(text) && !/battery management/.test(text)) return false;
    if (/street ?light|flood ?light|\blamp\b|bollard|camera|cctv|lantern/.test(text)) return false;
    switch (item.kind) {
      case 'panel':
        return /solar/.test(text) && /panel|module/.test(text) && hasRating(text, item.spec.watts!, 'w');
      case 'inverter': {
        if (!/inverter/.test(text) || /air ?con|aircon|air condition|split type|refrigerat/.test(text)) return false;
        if (!hasRating(text, item.spec.kw!, 'kw')) return false;
        const t = item.spec.inverterType;
        if (t === 'hybrid') return /hybrid/.test(text);
        if (t === 'off-grid') return /off ?-?grid/.test(text);
        return /on ?-?grid|grid ?-?tie|ongrid/.test(text);
      }
      case 'battery':
        return /lifepo|lithium/.test(text) && /batter/.test(text) && hasRating(text, item.spec.kwh!, 'kwh');
    }
  });
  // Several equally exact matches: the cheapest is the sensible default; the
  // line can still be switched in the generator.
  return candidates.sort((a, b) => a.price - b.price)[0] ?? null;
}
