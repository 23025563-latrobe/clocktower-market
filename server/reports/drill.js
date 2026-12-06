// Assurance tamper drill. Builds a short throw-away run in an in-memory database,
// removes that copy's append-only triggers, corrupts one piece of evidence at a time
// and confirms the corresponding Commercial Assurance check turns FAIL. Each scenario
// runs inside a transaction that is rolled back. No stored run is ever touched: the
// drill has no access to the application databases.
import { openDatabase } from '../database.js';
import { buildModelConfig } from '../model/config.js';
import { planOpeningInventory } from '../model/planning.js';
import { simulateRun } from '../sim/engine.js';
import { buildAssurance } from './assurance.js';

export const DRILL_DAYS = 10;

export const SCENARIOS = [
  {
    id: 'inflate-transaction', title: 'Inflate one transaction total by A$5.00', expects: ['R2', 'R3', 'R4', 'C2'],
    apply: (db, id) => db.prepare('UPDATE transactions SET total_cents = total_cents + 500 WHERE run_id = ? AND txn_id = 7').run(id),
  },
  {
    id: 'edit-daily-revenue', title: 'Overstate Day 4 revenue in the stored Daily Report', expects: ['R3', 'R4', 'C5'],
    apply: (db, id) => db.prepare('UPDATE run_days SET revenue_cents = revenue_cents + 12345 WHERE run_id = ? AND day = 4').run(id),
  },
  {
    id: 'delete-sale-movement', title: 'Delete one sale from the stock ledger', expects: ['I2'],
    apply: (db, id) => db.prepare("DELETE FROM inventory_movements WHERE run_id = ? AND movement_id = (SELECT MIN(movement_id) FROM inventory_movements WHERE run_id = ? AND type = 'sale')").run(id, id),
  },
  {
    id: 'sell-expired', title: 'Record a sale from a batch after its expiry day', expects: ['I6'],
    apply: (db, id) => db.prepare(`
      UPDATE inventory_movements SET day = (SELECT b.expiry_day + 1 FROM batches b WHERE b.run_id = inventory_movements.run_id AND b.batch_id = inventory_movements.batch_id)
      WHERE run_id = ? AND movement_id = (SELECT MIN(m.movement_id) FROM inventory_movements m JOIN batches b ON b.run_id = m.run_id AND b.batch_id = m.batch_id
                                         WHERE m.run_id = ? AND m.type = 'sale' AND b.expiry_day IS NOT NULL)`).run(id, id),
  },
  {
    id: 'oversell', title: 'Add a sale of 5,000 units that the store never held', expects: ['I1', 'I4', 'I5'],
    apply: (db, id) => {
      db.prepare("INSERT INTO transactions (run_id, txn_id, day, hour, customer_id, units, total_cents) SELECT run_id, 999999, 3, 12, 1, 5000, 5000 * price_cents FROM run_products WHERE run_id = ? AND product_id = 'DRK-01'").run(id);
      db.prepare("INSERT INTO transaction_lines (run_id, txn_id, line_no, product_id, qty, unit_price_cents, line_total_cents, unit_cost_cents) SELECT run_id, 999999, 1, product_id, 5000, price_cents, 5000 * price_cents, cost_cents FROM run_products WHERE run_id = ? AND product_id = 'DRK-01'").run(id);
      db.prepare("INSERT INTO inventory_movements (run_id, movement_id, day, phase, product_id, batch_id, type, qty, ref_id) SELECT ?, 99999999, 3, 'trading', 'DRK-01', MIN(batch_id), 'sale', -5000, 999999 FROM batches WHERE run_id = ? AND product_id = 'DRK-01'").run(id, id);
    },
  },
  {
    id: 'unaffordable-order', title: 'Rewrite an order so it cost more than the cash available', expects: ['C3'],
    apply: (db, id) => db.prepare('UPDATE orders SET total_cents = cash_before_cents + 100 WHERE run_id = ? AND order_id = 3').run(id),
  },
  {
    id: 'charge-on-receipt', title: 'Charge an order a second time when it is received', expects: ['C1', 'C4'],
    apply: (db, id) => db.prepare(`
      INSERT INTO cash_ledger (run_id, entry_id, day, phase, type, amount_cents, balance_after_cents, ref_id, note)
      SELECT run_id, 99999999, receive_day, 'pre_open', 'replenishment', -total_cents, 0, order_id, 'duplicate charge on receipt'
      FROM orders WHERE run_id = ? AND order_id = 3`).run(id),
  },
  {
    id: 'late-receipt', title: 'Receive an order two days late', expects: ['I7'],
    apply: (db, id) => db.prepare('UPDATE batches SET received_day = received_day + 2 WHERE run_id = ? AND order_id = 5').run(id),
  },
  {
    id: 'final-day-order', title: 'Place a replenishment order at the close of the final day', expects: ['C5', 'I7'],
    apply: (db, id) => db.prepare(`
      INSERT INTO orders (run_id, order_id, placed_day, receive_day, product_id, trigger, qty_requested, qty_ordered, unit_cost_cents, total_cents, cash_before_cents, cash_after_cents, cash_constrained)
      SELECT run_id, 999999, ${DRILL_DAYS}, ${DRILL_DAYS + 1}, product_id, 'LOW_STOCK', 6, 6, cost_cents, 6 * cost_cents, 1000000, 1000000 - 6 * cost_cents, 0
      FROM run_products WHERE run_id = ? AND product_id = 'PAN-01'`).run(id),
  },
  {
    id: 'drop-day', title: 'Delete the stored Daily Report for Day 6', expects: ['H2', 'R3'],
    apply: (db, id) => db.prepare('DELETE FROM run_days WHERE run_id = ? AND day = 6').run(id),
  },
  {
    id: 'miscount-stock', title: 'Change one closing stock count by 3 units', expects: ['I1', 'I2', 'I3', 'I8'],
    apply: (db, id) => db.prepare("UPDATE day_product_state SET closing_qty = closing_qty + 3 WHERE run_id = ? AND day = ? AND product_id = 'SNK-01'").run(id, DRILL_DAYS),
  },
  {
    id: 'reprice-line', title: 'Change the price on one transaction line without changing its total', expects: ['R1'],
    apply: (db, id) => db.prepare('UPDATE transaction_lines SET unit_price_cents = unit_price_cents + 50 WHERE run_id = ? AND txn_id = 11 AND line_no = 1').run(id),
  },
  // Cases found by the independent audit that the earlier checks missed.
  {
    id: 'receipt-wrong-product', title: 'Re-label one delivered batch as a different product', expects: ['I7', 'I9'],
    apply: (db, id) => db.prepare(`
      UPDATE batches SET product_id = CASE product_id WHEN 'DRK-01' THEN 'DRK-03' ELSE 'DRK-01' END
      WHERE run_id = ?1 AND batch_id = (SELECT MIN(batch_id) FROM batches WHERE run_id = ?1 AND source = 'replenishment')`).run(id),
  },
  {
    id: 'delete-brain-event', title: 'Delete the Store Brain decision behind an order', expects: ['H5', 'H6'],
    apply: (db, id) => db.prepare('DELETE FROM brain_events WHERE run_id = ?1 AND event_id = (SELECT MIN(event_id) FROM brain_events WHERE run_id = ?1 AND order_id IS NOT NULL)').run(id),
  },
  {
    id: 'inflate-day-customers', title: 'Add 100 customers to the stored Day 4 report', expects: ['R5'],
    apply: (db, id) => db.prepare('UPDATE run_days SET customers = customers + 100 WHERE run_id = ? AND day = 4').run(id),
  },
  {
    id: 'offset-daily-cogs', title: 'Move A$100 of COGS from Day 5 to Day 4 (60-day total unchanged)', expects: ['R5'],
    apply: (db, id) => {
      db.prepare('UPDATE run_days SET cogs_cents = cogs_cents + 10000 WHERE run_id = ? AND day = 4').run(id);
      db.prepare('UPDATE run_days SET cogs_cents = cogs_cents - 10000 WHERE run_id = ? AND day = 5').run(id);
    },
  },
  {
    id: 'delete-unmet', title: 'Delete one unmet-demand record', expects: ['H5'],
    apply: (db, id) => db.prepare('DELETE FROM unmet_demand WHERE run_id = ?1 AND unmet_id = (SELECT MIN(unmet_id) FROM unmet_demand WHERE run_id = ?1)').run(id),
  },
  {
    id: 'sale-wrong-transaction', title: 'Attribute one stock movement to a different transaction', expects: ['I10'],
    apply: (db, id) => db.prepare("UPDATE inventory_movements SET ref_id = ref_id + 1 WHERE run_id = ?1 AND movement_id = (SELECT MIN(movement_id) FROM inventory_movements WHERE run_id = ?1 AND type = 'sale' AND day = 3)").run(id),
  },
];

