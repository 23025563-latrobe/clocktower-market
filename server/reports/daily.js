// Daily Report and drill-down evidence. One reusable builder serves any day of any
// run; nothing here is written per day, it is read back from the stored history.
import { all, one, value, DAY_TYPE_LABEL } from './sql.js';

const parseEvent = (e) => ({
  eventId: e.event_id, day: e.day, phase: e.phase, type: e.type, productId: e.product_id, productName: e.product_name ?? null,
  action: e.action, orderId: e.order_id, reason: e.reason, inputs: JSON.parse(e.inputs_json),
});

export function listDays(db, runId) {
  return all(db, `
    SELECT day, date, weekday, day_type AS dayType, holiday_name AS holidayName, customers, transactions,
           revenue_cents AS revenueCents, writeoff_cents AS writeoffCents, order_spend_cents AS orderSpendCents,
           closing_cash_cents AS closingCashCents,
           (SELECT COUNT(*) FROM day_product_state s WHERE s.run_id = d.run_id AND s.day = d.day AND (s.stockout_hour IS NOT NULL OR s.out_at_open = 1)) AS stockouts
    FROM run_days d WHERE run_id = ? ORDER BY day`, runId);
}

export function buildDailyReport(db, runId, day) {
  const stored = one(db, 'SELECT * FROM run_days WHERE run_id = ? AND day = ?', runId, day);
  if (!stored) return null;
  const run = one(db, 'SELECT days FROM runs WHERE run_id = ?', runId);

  // Recomputed from primary records, shown beside the stored day-close figures.
  const sales = one(db, `
    SELECT COUNT(DISTINCT t.txn_id) AS transactions, COALESCE(SUM(l.qty), 0) AS units,
           COALESCE(SUM(l.line_total_cents), 0) AS revenue, COALESCE(SUM(l.qty * l.unit_cost_cents), 0) AS cogs
    FROM transactions t JOIN transaction_lines l ON l.run_id = t.run_id AND l.txn_id = t.txn_id
    WHERE t.run_id = ? AND t.day = ?`, runId, day);
  const customers = one(db, "SELECT COUNT(*) AS n, SUM(outcome = 'walkout') AS walkouts, SUM(outcome = 'partial') AS partial FROM customers WHERE run_id = ? AND day = ?", runId, day);
  const orderDocs = one(db, 'SELECT COUNT(*) AS n, COALESCE(SUM(qty_ordered), 0) AS units, COALESCE(SUM(total_cents), 0) AS cents FROM orders WHERE run_id = ? AND placed_day = ?', runId, day);
  const writeoffDocs = one(db, 'SELECT COALESCE(SUM(qty), 0) AS units, COALESCE(SUM(value_cents), 0) AS cents FROM writeoffs WHERE run_id = ? AND day = ?', runId, day);
  const ledger = all(db, 'SELECT entry_id AS entryId, phase, type, amount_cents AS amountCents, balance_after_cents AS balanceAfterCents, ref_id AS refId, note FROM cash_ledger WHERE run_id = ? AND day = ? ORDER BY entry_id', runId, day);
  const ledgerClosing = value(db, 'SELECT balance_after_cents FROM cash_ledger WHERE run_id = ? AND day <= ? ORDER BY entry_id DESC LIMIT 1', runId, day);

  const hourly = all(db, `
    SELECT c.hour, COUNT(*) AS customers, COUNT(c.txn_id) AS transactions, COALESCE(SUM(t.total_cents), 0) AS revenueCents
    FROM customers c LEFT JOIN transactions t ON t.run_id = c.run_id AND t.txn_id = c.txn_id
    WHERE c.run_id = ? AND c.day = ? GROUP BY c.hour ORDER BY c.hour`, runId, day);
  const missions = all(db, `
    SELECT c.mission, COUNT(*) AS customers, COUNT(c.txn_id) AS transactions, COALESCE(SUM(t.total_cents), 0) AS revenueCents
    FROM customers c LEFT JOIN transactions t ON t.run_id = c.run_id AND t.txn_id = c.txn_id
    WHERE c.run_id = ? AND c.day = ? GROUP BY c.mission ORDER BY customers DESC`, runId, day);

  const products = all(db, `
    SELECT s.product_id AS productId, p.name, p.pack_size AS pack, p.category, p.perishable, p.price_cents AS priceCents, p.cost_cents AS costCents,
           s.opening_qty AS openingQty, s.received_qty AS receivedQty, s.expired_qty AS expiredQty, s.sold_qty AS soldQty,
           s.closing_qty AS closingQty, s.unmet_qty AS unmetQty, s.stockout_hour AS stockoutHour, s.out_at_open AS outAtOpen,
           s.low_stock AS lowStock, s.slow_mover AS slowMover, s.near_expiry_qty AS nearExpiryQty
    FROM day_product_state s JOIN run_products p ON p.run_id = s.run_id AND p.product_id = s.product_id
    WHERE s.run_id = ? AND s.day = ? ORDER BY s.product_id`, runId, day);

  const receipts = all(db, `
    SELECT o.order_id AS orderId, o.product_id AS productId, p.name, p.pack_size AS pack, o.qty_ordered AS qty, o.total_cents AS paidCents,
           o.placed_day AS placedDay, b.batch_id AS batchId, b.expiry_day AS expiryDay
    FROM orders o JOIN run_products p ON p.run_id = o.run_id AND p.product_id = o.product_id
    LEFT JOIN batches b ON b.run_id = o.run_id AND b.order_id = o.order_id
    WHERE o.run_id = ? AND o.receive_day = ? ORDER BY o.order_id`, runId, day);
  const writeoffs = all(db, `
    SELECT w.writeoff_id AS writeoffId, w.product_id AS productId, p.name, p.pack_size AS pack, w.batch_id AS batchId, w.qty,
           w.value_cents AS valueCents, b.received_day AS receivedDay, b.expiry_day AS expiryDay
    FROM writeoffs w JOIN run_products p ON p.run_id = w.run_id AND p.product_id = w.product_id
    JOIN batches b ON b.run_id = w.run_id AND b.batch_id = w.batch_id
    WHERE w.run_id = ? AND w.day = ? ORDER BY w.value_cents DESC`, runId, day);
  const orders = all(db, `
    SELECT o.order_id AS orderId, o.product_id AS productId, p.name, p.pack_size AS pack, o.trigger, o.qty_requested AS qtyRequested,
           o.qty_ordered AS qtyOrdered, o.total_cents AS totalCents, o.cash_before_cents AS cashBeforeCents,
           o.cash_after_cents AS cashAfterCents, o.cash_constrained AS cashConstrained, o.receive_day AS receiveDay
    FROM orders o JOIN run_products p ON p.run_id = o.run_id AND p.product_id = o.product_id
    WHERE o.run_id = ? AND o.placed_day = ? ORDER BY o.order_id`, runId, day);
  const events = all(db, `
    SELECT e.*, p.name || ' ' || p.pack_size AS product_name FROM brain_events e
    LEFT JOIN run_products p ON p.run_id = e.run_id AND p.product_id = e.product_id
    WHERE e.run_id = ? AND e.day = ? ORDER BY e.event_id`, runId, day).map(parseEvent);
  const topProducts = all(db, `
    SELECT l.product_id AS productId, p.name, p.pack_size AS pack, SUM(l.qty) AS units, SUM(l.line_total_cents) AS revenueCents
    FROM transaction_lines l JOIN transactions t ON t.run_id = l.run_id AND t.txn_id = l.txn_id
    JOIN run_products p ON p.run_id = l.run_id AND p.product_id = l.product_id
    WHERE l.run_id = ? AND t.day = ? GROUP BY l.product_id ORDER BY revenueCents DESC LIMIT 8`, runId, day);
  const unmet = all(db, `
    SELECT u.resolution, SUM(u.qty) AS units, SUM(u.qty * p.price_cents) AS retailCents
    FROM unmet_demand u JOIN run_products p ON p.run_id = u.run_id AND p.product_id = u.product_id
    WHERE u.run_id = ? AND u.day = ? GROUP BY u.resolution`, runId, day);

  const stock = products.reduce((a, p) => ({
    opening: a.opening + p.openingQty, received: a.received + p.receivedQty, expired: a.expired + p.expiredQty,
    sold: a.sold + p.soldQty, closing: a.closing + p.closingQty, closingValueCents: a.closingValueCents + p.closingQty * p.costCents,
  }), { opening: 0, received: 0, expired: 0, sold: 0, closing: 0, closingValueCents: 0 });

  const checks = [
    { label: 'Revenue: Daily Report = sum of transaction totals', stored: stored.revenue_cents, recomputed: sales.revenue, unit: 'cents' },
    { label: 'Transactions: Daily Report = transaction records', stored: stored.transactions, recomputed: sales.transactions, unit: 'count' },
    { label: 'Units sold: Daily Report = transaction lines', stored: stored.units_sold, recomputed: sales.units, unit: 'count' },
    { label: 'Stock: opening + received - expired - sold = closing', stored: stock.closing, recomputed: stock.opening + stock.received - stock.expired - stock.sold, unit: 'count' },
    { label: 'Cash: opening + revenue - orders = closing (ledger)', stored: stored.closing_cash_cents, recomputed: stored.opening_cash_cents + sales.revenue - orderDocs.cents, unit: 'cents' },
    { label: 'Closing cash: Daily Report = cash ledger balance', stored: stored.closing_cash_cents, recomputed: ledgerClosing, unit: 'cents' },
    { label: 'Closing inventory value: Daily Report = stock count at cost', stored: stored.closing_inventory_cents, recomputed: stock.closingValueCents, unit: 'cents' },
  ].map((c) => ({ ...c, status: c.stored === c.recomputed ? 'PASS' : 'FAIL' }));

  return {
    runId, day, totalDays: run.days, isFinalDay: day === run.days,
    date: stored.date, weekday: stored.weekday, dayType: stored.day_type, dayTypeLabel: DAY_TYPE_LABEL[stored.day_type],
    holidayName: stored.holiday_name, awarenessFactor: stored.awareness_factor, noiseFactor: stored.noise_factor,
    summary: {
      customers: customers.n, walkouts: customers.walkouts ?? 0, partialBaskets: customers.partial ?? 0,
      transactions: sales.transactions, unitsSold: sales.units, revenueCents: sales.revenue, cogsCents: sales.cogs,
      grossProfitCents: sales.revenue - sales.cogs,
      avgBasketUnits: sales.transactions ? sales.units / sales.transactions : 0,
      avgTransactionCents: sales.transactions ? sales.revenue / sales.transactions : 0,
      receivedUnits: stock.received, writeoffUnits: writeoffDocs.units, writeoffCents: writeoffDocs.cents,
      ordersPlaced: orderDocs.n, orderUnits: orderDocs.units, orderSpendCents: orderDocs.cents,
      openingCashCents: stored.opening_cash_cents, closingCashCents: stored.closing_cash_cents,
      openingInventoryCents: stored.opening_inventory_cents, closingInventoryCents: stored.closing_inventory_cents,
      stockouts: products.filter((p) => p.stockoutHour !== null || p.outAtOpen === 1).length,
      lowStock: products.filter((p) => p.lowStock === 1).length,
      slowMovers: products.filter((p) => p.slowMover === 1).length,
    },
    stock, checks, hourly, missions, products, receipts, writeoffs, orders, events, ledger, topProducts,
    unmet: Object.fromEntries(unmet.map((u) => [u.resolution, { units: u.units, retailCents: u.retailCents }])),
  };
}

