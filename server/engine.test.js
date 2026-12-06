import assert from 'node:assert/strict';
import { test } from 'node:test';
import { freshRun, rows, scalar } from './test-helpers.js';
import { buildAssurance } from './reports/assurance.js';
import { buildOperations } from './reports/operations.js';
import { HISTORY_TABLES } from './database.js';

const sixty = freshRun({ days: 60, seed: 20270503, runId: 'TEST-RUN-A' });

test('a full 60-day run completes in a few seconds and passes every assurance check', () => {
  const { db, runId, durationMs } = sixty;
  assert.ok(durationMs < 5000, `60-day run took ${durationMs} ms`);
  assert.equal(scalar(db, 'SELECT COUNT(*) FROM run_days WHERE run_id = ?', runId), 60);
  const assurance = buildAssurance(db, runId);
  assert.equal(assurance.status, 'PASS', JSON.stringify(assurance.exceptions.slice(0, 3)));
  assert.ok(assurance.checksRun >= 20);
});

test('opening inventory is within A$40,000 and never paid for from the A$15,000 operating cash', () => {
  const { db, runId } = sixty;
  const run = db.prepare('SELECT * FROM runs WHERE run_id = ?').get(runId);
  assert.equal(run.inventory_budget_cents, 4000000);
  assert.equal(run.opening_cash_cents, 1500000);
  assert.ok(run.opening_inventory_cost_cents <= 4000000);
  assert.equal(run.opening_inventory_cost_cents, scalar(db, 'SELECT SUM(cost_cents * opening_qty) FROM run_products WHERE run_id = ?', runId));
  const first = db.prepare('SELECT * FROM cash_ledger WHERE run_id = ? ORDER BY entry_id LIMIT 1').get(runId);
  assert.deepEqual([first.type, first.amount_cents, first.balance_after_cents], ['opening_cash', 1500000, 1500000]);
  assert.equal(db.prepare('SELECT opening_cash_cents FROM run_days WHERE run_id = ? AND day = 1').get(runId).opening_cash_cents, 1500000);
});

test('two-day trace: a sale reduces stock, the closing order is paid at once, arrives next morning and is not charged again', () => {
  const { db, runId } = freshRun({ days: 3, seed: 7 });
  // Day 1 sale reduces available stock.
  const state = db.prepare("SELECT * FROM day_product_state WHERE run_id = ? AND day = 1 AND sold_qty > 0 ORDER BY product_id LIMIT 1").get(runId);
  assert.equal(state.closing_qty, state.opening_qty + state.received_qty - state.expired_qty - state.sold_qty);
  // A Day 1 order: cash leaves at the close of Day 1.
  const order = db.prepare('SELECT * FROM orders WHERE run_id = ? AND placed_day = 1 ORDER BY order_id LIMIT 1').get(runId);
  assert.ok(order, 'expected at least one order at the close of Day 1');
  const payments = rows(db, "SELECT * FROM cash_ledger WHERE run_id = ? AND type = 'replenishment' AND ref_id = ?", runId, order.order_id);
  assert.equal(payments.length, 1);
  assert.deepEqual([payments[0].day, payments[0].phase, payments[0].amount_cents], [1, 'close', -order.total_cents]);
  assert.equal(payments[0].balance_after_cents, order.cash_after_cents);
  // Goods arrive before Day 2 customers, as one batch, with no further cash entry.
  const batch = db.prepare('SELECT * FROM batches WHERE run_id = ? AND order_id = ?').get(runId, order.order_id);
  assert.deepEqual([batch.received_day, batch.qty_received], [2, order.qty_ordered]);
  const receipt = db.prepare("SELECT * FROM inventory_movements WHERE run_id = ? AND type = 'receipt' AND ref_id = ?").get(runId, order.order_id);
  assert.deepEqual([receipt.day, receipt.phase, receipt.qty], [2, 'pre_open', order.qty_ordered]);
  assert.equal(scalar(db, "SELECT COUNT(*) FROM cash_ledger WHERE run_id = ? AND phase = 'pre_open' AND type <> 'opening_cash'", runId), 0);
  const day2 = db.prepare('SELECT * FROM run_days WHERE run_id = ? AND day = 2').get(runId);
  const day1 = db.prepare('SELECT * FROM run_days WHERE run_id = ? AND day = 1').get(runId);
  assert.equal(day2.opening_cash_cents, day1.closing_cash_cents);
  assert.equal(day1.closing_cash_cents, 1500000 + day1.revenue_cents - day1.order_spend_cents);
});

