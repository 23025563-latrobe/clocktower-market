// Part 1 - Business Performance. Every figure is aggregated from primary records of
// one run: transaction lines, customers, write-offs, orders, the cash ledger and
// inventory movements. The stored end-of-day summaries (run_days) are used only for
// the calendar; Commercial Assurance separately checks them against these records.
import { all, one, value, DAY_TYPE_LABEL } from './sql.js';

const ratio = (a, b) => (b ? a / b : 0);

export function storeTotals(db, runId) {
  const sales = one(db, `
    SELECT COALESCE(SUM(qty), 0) AS units, COALESCE(SUM(line_total_cents), 0) AS revenue,
           COALESCE(SUM(qty * unit_cost_cents), 0) AS cogs
    FROM transaction_lines WHERE run_id = ?`, runId);
  const customers = value(db, 'SELECT COUNT(*) FROM customers WHERE run_id = ?', runId);
  const walkouts = value(db, "SELECT COUNT(*) FROM customers WHERE run_id = ? AND outcome = 'walkout'", runId);
  const transactions = value(db, 'SELECT COUNT(*) FROM transactions WHERE run_id = ?', runId);
  const writeoff = one(db, 'SELECT COALESCE(SUM(qty), 0) AS units, COALESCE(SUM(value_cents), 0) AS cents FROM writeoffs WHERE run_id = ?', runId);
  const orders = one(db, 'SELECT COUNT(*) AS n, COALESCE(SUM(qty_ordered), 0) AS units, COALESCE(SUM(total_cents), 0) AS cents FROM orders WHERE run_id = ?', runId);
  const closingCash = value(db, 'SELECT balance_after_cents FROM cash_ledger WHERE run_id = ? ORDER BY entry_id DESC LIMIT 1', runId);
  const inventory = one(db, `
    SELECT COALESCE(SUM(m.qty), 0) AS units, COALESCE(SUM(m.qty * b.unit_cost_cents), 0) AS cents
    FROM inventory_movements m JOIN batches b ON b.run_id = m.run_id AND b.batch_id = m.batch_id
    WHERE m.run_id = ?`, runId);
  const run = one(db, 'SELECT days, opening_cash_cents, opening_inventory_cost_cents, inventory_budget_cents FROM runs WHERE run_id = ?', runId);
  const grossProfit = sales.revenue - sales.cogs;
  return {
    days: run.days,
    customers, walkouts, transactions,
    conversionRate: ratio(transactions, customers),
    unitsSold: sales.units,
    revenueCents: sales.revenue,
    cogsCents: sales.cogs,
    grossProfitCents: grossProfit,
    grossMargin: ratio(grossProfit, sales.revenue),
    writeoffUnits: writeoff.units,
    writeoffCents: writeoff.cents,
    writeoffShareOfRevenue: ratio(writeoff.cents, sales.revenue),
    grossProfitAfterWriteoffCents: grossProfit - writeoff.cents,
    replenishmentOrders: orders.n,
    replenishmentUnits: orders.units,
    replenishmentSpendCents: orders.cents,
    openingCashCents: run.opening_cash_cents,
    closingCashCents: closingCash,
    openingInventoryCents: run.opening_inventory_cost_cents,
    inventoryBudgetCents: run.inventory_budget_cents,
    closingInventoryUnits: inventory.units,
    closingInventoryCents: inventory.cents,
    avgCustomersPerDay: ratio(customers, run.days),
    avgBasketUnits: ratio(sales.units, transactions),
    avgTransactionCents: ratio(sales.revenue, transactions),
    avgRevenuePerDayCents: ratio(sales.revenue, run.days),
  };
}

