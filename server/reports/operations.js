// Part 2 - Inventory and Autonomous Operations: what went wrong operationally, what the
// Store Brain did about it, and what happened next. Every required event type is
// reported, with an explicit zero when it did not occur.
import { all, one, value } from './sql.js';

const ratio = (a, b) => (b ? a / b : 0);
const parse = (event) => (event ? { ...event, inputs: JSON.parse(event.inputs_json), inputs_json: undefined } : null);
const hourLabel = (h) => `${String(h).padStart(2, '0')}:00`;
const money = (cents) => `A$${(cents / 100).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const EVENT_TYPES = [
  { type: 'LOW_STOCK', label: 'Low-stock decisions' },
  { type: 'SOLD_OUT', label: 'Sold-out responses' },
  { type: 'NEAR_EXPIRY', label: 'Near-expiry warnings' },
  { type: 'EXPIRED', label: 'Expiry removals' },
  { type: 'SLOW_MOVER', label: 'Slow-mover responses' },
  { type: 'SLOW_MOVER_CLEARED', label: 'Slow-mover flags cleared' },
  { type: 'ROUTINE_TOPUP', label: 'Routine perishable top-ups' },
  { type: 'CASH_CONSTRAINT', label: 'Cash-constrained closing reviews' },
  { type: 'FINAL_DAY', label: 'Final-day no-order notices' },
];

function brainSummary(db, runId) {
  const rows = all(db, 'SELECT type, action, COUNT(*) AS n FROM brain_events WHERE run_id = ? GROUP BY type, action', runId);
  return EVENT_TYPES.map(({ type, label }) => {
    const actions = rows.filter((r) => r.type === type).map((r) => ({ action: r.action, count: r.n }));
    return { type, label, count: actions.reduce((a, r) => a + r.count, 0), actions };
  });
}

function stockouts(db, runId) {
  const base = "FROM day_product_state s JOIN run_products p ON p.run_id = s.run_id AND p.product_id = s.product_id WHERE s.run_id = ? AND (s.stockout_hour IS NOT NULL OR s.out_at_open = 1)";
  const total = one(db, `SELECT COUNT(*) AS events, COUNT(DISTINCT s.product_id) AS products, SUM(s.out_at_open) AS outAtOpen, AVG(s.stockout_hour) AS avgHour ${base}`, runId);
  const byCategory = all(db, `SELECT p.category, COUNT(*) AS events ${base} GROUP BY p.category ORDER BY events DESC`, runId);
  const byProduct = all(db, `
    SELECT s.product_id AS productId, p.name, p.pack_size AS pack, p.category, COUNT(*) AS events,
           ROUND(AVG(s.stockout_hour), 1) AS avgHour, MIN(s.day) AS firstDay, MAX(s.day) AS lastDay
    ${base} GROUP BY s.product_id ORDER BY events DESC, s.product_id LIMIT 15`, runId);
  const unmet = all(db, `
    SELECT u.resolution, SUM(u.qty) AS units, SUM(u.qty * p.price_cents) AS retailCents
    FROM unmet_demand u JOIN run_products p ON p.run_id = u.run_id AND p.product_id = u.product_id
    WHERE u.run_id = ? GROUP BY u.resolution`, runId);
  const by = Object.fromEntries(unmet.map((r) => [r.resolution, r]));
  const lostUnits = (by.lost?.units ?? 0) + (by.walkout?.units ?? 0);
  const lostCents = (by.lost?.retailCents ?? 0) + (by.walkout?.retailCents ?? 0);
  const unmetByProduct = all(db, `
    SELECT u.product_id AS productId, p.name, p.category, SUM(u.qty) AS unmetUnits,
           SUM(CASE WHEN u.resolution = 'substituted' THEN u.qty ELSE 0 END) AS substitutedUnits,
           SUM(CASE WHEN u.resolution <> 'substituted' THEN u.qty ELSE 0 END) AS lostUnits,
           SUM(CASE WHEN u.resolution <> 'substituted' THEN u.qty * p.price_cents ELSE 0 END) AS lostRetailCents,
           SUM(CASE WHEN u.resolution <> 'substituted' THEN u.qty * (p.price_cents - p.cost_cents) ELSE 0 END) AS lostMarginCents
    FROM unmet_demand u JOIN run_products p ON p.run_id = u.run_id AND p.product_id = u.product_id
    WHERE u.run_id = ? GROUP BY u.product_id ORDER BY lostRetailCents DESC LIMIT 12`, runId);
  const productDays = value(db, 'SELECT COUNT(*) FROM day_product_state WHERE run_id = ?', runId);
  const walkoutsByMission = all(db, "SELECT mission, COUNT(*) AS customers FROM customers WHERE run_id = ? AND outcome = 'walkout' GROUP BY mission ORDER BY customers DESC", runId);
  return {
    events: total.events, productsAffected: total.products, outAtOpenEvents: total.outAtOpen ?? 0,
    averageSellOutHour: total.avgHour, productDays, stockoutRate: ratio(total.events, productDays),
    byCategory, byProduct,
    unmet: {
      note: 'Unmet demand is simulation truth: a real unattended store cannot see what a shopper wanted but did not find. The Store Brain does not use it.',
      substitutedUnits: by.substituted?.units ?? 0, lostUnits, lostRetailCents: lostCents,
      walkoutCustomers: value(db, "SELECT COUNT(*) FROM customers WHERE run_id = ? AND outcome = 'walkout'", runId),
      walkoutsByMission,
      byProduct: unmetByProduct,
    },
  };
}

function lowStock(db, runId) {
  const actions = all(db, "SELECT action, COUNT(*) AS n FROM brain_events WHERE run_id = ? AND type = 'LOW_STOCK' GROUP BY action", runId);
  const byCategory = all(db, `
    SELECT p.category, COUNT(*) AS events FROM brain_events e
    JOIN run_products p ON p.run_id = e.run_id AND p.product_id = e.product_id
    WHERE e.run_id = ? AND e.type = 'LOW_STOCK' GROUP BY p.category ORDER BY events DESC`, runId);
  // Outcome: did a low-stock order keep the product on sale the next day?
  const outcome = one(db, `
    SELECT COUNT(*) AS ordered,
           SUM(CASE WHEN n.stockout_hour IS NULL AND n.out_at_open = 0 THEN 1 ELSE 0 END) AS inStockNextDay
    FROM brain_events e
    JOIN day_product_state n ON n.run_id = e.run_id AND n.product_id = e.product_id AND n.day = e.day + 1
    WHERE e.run_id = ? AND e.type = 'LOW_STOCK' AND e.order_id IS NOT NULL`, runId);
  return {
    events: actions.reduce((a, r) => a + r.n, 0),
    actions: actions.map((r) => ({ action: r.action, count: r.n })),
    byCategory,
    ordersPlaced: outcome.ordered, inStockAllNextDay: outcome.inStockNextDay ?? 0,
    protectionRate: ratio(outcome.inStockNextDay ?? 0, outcome.ordered),
  };
}

function writeoffs(db, runId) {
  const byCategory = all(db, `
    SELECT p.category, SUM(w.qty) AS units, SUM(w.value_cents) AS valueCents, COUNT(DISTINCT w.product_id) AS products
    FROM writeoffs w JOIN run_products p ON p.run_id = w.run_id AND p.product_id = w.product_id
    WHERE w.run_id = ? GROUP BY p.category ORDER BY valueCents DESC`, runId);
  const allCategories = all(db, 'SELECT DISTINCT category FROM run_products WHERE run_id = ? ORDER BY category', runId).map((r) => r.category);
  for (const category of allCategories) {
    if (!byCategory.some((c) => c.category === category)) byCategory.push({ category, units: 0, valueCents: 0, products: 0 });
  }
  const byProduct = all(db, `
    SELECT w.product_id AS productId, p.name, p.pack_size AS pack, p.category, p.shelf_life_days AS shelfLifeDays,
           SUM(w.qty) AS units, SUM(w.value_cents) AS valueCents, COUNT(DISTINCT w.day) AS days,
           (SELECT p.opening_qty + COALESCE(SUM(o.qty_ordered), 0) FROM orders o
             WHERE o.run_id = w.run_id AND o.product_id = w.product_id AND o.receive_day <= (SELECT days FROM runs WHERE run_id = w.run_id)) AS suppliedUnits
    FROM writeoffs w JOIN run_products p ON p.run_id = w.run_id AND p.product_id = w.product_id
    WHERE w.run_id = ? GROUP BY w.product_id ORDER BY valueCents DESC`, runId);
  const total = one(db, 'SELECT COALESCE(SUM(qty), 0) AS units, COALESCE(SUM(value_cents), 0) AS valueCents, COUNT(*) AS records FROM writeoffs WHERE run_id = ?', runId);
  // Near-expiry warnings: how much flagged stock was sold on its last day versus removed
  // next morning? Counted from the flagged batches themselves (sale movements on the last
  // day, write-offs the next morning), so a flag on the final day is not mistaken for a
  // sale just because the run has no following morning.
  const days = value(db, 'SELECT days FROM runs WHERE run_id = ?', runId);
  const near = one(db, `
    SELECT COUNT(*) AS warnings, COALESCE(SUM(s.near_expiry_qty), 0) AS flaggedUnits,
           COALESCE(SUM((SELECT -SUM(m.qty) FROM inventory_movements m JOIN batches b ON b.run_id = m.run_id AND b.batch_id = m.batch_id
              WHERE m.run_id = s.run_id AND m.product_id = s.product_id AND m.type = 'sale' AND m.day = s.day AND b.expiry_day = s.day + 1)), 0) AS soldOnLastDay,
           COALESCE(SUM((SELECT SUM(w.qty) FROM writeoffs w JOIN batches b ON b.run_id = w.run_id AND b.batch_id = w.batch_id
              WHERE w.run_id = s.run_id AND w.product_id = s.product_id AND w.day = s.day + 1 AND b.expiry_day = s.day + 1)), 0) AS removedNextMorning,
           COALESCE(SUM(CASE WHEN s.day = ?2 THEN s.near_expiry_qty ELSE 0 END), 0) AS flaggedOnFinalDay
    FROM day_product_state s
    WHERE s.run_id = ?1 AND s.near_expiry_qty > 0`, runId, days);
  const unresolvedAtHorizon = near.flaggedUnits - near.soldOnLastDay - near.removedNextMorning;
  return {
    units: total.units, valueCents: total.valueCents, records: total.records,
    byCategory, byProduct: byProduct.map((p) => ({ ...p, wasteRate: ratio(p.units, p.suppliedUnits) })),
    nearExpiry: {
      warnings: near.warnings, flaggedUnits: near.flaggedUnits, removedNextMorning: near.removedNextMorning,
      soldOnLastDay: near.soldOnLastDay, flaggedOnFinalDay: near.flaggedOnFinalDay, unresolvedAtHorizon,
      rescueRate: ratio(near.soldOnLastDay, near.flaggedUnits),
      note: `Sold and removed units are counted from the flagged batches' own sale and write-off records. ${unresolvedAtHorizon > 0 ? `${unresolvedAtHorizon} unit(s) flagged on Day ${days} were unsold when the run ended; there is no Day ${days + 1} morning in which to remove them, so they remain in closing inventory.` : 'No flagged unit was left unresolved at the end of the run.'}`,
    },
  };
}

