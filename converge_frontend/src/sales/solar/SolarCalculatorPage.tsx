import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../app/AuthContext';
import { roleHome } from '../../app/roleHome';
import {
  AlertTriangle,
  ArrowLeft,
  BatteryCharging,
  ChevronDown,
  FileText,
  LayoutGrid,
  Plus,
  RotateCcw,
  Sun,
  Trash2,
  Zap
} from 'lucide-react';
import {
  APPLIANCE_PRESETS,
  Appliance,
  Assumptions,
  BATTERY_MODULE_KWH,
  buildSetups,
  connectedLoadW,
  DEFAULT_ASSUMPTIONS,
  DEFAULT_PART_PRICES,
  DEFAULT_RATE_PER_KWH,
  monthlyKwh,
  rateFromBill,
  setupPrice,
  weeklyKwh,
  WEEKS_PER_MONTH
} from './solarMath';
import { buildHandoff, saveHandoff } from './solarHandoff';

/* Solar calculator — public: anyone can open /solarCalculator without signing
   in (see App.tsx), so it must never call the API or show company data.

   1. The customer's appliances (what, how many, how long) and their latest
      electricity bill go in on the left.
   2. The right column turns that into energy and a bill, per week or per
      month, using the bill's own ₱/kWh when one is entered.
   3. Below, the applicable solar setups are sized from the usage.

   Everything is computed in the browser; nothing is saved to the server. The
   current inputs are remembered in this browser only, so an interrupted
   estimate is still there when the page is reopened. */

type Period = 'week' | 'month';
type Basis = 'bill' | 'estimate';

interface SavedState {
  appliances: Appliance[];
  billAmount: string;
  billKwh: string;
  manualRate: string;
  basis: Basis;
  assumptions: Assumptions;
}

const STORAGE_KEY = 'converge_solar_calculator';

const newId = () => Math.random().toString(36).slice(2, 10);

const fromPreset = (name: string): Appliance => {
  const p = APPLIANCE_PRESETS.find((x) => x.name === name)!;
  return { id: newId(), ...p };
};

const STARTER: Appliance[] = ['LED bulb', 'Electric fan', 'Refrigerator (inverter)', 'TV 43" LED', 'Rice cooker'].map(
  fromPreset
);

function loadSaved(): SavedState | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as SavedState) : null;
  } catch {
    return null;
  }
}

