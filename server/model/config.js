// Model configuration for a run. buildModelConfig() returns a plain object that is
// stored verbatim (JSON) with the run at start and never changed afterwards.
//
// Every material parameter carries a `basis`:
//   constraint  - fixed by the client brief
//   observed    - taken from an external public source (see `sources`)
//   assumption  - a modelling choice made for this fictional store
// Measured results are never stored here; they come from run history.
import { CATALOGUE, CATEGORIES } from './catalogue.js';
import { EVIDENCE_GAPS, FOOTFALL, SOURCES } from './evidence.js';

// 1.0.1 (2026-12-05): source descriptions corrected (see clarifications.js). No rule,
// parameter, price or cost changed, so a run with the same seed gives the same results.
export const MODEL_VERSION = '1.0.1';
export const STORE_NAME = 'Clocktower Market';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Calendar facts for simulated day n (1-based). */
export function calendarDay(calendar, day) {
  const date = new Date(`${calendar.startDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + day - 1);
  const iso = date.toISOString().slice(0, 10);
  const weekday = WEEKDAYS[date.getUTCDay()];
  const holidayName = calendar.publicHolidays[iso] ?? null;
  let dayType = 'weekday';
  if (weekday === 'Saturday') dayType = 'saturday';
  if (weekday === 'Sunday' || holidayName) dayType = 'sunday';
  return { day, date: iso, weekday, dayType, holidayName };
}

// Share of customers on each shopping mission, by time band. Rows sum to 1.
const MISSION_MIX = {
  weekday: [
    { from: 6, to: 9, mix: { morning: 0.58, lunch: 0.03, snack: 0.27, topup: 0.12 } },
    { from: 10, to: 10, mix: { morning: 0.25, lunch: 0.13, snack: 0.47, topup: 0.15 } },
    { from: 11, to: 13, mix: { morning: 0.0, lunch: 0.60, snack: 0.28, topup: 0.12 } },
    { from: 14, to: 15, mix: { morning: 0.0, lunch: 0.18, snack: 0.62, topup: 0.20 } },
    { from: 16, to: 18, mix: { morning: 0.0, lunch: 0.10, snack: 0.45, topup: 0.45 } },
    { from: 19, to: 23, mix: { morning: 0.0, lunch: 0.12, snack: 0.60, topup: 0.28 } },
  ],
  weekend: [
    { from: 6, to: 10, mix: { morning: 0.42, lunch: 0.03, snack: 0.37, topup: 0.18 } },
    { from: 11, to: 14, mix: { morning: 0.0, lunch: 0.27, snack: 0.53, topup: 0.20 } },
    { from: 15, to: 18, mix: { morning: 0.0, lunch: 0.07, snack: 0.65, topup: 0.28 } },
    { from: 19, to: 23, mix: { morning: 0.0, lunch: 0.08, snack: 0.70, topup: 0.22 } },
  ],
};

const MISSIONS = {
  morning: {
    label: 'Morning grab-and-go',
    description: 'Commuter breakfast: usually one bakery or chilled item and often a drink.',
    kind: 'slots',
    slots: [
      { name: 'breakfast item', prob: 0.75, groups: { breakfast: 0.72, fruit: 0.10, chilled_snack: 0.10, bar: 0.08 } },
      { name: 'drink', prob: 0.80, groups: { coffee_milk: 0.45, juice: 0.22, water: 0.15, energy: 0.12, soft: 0.06 } },
    ],
  },
  lunch: {
    label: 'Quick lunch',
    description: 'A ready-to-eat main is the reason for the visit; a drink and a side are add-ons. If no main is acceptable the shopper leaves without buying.',
    kind: 'slots',
    slots: [
      { name: 'main', prob: 1.0, anchor: true, groups: { meal: 1.0 } },
      { name: 'drink', prob: 0.60, groups: { soft: 0.32, water: 0.28, juice: 0.15, energy: 0.13, coffee_milk: 0.12 } },
      { name: 'side', prob: 0.30, groups: { salty: 0.35, confectionery: 0.25, fruit: 0.20, chilled_snack: 0.12, bar: 0.08 } },
    ],
  },
  snack: {
    label: 'Drink / snack stop',
    description: 'Impulse visit for one item, sometimes two or three.',
    kind: 'count',
    base: 1,
    extraProbs: [0.40, 0.10],
    groups: {
      soft: 0.19, water: 0.14, energy: 0.10, coffee_milk: 0.08, juice: 0.06,
      confectionery: 0.17, salty: 0.12, fruit: 0.05, bar: 0.04, chilled_snack: 0.03, personal: 0.02,
    },
  },
  topup: {
    label: 'Grocery top-up',
    description: 'Residents and commuters filling gaps between main shops: several staple items.',
    kind: 'count',
    base: 2,
    poissonMean: 1.7,
    max: 8,
    groups: {
      dairy: 0.22, pantry: 0.17, bread: 0.12, veg: 0.10, meal: 0.09, fruit: 0.07, household: 0.05,
      personal: 0.05, salty: 0.04, chilled_snack: 0.04, confectionery: 0.03, soft: 0.02,
    },
  },
};

// Probability that a shopper accepts another product from the same demand group when
// their first choice is unavailable. Impulse groups substitute readily; specific
// grocery, household and personal needs do not.
const SUBSTITUTION = {
  soft: 0.70, water: 0.75, energy: 0.65, coffee_milk: 0.60, juice: 0.60,
  confectionery: 0.70, salty: 0.70, bar: 0.60, fruit: 0.50, chilled_snack: 0.45,
  meal: 0.55, breakfast: 0.55, bread: 0.50, dairy: 0.45, veg: 0.30, pantry: 0.35,
  household: 0.25, personal: 0.20,
};

export function buildModelConfig() {
  return {
    modelVersion: MODEL_VERSION,
    store: {
      name: STORE_NAME,
      location: 'Swanston Street / Melbourne Town Hall vicinity, Melbourne CBD',
      format: 'Small autonomous IGA-style supermarket (fictional; not affiliated with IGA)',
      staffing: 'No staff on site during normal operation; a company manager monitors remotely',
    },
    constraints: {
      basis: 'constraint',
      days: 60,
      inventoryBudgetCents: 4000000,
      openingCashCents: 1500000,
      leadTimeDays: 1,
      note: 'Unused inventory budget does not become operating cash. Opening inventory is not paid for from operating cash.',
    },
    calendar: {
      basis: 'assumption',
      startDate: '2027-05-03',
      publicHolidays: { '2027-06-14': "King's Birthday" },
      note: 'A notional 60-day window starting on a Monday. Public holidays trade on the Sunday pattern.',
    },
    trading: { basis: 'assumption', openHour: 6, closeHour: 24, note: 'Open 06:00 to midnight. Deliveries and expiry removal happen before 06:00.' },
    footfall: FOOTFALL,
    customer: {
      captureRate: { value: FOOTFALL.captureRate, basis: 'assumption', note: 'Share of counted passers-by who enter. Not observable from sensor data; chosen to give a plausible small-store customer count.' },
      awarenessRamp: { startFactor: 0.70, fullFromDay: 15, basis: 'assumption', note: 'New-store awareness builds linearly from 70% on Day 1 to 100% from Day 15.' },
      dayNoiseSigma: { value: 0.07, basis: 'assumption', note: 'Day-level lognormal variation for weather and events.' },
      arrivals: 'Poisson arrivals each trading hour with mean = sensor footfall for that hour and day type x capture rate x awareness x day noise.',
      missionMix: MISSION_MIX,
      missions: MISSIONS,
      substitution: SUBSTITUTION,
      unavailable: 'If the chosen product is out of stock the shopper substitutes within the same demand group with the stated probability, otherwise that item is lost. A lunch shopper who cannot get a main leaves without buying anything.',
    },
    expiry: {
      basis: 'assumption',
      rule: 'A batch received before opening on day R with shelf life S trading days can be sold on days R to R+S-1 and is removed before customers arrive on day R+S.',
      picking: 'Earliest-expiry-first: the autonomous fixtures dispense the oldest saleable batch.',
      openingStock: 'Opening inventory is received fresh before Day 1.',
      conservative: 'All dated stock is removed at its date mark, including best-before items, because no staff are present to judge fitness for sale.',
      nearExpiry: 'Before opening, stock on its last day of sale is flagged NEAR_EXPIRY (products with a shelf life of 2+ days).',
      writeOffValue: 'Written-off units are valued at purchase cost.',
    },
    brain: {
      basis: 'assumption',
      demandWindowDays: 7,
      coldStartPriorDays: 3,
      stockoutUpliftCap: 1.5,
      lowStockCoverDays: { ambient: 2, perishable: 1 },
      ambientTargetCoverDays: 7,
      slowMoverTargetCoverDays: 4,
      perishableCoverDaysMax: 3,
      perishableSafety: { shortLife: 0.10, longerLife: 0.15 },
      slowMover: { fromDay: 7, coverDaysThreshold: 21, memoryDays: 28 },
      dayTypeIndex: { minHistoryDays: 7, minObservations: 2, clamp: [0.3, 1.8] },
      cashReserveCents: 0,
      priority: 'Sold-out products first, then low stock by fewest days of cover, then routine perishable top-ups.',
      finalDay: 'No order is placed at the close of the final day; conditions are still reported.',
    },
    categories: CATEGORIES,
    products: CATALOGUE.map((p) => ({ ...p })),
    sources: SOURCES,
    evidenceGaps: EVIDENCE_GAPS,
  };
}

export function missionMixFor(config, dayType, hour) {
  const table = dayType === 'weekday' ? config.customer.missionMix.weekday : config.customer.missionMix.weekend;
  const band = table.find((b) => hour >= b.from && hour <= b.to);
  return band ? band.mix : table[table.length - 1].mix;
}

export function footfallFor(config, dayType, hour) {
  return config.footfall.hourly[dayType][hour] ?? 0;
}