export function listTransactions(db, runId, day, { hour = null, productId = null, limit = 50, offset = 0 } = {}) {
  const where = ['t.run_id = ?', 't.day = ?'];
  const params = [runId, day];
  if (hour !== null) { where.push('t.hour = ?'); params.push(hour); }
  if (productId) { where.push('EXISTS (SELECT 1 FROM transaction_lines l WHERE l.run_id = t.run_id AND l.txn_id = t.txn_id AND l.product_id = ?)'); params.push(productId); }
  const total = one(db, `SELECT COUNT(*) AS n, COALESCE(SUM(t.total_cents), 0) AS cents FROM transactions t WHERE ${where.join(' AND ')}`, ...params);
  const rows = all(db, `
    SELECT t.txn_id AS txnId, t.day, t.hour, t.customer_id AS customerId, t.units, t.total_cents AS totalCents, c.mission,
           (SELECT group_concat(p.name || ' x' || l.qty, ', ') FROM transaction_lines l JOIN run_products p ON p.run_id = l.run_id AND p.product_id = l.product_id
             WHERE l.run_id = t.run_id AND l.txn_id = t.txn_id) AS items
    FROM transactions t JOIN customers c ON c.run_id = t.run_id AND c.customer_id = t.customer_id
    WHERE ${where.join(' AND ')} ORDER BY t.txn_id LIMIT ? OFFSET ?`, ...params, limit, offset);
  return { total: total.n, totalCents: total.cents, limit, offset, rows };
}