test('expiry boundary: a batch with shelf life S sells on days R..R+S-1 and is removed on the morning of day R+S', () => {
  const { db, runId } = sixty;
  const violations = scalar(db, `
    SELECT COUNT(*) FROM inventory_movements m JOIN batches b ON b.run_id = m.run_id AND b.batch_id = m.batch_id
    WHERE m.run_id = ? AND m.type = 'sale' AND b.expiry_day IS NOT NULL AND (m.day >= b.expiry_day OR m.day < b.received_day)`, runId);
  assert.equal(violations, 0);
  const batches = rows(db, `
    SELECT b.batch_id, b.received_day, b.expiry_day, p.shelf_life_days FROM batches b
    JOIN run_products p ON p.run_id = b.run_id AND p.product_id = b.product_id WHERE b.run_id = ? AND p.perishable = 1`, runId);
  assert.ok(batches.length > 100);
  for (const b of batches) assert.equal(b.expiry_day, b.received_day + b.shelf_life_days);
  const writeoffs = rows(db, "SELECT w.day, w.batch_id, b.expiry_day, m.phase FROM writeoffs w JOIN batches b ON b.run_id = w.run_id AND b.batch_id = w.batch_id JOIN inventory_movements m ON m.run_id = w.run_id AND m.type = 'writeoff' AND m.ref_id = w.writeoff_id WHERE w.run_id = ?", runId);
  assert.ok(writeoffs.length > 0, 'the run should contain expiry write-offs');
  for (const w of writeoffs) assert.deepEqual([w.day, w.phase], [w.expiry_day, 'pre_open']);
  // Some stock was genuinely sold on its last permitted day (boundary is reachable, not just avoided).
  const lastDaySales = scalar(db, "SELECT COUNT(*) FROM inventory_movements m JOIN batches b ON b.run_id = m.run_id AND b.batch_id = m.batch_id WHERE m.run_id = ? AND m.type = 'sale' AND m.day = b.expiry_day - 1", runId);
  assert.ok(lastDaySales > 0);
  // Non-perishables carry no expiry and are never written off.
  assert.equal(scalar(db, 'SELECT COUNT(*) FROM writeoffs w JOIN run_products p ON p.run_id = w.run_id AND p.product_id = w.product_id WHERE w.run_id = ? AND p.perishable = 0', runId), 0);
});

test('every order is affordable, has a one-day lead time, and none is placed at the close of Day 60', () => {
  const { db, runId } = sixty;
  assert.ok(scalar(db, 'SELECT COUNT(*) FROM orders WHERE run_id = ?', runId) > 500);
  assert.equal(scalar(db, 'SELECT COUNT(*) FROM orders WHERE run_id = ? AND total_cents > cash_before_cents', runId), 0);
  assert.equal(scalar(db, 'SELECT COUNT(*) FROM orders WHERE run_id = ? AND receive_day <> placed_day + 1', runId), 0);
  assert.equal(scalar(db, 'SELECT MAX(placed_day) FROM orders WHERE run_id = ?', runId), 59);
  assert.equal(scalar(db, "SELECT COUNT(*) FROM brain_events WHERE run_id = ? AND day = 60 AND order_id IS NOT NULL", runId), 0);
  assert.equal(scalar(db, "SELECT COUNT(*) FROM brain_events WHERE run_id = ? AND day = 60 AND type = 'FINAL_DAY'", runId), 1);
  assert.ok(scalar(db, "SELECT COUNT(*) FROM brain_events WHERE run_id = ? AND day = 60 AND action = 'NO_ORDER_FINAL_DAY'", runId) > 0, 'closing conditions are still reported on Day 60');
});

test('customer behaviour is structured: missions differ by time of day and by day type', () => {
  const { db, runId } = sixty;
  const share = (where) => scalar(db, `SELECT 1.0 * SUM(mission = 'lunch') / COUNT(*) FROM customers c JOIN run_days d ON d.run_id = c.run_id AND d.day = c.day WHERE c.run_id = ? AND ${where}`, runId);
  assert.ok(share("d.day_type = 'weekday' AND c.hour BETWEEN 11 AND 13") > 0.5);
  assert.ok(share("d.day_type = 'weekday' AND c.hour BETWEEN 19 AND 23") < 0.2);
  assert.ok(share("d.day_type <> 'weekday' AND c.hour BETWEEN 11 AND 13") < 0.35);
  const basket = (mission) => scalar(db, 'SELECT AVG(units_bought) FROM customers WHERE run_id = ? AND mission = ? AND units_bought > 0', runId, mission);
  assert.ok(basket('topup') > basket('snack') + 1);
  const holiday = db.prepare('SELECT * FROM run_days WHERE run_id = ? AND day = 43').get(runId);
  assert.deepEqual([holiday.date, holiday.day_type, holiday.holiday_name], ['2027-06-14', 'sunday', "King's Birthday"]);
});

test('completed history is append-only: updates, deletes and late inserts all abort', () => {
  const { db, runId } = sixty;
  for (const table of [...HISTORY_TABLES, 'runs', 'run_products', 'run_completions']) {
    assert.throws(() => db.prepare(`UPDATE ${table} SET run_id = run_id WHERE run_id = ?`).run(runId), /append-only/, `${table} update`);
    assert.throws(() => db.prepare(`DELETE FROM ${table} WHERE run_id = ?`).run(runId), /append-only/, `${table} delete`);
  }
  assert.throws(() => db.prepare("INSERT INTO cash_ledger (run_id, entry_id, day, phase, type, amount_cents, balance_after_cents, note) VALUES (?, 999999, 60, 'close', 'sales', 100, 100, 'late')").run(runId), /sealed run/);
  assert.throws(() => db.prepare("INSERT INTO transactions (run_id, txn_id, day, hour, customer_id, units, total_cents) VALUES (?, 999999, 60, 12, 1, 1, 100)").run(runId), /sealed run/);
});