export function buildFixture(seed = 20270503) {
  const db = openDatabase(':memory:');
  const config = planOpeningInventory(buildModelConfig());
  const { runId } = simulateRun(db, config, { seed, days: DRILL_DAYS, runId: 'DRILL-FIXTURE', label: 'Assurance drill fixture' });
  const triggers = db.prepare("SELECT name FROM sqlite_master WHERE type = 'trigger'").all();
  for (const { name } of triggers) db.exec(`DROP TRIGGER ${name}`);
  db.exec('PRAGMA foreign_keys = OFF;');
  return { db, runId };
}

export function runScenario(db, runId, scenario) {
  db.exec('BEGIN');
  try {
    scenario.apply(db, runId);
    const result = buildAssurance(db, runId);
    const failed = result.areas.flatMap((a) => a.checks).filter((c) => c.status === 'FAIL');
    const failedIds = failed.map((c) => c.id);
    return {
      id: scenario.id, title: scenario.title, expected: scenario.expects, failedChecks: failedIds,
      detected: result.status === 'FAIL' && scenario.expects.every((id) => failedIds.includes(id)),
      firstException: failed[0]?.exceptions[0]?.message ?? null,
    };
  } finally {
    db.exec('ROLLBACK');
  }
}

export function runDrill() {
  const started = performance.now();
  const { db, runId } = buildFixture();
  try {
    const baseline = buildAssurance(db, runId);
    const scenarios = SCENARIOS.map((scenario) => runScenario(db, runId, scenario));
    const after = buildAssurance(db, runId);
    return {
      fixture: { runId, days: DRILL_DAYS, description: `A separate ${DRILL_DAYS}-day run created in memory for this drill and discarded afterwards. No stored run is read or changed.` },
      baseline: { status: baseline.status, checksRun: baseline.checksRun },
      scenarios,
      detected: scenarios.filter((s) => s.detected).length,
      total: scenarios.length,
      restored: after.status,
      durationMs: Math.round(performance.now() - started),
    };
  } finally {
    db.close();
  }
}