export function getTransaction(db, runId, txnId) {
  const txn = one(db, `
    SELECT t.txn_id AS txnId, t.day, t.hour, t.customer_id AS customerId, t.units, t.total_cents AS totalCents,
           c.mission, c.units_wanted AS unitsWanted, c.outcome, d.date, d.weekday
    FROM transactions t JOIN customers c ON c.run_id = t.run_id AND c.customer_id = t.customer_id
    JOIN run_days d ON d.run_id = t.run_id AND d.day = t.day
    WHERE t.run_id = ? AND t.txn_id = ?`, runId, txnId);
  if (!txn) return null;
  const lines = all(db, `
    SELECT l.line_no AS lineNo, l.product_id AS productId, p.name, p.pack_size AS pack, l.qty, l.unit_price_cents AS unitPriceCents,
           l.line_total_cents AS lineTotalCents, l.unit_cost_cents AS unitCostCents, l.substituted_for AS substitutedFor
    FROM transaction_lines l JOIN run_products p ON p.run_id = l.run_id AND p.product_id = l.product_id
    WHERE l.run_id = ? AND l.txn_id = ? ORDER BY l.line_no`, runId, txnId);
  const movements = all(db, `
    SELECT m.movement_id AS movementId, m.product_id AS productId, m.batch_id AS batchId, m.qty, b.received_day AS receivedDay, b.expiry_day AS expiryDay, b.source
    FROM inventory_movements m JOIN batches b ON b.run_id = m.run_id AND b.batch_id = m.batch_id
    WHERE m.run_id = ? AND m.type = 'sale' AND m.ref_id = ? ORDER BY m.movement_id`, runId, txnId);
  const unmet = all(db, `
    SELECT u.product_id AS productId, p.name, u.qty, u.resolution, u.substitute_product_id AS substituteProductId
    FROM unmet_demand u JOIN run_products p ON p.run_id = u.run_id AND p.product_id = u.product_id
    WHERE u.run_id = ? AND u.customer_id = ?`, runId, txn.customerId);
  const linesTotal = lines.reduce((a, l) => a + l.lineTotalCents, 0);
  return { runId, ...txn, lines, movements, unmet, linesTotalCents: linesTotal, reconciles: linesTotal === txn.totalCents };
}