function slowMovers(db, runId) {
  const rows = all(db, `
    SELECT s.product_id AS productId, p.name, p.pack_size AS pack, p.category, p.cost_cents AS costCents,
           p.opening_qty AS openingQty, p.planned_daily_units AS plannedDailyUnits,
           SUM(s.slow_mover) AS flaggedDays, MIN(CASE WHEN s.slow_mover = 1 THEN s.day END) AS firstFlagDay,
           MAX(CASE WHEN s.slow_mover = 1 THEN s.day END) AS lastFlagDay, SUM(s.sold_qty) AS unitsSold,
           SUM(CASE WHEN s.day = (SELECT days FROM runs WHERE run_id = s.run_id) THEN s.closing_qty ELSE 0 END) AS closingQty,
           SUM(CASE WHEN s.day = (SELECT days FROM runs WHERE run_id = s.run_id) THEN s.slow_mover ELSE 0 END) AS flaggedAtClose
    FROM day_product_state s JOIN run_products p ON p.run_id = s.run_id AND p.product_id = s.product_id
    WHERE s.run_id = ? GROUP BY s.product_id HAVING flaggedDays > 0 ORDER BY flaggedDays DESC`, runId);
  const days = value(db, 'SELECT days FROM runs WHERE run_id = ?', runId);
  const adjustedOrders = value(db, "SELECT COUNT(*) FROM brain_events WHERE run_id = ? AND order_id IS NOT NULL AND json_extract(inputs_json, '$.slowAdjusted') = 1", runId);
  return {
    products: rows.map((r) => ({ ...r, unitsPerDay: ratio(r.unitsSold, days), stockValueAtFlagCents: null, closingValueCents: r.closingQty * r.costCents })),
    flagEvents: value(db, "SELECT COUNT(*) FROM brain_events WHERE run_id = ? AND type = 'SLOW_MOVER'", runId),
    clearedEvents: value(db, "SELECT COUNT(*) FROM brain_events WHERE run_id = ? AND type = 'SLOW_MOVER_CLEARED'", runId),
    productDays: rows.reduce((a, r) => a + r.flaggedDays, 0),
    reducedTargetOrders: adjustedOrders,
  };
}

