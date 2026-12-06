// Part 4 - Commercial Assurance.
//
// The run history keeps several independent kinds of evidence for the same facts:
//   business documents  transactions + lines, orders, write-offs
//   stock ledger        inventory_movements against receipt batches
//   stock counts        day_product_state (engine's end-of-day count per product)
//   cash ledger         cash_ledger running balance
//   day-close summary   run_days (the stored Daily Report totals)
// Each check below compares one kind of evidence with another. Nothing here compares
// a figure with itself. The tamper tests in assurance.test.js show that each listed
// corruption makes the matching check fail; they do not prove every possible
// corruption would be caught.
import { all, one, value } from './sql.js';

const money = (cents) => `A$${(cents / 100).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const MAX_EXCEPTIONS = 25;

function check(area, id, title, rule, tested, exceptions, figures = []) {
  return {
    area, id, title, rule, tested,
    status: exceptions.length === 0 ? 'PASS' : 'FAIL',
    failures: exceptions.length,
    exceptions: exceptions.slice(0, MAX_EXCEPTIONS),
    figures,
  };
}

function completeness(db, runId, run) {
  const checks = [];
  const completion = one(db, 'SELECT * FROM run_completions WHERE run_id = ?', runId);
  checks.push(check('History completeness', 'H1', 'Run is identified and sealed',
    'The run has a frozen configuration row and a completion record covering every simulated day.', 1,
    completion && completion.days_completed === run.days ? [] : [{ message: 'Run has no completion record or it covers fewer days than configured.' }],
    [{ label: 'Run ID', text: runId }, { label: 'Completed', text: completion?.completed_at ?? 'not completed' }]));

  const dayRows = all(db, 'SELECT day FROM run_days WHERE run_id = ? ORDER BY day', runId).map((r) => r.day);
  const missing = [];
  for (let d = 1; d <= run.days; d += 1) if (!dayRows.includes(d)) missing.push({ day: d, message: `Day ${d} has no stored Daily Report.` });
  if (dayRows.length > run.days) missing.push({ message: `${dayRows.length} day records stored for a ${run.days}-day run.` });
  checks.push(check('History completeness', 'H2', `${dayRows.length}/${run.days} days retained`,
    'One stored day-close record exists for every day from 1 to the final day, with no gaps or extras.', run.days, missing,
    [{ label: 'Days retained', text: `${dayRows.length} of ${run.days}` }]));

  const counts = {};
  for (const table of ['customers', 'transactions', 'transaction_lines', 'unmet_demand', 'batches', 'inventory_movements', 'orders', 'writeoffs', 'cash_ledger', 'brain_events', 'day_product_state', 'run_products']) {
    counts[table] = value(db, `SELECT COUNT(*) FROM ${table} WHERE run_id = ?`, runId);
  }
  const gaps = [];
  const productCount = counts.run_products;
  if (counts.day_product_state !== productCount * run.days) gaps.push({ message: `Expected ${productCount * run.days} product-day stock counts, found ${counts.day_product_state}.` });
  for (const row of all(db, `
      SELECT d.day FROM run_days d WHERE d.run_id = ?1
      AND (NOT EXISTS (SELECT 1 FROM customers c WHERE c.run_id = ?1 AND c.day = d.day)
        OR NOT EXISTS (SELECT 1 FROM cash_ledger l WHERE l.run_id = ?1 AND l.day = d.day AND l.type = 'sales'))`, runId)) {
    gaps.push({ day: row.day, message: `Day ${row.day} is missing customer records or its sales ledger entry.` });
  }
  checks.push(check('History completeness', 'H3', 'Audit records retained for every day',
    'Every day has customer records and a sales ledger entry, and every product has a stock count for every day.', run.days, gaps,
    [
      { label: 'Customer visits', number: counts.customers }, { label: 'Transactions', number: counts.transactions },
      { label: 'Transaction lines', number: counts.transaction_lines }, { label: 'Inventory movements', number: counts.inventory_movements },
      { label: 'Receipt batches', number: counts.batches }, { label: 'Replenishment orders', number: counts.orders },
      { label: 'Write-off records', number: counts.writeoffs }, { label: 'Cash ledger entries', number: counts.cash_ledger },
      { label: 'Store Brain events', number: counts.brain_events }, { label: 'Product-day stock counts', number: counts.day_product_state },
      { label: 'Unmet-demand records', number: counts.unmet_demand },
    ]));

  const openingCost = value(db, 'SELECT COALESCE(SUM(cost_cents * opening_qty), 0) FROM run_products WHERE run_id = ?', runId);
  const configIssues = [];
  if (openingCost !== run.opening_inventory_cost_cents) configIssues.push({ message: `Opening inventory recomputed from products is ${money(openingCost)} but the run records ${money(run.opening_inventory_cost_cents)}.` });
  if (openingCost > run.inventory_budget_cents) configIssues.push({ message: `Opening inventory ${money(openingCost)} exceeds the inventory budget ${money(run.inventory_budget_cents)}.` });
  const openingEntry = one(db, "SELECT amount_cents FROM cash_ledger WHERE run_id = ? AND type = 'opening_cash'", runId);
  if (!openingEntry || openingEntry.amount_cents !== run.opening_cash_cents) configIssues.push({ message: 'Opening cash in the ledger does not match the frozen configuration.' });
  checks.push(check('History completeness', 'H4', 'Frozen configuration matches the client constraints',
    'Sum of unit cost x opening quantity equals the recorded opening inventory and is within the inventory budget; opening cash equals the configured amount and none of it paid for opening stock.', productCount, configIssues,
    [{ label: 'Opening inventory at cost', cents: openingCost }, { label: 'Inventory budget', cents: run.inventory_budget_cents }, { label: 'Opening operating cash', cents: run.opening_cash_cents }]));

  // H5: the engine numbers every record 1, 2, 3... within a run, so a deleted record
  // leaves a gap. Unmet-demand records are also cross-checked against the stock counts
  // and the customer outcomes that summarise them.
  const sequences = [
    ['customers', 'customer_id', 'Customer visits'], ['transactions', 'txn_id', 'Transactions'], ['unmet_demand', 'unmet_id', 'Unmet-demand records'],
    ['batches', 'batch_id', 'Receipt batches'], ['inventory_movements', 'movement_id', 'Inventory movements'], ['orders', 'order_id', 'Orders'],
    ['writeoffs', 'writeoff_id', 'Write-off records'], ['cash_ledger', 'entry_id', 'Cash ledger entries'], ['brain_events', 'event_id', 'Store Brain events'],
  ];
  const sequenceGaps = [];
  for (const [table, column, label] of sequences) {
    const s = one(db, `SELECT COUNT(*) AS n, MIN(${column}) AS lo, MAX(${column}) AS hi FROM ${table} WHERE run_id = ?`, runId);
    if (s.n > 0 && (s.lo !== 1 || s.hi !== s.n)) sequenceGaps.push({ message: `${label}: ${s.n} record(s) stored but numbered ${s.lo} to ${s.hi}; ${s.hi - s.n} record(s) appear to be missing or renumbered.` });
  }
  for (const r of all(db, `
      SELECT s.day, s.product_id AS productId, s.unmet_qty AS counted, COALESCE(u.qty, 0) AS recorded FROM day_product_state s
      LEFT JOIN (SELECT day, product_id, SUM(qty) AS qty FROM unmet_demand WHERE run_id = ?1 GROUP BY day, product_id) u ON u.day = s.day AND u.product_id = s.product_id
      WHERE s.run_id = ?1 AND s.unmet_qty <> COALESCE(u.qty, 0) LIMIT 200`, runId)) {
    sequenceGaps.push({ day: r.day, productId: r.productId, message: `Day ${r.day} ${r.productId}: stock count records ${r.counted} unmet request(s) but ${r.recorded} unmet-demand record(s) exist.` });
  }
  const unexplained = value(db, `
    SELECT COUNT(*) FROM customers c WHERE c.run_id = ?1 AND c.outcome <> 'purchased'
      AND NOT EXISTS (SELECT 1 FROM unmet_demand u WHERE u.run_id = ?1 AND u.customer_id = c.customer_id)`, runId);
  if (unexplained > 0) sequenceGaps.push({ message: `${unexplained} partial or empty-handed customer visit(s) have no unmet-demand record explaining what was missing.` });
  checks.push(check('History completeness', 'H5', 'No numbered history record is missing',
    'Customers, transactions, unmet requests, batches, stock movements, orders, write-offs, cash entries and Store Brain events are each numbered 1..N with no gaps; unmet-demand records agree with the daily stock counts and with every partial or empty-handed visit.',
    sequences.length + value(db, 'SELECT COUNT(*) FROM day_product_state WHERE run_id = ?', runId), sequenceGaps,
    sequences.map(([table, , label]) => ({ label, number: counts[table] }))));

  // H6: every order must be explained by exactly one stored Store Brain decision, and the
  // conditions recorded in the daily stock counts must each have the matching event.
  const brainIssues = [];
  for (const r of all(db, `
      SELECT o.order_id, o.placed_day, o.product_id, o.trigger, o.qty_ordered, o.qty_requested,
             COUNT(e.event_id) AS events, MAX(e.day) AS eDay, MAX(e.product_id) AS eProduct, MAX(e.type) AS eType, MAX(e.phase) AS ePhase, MAX(e.action) AS eAction,
             MAX(json_extract(e.inputs_json, '$.orderedUnits')) AS eOrdered, MAX(json_extract(e.inputs_json, '$.requestedUnits')) AS eRequested
      FROM orders o LEFT JOIN brain_events e ON e.run_id = o.run_id AND e.order_id = o.order_id
      WHERE o.run_id = ? GROUP BY o.order_id`, runId)) {
    if (r.events !== 1) brainIssues.push({ day: r.placed_day, productId: r.product_id, message: `Order ${r.order_id} (Day ${r.placed_day}, ${r.product_id}) is linked to ${r.events} Store Brain event(s); exactly one decision must explain it.` });
    else if (r.eDay !== r.placed_day || r.eProduct !== r.product_id || r.eType !== r.trigger || r.ePhase !== 'close' || !['ORDER_PLACED', 'ORDER_REDUCED_CASH'].includes(r.eAction)
      || r.eOrdered !== r.qty_ordered || r.eRequested !== r.qty_requested) {
      brainIssues.push({ day: r.placed_day, productId: r.product_id, message: `Order ${r.order_id} does not match its decision record (event: Day ${r.eDay}, ${r.eProduct}, ${r.eType}, ${r.eAction}, ${r.eOrdered} of ${r.eRequested} units; order: Day ${r.placed_day}, ${r.product_id}, ${r.trigger}, ${r.qty_ordered} of ${r.qty_requested} units).` });
    }
  }
  const danglingEvents = value(db, `
    SELECT COUNT(*) FROM brain_events e WHERE e.run_id = ?1 AND (
      (e.action IN ('ORDER_PLACED', 'ORDER_REDUCED_CASH') AND (e.order_id IS NULL OR NOT EXISTS (SELECT 1 FROM orders o WHERE o.run_id = ?1 AND o.order_id = e.order_id)))
      OR (e.action NOT IN ('ORDER_PLACED', 'ORDER_REDUCED_CASH') AND e.order_id IS NOT NULL))`, runId);
  if (danglingEvents > 0) brainIssues.push({ message: `${danglingEvents} Store Brain event(s) claim an order that does not exist, or reference an order without an ordering action.` });
  // Conditions in the stock counts (or write-off documents) versus the events recorded for them.
  const conditionSql = [
    ['SOLD_OUT', 'close', (s) => s.closing_qty === 0, 'closed with no stock'],
    ['LOW_STOCK', 'close', (s) => s.low_stock === 1, 'was flagged low at close'],
    ['NEAR_EXPIRY', 'pre_open', (s) => s.near_expiry_qty > 0, 'had stock on its last day of sale'],
    ['EXPIRED', 'pre_open', (s) => s.expired_qty > 0, 'had expired stock removed'],
  ];
  const eventCount = new Map(all(db, `
    SELECT day, product_id, type, phase, COUNT(*) AS n FROM brain_events WHERE run_id = ? AND product_id IS NOT NULL GROUP BY day, product_id, type, phase`, runId)
    .map((r) => [`${r.day}|${r.product_id}|${r.type}|${r.phase}`, r.n]));
  const stateRows = all(db, 'SELECT day, product_id AS productId, closing_qty, low_stock, near_expiry_qty, expired_qty FROM day_product_state WHERE run_id = ?', runId);
  const stateKeys = new Set();
  let conditionIssues = 0;
  for (const s of stateRows) {
    for (const [type, phase, has, description] of conditionSql) {
      const key = `${s.day}|${s.productId}|${type}|${phase}`;
      stateKeys.add(key);
      const n = eventCount.get(key) ?? 0;
      const hasCondition = has(s);
      if (hasCondition ? n !== 1 : n !== 0) {
        conditionIssues += 1;
        if (conditionIssues <= 100) brainIssues.push({ day: s.day, productId: s.productId, message: hasCondition ? `Day ${s.day} ${s.productId} ${description} but has ${n} ${type} event(s) instead of one.` : `Day ${s.day} ${s.productId}: ${n} ${type} event(s) recorded but the stock count shows no such condition.` });
      }
    }
  }
  const conditionTypes = new Set(conditionSql.map(([type, phase]) => `${type}|${phase}`));
  for (const [key, n] of eventCount) {
    const [day, productId, type, phase] = key.split('|');
    if (conditionTypes.has(`${type}|${phase}`) && !stateKeys.has(key)) brainIssues.push({ day: Number(day), productId, message: `${n} ${type} event(s) on Day ${day} for ${productId}, which has no stock count that day.` });
  }
  const expiredMismatch = all(db, `
    SELECT e.event_id, e.day, e.product_id AS productId, json_extract(e.inputs_json, '$.units') AS units, json_extract(e.inputs_json, '$.valueCents') AS valueCents,
           (SELECT COALESCE(SUM(qty), 0) FROM writeoffs w WHERE w.run_id = e.run_id AND w.day = e.day AND w.product_id = e.product_id) AS woUnits,
           (SELECT COALESCE(SUM(value_cents), 0) FROM writeoffs w WHERE w.run_id = e.run_id AND w.day = e.day AND w.product_id = e.product_id) AS woCents
    FROM brain_events e WHERE e.run_id = ? AND e.type = 'EXPIRED'`, runId).filter((r) => r.units !== r.woUnits || r.valueCents !== r.woCents);
  for (const r of expiredMismatch.slice(0, 100)) brainIssues.push({ day: r.day, productId: r.productId, message: `Expiry event ${r.event_id} reports ${r.units} units (${money(r.valueCents)}) but the write-off records show ${r.woUnits} units (${money(r.woCents)}).` });
  checks.push(check('History completeness', 'H6', 'Store Brain decisions match the orders and conditions they explain',
    'Every order is linked to exactly one closing-review decision for the same product, day, trigger and quantities; no decision claims a missing order; every sold-out, low-stock, last-day and expiry condition in the stock counts has exactly one matching Store Brain event, and expiry events equal the write-off records.',
    counts.orders + counts.brain_events + counts.day_product_state * conditionSql.length, brainIssues,
    [{ label: 'Orders with one decision record', number: counts.orders }, { label: 'Store Brain events', number: counts.brain_events }]));
  return checks;
}

function inventory(db, runId, run) {
  const checks = [];
  const rows = all(db, `
    SELECT p.product_id AS productId, p.name, p.opening_qty AS opening,
      COALESCE((SELECT SUM(o.qty_ordered) FROM orders o WHERE o.run_id = p.run_id AND o.product_id = p.product_id AND o.receive_day <= ?2), 0) AS received,
      COALESCE((SELECT SUM(l.qty) FROM transaction_lines l WHERE l.run_id = p.run_id AND l.product_id = p.product_id), 0) AS sold,
      COALESCE((SELECT SUM(w.qty) FROM writeoffs w WHERE w.run_id = p.run_id AND w.product_id = p.product_id), 0) AS writtenOff,
      (SELECT s.closing_qty FROM day_product_state s WHERE s.run_id = p.run_id AND s.product_id = p.product_id AND s.day = ?2) AS counted,
      COALESCE((SELECT SUM(m.qty) FROM inventory_movements m WHERE m.run_id = p.run_id AND m.product_id = p.product_id), 0) AS ledger
    FROM run_products p WHERE p.run_id = ?1 ORDER BY p.product_id`, runId, run.days);
  const sum = (f) => rows.reduce((a, r) => a + (r[f] ?? 0), 0);
  const formulaFails = rows.filter((r) => r.opening + r.received - r.sold - r.writtenOff !== r.counted)
    .map((r) => ({ productId: r.productId, message: `${r.productId} ${r.name}: ${r.opening} + ${r.received} - ${r.sold} - ${r.writtenOff} = ${r.opening + r.received - r.sold - r.writtenOff}, but the closing stock count is ${r.counted}.` }));
  checks.push(check('Inventory reconciliation', 'I1', 'Opening + received - sold - written off = closing stock',
    'Per product: opening quantity (configuration) + units on received orders - units on transaction lines - units on write-off records = the Day-end stock count on the final day.', rows.length, formulaFails,
    [{ label: 'Opening stock', number: sum('opening') }, { label: '+ Replenishment received', number: sum('received') }, { label: '- Units sold', number: sum('sold') }, { label: '- Expired / written off', number: sum('writtenOff') }, { label: '= Closing stock (counted)', number: sum('counted') }]));

  const ledgerFails = rows.filter((r) => r.ledger !== r.counted)
    .map((r) => ({ productId: r.productId, message: `${r.productId} ${r.name}: stock ledger sums to ${r.ledger} but the closing count is ${r.counted}.` }));
  const typeTotals = Object.fromEntries(all(db, 'SELECT type, SUM(qty) AS qty FROM inventory_movements WHERE run_id = ? GROUP BY type', runId).map((r) => [r.type, r.qty]));
  const typeChecks = [['opening', sum('opening')], ['receipt', sum('received')], ['sale', -sum('sold')], ['writeoff', -sum('writtenOff')]];
  for (const [type, expected] of typeChecks) {
    if ((typeTotals[type] ?? 0) !== expected) ledgerFails.push({ message: `Stock ledger '${type}' movements total ${typeTotals[type] ?? 0} units; business documents total ${expected}.` });
  }
  checks.push(check('Inventory reconciliation', 'I2', 'Stock ledger agrees with documents and counts',
    'Per product, the sum of all inventory movements equals the closing stock count; by movement type, ledger totals equal the opening plan, received orders, transaction lines and write-off records.', rows.length + 4, ledgerFails,
    [{ label: 'Ledger closing units', number: sum('ledger') }, { label: 'Counted closing units', number: sum('counted') }]));

  const chain = all(db, `
    SELECT s.day, s.product_id AS productId, s.opening_qty, s.received_qty, s.expired_qty, s.sold_qty, s.closing_qty,
           (SELECT p.closing_qty FROM day_product_state p WHERE p.run_id = s.run_id AND p.product_id = s.product_id AND p.day = s.day - 1) AS prevClosing
    FROM day_product_state s WHERE s.run_id = ?
      AND (s.opening_qty + s.received_qty - s.expired_qty - s.sold_qty <> s.closing_qty
        OR (s.day > 1 AND s.opening_qty <> (SELECT p.closing_qty FROM day_product_state p WHERE p.run_id = s.run_id AND p.product_id = s.product_id AND p.day = s.day - 1)))
    LIMIT 200`, runId);
  // Units sold per product-day according to the business documents (transaction lines).
  const documented = new Map(all(db, `
    SELECT t.day, l.product_id AS productId, SUM(l.qty) AS qty
    FROM transaction_lines l JOIN transactions t ON t.run_id = l.run_id AND t.txn_id = l.txn_id
    WHERE l.run_id = ? GROUP BY t.day, l.product_id`, runId).map((r) => [`${r.day}|${r.productId}`, r.qty]));
  const counts = all(db, 'SELECT day, product_id AS productId, opening_qty, received_qty, expired_qty, sold_qty FROM day_product_state WHERE run_id = ?', runId);
  const countKeys = new Set(counts.map((r) => `${r.day}|${r.productId}`));
  const documentDay = [];
  const oversold = [];
  for (const r of counts) {
    const docQty = documented.get(`${r.day}|${r.productId}`) ?? 0;
    if (docQty !== r.sold_qty) documentDay.push({ day: r.day, productId: r.productId, counted: r.sold_qty, documented: docQty });
    const available = r.opening_qty + r.received_qty - r.expired_qty;
    if (docQty > available) oversold.push({ day: r.day, productId: r.productId, sold: docQty, available });
  }
  for (const [key, qty] of documented) {
    if (!countKeys.has(key)) { const [day, productId] = key.split('|'); documentDay.push({ day: Number(day), productId, counted: 0, documented: qty }); }
  }
  checks.push(check('Inventory reconciliation', 'I3', 'Every product-day balances and carries forward',
    'For each product and day: opening + received - expired - sold = closing; opening equals the previous closing; and units sold in the count equal units on that day\'s transaction lines.',
    value(db, 'SELECT COUNT(*) FROM day_product_state WHERE run_id = ?', runId),
    [...chain.map((r) => ({ day: r.day, productId: r.productId, message: `Day ${r.day} ${r.productId}: ${r.opening_qty} + ${r.received_qty} - ${r.expired_qty} - ${r.sold_qty} vs closing ${r.closing_qty}; previous closing ${r.prevClosing}.` })),
      ...documentDay.map((r) => ({ day: r.day, productId: r.productId, message: `Day ${r.day} ${r.productId}: stock count shows ${r.counted} sold but transaction lines total ${r.documented}.` }))]));

  const negative = all(db, `
    SELECT * FROM (
      SELECT movement_id, day, product_id AS productId, SUM(qty) OVER (PARTITION BY product_id ORDER BY movement_id) AS balance
      FROM inventory_movements WHERE run_id = ?) WHERE balance < 0 LIMIT 200`, runId);
  // Running balance of every batch after every movement, not only its final total.
  const batchNegative = all(db, `
    SELECT * FROM (
      SELECT movement_id, day, batch_id, product_id AS productId, SUM(qty) OVER (PARTITION BY batch_id ORDER BY movement_id) AS balance
      FROM inventory_movements WHERE run_id = ?) WHERE balance < 0 LIMIT 200`, runId);
  const movementCount = value(db, 'SELECT COUNT(*) FROM inventory_movements WHERE run_id = ?', runId);
  checks.push(check('Inventory reconciliation', 'I4', 'No negative stock',
    'Replaying the stock ledger in order, the running balance of every product and of every receipt batch stays at or above zero after every movement.',
    movementCount * 2,
    [...negative.map((r) => ({ day: r.day, productId: r.productId, message: `Movement ${r.movement_id} on Day ${r.day} takes ${r.productId} to ${r.balance} units.` })),
      ...batchNegative.map((r) => ({ day: r.day, productId: r.productId, message: `Movement ${r.movement_id} on Day ${r.day} takes batch ${r.batch_id} of ${r.productId} to ${r.balance} units.` }))]));

  const unknownProducts = all(db, `
    SELECT l.txn_id, l.product_id AS productId FROM transaction_lines l
    WHERE l.run_id = ?1 AND NOT EXISTS (SELECT 1 FROM run_products p WHERE p.run_id = ?1 AND p.product_id = l.product_id) LIMIT 50`, runId);
  checks.push(check('Inventory reconciliation', 'I5', 'No overselling',
    'On every day, units on transaction lines for a product do not exceed the units available for sale that day, and every line refers to a product in the run catalogue.',
    value(db, 'SELECT COUNT(*) FROM day_product_state WHERE run_id = ?', runId),
    [...oversold.map((r) => ({ day: r.day, productId: r.productId, message: `Day ${r.day} ${r.productId}: ${r.sold} sold with only ${r.available} available.` })),
      ...unknownProducts.map((r) => ({ productId: r.productId, message: `Transaction ${r.txn_id} sells ${r.productId}, which is not in the run catalogue.` }))]));

  const expiredSales = all(db, `
    SELECT m.movement_id, m.day, m.product_id AS productId, m.batch_id, m.ref_id AS txnId, b.expiry_day, b.received_day
    FROM inventory_movements m JOIN batches b ON b.run_id = m.run_id AND b.batch_id = m.batch_id
    WHERE m.run_id = ? AND m.type = 'sale' AND ((b.expiry_day IS NOT NULL AND m.day >= b.expiry_day) OR m.day < b.received_day) LIMIT 200`, runId);
  const lateRemoval = all(db, `
    SELECT b.batch_id, b.product_id AS productId, b.expiry_day, w.day AS removedDay
    FROM batches b JOIN writeoffs w ON w.run_id = b.run_id AND w.batch_id = b.batch_id
    WHERE b.run_id = ? AND w.day <> b.expiry_day LIMIT 200`, runId);
  const leftOnShelf = all(db, `
    SELECT b.batch_id, b.product_id AS productId, b.expiry_day, SUM(m.qty) AS remaining
    FROM batches b JOIN inventory_movements m ON m.run_id = b.run_id AND m.batch_id = b.batch_id
    WHERE b.run_id = ?1 AND b.expiry_day IS NOT NULL AND b.expiry_day <= ?2 GROUP BY b.batch_id HAVING SUM(m.qty) > 0 LIMIT 200`, runId, run.days);
  const saleMovements = value(db, "SELECT COUNT(*) FROM inventory_movements WHERE run_id = ? AND type = 'sale'", runId);
  checks.push(check('Inventory reconciliation', 'I6', 'No expired product sold; expiry removed on time',
    'Every sale movement draws on a batch that had been received and had not reached its expiry day; every expired batch was written off on exactly its expiry morning; no expired batch still holds stock.',
    saleMovements,
    [...expiredSales.map((r) => ({ day: r.day, productId: r.productId, message: `Transaction ${r.txnId} on Day ${r.day} sold ${r.productId} from batch ${r.batch_id} (saleable Day ${r.received_day} to Day ${r.expiry_day === null ? 'n/a' : r.expiry_day - 1}).` })),
      ...lateRemoval.map((r) => ({ productId: r.productId, message: `Batch ${r.batch_id} of ${r.productId} expired on Day ${r.expiry_day} but was written off on Day ${r.removedDay}.` })),
      ...leftOnShelf.map((r) => ({ productId: r.productId, message: `Batch ${r.batch_id} of ${r.productId} expired on Day ${r.expiry_day} with ${r.remaining} units never removed.` }))],
    [{ label: 'Sale movements checked against batch dates', number: saleMovements }]));

  const receiptFails = all(db, `
    SELECT o.order_id, o.placed_day, o.receive_day, o.qty_ordered, o.product_id AS productId, o.unit_cost_cents,
           (SELECT COUNT(*) FROM batches b WHERE b.run_id = o.run_id AND b.order_id = o.order_id) AS batches,
           (SELECT SUM(b.qty_received) FROM batches b WHERE b.run_id = o.run_id AND b.order_id = o.order_id AND b.received_day = o.placed_day + 1
              AND b.product_id = o.product_id AND b.unit_cost_cents = o.unit_cost_cents AND b.source = 'replenishment') AS receivedNextDay,
           (SELECT GROUP_CONCAT(b.product_id || ' at ' || b.unit_cost_cents || 'c') FROM batches b WHERE b.run_id = o.run_id AND b.order_id = o.order_id) AS batchIdentity
    FROM orders o WHERE o.run_id = ?
      AND (o.receive_day <> o.placed_day + 1
        OR (SELECT COUNT(*) FROM batches b WHERE b.run_id = o.run_id AND b.order_id = o.order_id) <> 1
        OR COALESCE((SELECT SUM(b.qty_received) FROM batches b WHERE b.run_id = o.run_id AND b.order_id = o.order_id AND b.received_day = o.placed_day + 1
              AND b.product_id = o.product_id AND b.unit_cost_cents = o.unit_cost_cents AND b.source = 'replenishment'), 0) <> o.qty_ordered)
    LIMIT 200`, runId);
  const strayReceipts = value(db, "SELECT COUNT(*) FROM batches b WHERE b.run_id = ?1 AND b.source = 'replenishment' AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.run_id = ?1 AND o.order_id = b.order_id)", runId);
  const orderCount = value(db, 'SELECT COUNT(*) FROM orders WHERE run_id = ?', runId);
  const receiptExceptions = receiptFails.map((r) => ({ day: r.placed_day, productId: r.productId, message: `Order ${r.order_id} (Day ${r.placed_day}, ${r.qty_ordered} x ${r.productId} at ${r.unit_cost_cents}c): ${r.batches} receipt batch(es) [${r.batchIdentity ?? 'none'}], ${r.receivedNextDay ?? 0} matching units received on Day ${r.placed_day + 1}.` }));
  if (strayReceipts > 0) receiptExceptions.push({ message: `${strayReceipts} replenishment receipt batch(es) refer to no order.` });
  checks.push(check('Inventory reconciliation', 'I7', 'Every order received once, one day after it was placed',
    'Each replenishment order has exactly one receipt batch, of the same product at the same unit cost, for the ordered quantity, received on the day after the order was placed; no receipt exists without an order.', orderCount + 1,
    receiptExceptions,
    [{ label: 'Orders checked', number: orderCount }]));

  // I9: identity of every batch and of every movement against its batch.
  const identity = [];
  for (const r of all(db, `
      SELECT b.batch_id, b.product_id AS productId, b.source, b.received_day, b.expiry_day, b.qty_received, b.unit_cost_cents, p.cost_cents, p.perishable, p.shelf_life_days, p.opening_qty
      FROM batches b LEFT JOIN run_products p ON p.run_id = b.run_id AND p.product_id = b.product_id
      WHERE b.run_id = ? AND (p.product_id IS NULL OR b.unit_cost_cents <> p.cost_cents
        OR (p.perishable = 1 AND (b.expiry_day IS NULL OR b.expiry_day <> b.received_day + p.shelf_life_days))
        OR (p.perishable = 0 AND b.expiry_day IS NOT NULL)
        OR (b.source = 'opening' AND (b.received_day <> 1 OR b.qty_received <> p.opening_qty))) LIMIT 100`, runId)) {
    identity.push({ productId: r.productId, message: `Batch ${r.batch_id} (${r.productId}, ${r.source}): cost ${r.unit_cost_cents}c vs catalogue ${r.cost_cents ?? '?'}c, received Day ${r.received_day}, expiry ${r.expiry_day ?? 'none'}, ${r.qty_received} units; does not match the frozen product.` });
  }
  const openingBatchCount = all(db, `
    SELECT p.product_id AS productId, p.opening_qty, (SELECT COUNT(*) FROM batches b WHERE b.run_id = p.run_id AND b.product_id = p.product_id AND b.source = 'opening') AS n
    FROM run_products p WHERE p.run_id = ?`, runId).filter((r) => r.n !== (r.opening_qty > 0 ? 1 : 0));
  for (const r of openingBatchCount) identity.push({ productId: r.productId, message: `${r.productId} has ${r.n} opening batch(es) for an opening quantity of ${r.opening_qty}.` });
  for (const r of all(db, `
      SELECT m.movement_id, m.day, m.type, m.qty, m.ref_id, m.product_id AS productId, b.product_id AS batchProduct, b.qty_received, b.order_id, b.received_day
      FROM inventory_movements m LEFT JOIN batches b ON b.run_id = m.run_id AND b.batch_id = m.batch_id
      WHERE m.run_id = ? AND (b.batch_id IS NULL OR m.product_id <> b.product_id
        OR (m.type IN ('opening', 'receipt') AND (m.qty <> b.qty_received OR m.day <> b.received_day OR m.ref_id IS NOT b.order_id))
        OR (m.type IN ('sale', 'writeoff') AND m.qty >= 0)) LIMIT 100`, runId)) {
    identity.push({ day: r.day, productId: r.productId, message: `Movement ${r.movement_id} (${r.type}, ${r.qty} units of ${r.productId}, Day ${r.day}) does not agree with its batch (${r.batchProduct ?? 'missing'}, ${r.qty_received ?? '?'} received Day ${r.received_day ?? '?'}).` });
  }
  for (const r of all(db, `
      SELECT w.writeoff_id, w.day, w.product_id AS productId, w.qty, w.unit_cost_cents, w.value_cents, b.product_id AS batchProduct, b.unit_cost_cents AS batchCost,
             (SELECT COUNT(*) FROM inventory_movements m WHERE m.run_id = w.run_id AND m.type = 'writeoff' AND m.ref_id = w.writeoff_id AND m.batch_id = w.batch_id AND m.qty = -w.qty AND m.day = w.day) AS moves
      FROM writeoffs w LEFT JOIN batches b ON b.run_id = w.run_id AND b.batch_id = w.batch_id
      WHERE w.run_id = ? AND (b.batch_id IS NULL OR w.product_id <> b.product_id OR w.unit_cost_cents <> b.unit_cost_cents OR w.value_cents <> w.qty * w.unit_cost_cents
        OR (SELECT COUNT(*) FROM inventory_movements m WHERE m.run_id = w.run_id AND m.type = 'writeoff' AND m.ref_id = w.writeoff_id AND m.batch_id = w.batch_id AND m.qty = -w.qty AND m.day = w.day) <> 1) LIMIT 100`, runId)) {
    identity.push({ day: r.day, productId: r.productId, message: `Write-off ${r.writeoff_id} (${r.qty} x ${r.productId} at ${r.unit_cost_cents}c = ${money(r.value_cents)}) does not match batch ${r.batchProduct ?? 'missing'} at ${r.batchCost ?? '?'}c or has ${r.moves} matching stock movement(s).` });
  }
  const batchCount = value(db, 'SELECT COUNT(*) FROM batches WHERE run_id = ?', runId);
  checks.push(check('Inventory reconciliation', 'I9', 'Every batch and movement belongs to the right product at the right cost',
    'Each receipt batch carries its product\'s frozen unit cost and the expiry its shelf life implies; each product has one opening batch for its opening quantity; every stock movement names the same product as its batch, and receipts match the batch they created; every write-off matches its batch, its value and exactly one stock movement.',
    batchCount + movementCount + value(db, 'SELECT COUNT(*) FROM writeoffs WHERE run_id = ?', runId), identity,
    [{ label: 'Batches checked', number: batchCount }, { label: 'Stock movements checked', number: movementCount }]));

  // I10: each transaction line is drawn from stock by sale movements of the same
  // transaction, product, day and quantity.
  const lineQty = new Map(all(db, `
    SELECT tl.txn_id, tl.product_id, SUM(tl.qty) AS qty, t.day FROM transaction_lines tl JOIN transactions t ON t.run_id = tl.run_id AND t.txn_id = tl.txn_id
    WHERE tl.run_id = ? GROUP BY tl.txn_id, tl.product_id`, runId).map((r) => [`${r.txn_id}|${r.product_id}`, r]));
  const moved = all(db, `
    SELECT ref_id AS txn_id, product_id, -SUM(qty) AS qty, MIN(day) AS minDay, MAX(day) AS maxDay FROM inventory_movements
    WHERE run_id = ? AND type = 'sale' GROUP BY ref_id, product_id`, runId);
  const allocation = [];
  const seenLines = new Set();
  for (const m of moved) {
    const key = `${m.txn_id}|${m.product_id}`;
    const l = lineQty.get(key);
    seenLines.add(key);
    if (!l || l.qty !== m.qty || m.minDay !== l.day || m.maxDay !== l.day) allocation.push({ txnId: m.txn_id, productId: m.product_id, lineQty: l?.qty, lineDay: l?.day, movedQty: m.qty, minDay: m.minDay, maxDay: m.maxDay });
  }
  for (const [key, l] of lineQty) if (!seenLines.has(key)) allocation.push({ txnId: l.txn_id, productId: l.product_id, lineQty: l.qty, lineDay: l.day, movedQty: 0, minDay: null, maxDay: null });
  checks.push(check('Inventory reconciliation', 'I10', 'Every sale is drawn from stock in the same transaction',
    'For every transaction and product, the units on its lines equal the units taken from batches by sale movements that reference that transaction, on the transaction\'s day; no sale movement exists without a matching line.',
    lineQty.size + moved.length,
    allocation.slice(0, 200).map((r) => ({ day: r.lineDay ?? r.minDay, txnId: r.txnId, productId: r.productId, message: `Transaction ${r.txnId} ${r.productId}: ${r.lineQty ? `lines ${r.lineQty} unit(s) on Day ${r.lineDay}` : 'no transaction line'}, ${r.movedQty ? `stock movements ${r.movedQty} unit(s) on Day ${r.minDay}${r.maxDay !== r.minDay ? `–${r.maxDay}` : ''}` : 'no stock movement'}.` }))));

  const valueRow = one(db, `
    SELECT (SELECT COALESCE(SUM(total_cents), 0) FROM orders WHERE run_id = ?1 AND receive_day <= ?2) AS purchases,
           (SELECT COALESCE(SUM(qty * unit_cost_cents), 0) FROM transaction_lines WHERE run_id = ?1) AS cogs,
           (SELECT COALESCE(SUM(value_cents), 0) FROM writeoffs WHERE run_id = ?1) AS writeoffs,
           (SELECT closing_inventory_cents FROM run_days WHERE run_id = ?1 AND day = ?2) AS stored,
           (SELECT COALESCE(SUM(s.closing_qty * p.cost_cents), 0) FROM day_product_state s JOIN run_products p ON p.run_id = s.run_id AND p.product_id = s.product_id WHERE s.run_id = ?1 AND s.day = ?2) AS counted`, runId, run.days);
  const expectedValue = run.opening_inventory_cost_cents + valueRow.purchases - valueRow.cogs - valueRow.writeoffs;
  const valueFails = [];
  if (expectedValue !== valueRow.counted) valueFails.push({ message: `Opening ${money(run.opening_inventory_cost_cents)} + purchases ${money(valueRow.purchases)} - COGS ${money(valueRow.cogs)} - write-offs ${money(valueRow.writeoffs)} = ${money(expectedValue)}, but counted closing stock is worth ${money(valueRow.counted)}.` });
  if (valueRow.stored !== valueRow.counted) valueFails.push({ message: `Final Daily Report states closing inventory ${money(valueRow.stored ?? 0)}; counted stock is worth ${money(valueRow.counted)}.` });
  checks.push(check('Inventory reconciliation', 'I8', 'Inventory value reconciles at cost',
    'Opening inventory at cost + replenishment purchases - cost of goods sold - write-offs at cost = closing inventory value, and the final Daily Report states the same value.', 2, valueFails,
    [{ label: 'Opening inventory', cents: run.opening_inventory_cost_cents }, { label: '+ Purchases received', cents: valueRow.purchases }, { label: '- Cost of goods sold', cents: valueRow.cogs }, { label: '- Write-offs', cents: valueRow.writeoffs }, { label: '= Closing inventory', cents: valueRow.counted }]));
  return checks.sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)));
}

function revenue(db, runId, run) {
  const checks = [];
  const lineCount = value(db, 'SELECT COUNT(*) FROM transaction_lines WHERE run_id = ?', runId);
  const lineFails = all(db, `
    SELECT l.txn_id, l.line_no, l.product_id AS productId, l.qty, l.unit_price_cents, l.line_total_cents, p.price_cents, p.cost_cents, l.unit_cost_cents
    FROM transaction_lines l LEFT JOIN run_products p ON p.run_id = l.run_id AND p.product_id = l.product_id
    WHERE l.run_id = ? AND (l.line_total_cents <> l.qty * l.unit_price_cents OR p.price_cents IS NULL OR l.unit_price_cents <> p.price_cents OR l.unit_cost_cents <> p.cost_cents)
    LIMIT 200`, runId);
  checks.push(check('Revenue reconciliation', 'R1', 'Each line = quantity x the frozen shelf price',
    'Every transaction line total equals quantity x unit price, and the unit price and unit cost equal the frozen catalogue values for the run (this model has no markdowns).', lineCount,
    lineFails.map((r) => ({ productId: r.productId, message: `Transaction ${r.txn_id} line ${r.line_no}: ${r.qty} x ${money(r.unit_price_cents)} recorded as ${money(r.line_total_cents)} (catalogue price ${r.price_cents === null ? 'unknown' : money(r.price_cents)}).` }))));

  const txnCount = value(db, 'SELECT COUNT(*) FROM transactions WHERE run_id = ?', runId);
  const txnFails = all(db, `
    SELECT t.txn_id, t.day, t.total_cents, t.units, x.lineTotal, x.lineUnits FROM transactions t
    LEFT JOIN (SELECT txn_id, SUM(line_total_cents) AS lineTotal, SUM(qty) AS lineUnits FROM transaction_lines WHERE run_id = ?1 GROUP BY txn_id) x ON x.txn_id = t.txn_id
    WHERE t.run_id = ?1 AND (x.lineTotal IS NULL OR x.lineTotal <> t.total_cents OR x.lineUnits <> t.units) LIMIT 200`, runId);
  const orphanLines = value(db, 'SELECT COUNT(*) FROM transaction_lines l WHERE l.run_id = ?1 AND NOT EXISTS (SELECT 1 FROM transactions t WHERE t.run_id = ?1 AND t.txn_id = l.txn_id)', runId);
  const customerLink = value(db, `
    SELECT COUNT(*) FROM customers c WHERE c.run_id = ?1 AND ((c.txn_id IS NULL) <> (c.units_bought = 0)
      OR (c.txn_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM transactions t WHERE t.run_id = ?1 AND t.txn_id = c.txn_id AND t.customer_id = c.customer_id AND t.units = c.units_bought)))`, runId);
  const txnExceptions = txnFails.map((r) => ({ day: r.day, txnId: r.txn_id, message: `Transaction ${r.txn_id} (Day ${r.day}) total ${money(r.total_cents)} but its lines sum to ${r.lineTotal === null ? 'nothing' : money(r.lineTotal)}.` }));
  if (orphanLines > 0) txnExceptions.push({ message: `${orphanLines} transaction line(s) belong to no transaction.` });
  if (customerLink > 0) txnExceptions.push({ message: `${customerLink} customer record(s) do not match exactly one transaction of the same size.` });
  checks.push(check('Revenue reconciliation', 'R2', 'Each transaction total = sum of its lines',
    'Every transaction total and unit count equals the sum of its lines; no line is orphaned; every purchasing customer has exactly one matching transaction.', txnCount, txnExceptions,
    [{ label: 'Transactions checked', number: txnCount }]));

  const dayFails = all(db, `
    SELECT d.day, d.revenue_cents AS stored, COALESCE(t.total, 0) AS recorded, d.transactions AS storedCount, COALESCE(t.n, 0) AS recordedCount
    FROM run_days d LEFT JOIN (SELECT day, SUM(total_cents) AS total, COUNT(*) AS n FROM transactions WHERE run_id = ?1 GROUP BY day) t ON t.day = d.day
    WHERE d.run_id = ?1 AND (d.revenue_cents <> COALESCE(t.total, 0) OR d.transactions <> COALESCE(t.n, 0))`, runId);
  const strayDays = all(db, 'SELECT DISTINCT day FROM transactions WHERE run_id = ?1 AND day NOT IN (SELECT day FROM run_days WHERE run_id = ?1)', runId);
  checks.push(check('Revenue reconciliation', 'R3', 'Daily revenue = sum of that day\'s transaction totals',
    'For each of the stored Daily Reports, the revenue and transaction count equal the sum and count of the transactions recorded for that day.', run.days,
    [...dayFails.map((r) => ({ day: r.day, message: `Day ${r.day}: Daily Report revenue ${money(r.stored)} (${r.storedCount} transactions) but transactions total ${money(r.recorded)} (${r.recordedCount}).` })),
      ...strayDays.map((r) => ({ day: r.day, message: `Transactions exist for Day ${r.day}, which has no Daily Report.` }))]));

  const totals = one(db, `
    SELECT (SELECT COALESCE(SUM(revenue_cents), 0) FROM run_days WHERE run_id = ?1) AS daily,
           (SELECT COALESCE(SUM(total_cents), 0) FROM transactions WHERE run_id = ?1) AS txns,
           (SELECT COALESCE(SUM(line_total_cents), 0) FROM transaction_lines WHERE run_id = ?1) AS lines,
           (SELECT COALESCE(SUM(cogs_cents), 0) FROM run_days WHERE run_id = ?1) AS dailyCogs,
           (SELECT COALESCE(SUM(qty * unit_cost_cents), 0) FROM transaction_lines WHERE run_id = ?1) AS lineCogs`, runId);
  const totalFails = [];
  if (totals.daily !== totals.txns) totalFails.push({ message: `Sum of daily revenue ${money(totals.daily)} differs from sum of transaction totals ${money(totals.txns)}.` });
  if (totals.lines !== totals.txns) totalFails.push({ message: `Report revenue (sum of lines) ${money(totals.lines)} differs from sum of transaction totals ${money(totals.txns)}.` });
  if (totals.dailyCogs !== totals.lineCogs) totalFails.push({ message: `Sum of daily COGS ${money(totals.dailyCogs)} differs from COGS on transaction lines ${money(totals.lineCogs)}.` });
  checks.push(check('Revenue reconciliation', 'R4', `${run.days}-day revenue = sum of the daily revenue figures`,
    'The headline revenue in the Commercial Report (sum of transaction lines) equals the sum of the stored daily revenue figures and the sum of transaction totals; COGS ties out the same way.', 3, totalFails,
    [{ label: 'Sum of daily revenue', cents: totals.daily }, { label: 'Sum of transaction totals', cents: totals.txns }, { label: 'Report revenue (lines)', cents: totals.lines }, { label: 'Cost of goods sold', cents: totals.lineCogs }]));

  // R5: every total in each stored Daily Report against that day's own records, so an
  // error on one day cannot be hidden by an offsetting error on another.
  const byDay = (sql) => new Map(all(db, sql, runId).map((r) => [r.day, r]));
  const custDay = byDay("SELECT day, COUNT(*) AS n, SUM(outcome = 'walkout') AS walk FROM customers WHERE run_id = ? GROUP BY day");
  const lineDay = byDay('SELECT t.day, SUM(l.qty) AS units, SUM(l.qty * l.unit_cost_cents) AS cogs FROM transaction_lines l JOIN transactions t ON t.run_id = l.run_id AND t.txn_id = l.txn_id WHERE l.run_id = ? GROUP BY t.day');
  const receiptDay = byDay("SELECT day, SUM(qty) AS units FROM inventory_movements WHERE run_id = ? AND type = 'receipt' GROUP BY day");
  const writeoffDay = byDay('SELECT day, SUM(qty) AS units, SUM(value_cents) AS cents FROM writeoffs WHERE run_id = ? GROUP BY day');
  const orderDay = byDay('SELECT placed_day AS day, COUNT(*) AS n, SUM(qty_ordered) AS units FROM orders WHERE run_id = ? GROUP BY placed_day');
  const valueDay = byDay('SELECT s.day, SUM(s.closing_qty * p.cost_cents) AS cents FROM day_product_state s JOIN run_products p ON p.run_id = s.run_id AND p.product_id = s.product_id WHERE s.run_id = ? GROUP BY s.day');
  const storedDays = all(db, 'SELECT * FROM run_days WHERE run_id = ? ORDER BY day', runId);
  const dayRecords = storedDays.map((d, i) => ({
    ...d,
    rCustomers: custDay.get(d.day)?.n ?? 0, rWalkouts: custDay.get(d.day)?.walk ?? 0,
    rUnits: lineDay.get(d.day)?.units ?? 0, rCogs: lineDay.get(d.day)?.cogs ?? 0,
    rReceived: receiptDay.get(d.day)?.units ?? 0, rWoUnits: writeoffDay.get(d.day)?.units ?? 0, rWoCents: writeoffDay.get(d.day)?.cents ?? 0,
    rOrders: orderDay.get(d.day)?.n ?? 0, rOrderUnits: orderDay.get(d.day)?.units ?? 0, rClosingValue: valueDay.get(d.day)?.cents ?? 0,
    prevClosingValue: storedDays[i - 1]?.day === d.day - 1 ? storedDays[i - 1].closing_inventory_cents : null,
  }));
  const fields = [
    ['customers', 'rCustomers', 'customers', false], ['walkouts', 'rWalkouts', 'empty-handed visits', false], ['units_sold', 'rUnits', 'units sold', false],
    ['cogs_cents', 'rCogs', 'COGS', true], ['received_units', 'rReceived', 'units received', false], ['writeoff_units', 'rWoUnits', 'units written off', false],
    ['writeoff_cents', 'rWoCents', 'write-off value', true], ['orders_placed', 'rOrders', 'orders placed', false], ['order_units', 'rOrderUnits', 'units ordered', false],
    ['closing_inventory_cents', 'rClosingValue', 'closing inventory value', true],
  ];
  const dailyFails = [];
  for (const d of dayRecords) {
    for (const [stored, recorded, label, isMoney] of fields) {
      if (d[stored] !== d[recorded]) dailyFails.push({ day: d.day, message: `Day ${d.day}: Daily Report ${label} ${isMoney ? money(d[stored]) : d[stored]} but the day's records give ${isMoney ? money(d[recorded]) : d[recorded]}.` });
    }
    const expectedOpening = d.day === 1 ? run.opening_inventory_cost_cents : d.prevClosingValue;
    if (d.opening_inventory_cents !== expectedOpening) dailyFails.push({ day: d.day, message: `Day ${d.day}: opening inventory ${money(d.opening_inventory_cents)} differs from the previous closing value ${money(expectedOpening ?? 0)}.` });
  }
  checks.push(check('Revenue reconciliation', 'R5', 'Every other Daily Report total equals that day\'s records',
    'For each stored Daily Report: customers and empty-handed visits equal the customer records; units sold and COGS equal that day\'s transaction lines; receipts, write-offs and orders equal their records; closing inventory equals the stock count at cost and opening inventory equals the previous close.',
    dayRecords.length * (fields.length + 1), dailyFails,
    [{ label: 'Daily Reports checked', number: dayRecords.length }, { label: 'Totals compared per day', number: fields.length + 1 }]));
  return checks;
}