export function getProductLedger(db, runId, productId) {
  const product = one(db, `
    SELECT product_id AS productId, name, pack_size AS pack, category, demand_group AS demandGroup, cost_cents AS costCents,
           price_cents AS priceCents, opening_qty AS openingQty, perishable, shelf_life_days AS shelfLifeDays, date_mark AS dateMark,
           case_pack AS casePack, popularity, planned_daily_units AS plannedDailyUnits, price_basis AS priceBasis
    FROM run_products WHERE run_id = ? AND product_id = ?`, runId, productId);
  if (!product) return null;
  const days = all(db, `
    SELECT s.day, d.weekday, d.day_type AS dayType, s.opening_qty AS openingQty, s.received_qty AS receivedQty, s.expired_qty AS expiredQty,
           s.sold_qty AS soldQty, s.closing_qty AS closingQty, s.unmet_qty AS unmetQty, s.stockout_hour AS stockoutHour,
           s.out_at_open AS outAtOpen, s.low_stock AS lowStock, s.slow_mover AS slowMover, s.near_expiry_qty AS nearExpiryQty
    FROM day_product_state s JOIN run_days d ON d.run_id = s.run_id AND d.day = s.day
    WHERE s.run_id = ? AND s.product_id = ? ORDER BY s.day`, runId, productId);
  const batches = all(db, `
    SELECT b.batch_id AS batchId, b.source, b.order_id AS orderId, b.received_day AS receivedDay, b.expiry_day AS expiryDay, b.qty_received AS qtyReceived,
           COALESCE((SELECT -SUM(m.qty) FROM inventory_movements m WHERE m.run_id = b.run_id AND m.batch_id = b.batch_id AND m.type = 'sale'), 0) AS sold,
           COALESCE((SELECT -SUM(m.qty) FROM inventory_movements m WHERE m.run_id = b.run_id AND m.batch_id = b.batch_id AND m.type = 'writeoff'), 0) AS writtenOff,
           (SELECT SUM(m.qty) FROM inventory_movements m WHERE m.run_id = b.run_id AND m.batch_id = b.batch_id) AS remaining
    FROM batches b WHERE b.run_id = ? AND b.product_id = ? ORDER BY b.batch_id`, runId, productId);
  const orders = all(db, `
    SELECT order_id AS orderId, placed_day AS placedDay, receive_day AS receiveDay, trigger, qty_requested AS qtyRequested, qty_ordered AS qtyOrdered,
           total_cents AS totalCents, cash_before_cents AS cashBeforeCents, cash_after_cents AS cashAfterCents, cash_constrained AS cashConstrained
    FROM orders WHERE run_id = ? AND product_id = ? ORDER BY order_id`, runId, productId);
  const events = all(db, 'SELECT * FROM brain_events WHERE run_id = ? AND product_id = ? ORDER BY event_id', runId, productId).map(parseEvent);
  const sales = one(db, 'SELECT COALESCE(SUM(qty), 0) AS units, COALESCE(SUM(line_total_cents), 0) AS revenue, COALESCE(SUM(qty * unit_cost_cents), 0) AS cogs FROM transaction_lines WHERE run_id = ? AND product_id = ?', runId, productId);
  const sum = (f) => days.reduce((a, d) => a + d[f], 0);
  return {
    runId,
    product: { ...product, perishable: product.perishable === 1 },
    totals: {
      units: sales.units, revenueCents: sales.revenue, grossProfitCents: sales.revenue - sales.cogs,
      receivedUnits: sum('receivedQty'), expiredUnits: sum('expiredQty'), writeoffCents: sum('expiredQty') * product.costCents,
      unmetUnits: sum('unmetQty'), stockoutDays: days.filter((d) => d.stockoutHour !== null || d.outAtOpen === 1).length,
      lowStockDays: sum('lowStock'), slowMoverDays: sum('slowMover'),
      closingQty: days.length ? days[days.length - 1].closingQty : 0,
      orderCount: orders.length, orderSpendCents: orders.reduce((a, o) => a + o.totalCents, 0),
      reconciles: product.openingQty + sum('receivedQty') - sales.units - sum('expiredQty') === (days.length ? days[days.length - 1].closingQty : 0),
    },
    days, batches, orders, events,
  };
}