function replenishment(db, runId) {
  const total = one(db, `
    SELECT COUNT(*) AS orders, COALESCE(SUM(qty_ordered), 0) AS units, COALESCE(SUM(total_cents), 0) AS spendCents,
           COALESCE(SUM(cash_constrained), 0) AS reducedByCash, MIN(cash_after_cents) AS minCashAfterCents,
           COALESCE(SUM(qty_requested - qty_ordered), 0) AS unitsCutByCash
    FROM orders WHERE run_id = ?`, runId);
  const skipped = value(db, "SELECT COUNT(*) FROM brain_events WHERE run_id = ? AND action = 'ORDER_SKIPPED_CASH'", runId);
  const tightest = one(db, 'SELECT order_id AS orderId, placed_day AS day, cash_after_cents AS cashAfterCents FROM orders WHERE run_id = ? ORDER BY cash_after_cents ASC LIMIT 1', runId);
  const largestDay = one(db, `
    SELECT placed_day AS day, SUM(total_cents) AS spendCents, MIN(cash_before_cents) AS x, MAX(cash_before_cents) AS cashBeforeCents
    FROM orders WHERE run_id = ? GROUP BY placed_day ORDER BY spendCents DESC LIMIT 1`, runId);
  const byCategory = all(db, `
    SELECT p.category, COUNT(*) AS orders, SUM(o.qty_ordered) AS units, SUM(o.total_cents) AS spendCents
    FROM orders o JOIN run_products p ON p.run_id = o.run_id AND p.product_id = o.product_id
    WHERE o.run_id = ? GROUP BY p.category ORDER BY spendCents DESC`, runId);
  const byTrigger = all(db, 'SELECT trigger, COUNT(*) AS orders, SUM(qty_ordered) AS units, SUM(total_cents) AS spendCents FROM orders WHERE run_id = ? GROUP BY trigger ORDER BY spendCents DESC', runId);
  const lastOrderDay = value(db, 'SELECT MAX(placed_day) FROM orders WHERE run_id = ?', runId);
  const leadTimes = all(db, 'SELECT (receive_day - placed_day) AS leadDays, COUNT(*) AS orders FROM orders WHERE run_id = ? GROUP BY 1', runId);
  return {
    orders: total.orders, units: total.units, spendCents: total.spendCents,
    byCategory, byTrigger, lastOrderDay, leadTimes,
    cash: {
      ordersReducedByCash: total.reducedByCash, ordersSkippedByCash: skipped,
      constrainedReviews: value(db, "SELECT COUNT(*) FROM brain_events WHERE run_id = ? AND type = 'CASH_CONSTRAINT'", runId),
      unitsCutByCash: total.unitsCutByCash,
      minCashAfterOrderCents: total.minCashAfterCents, tightestOrder: tightest ?? null,
      largestOrderingDay: largestDay ? { day: largestDay.day, spendCents: largestDay.spendCents, cashBeforeCents: largestDay.cashBeforeCents } : null,
    },
  };
}

