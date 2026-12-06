// Pre-opening range plan. The store has no sales history before Day 1, so opening
// quantities come from a planning estimate: expected mature-weekday demand for each
// demand group (from footfall, capture rate and the mission model), split EQUALLY
// across the products in that group. The planner is assumed to know roughly how much
// of each kind of product a store like this sells, but not which individual products
// local shoppers will prefer. The real preference weights live only in the simulated
// world, so best-sellers open under-stocked and tail lines over-stocked. The estimate
// is also the Store Brain's cold-start prior and is replaced by observed sales within
// the first week.
import { footfallFor, missionMixFor } from './config.js';

function groupTotals(products) {
  const totals = {};
  for (const p of products) totals[p.group] = (totals[p.group] ?? 0) + p.weight;
  return totals;
}

/** Expected units of each product bought by one customer on the given mission. */
export function expectedUnitsPerCustomer(mission, sourceProducts, { equalSplit = false } = {}) {
  const products = equalSplit ? sourceProducts.map((p) => ({ ...p, weight: 1 })) : sourceProducts;
  const totals = groupTotals(products);
  const expected = {};
  const add = (groups, multiplier) => {
    const groupSum = Object.values(groups).reduce((a, b) => a + b, 0);
    for (const p of products) {
      const g = groups[p.group];
      if (!g) continue;
      expected[p.id] = (expected[p.id] ?? 0) + multiplier * (g / groupSum) * (p.weight / totals[p.group]);
    }
  };
  if (mission.kind === 'slots') {
    for (const slot of mission.slots) add(slot.groups, slot.prob);
  } else {
    const extra = (mission.extraProbs ?? []).reduce((a, b) => a + b, 0);
    add(mission.groups, mission.base + extra + (mission.poissonMean ?? 0));
  }
  return expected;
}

export function expectedHourlyCustomers(config, dayType, hour, awareness = 1) {
  return footfallFor(config, dayType, hour) * config.customer.captureRate.value * awareness;
}

/** Expected units per product for a full day of the given type at full awareness. */
export function plannedDailyUnits(config, dayType = 'weekday', options = { equalSplit: true }) {
  const perMission = {};
  for (const [key, mission] of Object.entries(config.customer.missions)) {
    perMission[key] = expectedUnitsPerCustomer(mission, config.products, options);
  }
  const planned = Object.fromEntries(config.products.map((p) => [p.id, 0]));
  for (let hour = config.trading.openHour; hour < config.trading.closeHour; hour += 1) {
    const customers = expectedHourlyCustomers(config, dayType, hour);
    const mix = missionMixFor(config, dayType, hour);
    for (const [key, share] of Object.entries(mix)) {
      for (const [productId, units] of Object.entries(perMission[key])) {
        planned[productId] += customers * share * units;
      }
    }
  }
  return planned;
}

export const OPENING_RULE = {
  basis: 'assumption',
  text: 'Planned units = expected mature-weekday demand of the demand group, split equally across its products (no product-level history exists before opening). Opening quantity = planned units x cover days, rounded up to whole supplier cases (minimum one case). Cover days: 1 day for shelf life up to 3 days; 3 days for shelf life 4-14 days; 5 days for longer-dated perishables; 10 days for ambient lines.',
  coverDays(product) {
    if (!product.perishable) return 10;
    if (product.shelf <= 3) return 1;
    if (product.shelf <= 14) return 3;
    return 5;
  },
};

/** Adds plannedDailyUnits and openingQty to every product of the config (in place). */
export function planOpeningInventory(config) {
  const planned = plannedDailyUnits(config, 'weekday');
  let totalCostCents = 0;
  for (const product of config.products) {
    const daily = planned[product.id];
    const cover = OPENING_RULE.coverDays(product);
    const cases = Math.max(1, Math.ceil((daily * cover) / product.casePack));
    product.plannedDailyUnits = Math.round(daily * 100) / 100;
    product.openingCoverDays = cover;
    product.openingQty = cases * product.casePack;
    totalCostCents += product.openingQty * product.cost;
  }
  config.openingPlan = { rule: OPENING_RULE.text, basis: OPENING_RULE.basis, totalCostCents };
  if (totalCostCents > config.constraints.inventoryBudgetCents) {
    throw new Error(`Opening inventory costs ${totalCostCents} cents, above the client budget of ${config.constraints.inventoryBudgetCents} cents.`);
  }
  return config;
}