export function listEvents(db, runId, { type = null, productId = null, day = null, action = null, limit = 100, offset = 0 } = {}) {
  const where = ['e.run_id = ?'];
  const params = [runId];
  if (type) { where.push('e.type = ?'); params.push(type); }
  if (productId) { where.push('e.product_id = ?'); params.push(productId); }
  if (day !== null) { where.push('e.day = ?'); params.push(day); }
  if (action) { where.push('e.action = ?'); params.push(action); }
  const total = value(db, `SELECT COUNT(*) FROM brain_events e WHERE ${where.join(' AND ')}`, ...params);
  const rows = all(db, `
    SELECT e.*, p.name || ' ' || p.pack_size AS product_name FROM brain_events e
    LEFT JOIN run_products p ON p.run_id = e.run_id AND p.product_id = e.product_id
    WHERE ${where.join(' AND ')} ORDER BY e.event_id LIMIT ? OFFSET ?`, ...params, limit, offset).map(parseEvent);
  return { total, limit, offset, rows };
}

export function getEvent(db, runId, eventId) {
  const row = one(db, `
    SELECT e.*, p.name || ' ' || p.pack_size AS product_name FROM brain_events e
    LEFT JOIN run_products p ON p.run_id = e.run_id AND p.product_id = e.product_id
    WHERE e.run_id = ? AND e.event_id = ?`, runId, eventId);
  if (!row) return null;
  const event = parseEvent(row);
  let order = null;
  let outcome = null;
  if (event.orderId) order = getOrder(db, runId, event.orderId);
  if (event.productId) {
    const next = one(db, 'SELECT day, received_qty AS receivedQty, expired_qty AS expiredQty, sold_qty AS soldQty, closing_qty AS closingQty, stockout_hour AS stockoutHour, unmet_qty AS unmetQty FROM day_product_state WHERE run_id = ? AND product_id = ? AND day = ?', runId, event.productId, event.phase === 'pre_open' ? event.day : event.day + 1);
    outcome = next ?? null;
  }
  return { runId, event, order, outcome };
}