function cash(db, runId, run) {
  const checks = [];
  const ledger = all(db, 'SELECT * FROM cash_ledger WHERE run_id = ? ORDER BY entry_id', runId);
  const continuity = [];
  let balance = 0;
  let minBalance = Infinity;
  ledger.forEach((entry, index) => {
    if (index === 0 && (entry.type !== 'opening_cash' || entry.amount_cents !== run.opening_cash_cents)) continuity.push({ message: 'The first ledger entry is not the configured opening cash.' });
    balance += entry.amount_cents;
    if (balance !== entry.balance_after_cents) continuity.push({ day: entry.day, message: `Ledger entry ${entry.entry_id} (Day ${entry.day}, ${entry.type}): running balance should be ${money(balance)} but ${money(entry.balance_after_cents)} is recorded.` });
    if (entry.balance_after_cents < 0 || balance < 0) continuity.push({ day: entry.day, message: `Ledger entry ${entry.entry_id} takes cash below zero.` });
    if (!['opening_cash', 'sales', 'replenishment'].includes(entry.type)) continuity.push({ day: entry.day, message: `Ledger entry ${entry.entry_id} has unexplained type '${entry.type}'.` });
    minBalance = Math.min(minBalance, balance);
  });
  checks.push(check('Operating-cash reconciliation', 'C1', 'Cash ledger runs continuously and never goes negative',
    'Starting from the opening cash, each ledger balance equals the previous balance plus the entry amount; the balance is never negative; only opening cash, sales and replenishment entries exist.', ledger.length, continuity,
    [{ label: 'Ledger entries', number: ledger.length }, { label: 'Lowest balance reached', cents: Number.isFinite(minBalance) ? minBalance : 0 }]));

  const sums = one(db, `
    SELECT (SELECT COALESCE(SUM(total_cents), 0) FROM transactions WHERE run_id = ?1) AS revenue,
           (SELECT COALESCE(SUM(total_cents), 0) FROM orders WHERE run_id = ?1) AS spend,
           (SELECT closing_cash_cents FROM run_days WHERE run_id = ?1 AND day = ?2) AS storedClosing`, runId, run.days);
  const expected = run.opening_cash_cents + sums.revenue - sums.spend;
  const lastBalance = ledger.length ? ledger[ledger.length - 1].balance_after_cents : null;
  const closingFails = [];
  if (expected !== lastBalance) closingFails.push({ message: `Opening ${money(run.opening_cash_cents)} + revenue ${money(sums.revenue)} - replenishment ${money(sums.spend)} = ${money(expected)}, but the ledger closes at ${lastBalance === null ? 'nothing' : money(lastBalance)}.` });
  if (sums.storedClosing !== lastBalance) closingFails.push({ message: `Final Daily Report closing cash ${money(sums.storedClosing ?? 0)} differs from the ledger closing balance ${lastBalance === null ? 'n/a' : money(lastBalance)}.` });
  checks.push(check('Operating-cash reconciliation', 'C2', 'Closing cash = opening cash + sales revenue - replenishment spending',
    'Opening cash (configuration) + sum of transaction totals - sum of order totals = the last cash-ledger balance = closing cash on the final Daily Report.', 2, closingFails,
    [{ label: 'Opening cash', cents: run.opening_cash_cents }, { label: '+ Sales revenue', cents: sums.revenue }, { label: '- Replenishment spending', cents: sums.spend }, { label: '= Closing cash', cents: expected }, { label: 'Ledger closing balance', cents: lastBalance ?? 0 }]));

  const orders = all(db, 'SELECT * FROM orders WHERE run_id = ? ORDER BY order_id', runId);
  const ledgerByOrder = new Map(ledger.filter((e) => e.type === 'replenishment').map((e) => [e.ref_id, e]));
  const affordability = [];
  for (const order of orders) {
    const entry = ledgerByOrder.get(order.order_id);
    if (order.total_cents > order.cash_before_cents) affordability.push({ day: order.placed_day, message: `Order ${order.order_id} (Day ${order.placed_day}) cost ${money(order.total_cents)} with only ${money(order.cash_before_cents)} available.` });
    if (order.total_cents !== order.qty_ordered * order.unit_cost_cents) affordability.push({ day: order.placed_day, message: `Order ${order.order_id}: ${order.qty_ordered} x ${money(order.unit_cost_cents)} does not equal the recorded total ${money(order.total_cents)}.` });
    if (order.cash_after_cents !== order.cash_before_cents - order.total_cents) affordability.push({ day: order.placed_day, message: `Order ${order.order_id}: cash after does not equal cash before minus the order total.` });
    if (!entry) affordability.push({ day: order.placed_day, message: `Order ${order.order_id} has no cash-ledger payment.` });
    else if (entry.amount_cents !== -order.total_cents || entry.day !== order.placed_day || entry.balance_after_cents !== order.cash_after_cents) {
      affordability.push({ day: order.placed_day, message: `Order ${order.order_id}: ledger payment ${money(-entry.amount_cents)} on Day ${entry.day} (balance ${money(entry.balance_after_cents)}) does not match the order (${money(order.total_cents)}, Day ${order.placed_day}, balance ${money(order.cash_after_cents)}).` });
    }
  }
  const minHeadroom = orders.reduce((a, o) => Math.min(a, o.cash_before_cents - o.total_cents), Infinity);
  checks.push(check('Operating-cash reconciliation', 'C3', 'Every order was affordable when it was placed',
    'For each order: total <= cash available immediately before it; total = quantity x unit cost; and the ledger shows one payment of the same amount on the day the order was placed, leaving the stated balance.', orders.length, affordability,
    [{ label: 'Orders checked', number: orders.length }, { label: 'Smallest cash left after any order', cents: Number.isFinite(minHeadroom) ? minHeadroom : 0 }]));

  const movementFails = [];
  const salesByDay = new Map(all(db, 'SELECT day, SUM(total_cents) AS total FROM transactions WHERE run_id = ? GROUP BY day', runId).map((r) => [r.day, r.total]));
  const salesEntries = ledger.filter((e) => e.type === 'sales');
  const seenDays = new Set();
  for (const entry of salesEntries) {
    if (seenDays.has(entry.day)) movementFails.push({ day: entry.day, message: `Day ${entry.day} has more than one sales ledger entry.` });
    seenDays.add(entry.day);
    if (entry.amount_cents !== (salesByDay.get(entry.day) ?? 0)) movementFails.push({ day: entry.day, message: `Day ${entry.day}: ledger takings ${money(entry.amount_cents)} differ from transaction totals ${money(salesByDay.get(entry.day) ?? 0)}.` });
  }
  for (const [day, total] of salesByDay) if (!seenDays.has(day)) movementFails.push({ day, message: `Day ${day}: transactions of ${money(total)} never reached the cash ledger.` });
  const orderIds = new Set(orders.map((o) => o.order_id));
  for (const entry of ledger.filter((e) => e.type === 'replenishment')) {
    if (!orderIds.has(entry.ref_id)) movementFails.push({ day: entry.day, message: `Ledger entry ${entry.entry_id}: payment of ${money(-entry.amount_cents)} has no matching order.` });
    if (entry.phase !== 'close') movementFails.push({ day: entry.day, message: `Ledger entry ${entry.entry_id}: replenishment was charged outside the closing review (possible charge on receipt).` });
  }
  if (ledger.filter((e) => e.type === 'replenishment').length !== orders.length) movementFails.push({ message: 'Number of replenishment payments differs from the number of orders (an order was charged twice or never).' });
  if (ledger.filter((e) => e.type === 'opening_cash').length !== 1) movementFails.push({ message: 'There must be exactly one opening-cash entry.' });
  checks.push(check('Operating-cash reconciliation', 'C4', 'Every cash movement is explained by a sale day or an order',
    'Each day has one takings entry equal to that day\'s transaction totals; each replenishment payment matches exactly one order and is charged at order time, never again on receipt; nothing else moves cash.', ledger.length, movementFails));

  const finalDayOrders = all(db, 'SELECT order_id, placed_day FROM orders WHERE run_id = ? AND placed_day >= ?', runId, run.days);
  const dayChain = all(db, `
    SELECT d.day, d.opening_cash_cents, d.revenue_cents, d.order_spend_cents, d.closing_cash_cents,
           (SELECT p.closing_cash_cents FROM run_days p WHERE p.run_id = d.run_id AND p.day = d.day - 1) AS prevClosing,
           COALESCE((SELECT SUM(o.total_cents) FROM orders o WHERE o.run_id = d.run_id AND o.placed_day = d.day), 0) AS orderDocs
    FROM run_days d WHERE d.run_id = ? ORDER BY d.day`, runId);
  const chainFails = [];
  for (const d of dayChain) {
    if (d.opening_cash_cents + d.revenue_cents - d.order_spend_cents !== d.closing_cash_cents) chainFails.push({ day: d.day, message: `Day ${d.day}: opening ${money(d.opening_cash_cents)} + revenue ${money(d.revenue_cents)} - orders ${money(d.order_spend_cents)} does not equal closing ${money(d.closing_cash_cents)}.` });
    if (d.day > 1 && d.opening_cash_cents !== d.prevClosing) chainFails.push({ day: d.day, message: `Day ${d.day}: opening cash ${money(d.opening_cash_cents)} differs from the previous closing ${money(d.prevClosing ?? 0)}.` });
    if (d.day === 1 && d.opening_cash_cents !== run.opening_cash_cents) chainFails.push({ day: 1, message: 'Day 1 opening cash differs from the configured opening cash.' });
    if (d.order_spend_cents !== d.orderDocs) chainFails.push({ day: d.day, message: `Day ${d.day}: Daily Report order spending ${money(d.order_spend_cents)} differs from the orders placed that day ${money(d.orderDocs)}.` });
  }
  for (const o of finalDayOrders) chainFails.push({ day: o.placed_day, message: `Order ${o.order_id} was placed on Day ${o.placed_day}; no order may be placed at or after the close of the final day.` });
  checks.push(check('Operating-cash reconciliation', 'C5', 'Daily cash carries forward; no order after the final day',
    'For each Daily Report: opening cash + revenue - orders placed = closing cash, and opening equals the previous closing; order spending equals that day\'s orders; no order is placed at the close of the final day.', run.days + 1, chainFails,
    [{ label: `Orders placed at close of Day ${run.days}`, number: finalDayOrders.length }]));
  return checks;
}