export function dailySeries(db, runId) {
  const calendar = all(db, 'SELECT day, date, weekday, day_type, holiday_name, awareness_factor FROM run_days WHERE run_id = ? ORDER BY day', runId);
  const customers = new Map(all(db, 'SELECT day, COUNT(*) AS n FROM customers WHERE run_id = ? GROUP BY day', runId).map((r) => [r.day, r.n]));
  const sales = new Map(all(db, `
    SELECT t.day, COUNT(DISTINCT t.txn_id) AS txns, SUM(l.qty) AS units, SUM(l.line_total_cents) AS revenue,
           SUM(l.qty * l.unit_cost_cents) AS cogs
    FROM transactions t JOIN transaction_lines l ON l.run_id = t.run_id AND l.txn_id = t.txn_id
    WHERE t.run_id = ? GROUP BY t.day`, runId).map((r) => [r.day, r]));
  const writeoffs = new Map(all(db, 'SELECT day, SUM(value_cents) AS cents FROM writeoffs WHERE run_id = ? GROUP BY day', runId).map((r) => [r.day, r.cents]));
  const spend = new Map(all(db, 'SELECT placed_day AS day, SUM(total_cents) AS cents FROM orders WHERE run_id = ? GROUP BY placed_day', runId).map((r) => [r.day, r.cents]));
  const stockouts = new Map(all(db, 'SELECT day, COUNT(*) AS n FROM day_product_state WHERE run_id = ? AND (stockout_hour IS NOT NULL OR out_at_open = 1) GROUP BY day', runId).map((r) => [r.day, r.n]));
  const stockValue = new Map(all(db, `
    SELECT s.day, SUM(s.closing_qty * p.cost_cents) AS cents FROM day_product_state s
    JOIN run_products p ON p.run_id = s.run_id AND p.product_id = s.product_id WHERE s.run_id = ? GROUP BY s.day`, runId).map((r) => [r.day, r.cents]));
  return calendar.map((c) => {
    const s = sales.get(c.day) ?? { txns: 0, units: 0, revenue: 0, cogs: 0 };
    return {
      day: c.day, date: c.date, weekday: c.weekday, dayType: c.day_type, holidayName: c.holiday_name, awareness: c.awareness_factor,
      customers: customers.get(c.day) ?? 0, transactions: s.txns, units: s.units, revenueCents: s.revenue,
      grossProfitCents: s.revenue - s.cogs, writeoffCents: writeoffs.get(c.day) ?? 0,
      replenishmentCents: spend.get(c.day) ?? 0, stockouts: stockouts.get(c.day) ?? 0,
      closingInventoryCents: stockValue.get(c.day) ?? 0,
    };
  });
}

function dayTypeComparison(series) {
  const groups = {};
  for (const d of series) {
    const g = (groups[d.dayType] ??= { dayType: d.dayType, label: DAY_TYPE_LABEL[d.dayType], days: 0, customers: 0, transactions: 0, units: 0, revenueCents: 0, holidays: [] });
    g.days += 1; g.customers += d.customers; g.transactions += d.transactions; g.units += d.units; g.revenueCents += d.revenueCents;
    if (d.holidayName) g.holidays.push({ day: d.day, name: d.holidayName });
  }
  const shape = (g) => ({
    ...g,
    avgCustomers: ratio(g.customers, g.days), avgTransactions: ratio(g.transactions, g.days),
    avgRevenueCents: ratio(g.revenueCents, g.days), avgBasketUnits: ratio(g.units, g.transactions),
    avgTransactionCents: ratio(g.revenueCents, g.transactions),
  });
  const weekend = { dayType: 'weekend', label: 'Weekend & public holiday (combined)', days: 0, customers: 0, transactions: 0, units: 0, revenueCents: 0, holidays: [] };
  for (const key of ['saturday', 'sunday']) {
    const g = groups[key];
    if (!g) continue;
    for (const f of ['days', 'customers', 'transactions', 'units', 'revenueCents']) weekend[f] += g[f];
    weekend.holidays.push(...g.holidays);
  }
  return {
    rows: ['weekday', 'saturday', 'sunday'].filter((k) => groups[k]).map((k) => shape(groups[k])),
    weekend: shape(weekend),
    weekday: groups.weekday ? shape(groups.weekday) : null,
  };
}

