// Shared helpers for the automated checks. Every test works on an in-memory or
// temporary database; none of them opens the Submitted Run archive for writing.
import { openDatabase } from './database.js';
import { buildModelConfig } from './model/config.js';
import { planOpeningInventory } from './model/planning.js';
import { simulateRun } from './sim/engine.js';

export function modelConfig() {
  return planOpeningInventory(buildModelConfig());
}

export function freshRun({ days = 60, seed = 12345, db = openDatabase(':memory:'), runId } = {}) {
  const result = simulateRun(db, modelConfig(), { days, seed, runId });
  return { db, ...result };
}

export const rows = (db, sql, ...params) => db.prepare(sql).all(...params);
export const scalar = (db, sql, ...params) => Object.values(db.prepare(sql).get(...params))[0];