function businessConditions(db, runId) {
  const stockouts = value(db, 'SELECT COUNT(*) FROM day_product_state WHERE run_id = ? AND (stockout_hour IS NOT NULL OR out_at_open = 1)', runId);
  const writeoff = one(db, 'SELECT COALESCE(SUM(qty), 0) AS units, COALESCE(SUM(value_cents), 0) AS cents FROM writeoffs WHERE run_id = ?', runId);
  const slow = value(db, 'SELECT COUNT(DISTINCT product_id) FROM day_product_state WHERE run_id = ? AND slow_mover = 1', runId);
  const constrained = value(db, "SELECT COUNT(*) FROM brain_events WHERE run_id = ? AND action IN ('ORDER_REDUCED_CASH', 'ORDER_SKIPPED_CASH')", runId);
  return [
    { label: 'Stock-out events (product-days)', value: stockouts, link: 'operations' },
    { label: 'Units expired and written off', value: writeoff.units, cents: writeoff.cents, link: 'operations' },
    { label: 'Products flagged slow-moving', value: slow, link: 'operations' },
    { label: 'Orders limited by cash', value: constrained, link: 'operations' },
  ];
}

export function buildAssurance(db, runId) {
  const run = one(db, 'SELECT * FROM runs WHERE run_id = ?', runId);
  if (!run) return null;
  const checks = [...completeness(db, runId, run), ...inventory(db, runId, run), ...revenue(db, runId, run), ...cash(db, runId, run)];
  const failed = checks.filter((c) => c.status === 'FAIL');
  const areas = [];
  for (const c of checks) {
    let area = areas.find((a) => a.area === c.area);
    if (!area) { area = { area: c.area, status: 'PASS', checks: [] }; areas.push(area); }
    area.checks.push(c);
    if (c.status === 'FAIL') area.status = 'FAIL';
  }
  return {
    runId,
    days: run.days,
    status: failed.length === 0 ? 'PASS' : 'FAIL',
    checksRun: checks.length,
    checksPassed: checks.length - failed.length,
    checksFailed: failed.length,
    // Sum of each check's workload. Many records are examined by several checks, so this
    // counts comparisons made, not distinct records.
    recordChecks: checks.reduce((a, c) => a + c.tested, 0),
    areas,
    exceptions: failed.flatMap((c) => c.exceptions.map((e) => ({ checkId: c.id, checkTitle: c.title, ...e }))),
    businessConditions: businessConditions(db, runId),
    method: 'Each check compares two separately stored kinds of evidence (business documents, stock ledger, receipt batches, stock counts, cash ledger, Store Brain decisions, day-close summaries). All of them were written by the same simulation engine, so the checks show the records are complete and mutually consistent; they cannot show that the model itself is realistic. A business problem such as a stock-out, write-off or slow mover is not an integrity failure and is reported separately.',
    scope: 'A PASS means every check listed here found no contradiction in this run. The checks target the reconciliations the client asked for and the record links the reports rely on; they are not an exhaustive proof that no other kind of error could exist.',
  };
}
