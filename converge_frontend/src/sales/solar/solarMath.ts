/* Arithmetic for the solar calculator. Kept out of the page so every figure on
   screen comes from one place and can be read (and checked) on its own.

   Units: power in watts (W), energy in kilowatt-hours (kWh), money in pesos. */

export interface Appliance {
  id: string;
  name: string;
  /** Rated (or average running) power of ONE unit, in watts. */
  watts: number;
  qty: number;
  hoursPerDay: number;
  daysPerWeek: number;
}

export interface Assumptions {
  /** Average full-sun hours per day. ~4.5 is typical for most of the Philippines. */
  peakSunHours: number;
  /** Wiring, heat, inverter and dust losses, as a fraction (0.2 = 20%). */
  systemLosses: number;
  /** Wattage of one solar panel. */
  panelWatts: number;
  /** Share of daily use that happens after sunset (what a battery has to carry). */
  nightShare: number;
}

export const DEFAULT_ASSUMPTIONS: Assumptions = {
  peakSunHours: 4.5,
  systemLosses: 0.2,
  panelWatts: 550,
  nightShare: 0.4
};

/* Equipment unit prices, in pesos — ESTIMATES, editable on the page under
   Assumptions. They price each setup and are carried onto the quotation lines
   by "Create quotation"; a line that matches a real catalog product takes the
   catalog price instead. Batteries are priced per kWh to match the catalog's
   own lithium batteries (10 kWh ₱95,000 / 15 kWh ₱135,000 ≈ ₱9,000–9,500/kWh).
   Equipment only: mounting, cabling, protection and labor are not included. */
export interface PartPrices {
  /** One solar panel at the chosen wattage. */
  panelEach: number;
  onGridPerKw: number;
  hybridPerKw: number;
  offGridPerKw: number;
  batteryPerKwh: number;
}

export const DEFAULT_PART_PRICES: PartPrices = {
  panelEach: 7500,
  onGridPerKw: 8000,
  hybridPerKw: 12000,
  offGridPerKw: 10000,
  batteryPerKwh: 9500
};

export interface SetupPrice {
  panelUnit: number;
  inverterUnit: number;
  batteryUnit: number;
  total: number;
}

export function setupPrice(s: SolarSetup, p: PartPrices): SetupPrice {
  const t = s.inverterType.toLowerCase();
  const perKw = t.startsWith('hybrid') ? p.hybridPerKw : t.startsWith('off') ? p.offGridPerKw : p.onGridPerKw;
  const panelUnit = Math.max(0, p.panelEach);
  const inverterUnit = Math.round(Math.max(0, perKw) * s.inverterKw);
  const batteryUnit = Math.round(Math.max(0, p.batteryPerKwh) * BATTERY_MODULE_KWH);
  const total = panelUnit * s.panels + inverterUnit + batteryUnit * s.batteryModules;
  return {
    panelUnit,
    inverterUnit,
    batteryUnit,
    total
  };
}

/* A rough, editable starting rate. Any bill entered on the page replaces it with
   the customer's actual effective rate (amount ÷ kWh), which is what should be
   used whenever it is available. */
export const DEFAULT_RATE_PER_KWH = 13;

// 52 weeks ÷ 12 months: an average month, rather than "4 weeks", which would
// understate every monthly figure by ~8%.
export const WEEKS_PER_MONTH = 52 / 12;
const DAYS_PER_MONTH = 365 / 12;

export const weeklyKwh = (a: Appliance) =>
  (Math.max(0, a.watts) * Math.max(0, a.qty) * clamp(a.hoursPerDay, 0, 24) * clamp(a.daysPerWeek, 0, 7)) / 1000;

export const monthlyKwh = (a: Appliance) => weeklyKwh(a) * WEEKS_PER_MONTH;

/** Everything switched on at once, in watts — the worst case an inverter could see. */
export const connectedLoadW = (list: Appliance[]) =>
  list.reduce((sum, a) => sum + Math.max(0, a.watts) * Math.max(0, a.qty), 0);

function clamp(n: number, lo: number, hi: number) {
  return Math.min(hi, Math.max(lo, Number.isFinite(n) ? n : 0));
}

/** Effective ₱/kWh from a bill, or null when the bill doesn't give enough to work it out. */
export function rateFromBill(amount: number, kwh: number): number | null {
  return amount > 0 && kwh > 0 ? amount / kwh : null;
}

/* Common appliances with typical Philippine-household figures. The wattage is a
   sensible average running draw, not the nameplate peak — a refrigerator's
   compressor cycles, so it is listed at its average over 24 h. */
export const APPLIANCE_PRESETS: Omit<Appliance, 'id'>[] = [
  { name: 'LED bulb', watts: 10, qty: 6, hoursPerDay: 6, daysPerWeek: 7 },
  { name: 'Electric fan', watts: 60, qty: 2, hoursPerDay: 8, daysPerWeek: 7 },
  { name: 'Refrigerator (inverter)', watts: 90, qty: 1, hoursPerDay: 24, daysPerWeek: 7 },
  { name: 'Aircon 1.0 HP (inverter)', watts: 750, qty: 1, hoursPerDay: 8, daysPerWeek: 7 },
  { name: 'Aircon 1.5 HP (inverter)', watts: 1100, qty: 1, hoursPerDay: 8, daysPerWeek: 7 },
  { name: 'TV 43" LED', watts: 80, qty: 1, hoursPerDay: 5, daysPerWeek: 7 },
  { name: 'Rice cooker', watts: 600, qty: 1, hoursPerDay: 1, daysPerWeek: 7 },
  { name: 'Electric kettle', watts: 1500, qty: 1, hoursPerDay: 0.25, daysPerWeek: 7 },
  { name: 'Microwave oven', watts: 1000, qty: 1, hoursPerDay: 0.25, daysPerWeek: 7 },
  { name: 'Washing machine', watts: 500, qty: 1, hoursPerDay: 1, daysPerWeek: 3 },
  { name: 'Flat iron', watts: 1000, qty: 1, hoursPerDay: 1, daysPerWeek: 2 },
  { name: 'Water heater (shower)', watts: 3500, qty: 1, hoursPerDay: 0.5, daysPerWeek: 7 },
  { name: 'Water pump', watts: 750, qty: 1, hoursPerDay: 1, daysPerWeek: 7 },
  { name: 'Desktop computer', watts: 200, qty: 1, hoursPerDay: 8, daysPerWeek: 5 },
  { name: 'Laptop', watts: 60, qty: 1, hoursPerDay: 8, daysPerWeek: 5 },
  { name: 'Wi-Fi router', watts: 10, qty: 1, hoursPerDay: 24, daysPerWeek: 7 },
  { name: 'Phone charger', watts: 10, qty: 3, hoursPerDay: 3, daysPerWeek: 7 }
];