function closingInventory(db, runId) {
  const days = value(db, 'SELECT days FROM runs WHERE run_id = ?', runId);
  const byCategory = all(db, `
    SELECT p.category, SUM(s.closing_qty) AS units, SUM(s.closing_qty * p.cost_cents) AS valueCents,
           SUM(s.closing_qty = 0) AS productsOut, SUM(s.low_stock) AS productsLow, SUM(s.slow_mover) AS productsSlow, COUNT(*) AS products
    FROM day_product_state s JOIN run_products p ON p.run_id = s.run_id AND p.product_id = s.product_id
    WHERE s.run_id = ? AND s.day = ? GROUP BY p.category ORDER BY valueCents DESC`, runId, days);
  const totals = byCategory.reduce((a, c) => ({ units: a.units + c.units, valueCents: a.valueCents + c.valueCents, productsOut: a.productsOut + c.productsOut, productsLow: a.productsLow + c.productsLow, productsSlow: a.productsSlow + c.productsSlow }), { units: 0, valueCents: 0, productsOut: 0, productsLow: 0, productsSlow: 0 });
  const expiringNext = one(db, `
    SELECT COALESCE(SUM(rem.qty), 0) AS units, COALESCE(SUM(rem.qty * b.unit_cost_cents), 0) AS valueCents
    FROM (SELECT batch_id, SUM(qty) AS qty FROM inventory_movements WHERE run_id = ?1 GROUP BY batch_id HAVING SUM(qty) > 0) rem
    JOIN batches b ON b.run_id = ?1 AND b.batch_id = rem.batch_id WHERE b.expiry_day = ?2 + 1`, runId, days);
  return { day: days, ...totals, byCategory, datedToExpireNextMorning: expiringNext };
}

