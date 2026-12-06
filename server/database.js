// SQLite schema and connection helpers.
//
// Three kinds of data are kept apart on purpose:
//   1. frozen run configuration  -> runs, run_products
//   2. append-only run history   -> every table in HISTORY_TABLES
//   3. analyst commentary        -> run_commentary (versioned, insert-only)
// Reports and assurance are *derived* on request and never stored.
//
// Append-only is enforced inside SQLite as well as by the API surface:
// UPDATE and DELETE always abort on configuration/history tables, and INSERT
// aborts once the run has a row in run_completions (the run is "sealed").
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const SCHEMA_VERSION = 2;

export const HISTORY_TABLES = [
  'run_days', 'day_product_state', 'customers', 'transactions', 'transaction_lines',
  'unmet_demand', 'batches', 'inventory_movements', 'orders', 'writeoffs',
  'cash_ledger', 'brain_events',
];
const CONFIG_TABLES = ['runs', 'run_products'];
const INSERT_ONLY_TABLES = ['run_completions', 'run_commentary'];

const DDL = `
CREATE TABLE IF NOT EXISTS application_metadata (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS runs (
  run_id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  created_at TEXT NOT NULL,
  seed INTEGER NOT NULL,
  model_version TEXT NOT NULL,
  days INTEGER NOT NULL,
  start_date TEXT NOT NULL,
  opening_cash_cents INTEGER NOT NULL,
  inventory_budget_cents INTEGER NOT NULL,
  opening_inventory_cost_cents INTEGER NOT NULL,
  config_json TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS run_completions (
  run_id TEXT PRIMARY KEY REFERENCES runs(run_id),
  completed_at TEXT NOT NULL,
  duration_ms INTEGER NOT NULL,
  days_completed INTEGER NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS run_products (
  run_id TEXT NOT NULL REFERENCES runs(run_id),
  product_id TEXT NOT NULL,
  name TEXT NOT NULL,
  pack_size TEXT NOT NULL,
  category TEXT NOT NULL,
  demand_group TEXT NOT NULL,
  cost_cents INTEGER NOT NULL CHECK (cost_cents > 0),
  price_cents INTEGER NOT NULL CHECK (price_cents > cost_cents),
  opening_qty INTEGER NOT NULL CHECK (opening_qty >= 0),
  perishable INTEGER NOT NULL CHECK (perishable IN (0, 1)),
  shelf_life_days INTEGER CHECK ((perishable = 1 AND shelf_life_days >= 1) OR (perishable = 0 AND shelf_life_days IS NULL)),
  date_mark TEXT NOT NULL,
  case_pack INTEGER NOT NULL CHECK (case_pack >= 1),
  popularity REAL NOT NULL,
  planned_daily_units REAL NOT NULL,
  price_basis TEXT NOT NULL,
  PRIMARY KEY (run_id, product_id)
) STRICT, WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS run_days (
  run_id TEXT NOT NULL REFERENCES runs(run_id),
  day INTEGER NOT NULL,
  date TEXT NOT NULL,
  weekday TEXT NOT NULL,
  day_type TEXT NOT NULL,
  holiday_name TEXT,
  awareness_factor REAL NOT NULL,
  noise_factor REAL NOT NULL,
  customers INTEGER NOT NULL,
  walkouts INTEGER NOT NULL,
  transactions INTEGER NOT NULL,
  units_sold INTEGER NOT NULL,
  revenue_cents INTEGER NOT NULL,
  cogs_cents INTEGER NOT NULL,
  received_units INTEGER NOT NULL,
  writeoff_units INTEGER NOT NULL,
  writeoff_cents INTEGER NOT NULL,
  orders_placed INTEGER NOT NULL,
  order_units INTEGER NOT NULL,
  order_spend_cents INTEGER NOT NULL,
  opening_cash_cents INTEGER NOT NULL,
  closing_cash_cents INTEGER NOT NULL,
  opening_inventory_cents INTEGER NOT NULL,
  closing_inventory_cents INTEGER NOT NULL,
  PRIMARY KEY (run_id, day)
) STRICT, WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS day_product_state (
  run_id TEXT NOT NULL,
  day INTEGER NOT NULL,
  product_id TEXT NOT NULL,
  opening_qty INTEGER NOT NULL,
  received_qty INTEGER NOT NULL,
  expired_qty INTEGER NOT NULL,
  sold_qty INTEGER NOT NULL,
  closing_qty INTEGER NOT NULL,
  unmet_qty INTEGER NOT NULL,
  stockout_hour INTEGER,
  out_at_open INTEGER NOT NULL,
  low_stock INTEGER NOT NULL,
  slow_mover INTEGER NOT NULL,
  near_expiry_qty INTEGER NOT NULL,
  PRIMARY KEY (run_id, day, product_id),
  FOREIGN KEY (run_id, product_id) REFERENCES run_products(run_id, product_id)
) STRICT, WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS customers (
  run_id TEXT NOT NULL REFERENCES runs(run_id),
  customer_id INTEGER NOT NULL,
  day INTEGER NOT NULL,
  hour INTEGER NOT NULL,
  mission TEXT NOT NULL,
  units_wanted INTEGER NOT NULL,
  units_bought INTEGER NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('purchased', 'partial', 'walkout')),
  txn_id INTEGER,
  PRIMARY KEY (run_id, customer_id)
) STRICT, WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS transactions (
  run_id TEXT NOT NULL REFERENCES runs(run_id),
  txn_id INTEGER NOT NULL,
  day INTEGER NOT NULL,
  hour INTEGER NOT NULL,
  customer_id INTEGER NOT NULL,
  units INTEGER NOT NULL,
  total_cents INTEGER NOT NULL,
  PRIMARY KEY (run_id, txn_id)
) STRICT, WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS transaction_lines (
  run_id TEXT NOT NULL,
  txn_id INTEGER NOT NULL,
  line_no INTEGER NOT NULL,
  product_id TEXT NOT NULL,
  qty INTEGER NOT NULL CHECK (qty > 0),
  unit_price_cents INTEGER NOT NULL,
  line_total_cents INTEGER NOT NULL,
  unit_cost_cents INTEGER NOT NULL,
  substituted_for TEXT,
  PRIMARY KEY (run_id, txn_id, line_no),
  FOREIGN KEY (run_id, txn_id) REFERENCES transactions(run_id, txn_id),
  FOREIGN KEY (run_id, product_id) REFERENCES run_products(run_id, product_id)
) STRICT, WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS unmet_demand (
  run_id TEXT NOT NULL REFERENCES runs(run_id),
  unmet_id INTEGER NOT NULL,
  day INTEGER NOT NULL,
  hour INTEGER NOT NULL,
  customer_id INTEGER NOT NULL,
  product_id TEXT NOT NULL,
  qty INTEGER NOT NULL,
  resolution TEXT NOT NULL CHECK (resolution IN ('substituted', 'lost', 'walkout')),
  substitute_product_id TEXT,
  PRIMARY KEY (run_id, unmet_id)
) STRICT, WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS batches (
  run_id TEXT NOT NULL,
  batch_id INTEGER NOT NULL,
  product_id TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('opening', 'replenishment')),
  order_id INTEGER,
  received_day INTEGER NOT NULL,
  expiry_day INTEGER,
  qty_received INTEGER NOT NULL CHECK (qty_received > 0),
  unit_cost_cents INTEGER NOT NULL,
  PRIMARY KEY (run_id, batch_id),
  FOREIGN KEY (run_id, product_id) REFERENCES run_products(run_id, product_id)
) STRICT, WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS inventory_movements (
  run_id TEXT NOT NULL,
  movement_id INTEGER NOT NULL,
  day INTEGER NOT NULL,
  phase TEXT NOT NULL CHECK (phase IN ('pre_open', 'trading')),
  product_id TEXT NOT NULL,
  batch_id INTEGER NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('opening', 'receipt', 'sale', 'writeoff')),
  qty INTEGER NOT NULL CHECK (qty <> 0),
  ref_id INTEGER,
  PRIMARY KEY (run_id, movement_id),
  FOREIGN KEY (run_id, batch_id) REFERENCES batches(run_id, batch_id)
) STRICT, WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS orders (
  run_id TEXT NOT NULL,
  order_id INTEGER NOT NULL,
  placed_day INTEGER NOT NULL,
  receive_day INTEGER NOT NULL,
  product_id TEXT NOT NULL,
  trigger TEXT NOT NULL,
  qty_requested INTEGER NOT NULL,
  qty_ordered INTEGER NOT NULL CHECK (qty_ordered > 0),
  unit_cost_cents INTEGER NOT NULL,
  total_cents INTEGER NOT NULL,
  cash_before_cents INTEGER NOT NULL,
  cash_after_cents INTEGER NOT NULL,
  cash_constrained INTEGER NOT NULL CHECK (cash_constrained IN (0, 1)),
  PRIMARY KEY (run_id, order_id),
  FOREIGN KEY (run_id, product_id) REFERENCES run_products(run_id, product_id)
) STRICT, WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS writeoffs (
  run_id TEXT NOT NULL,
  writeoff_id INTEGER NOT NULL,
  day INTEGER NOT NULL,
  product_id TEXT NOT NULL,
  batch_id INTEGER NOT NULL,
  qty INTEGER NOT NULL CHECK (qty > 0),
  unit_cost_cents INTEGER NOT NULL,
  value_cents INTEGER NOT NULL,
  reason TEXT NOT NULL,
  PRIMARY KEY (run_id, writeoff_id),
  FOREIGN KEY (run_id, batch_id) REFERENCES batches(run_id, batch_id)
) STRICT, WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS cash_ledger (
  run_id TEXT NOT NULL REFERENCES runs(run_id),
  entry_id INTEGER NOT NULL,
  day INTEGER NOT NULL,
  phase TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('opening_cash', 'sales', 'replenishment')),
  amount_cents INTEGER NOT NULL,
  balance_after_cents INTEGER NOT NULL,
  ref_id INTEGER,
  note TEXT NOT NULL,
  PRIMARY KEY (run_id, entry_id)
) STRICT, WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS brain_events (
  run_id TEXT NOT NULL REFERENCES runs(run_id),
  event_id INTEGER NOT NULL,
  day INTEGER NOT NULL,
  phase TEXT NOT NULL CHECK (phase IN ('pre_open', 'close')),
  type TEXT NOT NULL,
  product_id TEXT,
  action TEXT NOT NULL,
  order_id INTEGER,
  reason TEXT NOT NULL,
  inputs_json TEXT NOT NULL,
  PRIMARY KEY (run_id, event_id)
) STRICT, WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS run_commentary (
  run_id TEXT NOT NULL REFERENCES runs(run_id),
  version INTEGER NOT NULL,
  authored_at TEXT NOT NULL,
  content_json TEXT NOT NULL,
  PRIMARY KEY (run_id, version)
) STRICT, WITHOUT ROWID;

CREATE INDEX IF NOT EXISTS idx_txn_day ON transactions(run_id, day, hour);
CREATE INDEX IF NOT EXISTS idx_lines_product ON transaction_lines(run_id, product_id);
CREATE INDEX IF NOT EXISTS idx_customers_day ON customers(run_id, day, hour);
CREATE INDEX IF NOT EXISTS idx_moves_product ON inventory_movements(run_id, product_id, day);
CREATE INDEX IF NOT EXISTS idx_moves_ref ON inventory_movements(run_id, type, ref_id);
CREATE INDEX IF NOT EXISTS idx_orders_day ON orders(run_id, placed_day);
CREATE INDEX IF NOT EXISTS idx_orders_product ON orders(run_id, product_id);
CREATE INDEX IF NOT EXISTS idx_events_day ON brain_events(run_id, day);
CREATE INDEX IF NOT EXISTS idx_events_product ON brain_events(run_id, product_id, day);
CREATE INDEX IF NOT EXISTS idx_events_type ON brain_events(run_id, type);
CREATE INDEX IF NOT EXISTS idx_unmet_day ON unmet_demand(run_id, day);
CREATE INDEX IF NOT EXISTS idx_unmet_product ON unmet_demand(run_id, product_id);
CREATE INDEX IF NOT EXISTS idx_writeoffs_product ON writeoffs(run_id, product_id);
CREATE INDEX IF NOT EXISTS idx_batches_product ON batches(run_id, product_id);
CREATE INDEX IF NOT EXISTS idx_batches_order ON batches(run_id, order_id);
CREATE INDEX IF NOT EXISTS idx_moves_batch ON inventory_movements(run_id, batch_id);
CREATE INDEX IF NOT EXISTS idx_writeoffs_batch ON writeoffs(run_id, batch_id);
CREATE INDEX IF NOT EXISTS idx_ledger_day ON cash_ledger(run_id, day);
CREATE INDEX IF NOT EXISTS idx_events_order ON brain_events(run_id, order_id);
`;

