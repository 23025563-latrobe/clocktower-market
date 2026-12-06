// Tiny query helpers shared by the report modules. All report SQL is parameterised and
// read-only; reports are derived from stored history on request and never written back.
export const all = (db, sql, ...params) => db.prepare(sql).all(...params);
export const one = (db, sql, ...params) => db.prepare(sql).get(...params);
export const value = (db, sql, ...params) => {
  const row = db.prepare(sql).get(...params);
  return row ? Object.values(row)[0] : null;
};

export const DAY_TYPE_LABEL = { weekday: 'Weekday', saturday: 'Saturday', sunday: 'Sunday / public holiday' };

export function getRun(db, runId) {
  const run = one(db, `
    SELECT r.run_id, r.label, r.created_at, r.seed, r.model_version, r.days, r.start_date,
           r.opening_cash_cents, r.inventory_budget_cents, r.opening_inventory_cost_cents,
           c.completed_at, c.duration_ms, c.days_completed
    FROM runs r LEFT JOIN run_completions c USING (run_id) WHERE r.run_id = ?`, runId);
  return run ?? null;
}

export function getRunConfig(db, runId) {
  const row = one(db, 'SELECT config_json FROM runs WHERE run_id = ?', runId);
  return row ? JSON.parse(row.config_json) : null;
}

export function getProducts(db, runId) {
  return all(db, 'SELECT * FROM run_products WHERE run_id = ? ORDER BY product_id', runId);
}