test('creating another run leaves an earlier run byte-for-byte unchanged', () => {
  const { db, runId } = sixty;
  const digest = () => JSON.stringify([...HISTORY_TABLES, 'runs', 'run_products', 'run_completions'].map((table) =>
    rows(db, `SELECT * FROM ${table} WHERE run_id = ? ORDER BY 1, 2, 3`, runId)));
  const before = digest();
  const second = freshRun({ db, days: 60, seed: 99, runId: 'TEST-RUN-B' });
  assert.equal(digest(), before);
  assert.equal(buildAssurance(db, second.runId).status, 'PASS');
  assert.equal(buildAssurance(db, runId).status, 'PASS');
  assert.notEqual(scalar(db, 'SELECT SUM(revenue_cents) FROM run_days WHERE run_id = ?', runId), scalar(db, 'SELECT SUM(revenue_cents) FROM run_days WHERE run_id = ?', second.runId));
  assert.equal(scalar(db, 'SELECT COUNT(DISTINCT run_id) FROM transactions'), 2);
});

test('a failed run leaves nothing behind', () => {
  const { db } = sixty;
  const before = scalar(db, 'SELECT COUNT(*) FROM runs');
  assert.throws(() => freshRun({ db, days: 5, seed: 1, runId: 'TEST-RUN-A' }));
  assert.equal(scalar(db, 'SELECT COUNT(*) FROM runs'), before);
  assert.equal(scalar(db, "SELECT COUNT(*) FROM transactions WHERE run_id NOT IN (SELECT run_id FROM run_completions)"), 0);
});

test('a run that fails part-way (at Day 30) is rolled back completely and leaves other runs untouched', () => {
  const { db } = sixty;
  const tables = [...HISTORY_TABLES, 'runs', 'run_products', 'run_completions'];
  const counts = () => Object.fromEntries(tables.map((t) => [t, scalar(db, `SELECT COUNT(*) FROM ${t}`)]));
  const fingerprint = () => scalar(db, "SELECT group_concat(day || ':' || revenue_cents || ':' || closing_cash_cents, ',') FROM run_days WHERE run_id = 'TEST-RUN-A'");
  const before = counts();
  const earlier = fingerprint();
  // A storage failure injected at the point the Day 30 report is written.
  db.exec("CREATE TEMP TRIGGER fail_day_30 BEFORE INSERT ON run_days WHEN NEW.day = 30 AND NEW.run_id = 'TEST-ROLLBACK' BEGIN SELECT RAISE(ABORT, 'injected failure on Day 30'); END");
  try {
    assert.throws(() => freshRun({ db, days: 60, seed: 7, runId: 'TEST-ROLLBACK' }), /injected failure on Day 30/);
  } finally {
    db.exec('DROP TRIGGER fail_day_30');
  }
  assert.deepEqual(counts(), before, 'no row from the failed run remains in any table');
  assert.equal(fingerprint(), earlier);
  assert.equal(scalar(db, "SELECT COUNT(*) FROM runs WHERE run_id = 'TEST-ROLLBACK'"), 0);
  assert.equal(buildAssurance(db, 'TEST-RUN-A').status, 'PASS');
});

test('near-expiry warnings: every flagged unit is sold on its last day, removed next morning, or reported unresolved', () => {
  const { db, runId } = sixty;
  const { nearExpiry } = buildOperations(db, runId).writeoffs;
  assert.ok(nearExpiry.flaggedUnits > 0);
  assert.equal(nearExpiry.soldOnLastDay + nearExpiry.removedNextMorning + nearExpiry.unresolvedAtHorizon, nearExpiry.flaggedUnits);
});

test('short-life policy and inventory positions reconcile to the stored history', () => {
  const { db, runId } = sixty;
  const ops = buildOperations(db, runId);
  for (const row of ops.shortLifePolicy) {
    assert.equal(row.orders, scalar(db, 'SELECT COUNT(*) FROM orders WHERE run_id = ? AND product_id = ?', runId, row.productId));
    assert.ok(row.capBoundOrders <= row.orders);
    if (row.shelfLifeDays === 1) assert.equal(row.capBoundOrders, row.orders, 'every one-day order is set by the cap');
  }
  const days = ops.inventoryPositions.daily;
  assert.equal(days.length, 60);
  for (const d of days) {
    assert.equal(d.closingCents, scalar(db, 'SELECT closing_inventory_cents FROM run_days WHERE run_id = ? AND day = ?', runId, d.day));
    assert.equal(d.closingPlusInboundCents, d.closingCents + d.inboundPaidCents);
    assert.equal(d.inboundPaidCents, scalar(db, 'SELECT COALESCE(SUM(total_cents), 0) FROM orders WHERE run_id = ? AND placed_day = ?', runId, d.day));
  }
  assert.equal(days[0].preTradeCents, scalar(db, 'SELECT opening_inventory_cost_cents FROM runs WHERE run_id = ?', runId));
});