function triggerDdl() {
  const statements = [];
  for (const table of [...HISTORY_TABLES, ...CONFIG_TABLES, ...INSERT_ONLY_TABLES]) {
    statements.push(`
      CREATE TRIGGER IF NOT EXISTS ${table}_no_update BEFORE UPDATE ON ${table}
      BEGIN SELECT RAISE(ABORT, 'append-only: ${table} rows cannot be updated'); END;
      CREATE TRIGGER IF NOT EXISTS ${table}_no_delete BEFORE DELETE ON ${table}
      BEGIN SELECT RAISE(ABORT, 'append-only: ${table} rows cannot be deleted'); END;`);
  }
  for (const table of [...HISTORY_TABLES, 'run_products']) {
    statements.push(`
      CREATE TRIGGER IF NOT EXISTS ${table}_sealed BEFORE INSERT ON ${table}
      WHEN EXISTS (SELECT 1 FROM run_completions WHERE run_id = NEW.run_id)
      BEGIN SELECT RAISE(ABORT, 'sealed run: no history can be added to a completed run'); END;`);
  }
  return statements.join('\n');
}

export function applySchema(db) {
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(DDL);
  db.exec(triggerDdl());
  db.prepare('INSERT INTO application_metadata (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run('schema_version', String(SCHEMA_VERSION));
}

/** Opens (and if needed creates) a writable application database. */
export function openDatabase(filename) {
  if (filename !== ':memory:') mkdirSync(dirname(filename), { recursive: true });
  const db = new DatabaseSync(filename);
  // WAL keeps a full 60-day run (about 200,000 rows in one transaction) fast on disk.
  db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA temp_store = MEMORY; PRAGMA cache_size = -65536;');
  applySchema(db);
  return db;
}

/** Opens an existing database strictly read-only (used for the Submitted Run archive). */
export function openReadOnlyDatabase(filename) {
  const db = new DatabaseSync(filename, { readOnly: true });
  db.exec('PRAGMA query_only = ON;');
  return db;
}

export function readDatabaseStatus(db) {
  const { value } = db.prepare('SELECT value FROM application_metadata WHERE key = ?').get('schema_version');
  const { version } = db.prepare('SELECT sqlite_version() AS version').get();
  return { status: 'connected', schemaVersion: Number(value), sqliteVersion: version };
}

export function getMetadata(db, key) {
  return db.prepare('SELECT value FROM application_metadata WHERE key = ?').get(key)?.value ?? null;
}

export function setMetadata(db, key, value) {
  db.prepare('INSERT INTO application_metadata (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, String(value));
}