// How the perishable quantity rule actually behaved for the shortest-life lines (shelf
// life of two days or less), read back from the inputs stored with each decision:
// whether the shelf-life cap was below the buffered target (so the buffer had no
// effect), whether nearest-case rounding took the order above the cap, and whether the
// one-case minimum applied.
function shortLifePolicy(db, runId) {
  const products = all(db, 'SELECT product_id, name, pack_size, shelf_life_days, case_pack FROM run_products WHERE run_id = ? AND perishable = 1 AND shelf_life_days <= 2 ORDER BY product_id', runId);
  return products.map((p) => {
    const decisions = all(db, `
      SELECT json_extract(e.inputs_json, '$.targetUnits') AS target, json_extract(e.inputs_json, '$.shelfLifeCapUnits') AS cap,
             json_extract(e.inputs_json, '$.saleableTomorrow') AS saleable, o.qty_ordered AS ordered
      FROM brain_events e JOIN orders o ON o.run_id = e.run_id AND o.order_id = e.order_id
      WHERE e.run_id = ? AND e.product_id = ?`, runId, p.product_id);
    const state = one(db, `
      SELECT SUM(stockout_hour IS NOT NULL OR out_at_open = 1) AS soldOutDays, SUM(closing_qty > 0) AS leftoverDays, SUM(expired_qty) AS expiredUnits
      FROM day_product_state WHERE run_id = ? AND product_id = ?`, runId, p.product_id);
    const aim = (d) => Math.min(d.target, d.cap ?? Infinity) - d.saleable;
    return {
      productId: p.product_id, name: `${p.name} ${p.pack_size}`, shelfLifeDays: p.shelf_life_days, casePack: p.case_pack,
      orders: decisions.length,
      capBoundOrders: decisions.filter((d) => d.cap !== null && d.cap < d.target).length,
      aboveCapByRounding: decisions.filter((d) => d.cap !== null && d.ordered + d.saleable > d.cap + 1e-9).length,
      minimumCaseOrders: decisions.filter((d) => aim(d) > 0 && Math.round(aim(d) / p.case_pack) === 0).length,
      soldOutDays: state.soldOutDays ?? 0, leftoverDays: state.leftoverDays ?? 0, expiredUnits: state.expiredUnits ?? 0,
    };
  });
}

// Inventory value at comparable points of each day: before trading (after the morning
// delivery and expiry removal), at close, and at close plus orders already paid for
// delivery next morning. Also how many products still hold units from their opening batch.
function inventoryPositions(db, runId) {
  const days = value(db, 'SELECT days FROM runs WHERE run_id = ?', runId);
  const movementValue = all(db, `
    SELECT m.day, m.phase, SUM(m.qty * b.unit_cost_cents) AS cents FROM inventory_movements m
    JOIN batches b ON b.run_id = m.run_id AND b.batch_id = m.batch_id WHERE m.run_id = ? GROUP BY m.day, m.phase`, runId);
  const delta = new Map(movementValue.map((r) => [`${r.day}|${r.phase}`, r.cents]));
  const stored = all(db, 'SELECT day, closing_inventory_cents, order_spend_cents FROM run_days WHERE run_id = ? ORDER BY day', runId);
  const opening = all(db, `
    SELECT m.day, b.batch_id, SUM(m.qty) AS qty FROM batches b JOIN inventory_movements m ON m.run_id = b.run_id AND m.batch_id = b.batch_id
    WHERE b.run_id = ? AND b.source = 'opening' GROUP BY b.batch_id, m.day ORDER BY m.day`, runId);
  const balance = new Map();
  const heldByDay = new Map();
  let cursor = 0;
  let previousClose = 0;
  const daily = stored.map((d) => {
    while (cursor < opening.length && opening[cursor].day <= d.day) {
      const r = opening[cursor];
      balance.set(r.batch_id, (balance.get(r.batch_id) ?? 0) + r.qty);
      cursor += 1;
    }
    heldByDay.set(d.day, [...balance.values()].filter((q) => q > 0).length);
    const preTradeCents = previousClose + (delta.get(`${d.day}|pre_open`) ?? 0);
    previousClose = d.closing_inventory_cents;
    return {
      day: d.day, preTradeCents, closingCents: d.closing_inventory_cents, inboundPaidCents: d.order_spend_cents,
      closingPlusInboundCents: d.closing_inventory_cents + d.order_spend_cents, openingBatchesHeld: heldByDay.get(d.day),
    };
  });
  const settledRows = daily.filter((d) => d.day >= 15 && d.day < days);
  const settled = settledRows.length ? {
    fromDay: 15, toDay: days - 1,
    meanClosingCents: Math.round(settledRows.reduce((a, d) => a + d.closingCents, 0) / settledRows.length),
    minClosingCents: Math.min(...settledRows.map((d) => d.closingCents)), maxClosingCents: Math.max(...settledRows.map((d) => d.closingCents)),
  } : null;
  return {
    note: 'Before-trading value includes that morning\'s delivery and excludes stock removed for expiry. Opening inventory (Day 1, before trading) is comparable with before-trading values, not with closing values.',
    daily, settled,
  };
}