const peso = (n: number) =>
  `₱${n.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const kwh = (n: number) => `${n.toLocaleString('en-PH', { maximumFractionDigits: n < 10 ? 2 : 1 })} kWh`;
const num = (v: string) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
};

const cardCls = 'border border-zinc-700 bg-zinc-900';
const labelCls = 'text-[10px] font-bold uppercase tracking-[0.1em] text-zinc-500';
const inputCls =
  'h-8 w-full border border-zinc-700 bg-zinc-900 px-2 text-[13px] text-zinc-50 tabular-nums placeholder:text-zinc-500 focus:border-blue-600 focus:outline-none';

export default function SolarCalculatorPage() {
  const navigate = useNavigate();
  // Optional: the page works signed out. Signed-in staff just get a way back.
  const { isAuthenticated, role } = useAuth();
  const saved = useMemo(loadSaved, []);
  const [appliances, setAppliances] = useState<Appliance[]>(saved?.appliances ?? STARTER);
  const [billAmount, setBillAmount] = useState(saved?.billAmount ?? '');
  const [billKwh, setBillKwh] = useState(saved?.billKwh ?? '');
  const [manualRate, setManualRate] = useState(saved?.manualRate ?? String(DEFAULT_RATE_PER_KWH));
  const [basis, setBasis] = useState<Basis>(saved?.basis ?? 'bill');
  /* Peak sun hours is no longer editable, so a value saved by an older version
     of the page is reset to the default rather than silently still applied. */
  const [assumptions, setAssumptions] = useState<Assumptions>({
    ...DEFAULT_ASSUMPTIONS,
    ...(saved?.assumptions ?? {}),
    peakSunHours: DEFAULT_ASSUMPTIONS.peakSunHours
  });
  const [period, setPeriod] = useState<Period>('month');
  const [showAssumptions, setShowAssumptions] = useState(false);

  // Remember the inputs in this browser (best-effort; private windows may refuse).
  useEffect(() => {
    try {
      const state: SavedState = { appliances, billAmount, billKwh, manualRate, basis, assumptions };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      /* not persisted; the page still works */
    }
  }, [appliances, billAmount, billKwh, manualRate, basis, assumptions]);

  // ── Derived figures ──
  const billRate = rateFromBill(num(billAmount), num(billKwh));
  const rate = billRate ?? Math.max(0, num(manualRate));
  const billMonthlyKwh = num(billKwh);

  const rows = appliances.map((a) => {
    const energy = period === 'week' ? weeklyKwh(a) : monthlyKwh(a);
    return { a, energy, cost: energy * rate };
  });
  const totalEnergy = rows.reduce((s, r) => s + r.energy, 0);
  const totalCost = totalEnergy * rate;
  const estimateMonthly = appliances.reduce((s, a) => s + monthlyKwh(a), 0);
  const connectedW = connectedLoadW(appliances);

  // How much of the real bill the listed appliances explain.
  const coverage = billMonthlyKwh > 0 ? estimateMonthly / billMonthlyKwh : null;
  const billInPeriod = billMonthlyKwh > 0 ? (period === 'week' ? billMonthlyKwh / WEEKS_PER_MONTH : billMonthlyKwh) : 0;

  // Size from the bill when there is one (it is measured), else the estimate.
  const effectiveBasis: Basis = basis === 'bill' && billMonthlyKwh > 0 ? 'bill' : 'estimate';
  const sizingKwh = effectiveBasis === 'bill' ? billMonthlyKwh : estimateMonthly;
  const setups = buildSetups(sizingKwh, connectedW, rate, assumptions);

  // ── Mutations ──
  const update = (id: string, patch: Partial<Appliance>) =>
    setAppliances((prev) => prev.map((a) => (a.id === id ? { ...a, ...patch } : a)));

  const addBlank = () =>
    setAppliances((prev) => [...prev, { id: newId(), name: '', watts: 0, qty: 1, hoursPerDay: 1, daysPerWeek: 7 }]);

  const resetAll = () => {
    if (!window.confirm('Clear all appliances and the bill, and start a new estimate?')) return;
    setAppliances(STARTER.map((a) => ({ ...a, id: newId() })));
    setBillAmount('');
    setBillKwh('');
    setManualRate(String(DEFAULT_RATE_PER_KWH));
    setBasis('bill');
    setAssumptions(DEFAULT_ASSUMPTIONS);
  };

  const per = period === 'week' ? 'week' : 'month';

  return (
    // Full viewport: this page is public and renders WITHOUT ERPLayout, so there
    // is no 36px app header above it to subtract.
    <div className="h-screen app-wallpaper flex flex-col overflow-hidden">
      {/* Slim brand bar instead of the app header — no side menu, no account
          controls. Staff who came from inside the app get a way back. */}
      <div className="shrink-0 flex items-center justify-between gap-3 border-b border-zinc-800 px-6 py-2">
        <img src="/CSiLogo.png" alt="Converge.IT Solutions Inc." className="h-8 w-auto object-contain" />
        {isAuthenticated && role && (
          <button
            type="button"
            onClick={() => navigate(roleHome(role))}
            className="inline-flex items-center gap-1 text-[12px] font-medium text-zinc-400 transition-colors hover:text-zinc-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Converge
          </button>
        )}
      </div>

      {/* Header */}
      <div className="shrink-0 flex flex-wrap items-end justify-between gap-3 px-6 pb-3 pt-5">
        <div className="min-w-0">
          <h1 className="flex items-center gap-2 text-[20px] font-bold tracking-[0.02em] text-zinc-50">
            <Sun className="h-5 w-5 text-orange-500" /> Solar Calculator
          </h1>
        </div>
        <button
          type="button"
          onClick={resetAll}
          className="inline-flex items-center gap-1.5 border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.08em] text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-zinc-50"
        >
          <RotateCcw className="h-3.5 w-3.5" /> New estimate
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-8">
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
          {/* ── Left: inputs ── */}
          <div className="min-w-0 space-y-4">
            {/* Electricity bill */}
            <section className={`${cardCls} p-4`} aria-labelledby="bill-heading">
              <h2 id="bill-heading" className="text-[14px] font-semibold text-zinc-100">
                Recent electricity bill
              </h2>
              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                <label className="block min-w-0">
                  <span className={labelCls}>Total amount due (₱)</span>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    inputMode="decimal"
                    value={billAmount}
                    onChange={(e) => setBillAmount(e.target.value)}
                    placeholder="e.g. 4850.00"
                    className={`${inputCls} mt-1`}
                  />
                </label>
                <label className="block min-w-0">
                  <span className={labelCls}>Energy used (kWh)</span>
                  <input
                    type="number"
                    min={0}
                    step="1"
                    inputMode="decimal"
                    value={billKwh}
                    onChange={(e) => setBillKwh(e.target.value)}
                    placeholder="e.g. 370"
                    className={`${inputCls} mt-1`}
                  />
                </label>
                <label className="block min-w-0">
                  <span className={labelCls}>Rate per kWh (₱)</span>
                  {billRate != null ? (
                    <p className="mt-1 flex h-8 items-center border border-emerald-600/40 bg-emerald-500/10 px-2 text-[13px] font-semibold tabular-nums text-emerald-700">
                      {peso(billRate)} <span className="ml-1.5 text-[10px] font-medium uppercase">from bill</span>
                    </p>
                  ) : (
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      inputMode="decimal"
                      value={manualRate}
                      onChange={(e) => setManualRate(e.target.value)}
                      className={`${inputCls} mt-1`}
                      title="Used until a bill amount and kWh are entered"
                    />
                  )}
                </label>
              </div>
            </section>

            {/* Appliances */}
            <section className={cardCls} aria-labelledby="appliances-heading">
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-4">
                <div>
                  <h2 id="appliances-heading" className="text-[14px] font-semibold text-zinc-100">
                    Devices &amp; appliances
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={addBlank}
                  className="inline-flex shrink-0 items-center gap-1 border border-orange-500 bg-orange-500 px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.08em] text-white transition-colors hover:bg-orange-600"
                >
                  <Plus className="h-3.5 w-3.5" /> Add appliance
                </button>
              </div>

              {/* Quick add: one click per common appliance, wraps on narrow screens. */}
              <div className="flex flex-wrap items-center gap-1.5 px-4 pb-3 pt-3">
                <span className={`${labelCls} mr-1`}>Quick add</span>
                {APPLIANCE_PRESETS.map((p) => (
                  <button
                    key={p.name}
                    type="button"
                    onClick={() => setAppliances((prev) => [...prev, fromPreset(p.name)])}
                    className="border border-zinc-700 bg-zinc-950 px-2 py-0.5 text-[11px] text-zinc-300 transition-colors hover:border-blue-600 hover:text-blue-700"
                  >
                    {p.name}
                  </button>
                ))}
              </div>

              {/* Table scrolls sideways on narrow screens instead of squeezing
                  the inputs; header and rows share one column template. */}
              <div className="overflow-x-auto border-t border-zinc-700">
                <div className="min-w-[760px]">
                  <div className="grid grid-cols-[minmax(170px,1fr)_88px_64px_84px_84px_96px_104px_36px] gap-2 bg-blue-600 px-4 py-2 text-[10px] font-bold uppercase tracking-wider text-white">
                    <span>Appliance</span>
                    <span className="text-right">Watts</span>
                    <span className="text-right">Qty</span>
                    <span className="text-right">Hrs / day</span>
                    <span className="text-right">Days / wk</span>
                    <span className="text-right">kWh / {per}</span>
                    <span className="text-right">Cost / {per}</span>
                    <span />
                  </div>
                  {rows.length === 0 ? (
                    <p className="px-4 py-8 text-center text-[13px] italic text-zinc-500">
                      No appliances yet — add one above.
                    </p>
                  ) : (
                    rows.map(({ a, energy, cost }, i) => (
                      <div
                        key={a.id}
                        className={`grid grid-cols-[minmax(170px,1fr)_88px_64px_84px_84px_96px_104px_36px] items-center gap-2 border-b border-zinc-800 px-4 py-1.5 last:border-b-0 ${
                          i % 2 === 0 ? 'bg-zinc-900' : 'bg-[#f2f6fb]'
                        }`}
                      >
                        <input
                          type="text"
                          list="solar-appliance-presets"
                          value={a.name}
                          placeholder="Appliance name"
                          aria-label="Appliance name"
                          onChange={(e) => {
                            const name = e.target.value;
                            const preset = APPLIANCE_PRESETS.find((p) => p.name === name);
                            // Picking a known appliance fills in its typical watts,
                            // but never overwrites a figure already typed.
                            update(a.id, preset && !a.watts ? { name, watts: preset.watts } : { name });
                          }}
                          className={inputCls}
                        />
                        <input
                          type="number"
                          min={0}
                          aria-label="Watts per unit"
                          value={a.watts || ''}
                          placeholder="0"
                          onChange={(e) => update(a.id, { watts: num(e.target.value) })}
                          className={`${inputCls} text-right`}
                        />
                        <input
                          type="number"
                          min={0}
                          aria-label="Quantity"
                          value={a.qty || ''}
                          placeholder="0"
                          onChange={(e) => update(a.id, { qty: num(e.target.value) })}
                          className={`${inputCls} text-right`}
                        />
                        <input
                          type="number"
                          min={0}
                          max={24}
                          step="0.25"
                          aria-label="Hours per day"
                          value={a.hoursPerDay || ''}
                          placeholder="0"
                          onChange={(e) => update(a.id, { hoursPerDay: Math.min(24, num(e.target.value)) })}
                          className={`${inputCls} text-right`}
                        />
                        <input
                          type="number"
                          min={0}
                          max={7}
                          aria-label="Days per week"
                          value={a.daysPerWeek || ''}
                          placeholder="0"
                          onChange={(e) => update(a.id, { daysPerWeek: Math.min(7, num(e.target.value)) })}
                          className={`${inputCls} text-right`}
                        />
                        <span className="text-right text-[13px] tabular-nums text-zinc-200">{kwh(energy)}</span>
                        <span className="text-right text-[13px] font-semibold tabular-nums text-zinc-100">
                          {peso(cost)}
                        </span>
                        <button
                          type="button"
                          onClick={() => setAppliances((prev) => prev.filter((x) => x.id !== a.id))}
                          aria-label={`Remove ${a.name || 'appliance'}`}
                          title="Remove"
                          className="justify-self-end p-1 text-zinc-500 transition-colors hover:text-red-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
              <datalist id="solar-appliance-presets">
                {APPLIANCE_PRESETS.map((p) => (
                  <option key={p.name} value={p.name} />
                ))}
              </datalist>
            </section>
          </div>

          {/* ── Right: results ── */}
          <aside className="min-w-0 space-y-4 xl:sticky xl:top-0 xl:self-start">
            <section className={`${cardCls} p-4`} aria-labelledby="estimate-heading">
              <div className="flex items-center justify-between gap-2">
                <h2 id="estimate-heading" className="text-[14px] font-semibold text-zinc-100">
                  Estimated bill
                </h2>
                <div className="flex border border-zinc-700" role="tablist" aria-label="Period">
                  {(['week', 'month'] as Period[]).map((p) => (
                    <button
                      key={p}
                      type="button"
                      role="tab"
                      aria-selected={period === p}
                      onClick={() => setPeriod(p)}
                      className={`px-3 py-1 text-[11px] font-bold uppercase tracking-[0.08em] transition-colors ${
                        period === p ? 'bg-zinc-100 text-zinc-950' : 'bg-zinc-900 text-zinc-400 hover:text-zinc-50'
                      }`}
                    >
                      Per {p}
                    </button>
                  ))}
                </div>
              </div>

              <p className="mt-3 text-[30px] font-bold leading-none tabular-nums text-zinc-50">{peso(totalCost)}</p>
              <p className="mt-1 text-[12px] text-zinc-500">
                {kwh(totalEnergy)} per {per} at {peso(rate)}/kWh
                {billRate != null ? ' (your bill’s rate)' : ' (default rate)'}
              </p>

              <dl className="mt-4 grid grid-cols-2 gap-px border border-zinc-700 bg-zinc-700">
                {[
                  ['Per day', kwh(totalEnergy / (period === 'week' ? 7 : 365 / 12))],
                  [period === 'week' ? 'Per month' : 'Per week', period === 'week'
                    ? peso(totalCost * WEEKS_PER_MONTH)
                    : peso(totalCost / WEEKS_PER_MONTH)],
                  ['Per year', peso(estimateMonthly * 12 * rate)],
                  ['Connected load', `${(connectedW / 1000).toLocaleString('en-PH', { maximumFractionDigits: 2 })} kW`]
                ].map(([label, value]) => (
                  <div key={label} className="min-w-0 bg-zinc-900 px-3 py-2">
                    <dt className="truncate text-[10px] font-bold uppercase tracking-[0.08em] text-zinc-500">{label}</dt>
                    <dd className="truncate text-[14px] font-semibold tabular-nums text-zinc-100">{value}</dd>
                  </div>
                ))}
              </dl>

              {/* Estimate vs the real bill: the most useful sanity check there is. */}
              {coverage != null && (
                <div
                  className={`mt-4 flex gap-2 border px-3 py-2 text-[12px] leading-snug ${
                    coverage < 0.7 || coverage > 1.3
                      ? 'border-orange-500/40 bg-orange-500/10 text-orange-800'
                      : 'border-emerald-600/40 bg-emerald-500/10 text-emerald-800'
                  }`}
                >
                  {coverage < 0.7 || coverage > 1.3 ? (
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <Zap className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  )}
                  <span>
                    Appliances cover <strong>{Math.round(coverage * 100)}%</strong> of the bill&rsquo;s{' '}
                    {kwh(billInPeriod)}/{per}.
                  </span>
                </div>
              )}
            </section>
          </aside>
        </div>

        {/* ── Solar setups ── */}
        <section className="mt-6" aria-labelledby="setups-heading">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="min-w-0">
              <h2 id="setups-heading" className="flex items-center gap-2 text-[16px] font-bold text-zinc-50">
                <Sun className="h-4 w-4 text-orange-500" /> Applicable solar setups
              </h2>
              <p className="mt-0.5 text-[12px] text-zinc-500">Sized for {kwh(sizingKwh)} a month.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex border border-zinc-700" role="tablist" aria-label="Size from">
                {(
                  [
                    ['bill', 'Size from bill'],
                    ['estimate', 'Size from appliances']
                  ] as [Basis, string][]
                ).map(([value, label]) => {
                  const disabled = value === 'bill' && billMonthlyKwh <= 0;
                  return (
                    <button
                      key={value}
                      type="button"
                      role="tab"
                      aria-selected={effectiveBasis === value}
                      disabled={disabled}
                      title={disabled ? 'Enter the bill’s kWh to size from it' : undefined}
                      onClick={() => setBasis(value)}
                      className={`px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.08em] transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                        effectiveBasis === value
                          ? 'bg-zinc-100 text-zinc-950'
                          : 'bg-zinc-900 text-zinc-400 hover:text-zinc-50'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={() => setShowAssumptions((v) => !v)}
                aria-expanded={showAssumptions}
                className="inline-flex items-center gap-1 border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.08em] text-zinc-300 transition-colors hover:text-zinc-50"
              >
                Assumptions
                <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showAssumptions ? 'rotate-180' : ''}`} />
              </button>
            </div>
          </div>

          {showAssumptions && (
            <div className={`${cardCls} mt-3 grid gap-3 p-4 sm:grid-cols-3`}>
              {(
                [
                  ['systemLosses', 'System losses (%)', 1, 0, 50, (v: number) => v / 100],
                  ['panelWatts', 'Panel wattage (W)', 5, 100, 800, (v: number) => v],
                  ['nightShare', 'Used after sunset (%)', 5, 0, 100, (v: number) => v / 100]
                ] as [keyof Assumptions, string, number, number, number, (v: number) => number][]
              ).map(([key, label, step, min, max, toValue]) => {
                const isPct = key === 'systemLosses' || key === 'nightShare';
                const shown = isPct ? Math.round(assumptions[key] * 100) : assumptions[key];
                return (
                  <label key={key} className="block min-w-0">
                    <span className={labelCls}>{label}</span>
                    <input
                      type="number"
                      step={step}
                      min={min}
                      max={max}
                      value={shown}
                      onChange={(e) => {
                        const v = Math.min(max, Math.max(min, num(e.target.value)));
                        setAssumptions((prev) => ({ ...prev, [key]: toValue(v) }));
                      }}
                      className={`${inputCls} mt-1`}
                    />
                  </label>
                );
              })}
            </div>
          )}

          {setups.length === 0 ? (
            <div className={`${cardCls} mt-3 p-8 text-center text-[13px] italic text-zinc-500`}>
              Enter the bill&rsquo;s kWh or add appliances to see setups sized for this customer.
            </div>
          ) : (
            <div className="mt-3 grid gap-4 lg:grid-cols-3">
              {setups.map((s) => {
                // Equipment estimate at the default unit prices (see solarMath).
                const price = setupPrice(s, DEFAULT_PART_PRICES);
                return (
                <article
                  key={s.key}
                  className={`${cardCls} flex min-w-0 flex-col ${s.key === 'gridtie' ? 'ring-1 ring-orange-500' : ''}`}
                >
                  <div className="border-b border-zinc-700 px-4 py-3">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-[14px] font-bold text-zinc-50">{s.name}</h3>
                      {s.key === 'gridtie' && (
                        <span className="shrink-0 bg-orange-500 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-white">
                          Common pick
                        </span>
                      )}
                    </div>
                  </div>

                  <dl className="flex-1 space-y-1.5 px-4 py-3 text-[12px]">
                    {[
                      [<LayoutGrid key="i" className="h-3.5 w-3.5" />, 'Solar panels', `${s.panels} × ${assumptions.panelWatts} W (${s.pvKw.toFixed(2)} kWp)`],
                      [<Zap key="i" className="h-3.5 w-3.5" />, 'Inverter', `${s.inverterKw} kW ${s.inverterType.toLowerCase()}`],
                      [
                        <BatteryCharging key="i" className="h-3.5 w-3.5" />,
                        'Battery',
                        s.batteryModules > 0
                          ? `${s.batteryKwh.toFixed(1)} kWh (${s.batteryModules} × 5.12 kWh LiFePO4)`
                          : 'None'
                      ],
                      [<Sun key="i" className="h-3.5 w-3.5" />, 'Roof area', `≈ ${Math.ceil(s.roofAreaM2)} m²`]
                    ].map(([icon, label, value]) => (
                      <div key={label as string} className="grid grid-cols-[16px_88px_minmax(0,1fr)] items-start gap-1.5">
                        <span className="mt-0.5 text-zinc-500">{icon}</span>
                        <dt className="text-zinc-500">{label}</dt>
                        <dd className="min-w-0 text-zinc-100">{value}</dd>
                      </div>
                    ))}
                  </dl>

                  <div className="border-t border-zinc-700 bg-[#f2f6fb] px-4 py-3">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-[11px] text-zinc-500">Covers</span>
                      <span className="text-[13px] font-semibold tabular-nums text-zinc-100">
                        {Math.round(s.coverage * 100)}% · {kwh(s.monthlyProductionKwh)}/mo
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 bg-zinc-700">
                      <div className="h-full bg-orange-500" style={{ width: `${s.coverage * 100}%` }} />
                    </div>
                    <div className="mt-2 flex items-baseline justify-between gap-2">
                      <span className="text-[11px] text-zinc-500">Est. savings</span>
                      <span className="text-[15px] font-bold tabular-nums text-emerald-700">
                        {peso(s.monthlySavings)}/mo
                      </span>
                    </div>
                    <div className="mt-1 flex items-baseline justify-between gap-2">
                      <span className="text-[11px] text-zinc-500">Est. equipment</span>
                      <span className="text-[13px] font-semibold tabular-nums text-zinc-100">
                        {peso(price.total)}
                      </span>
                    </div>
                    <p className="mt-1 text-[10px] text-zinc-500">Best for: {s.bestFor}</p>

                    {/* Turns this package into a quotation draft: the generator
                        opens with these products filled in; client, project and
                        the rest are entered there. Sales staff only — the page
                        itself is public. */}
                    {role === 'quotation' ? (
                      <button
                        type="button"
                        onClick={() => {
                          saveHandoff(buildHandoff(s, assumptions.panelWatts, BATTERY_MODULE_KWH, price));
                          navigate('/sales/quotations?fromSolar=1');
                        }}
                        className="mt-3 inline-flex w-full items-center justify-center gap-1.5 border border-orange-500 bg-orange-500 px-3 py-2 text-[11px] font-bold uppercase tracking-[0.08em] text-white transition-colors hover:bg-orange-600"
                      >
                        <FileText className="h-3.5 w-3.5" /> Create quotation
                      </button>
                    ) : !isAuthenticated ? (
                      <button
                        type="button"
                        onClick={() => navigate('/login')}
                        title="Sales staff can turn this setup into a quotation"
                        className="mt-3 inline-flex w-full items-center justify-center gap-1.5 border border-zinc-700 bg-zinc-900 px-3 py-2 text-[11px] font-bold uppercase tracking-[0.08em] text-zinc-300 transition-colors hover:text-zinc-50"
                      >
                        <FileText className="h-3.5 w-3.5" /> Sign in to create a quotation
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled
                        title="Only sales staff create quotations"
                        className="mt-3 inline-flex w-full cursor-not-allowed items-center justify-center gap-1.5 border border-zinc-700 bg-zinc-900 px-3 py-2 text-[11px] font-bold uppercase tracking-[0.08em] text-zinc-500 opacity-60"
                      >
                        <FileText className="h-3.5 w-3.5" /> Create quotation
                      </button>
                    )}
                  </div>
                </article>
                );
              })}
            </div>
          )}

        </section>
      </div>
    </div>
  );
}
