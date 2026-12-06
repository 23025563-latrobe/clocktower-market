// Creates the Submitted Run database: one completed 60-day run in a fresh SQLite file.
//   node scripts/create-submitted-run.js [--seed 12345] [--out submission/submitted-run.sqlite]
// The script refuses to overwrite an existing file. A stored run is never rewritten;
// to select a different Submitted Run, move the old file away and create a new one.
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDatabase, setMetadata } from '../server/database.js';
import { buildModelConfig } from '../server/model/config.js';
import { planOpeningInventory } from '../server/model/planning.js';
import { simulateRun } from '../server/sim/engine.js';
import { buildAssurance } from '../server/reports/assurance.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const arg = (name, fallback) => {
  const index = process.argv.indexOf(`--${name}`);
  return index > -1 ? process.argv[index + 1] : fallback;
};
const out = resolve(root, arg('out', 'submission/submitted-run.sqlite'));
const seed = arg('seed', null);
if (existsSync(out)) {
  console.error(`Refusing to overwrite ${out}. Move it away first if you intend to select a new Submitted Run.`);
  process.exit(1);
}
const db = openDatabase(out);
const result = simulateRun(db, planOpeningInventory(buildModelConfig()), { label: 'Submitted Run', seed: seed === null ? undefined : Number(seed) });
const assurance = buildAssurance(db, result.runId);
if (assurance.status !== 'PASS') {
  console.error('Assurance failed; this run must not be submitted:', assurance.exceptions.slice(0, 5));
  process.exit(1);
}
setMetadata(db, 'submitted_run_id', result.runId);
// The archive is opened read-only by the app, so it must be a single self-contained file.
db.exec('PRAGMA journal_mode = DELETE');
db.exec('VACUUM');
const check = db.prepare('PRAGMA integrity_check').get();
db.close();
console.log(JSON.stringify({ file: out, ...result, assurance: `${assurance.checksPassed}/${assurance.checksRun} PASS`, integrityCheck: Object.values(check)[0] }, null, 2));