// ---- condition -> action -> outcome case files --------------------------------------
function nextDayState(db, runId, productId, day) {
  return one(db, 'SELECT * FROM day_product_state WHERE run_id = ? AND product_id = ? AND day = ?', runId, productId, day);
}
function productName(db, runId, productId) {
  const p = one(db, 'SELECT name, pack_size FROM run_products WHERE run_id = ? AND product_id = ?', runId, productId);
  return p ? `${p.name} ${p.pack_size}` : productId;
}
const eventLink = (e) => ({ kind: 'event', eventId: e.event_id, day: e.day, productId: e.product_id });

function stockoutCase(db, runId) {
  const worst = one(db, `
    SELECT s.day, s.product_id, s.unmet_qty, s.stockout_hour, s.sold_qty FROM day_product_state s
    WHERE s.run_id = ? AND s.stockout_hour IS NOT NULL AND s.day < (SELECT days FROM runs WHERE run_id = s.run_id)
    ORDER BY s.unmet_qty DESC, s.day LIMIT 1`, runId);
  if (!worst) return { kind: 'stockout', title: 'Sold out during trading', occurred: false, summary: 'No product sold out during trading in this run (0 events).', steps: [] };
  const event = parse(one(db, "SELECT * FROM brain_events WHERE run_id = ? AND day = ? AND product_id = ? AND type = 'SOLD_OUT'", runId, worst.day, worst.product_id));
  const order = event?.order_id ? one(db, 'SELECT * FROM orders WHERE run_id = ? AND order_id = ?', runId, event.order_id) : null;
  const next = nextDayState(db, runId, worst.product_id, worst.day + 1);
  const name = productName(db, runId, worst.product_id);
  const steps = [
    { stage: 'Condition detected', day: worst.day, text: `${name} sold out at ${hourLabel(worst.stockout_hour)} on Day ${worst.day} after selling ${worst.sold_qty} units. ${worst.unmet_qty} later request(s) could not be met (simulation truth).`, link: { kind: 'product', productId: worst.product_id, day: worst.day } },
  ];
  if (event) steps.push({ stage: 'Brain action', day: worst.day, text: event.reason, link: eventLink(event), inputs: event.inputs });
  if (order && next) {
    steps.push({ stage: 'Recorded outcome', day: worst.day + 1, text: `Order ${order.order_id} (${order.qty_ordered} units, ${money(order.total_cents)}) was received before opening on Day ${worst.day + 1}. That day the store sold ${next.sold_qty} units and ${next.stockout_hour === null ? `closed with ${next.closing_qty} in stock: availability restored` : `sold out again at ${hourLabel(next.stockout_hour)}: the uplifted order was still too small`}.`, link: { kind: 'order', orderId: order.order_id, day: worst.day + 1, productId: worst.product_id } });
  }
  return { kind: 'stockout', title: 'Worst sold-out day', occurred: true, productId: worst.product_id, productName: name, day: worst.day, summary: `${name}, Day ${worst.day}`, steps };
}