function weeklySummary(series) {
  const weeks = [];
  for (const d of series) {
    const index = Math.floor((d.day - 1) / 7);
    const w = (weeks[index] ??= { week: index + 1, fromDay: d.day, toDay: d.day, days: 0, customers: 0, revenueCents: 0, grossProfitCents: 0, writeoffCents: 0, stockouts: 0 });
    w.toDay = d.day; w.days += 1; w.customers += d.customers; w.revenueCents += d.revenueCents;
    w.grossProfitCents += d.grossProfitCents; w.writeoffCents += d.writeoffCents; w.stockouts += d.stockouts;
  }
  return weeks.map((w) => ({ ...w, avgCustomers: ratio(w.customers, w.days), avgRevenueCents: ratio(w.revenueCents, w.days) }));
}

function hourlyActivity(db, runId) {
  const rows = all(db, `
    SELECT d.day_type AS dayType, c.hour, COUNT(*) AS customers
    FROM customers c JOIN run_days d ON d.run_id = c.run_id AND d.day = c.day
    WHERE c.run_id = ? GROUP BY d.day_type, c.hour`, runId);
  const dayCounts = Object.fromEntries(all(db, 'SELECT day_type, COUNT(*) AS n FROM run_days WHERE run_id = ? GROUP BY day_type', runId).map((r) => [r.day_type, r.n]));
  return rows.map((r) => ({ dayType: r.dayType, label: DAY_TYPE_LABEL[r.dayType], hour: r.hour, avgCustomers: ratio(r.customers, dayCounts[r.dayType]) }));
}

function missionPerformance(db, runId, config) {
  const rows = all(db, `
    SELECT c.mission, COUNT(*) AS customers, SUM(c.outcome = 'walkout') AS walkouts,
           SUM(c.units_wanted) AS unitsWanted, SUM(c.units_bought) AS unitsBought,
           COALESCE(SUM(t.total_cents), 0) AS revenue, COUNT(t.txn_id) AS transactions
    FROM customers c LEFT JOIN transactions t ON t.run_id = c.run_id AND t.txn_id = c.txn_id
    WHERE c.run_id = ? GROUP BY c.mission ORDER BY revenue DESC`, runId);
  const total = rows.reduce((a, r) => a + r.customers, 0);
  return rows.map((r) => ({
    mission: r.mission, label: config?.customer?.missions?.[r.mission]?.label ?? r.mission,
    customers: r.customers, share: ratio(r.customers, total), walkouts: r.walkouts, transactions: r.transactions,
    avgBasketUnits: ratio(r.unitsBought, r.transactions), avgTransactionCents: ratio(r.revenue, r.transactions),
    revenueCents: r.revenue, fillRate: ratio(r.unitsBought, r.unitsWanted),
  }));
}

export function productPerformance(db, runId) {
  const days = value(db, 'SELECT days FROM runs WHERE run_id = ?', runId);
  const rows = all(db, `
    SELECT p.product_id AS productId, p.name, p.pack_size AS pack, p.category, p.demand_group AS demandGroup,
           p.cost_cents AS costCents, p.price_cents AS priceCents, p.perishable, p.shelf_life_days AS shelfLifeDays,
           p.opening_qty AS openingQty, p.planned_daily_units AS plannedDailyUnits,
           COALESCE(s.units, 0) AS units, COALESCE(s.revenue, 0) AS revenueCents, COALESCE(s.cogs, 0) AS cogsCents,
           COALESCE(st.received, 0) AS receivedUnits, COALESCE(st.expired, 0) AS expiredUnits,
           COALESCE(st.unmet, 0) AS unmetUnits, COALESCE(st.stockoutDays, 0) AS stockoutDays,
           COALESCE(st.lowDays, 0) AS lowStockDays, COALESCE(st.slowDays, 0) AS slowMoverDays,
           COALESCE(st.zeroSaleDays, 0) AS zeroSaleDays, COALESCE(st.closingQty, 0) AS closingQty,
           COALESCE(st.lastFortnightUnits, 0) AS lastFortnightUnits
    FROM run_products p
    LEFT JOIN (SELECT product_id, SUM(qty) AS units, SUM(line_total_cents) AS revenue, SUM(qty * unit_cost_cents) AS cogs
               FROM transaction_lines WHERE run_id = ?1 GROUP BY product_id) s ON s.product_id = p.product_id
    LEFT JOIN (SELECT product_id, SUM(received_qty) AS received, SUM(expired_qty) AS expired, SUM(unmet_qty) AS unmet,
                      SUM(stockout_hour IS NOT NULL OR out_at_open = 1) AS stockoutDays, SUM(low_stock) AS lowDays,
                      SUM(slow_mover) AS slowDays, SUM(sold_qty = 0) AS zeroSaleDays,
                      SUM(CASE WHEN day = ?2 THEN closing_qty ELSE 0 END) AS closingQty,
                      SUM(CASE WHEN day > ?2 - 14 THEN sold_qty ELSE 0 END) AS lastFortnightUnits
               FROM day_product_state WHERE run_id = ?1 GROUP BY product_id) st ON st.product_id = p.product_id
    WHERE p.run_id = ?1 ORDER BY p.product_id`, runId, days);
  return rows.map((r) => {
    const supplied = r.openingQty + r.receivedUnits;
    const recentRate = r.lastFortnightUnits / Math.min(14, days);
    return {
      ...r,
      perishable: r.perishable === 1,
      grossProfitCents: r.revenueCents - r.cogsCents,
      writeoffCents: r.expiredUnits * r.costCents,
      unitsPerDay: ratio(r.units, days),
      sellThrough: ratio(r.units, supplied),
      wasteRate: ratio(r.expiredUnits, supplied),
      closingValueCents: r.closingQty * r.costCents,
      closingCoverDays: recentRate > 0 ? r.closingQty / recentRate : null,
      planRatio: r.plannedDailyUnits > 0 ? ratio(r.units, days) / r.plannedDailyUnits : null,
    };
  });
}