export function getOrder(db, runId, orderId) {
  const order = one(db, `
    SELECT o.order_id AS orderId, o.placed_day AS placedDay, o.receive_day AS receiveDay, o.product_id AS productId, p.name, p.pack_size AS pack,
           o.trigger, o.qty_requested AS qtyRequested, o.qty_ordered AS qtyOrdered, o.unit_cost_cents AS unitCostCents, o.total_cents AS totalCents,
           o.cash_before_cents AS cashBeforeCents, o.cash_after_cents AS cashAfterCents, o.cash_constrained AS cashConstrained
    FROM orders o JOIN run_products p ON p.run_id = o.run_id AND p.product_id = o.product_id
    WHERE o.run_id = ? AND o.order_id = ?`, runId, orderId);
  if (!order) return null;
  const batch = one(db, `
    SELECT b.batch_id AS batchId, b.received_day AS receivedDay, b.expiry_day AS expiryDay, b.qty_received AS qtyReceived,
           COALESCE((SELECT -SUM(m.qty) FROM inventory_movements m WHERE m.run_id = b.run_id AND m.batch_id = b.batch_id AND m.type = 'sale'), 0) AS sold,
           COALESCE((SELECT -SUM(m.qty) FROM inventory_movements m WHERE m.run_id = b.run_id AND m.batch_id = b.batch_id AND m.type = 'writeoff'), 0) AS writtenOff
    FROM batches b WHERE b.run_id = ? AND b.order_id = ?`, runId, orderId);
  const ledger = all(db, "SELECT entry_id AS entryId, day, phase, amount_cents AS amountCents, balance_after_cents AS balanceAfterCents, note FROM cash_ledger WHERE run_id = ? AND type = 'replenishment' AND ref_id = ?", runId, orderId);
  const eventId = value(db, 'SELECT event_id FROM brain_events WHERE run_id = ? AND order_id = ?', runId, orderId);
  return { runId, ...order, batch: batch ?? null, ledger, eventId, chargedOnce: ledger.length === 1 && ledger[0].day === order.placedDay };
}