function expiryCase(db, runId) {
  const event = parse(one(db, "SELECT * FROM brain_events WHERE run_id = ? AND type = 'EXPIRED' AND day > 7 ORDER BY json_extract(inputs_json, '$.valueCents') DESC LIMIT 1", runId)
    ?? one(db, "SELECT * FROM brain_events WHERE run_id = ? AND type = 'EXPIRED' ORDER BY json_extract(inputs_json, '$.valueCents') DESC LIMIT 1", runId));
  if (!event) return { kind: 'expiry', title: 'Expired stock removed', occurred: false, summary: 'No stock expired in this run (0 units written off).', steps: [] };
  const name = productName(db, runId, event.product_id);
  const batch = one(db, 'SELECT * FROM batches WHERE run_id = ? AND batch_id = ?', runId, event.inputs.batchIds[0]);
  const sourceOrder = batch?.order_id ? one(db, 'SELECT * FROM orders WHERE run_id = ? AND order_id = ?', runId, batch.order_id) : null;
  const sourceEvent = sourceOrder ? parse(one(db, 'SELECT * FROM brain_events WHERE run_id = ? AND order_id = ?', runId, sourceOrder.order_id)) : null;
  const warning = parse(one(db, "SELECT * FROM brain_events WHERE run_id = ? AND type = 'NEAR_EXPIRY' AND product_id = ? AND day = ?", runId, event.product_id, event.day - 1));
  const steps = [];
  if (sourceEvent) {
    steps.push({ stage: 'Earlier decision', day: sourceOrder.placed_day, text: `At close on Day ${sourceOrder.placed_day} the Brain forecast ${sourceEvent.inputs.forecastTomorrow} units for the next day and ordered ${sourceOrder.qty_ordered} (batch ${batch.batch_id}, received Day ${batch.received_day}, last sale day ${batch.expiry_day - 1}).`, link: eventLink(sourceEvent), inputs: sourceEvent.inputs });
  } else if (batch) {
    steps.push({ stage: 'Earlier decision', day: batch.received_day, text: `Batch ${batch.batch_id} was part of the opening inventory: ${batch.qty_received} units from the pre-opening range plan, last sale day ${batch.expiry_day - 1}.`, link: { kind: 'product', productId: event.product_id, day: batch.received_day } });
  }
  if (warning) steps.push({ stage: 'Condition detected', day: warning.day, text: warning.reason, link: eventLink(warning), inputs: warning.inputs });
  steps.push({ stage: 'Brain action', day: event.day, text: event.reason, link: eventLink(event), inputs: event.inputs });
  const sameDay = nextDayState(db, runId, event.product_id, event.day);
  const orderThatNight = one(db, 'SELECT * FROM orders WHERE run_id = ? AND product_id = ? AND placed_day = ?', runId, event.product_id, event.day);
  if (sameDay) steps.push({ stage: 'Recorded outcome', day: event.day, text: `After the removal, Day ${event.day} sold ${sameDay.sold_qty} units and closed with ${sameDay.closing_qty}. ${orderThatNight ? `That night the Brain ordered ${orderThatNight.qty_ordered} units (order ${orderThatNight.order_id}) using the updated 7-day demand rate.` : 'No order was placed that night.'}`, link: { kind: 'product', productId: event.product_id, day: event.day } });
  return { kind: 'expiry', title: 'Largest expiry write-off after the first week', occurred: true, productId: event.product_id, productName: name, day: event.day, summary: `${name}, Day ${event.day}: ${event.inputs.units} units, ${money(event.inputs.valueCents)}`, steps };
}

function slowMoverCase(db, runId) {
  const top = one(db, `
    SELECT product_id, SUM(slow_mover) AS flaggedDays FROM day_product_state WHERE run_id = ?
    GROUP BY product_id HAVING flaggedDays > 0 ORDER BY flaggedDays DESC LIMIT 1`, runId);
  if (!top) return { kind: 'slow', title: 'Slow-moving stock', occurred: false, summary: 'No product met the slow-mover rule in this run (0 flags).', steps: [] };
  const name = productName(db, runId, top.product_id);
  const flag = parse(one(db, "SELECT * FROM brain_events WHERE run_id = ? AND type = 'SLOW_MOVER' AND product_id = ? ORDER BY day LIMIT 1", runId, top.product_id));
  const cleared = parse(one(db, "SELECT * FROM brain_events WHERE run_id = ? AND type = 'SLOW_MOVER_CLEARED' AND product_id = ? AND day > ? ORDER BY day LIMIT 1", runId, top.product_id, flag.day));
  const nextOrder = parse(one(db, 'SELECT * FROM brain_events WHERE run_id = ? AND product_id = ? AND order_id IS NOT NULL AND day >= ? ORDER BY day LIMIT 1', runId, top.product_id, flag.day));
  const product = one(db, 'SELECT opening_qty, planned_daily_units FROM run_products WHERE run_id = ? AND product_id = ?', runId, top.product_id);
  const steps = [
    { stage: 'Earlier decision', day: 1, text: `The pre-opening plan assumed ${product.planned_daily_units} units a day and opened with ${product.opening_qty} units.`, link: { kind: 'product', productId: top.product_id, day: 1 } },
    { stage: 'Condition detected', day: flag.day, text: flag.reason, link: eventLink(flag), inputs: flag.inputs },
  ];
  if (cleared) steps.push({ stage: 'Recorded outcome', day: cleared.day, text: `Flag cleared on Day ${cleared.day} after ${top.flaggedDays} flagged day(s): ${cleared.reason}`, link: eventLink(cleared) });
  else steps.push({ stage: 'Recorded outcome', day: null, text: `Still flagged at the end of the run after ${top.flaggedDays} flagged day(s); the stock was never reordered.`, link: { kind: 'product', productId: top.product_id } });
  if (nextOrder) steps.push({ stage: 'Brain action', day: nextOrder.day, text: `First reorder after the flag, Day ${nextOrder.day}: ${nextOrder.inputs.orderedUnits} units against a ${nextOrder.inputs.targetCoverDays}-day target${nextOrder.inputs.slowAdjusted ? ' (reduced from 7 days because of the slow-mover flag)' : ''}.`, link: eventLink(nextOrder), inputs: nextOrder.inputs });
  return { kind: 'slow', title: 'Longest-flagged slow mover', occurred: true, productId: top.product_id, productName: name, day: flag.day, summary: `${name}: flagged ${top.flaggedDays} day(s) from Day ${flag.day}`, steps };
}