// ── Solar sizing ──────────────────────────────────────────────────────────

/** One solar panel's footprint in m² (a 550 W module is roughly 2.3 m × 1.1 m). */
const PANEL_AREA_M2 = 2.6;
/** One LiFePO4 battery module, kWh (the common 51.2 V 100 Ah block). */
export const BATTERY_MODULE_KWH = 5.12;
/** Usable share of a LiFePO4 battery's capacity. */
const BATTERY_DOD = 0.9;
/** Share of the connected load assumed to run at the same moment. */
const DIVERSITY = 0.6;
/** Inverter sizes actually sold, kW. */
const INVERTER_SIZES = [3, 5, 6, 8, 10, 12, 15, 20, 25, 30, 40, 50, 60, 80, 100];

const nextInverter = (kw: number) => INVERTER_SIZES.find((s) => s >= kw) ?? Math.ceil(kw / 10) * 10;

export interface SolarSetup {
  key: 'gridtie' | 'hybrid' | 'offgrid';
  name: string;
  summary: string;
  bestFor: string;
  panels: number;
  pvKw: number;
  inverterKw: number;
  inverterType: string;
  batteryModules: number;
  batteryKwh: number;
  roofAreaM2: number;
  monthlyProductionKwh: number;
  /** Share of the monthly usage the system covers, 0–1. */
  coverage: number;
  monthlySavings: number;
}

/* Builds the three setups from a monthly usage figure.

   Array size: the PV needed to make the DAILY usage on an average day, after
   losses — dailyKwh ÷ (peak sun hours × (1 − losses)). Everything else follows
   from that and from the connected load.

   These are sizing ESTIMATES for a first conversation with a customer, not a
   design: they ignore roof orientation, shading, tariffs/net-metering terms and
   surge currents, all of which a site survey settles. */
export function buildSetups(
  monthlyUsageKwh: number,
  connectedW: number,
  rate: number,
  a: Assumptions
): SolarSetup[] {
  if (!(monthlyUsageKwh > 0)) return [];
  const daily = monthlyUsageKwh / DAYS_PER_MONTH;
  const yieldPerKwPerDay = a.peakSunHours * (1 - a.systemLosses);
  const simultaneousKw = (connectedW * DIVERSITY) / 1000;

  const make = (
    key: SolarSetup['key'],
    name: string,
    summary: string,
    bestFor: string,
    pvTargetKw: number,
    inverterType: string,
    inverterMinKw: number,
    batteryNeedKwh: number
  ): SolarSetup => {
    // Rounded UP so the setup really covers the usage.
    const panels = Math.max(1, Math.ceil((pvTargetKw * 1000) / a.panelWatts));
    const pvKw = (panels * a.panelWatts) / 1000;
    const batteryModules = batteryNeedKwh > 0 ? Math.max(1, Math.ceil(batteryNeedKwh / BATTERY_MODULE_KWH)) : 0;
    const production = pvKw * yieldPerKwPerDay * DAYS_PER_MONTH;
    const coverage = Math.min(1, production / monthlyUsageKwh);
    return {
      key,
      name,
      summary,
      bestFor,
      panels,
      pvKw,
      inverterKw: nextInverter(Math.max(inverterMinKw, pvKw * 0.9)),
      inverterType,
      batteryModules,
      batteryKwh: batteryModules * BATTERY_MODULE_KWH,
      roofAreaM2: panels * PANEL_AREA_M2,
      monthlyProductionKwh: production,
      coverage,
      // Savings are capped at what is actually used: surplus export is paid at a
      // lower net-metering credit, so counting it at the retail rate would flatter.
      monthlySavings: Math.min(production, monthlyUsageKwh) * rate
    };
  };

  const fullPv = daily / yieldPerKwPerDay;

  return [
    make(
      'gridtie',
      'Grid-tie (net metering)',
      'Panels sized to cover your full monthly usage. No battery — the grid is your night supply.',
      'Lowest cost per kWh; reliable grid',
      fullPv,
      'On-grid inverter',
      0,
      0
    ),
    make(
      'hybrid',
      'Hybrid with battery',
      'Full coverage plus a battery for evening use and backup during brownouts.',
      'Frequent brownouts; evening-heavy use',
      fullPv,
      'Hybrid inverter',
      simultaneousKw,
      (daily * a.nightShare) / BATTERY_DOD
    ),
    make(
      'offgrid',
      'Off-grid',
      'Runs without the grid: 25% extra panels for cloudy days and a full day of battery storage.',
      'No grid connection; remote sites',
      fullPv * 1.25,
      'Off-grid inverter',
      simultaneousKw * 1.25,
      daily / BATTERY_DOD
    )
  ];
}