function categoryPerformance(products, totals) {
  const map = new Map();
  for (const p of products) {
    const c = map.get(p.category) ?? { category: p.category, products: 0, units: 0, revenueCents: 0, cogsCents: 0, grossProfitCents: 0, writeoffUnits: 0, writeoffCents: 0, stockoutDays: 0, unmetUnits: 0, closingUnits: 0, closingValueCents: 0 };
    c.products += 1; c.units += p.units; c.revenueCents += p.revenueCents; c.cogsCents += p.cogsCents;
    c.grossProfitCents += p.grossProfitCents; c.writeoffUnits += p.expiredUnits; c.writeoffCents += p.writeoffCents;
    c.stockoutDays += p.stockoutDays; c.unmetUnits += p.unmetUnits; c.closingUnits += p.closingQty; c.closingValueCents += p.closingValueCents;
    map.set(p.category, c);
  }
  return [...map.values()].map((c) => ({
    ...c,
    grossMargin: ratio(c.grossProfitCents, c.revenueCents),
    revenueShare: ratio(c.revenueCents, totals.revenueCents),
    profitShare: ratio(c.grossProfitCents, totals.grossProfitCents),
    grossProfitAfterWriteoffCents: c.grossProfitCents - c.writeoffCents,
    writeoffShareOfRevenue: ratio(c.writeoffCents, c.revenueCents),
  })).sort((a, b) => b.revenueCents - a.revenueCents);
}

export function buildPerformance(db, runId, config) {
  const totals = storeTotals(db, runId);
  const series = dailySeries(db, runId);
  const products = productPerformance(db, runId);
  const categories = categoryPerformance(products, totals);
  const byRevenue = [...products].sort((a, b) => b.revenueCents - a.revenueCents);
  const weak = [...products].sort((a, b) => a.unitsPerDay - b.unitsPerDay);
  const best = series.reduce((a, d) => (d.revenueCents > a.revenueCents ? d : a), series[0]);
  const worst = series.reduce((a, d) => (d.revenueCents < a.revenueCents ? d : a), series[0]);
  return {
    totals,
    daily: series,
    weeks: weeklySummary(series),
    dayTypes: dayTypeComparison(series),
    hourly: hourlyActivity(db, runId),
    missions: missionPerformance(db, runId, config),
    categories,
    products,
    topProducts: byRevenue.slice(0, 10).map((p) => p.productId),
    weakProducts: weak.slice(0, 10).map((p) => p.productId),
    bestDay: best, worstDay: worst,
  };
}