function lowStockCase(db, runId) {
  const event = parse(one(db, `
    SELECT e.* FROM brain_events e JOIN run_products p ON p.run_id = e.run_id AND p.product_id = e.product_id
    WHERE e.run_id = ? AND e.type = 'LOW_STOCK' AND e.order_id IS NOT NULL AND p.perishable = 0
    ORDER BY json_extract(e.inputs_json, '$.orderCostCents') DESC LIMIT 1`, runId));
  if (!event) return { kind: 'low', title: 'Low-stock replenishment', occurred: false, summary: 'No low-stock order was placed for an ambient product in this run (0 events).', steps: [] };
  const name = productName(db, runId, event.product_id);
  const order = one(db, 'SELECT * FROM orders WHERE run_id = ? AND order_id = ?', runId, event.order_id);
  const next = nextDayState(db, runId, event.product_id, event.day + 1);
  const steps = [
    { stage: 'Condition detected', day: event.day, text: `${name}: ${event.inputs.saleableTomorrow} units left at close on Day ${event.day}, below the threshold of ${event.inputs.lowThresholdUnits} (2 days of forecast demand at ${event.inputs.forecastTomorrow}/day).`, link: eventLink(event), inputs: event.inputs },
    { stage: 'Brain action', day: event.day, text: `Ordered ${order.qty_ordered} units to reach ${event.inputs.targetCoverDays} days of cover. Cash before ${money(order.cash_before_cents)}, after ${money(order.cash_after_cents)}.`, link: { kind: 'order', orderId: order.order_id, day: event.day, productId: event.product_id } },
  ];
  if (next) steps.push({ stage: 'Recorded outcome', day: event.day + 1, text: `Received ${next.received_qty} units before opening on Day ${event.day + 1}; sold ${next.sold_qty} and closed with ${next.closing_qty}. ${next.stockout_hour === null ? 'No stock-out followed.' : `It still sold out at ${hourLabel(next.stockout_hour)}.`}`, link: { kind: 'product', productId: event.product_id, day: event.day + 1 } });
  return { kind: 'low', title: 'Largest low-stock replenishment', occurred: true, productId: event.product_id, productName: name, day: event.day, summary: `${name}, Day ${event.day}`, steps };
}

function cashCase(db, runId, replen) {
  const event = parse(one(db, "SELECT * FROM brain_events WHERE run_id = ? AND type = 'CASH_CONSTRAINT' ORDER BY json_extract(inputs_json, '$.unfundedCents') DESC LIMIT 1", runId));
  if (!event) {
    const t = replen.cash.tightestOrder;
    return {
      kind: 'cash', title: 'Cash-constrained replenishment', occurred: false,
      summary: `0 orders were reduced or skipped for lack of cash. ${t ? `The closest the store came was ${money(t.cashAfterCents)} left after order ${t.orderId} on Day ${t.day}.` : ''}`,
      steps: t ? [{ stage: 'Evidence', day: t.day, text: `Lowest cash balance immediately after any order: ${money(t.cashAfterCents)} (order ${t.orderId}, Day ${t.day}). Every order was checked against cash before it was placed.`, link: { kind: 'order', orderId: t.orderId, day: t.day } }] : [],
    };
  }
  return {
    kind: 'cash', title: 'Cash-constrained replenishment', occurred: true, day: event.day, summary: `Day ${event.day}: ${event.inputs.constrainedCount} request(s) limited by cash`,
    steps: [{ stage: 'Condition detected', day: event.day, text: event.reason, link: eventLink(event), inputs: event.inputs }],
  };
}

export function buildOperations(db, runId) {
  const replen = replenishment(db, runId);
  return {
    brain: brainSummary(db, runId),
    stockouts: stockouts(db, runId),
    lowStock: lowStock(db, runId),
    writeoffs: writeoffs(db, runId),
    slowMovers: slowMovers(db, runId),
    replenishment: replen,
    closingInventory: closingInventory(db, runId),
    shortLifePolicy: shortLifePolicy(db, runId),
    inventoryPositions: inventoryPositions(db, runId),
    cases: [stockoutCase(db, runId), expiryCase(db, runId), lowStockCase(db, runId), slowMoverCase(db, runId), cashCase(db, runId, replen)],
  };
}
