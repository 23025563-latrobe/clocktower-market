// Run storage. SQLite files with different roles:
//   archive     submission/submitted-run.sqlite - the Submitted Run, opened READ-ONLY
//   commentary  submission/commentary.sqlite    - later versions of the Submitted Run's
//                                                 written findings, opened READ-ONLY
//   workspace   data/workspace.sqlite           - runs created while using the app
// A run lives in exactly one of them, so creating a new run cannot alter the
// Submitted Run or its database file.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { getMetadata, openDatabase, openReadOnlyDatabase } from './database.js';
import { buildModelConfig, MODEL_VERSION } from './model/config.js';
import { planOpeningInventory } from './model/planning.js';
import { simulateRun } from './sim/engine.js';
import { all, one } from './reports/sql.js';

const RUN_LIST_SQL = `
  SELECT r.run_id AS runId, r.label, r.created_at AS createdAt, r.seed, r.model_version AS modelVersion, r.days,
         r.start_date AS startDate, c.completed_at AS completedAt, c.duration_ms AS durationMs,
         (SELECT COALESCE(SUM(revenue_cents), 0) FROM run_days d WHERE d.run_id = r.run_id) AS revenueCents,
         (SELECT COALESCE(SUM(customers), 0) FROM run_days d WHERE d.run_id = r.run_id) AS customers,
         (SELECT closing_cash_cents FROM run_days d WHERE d.run_id = r.run_id ORDER BY day DESC LIMIT 1) AS closingCashCents
  FROM runs r JOIN run_completions c USING (run_id)`;

export function createStore({ archivePath = null, workPath = null, workDb = null, commentaryPath = null } = {}) {
  let archive = null;
  let archiveInfo = { present: false, path: archivePath, sha256: null, bytes: 0 };
  if (archivePath && existsSync(archivePath)) {
    archive = openReadOnlyDatabase(archivePath);
    const bytes = readFileSync(archivePath);
    archiveInfo = { present: true, path: archivePath, sha256: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length };
  }
  const commentary = commentaryPath && existsSync(commentaryPath) ? openReadOnlyDatabase(commentaryPath) : null;
  const work = workDb ?? openDatabase(workPath);
  const submittedRunId = archive ? getMetadata(archive, 'submitted_run_id') : null;
  const cache = new Map();

  const dbFor = (runId) => {
    if (archive && one(archive, 'SELECT 1 AS x FROM run_completions WHERE run_id = ?', runId)) return archive;
    if (one(work, 'SELECT 1 AS x FROM run_completions WHERE run_id = ?', runId)) return work;
    return null;
  };
  const locationOf = (runId) => (archive && dbFor(runId) === archive ? 'archive' : 'workspace');

  return {
    archive, work, commentary, archiveInfo, submittedRunId, workPath, dbFor, locationOf,
    /** Separate commentary database, consulted only for runs stored in the archive. */
    commentaryFor: (runId) => (archive && dbFor(runId) === archive ? commentary : null),
    modelVersion: MODEL_VERSION,
    listRuns() {
      const rows = [];
      if (archive) for (const r of all(archive, RUN_LIST_SQL)) rows.push({ ...r, location: 'archive', isSubmitted: r.runId === submittedRunId });
      for (const r of all(work, RUN_LIST_SQL)) rows.push({ ...r, location: 'workspace', isSubmitted: false });
      return rows.sort((a, b) => Number(b.isSubmitted) - Number(a.isSubmitted) || b.createdAt.localeCompare(a.createdAt));
    },
    /** Builds the current model configuration (what a NEW run would freeze). */
    currentModel() {
      return planOpeningInventory(buildModelConfig());
    },
    createRun({ label, seed } = {}) {
      const config = planOpeningInventory(buildModelConfig());
      return simulateRun(work, config, { label, seed });
    },
    /** Reports and assurance of a sealed run cannot change, so each is computed on first request and cached for the life of the server process. */
    cached(runId, key, build) {
      const cacheKey = `${runId}:${key}`;
      if (!cache.has(cacheKey)) cache.set(cacheKey, build());
      return cache.get(cacheKey);
    },
    close() {
      archive?.close();
      commentary?.close();
      if (!workDb) work.close();
    },
  };
}
