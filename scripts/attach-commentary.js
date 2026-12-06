// Stores a new version of the written findings (Part 3) for the Submitted Run.
//   node scripts/attach-commentary.js --file submission/commentary-v2.json
//     [--archive submission/submitted-run.sqlite] [--target submission/commentary.sqlite]
//
// The Submitted Run archive is opened READ-ONLY and never changed: later versions are
// written to a separate commentary database (the target), which is insert-only.
// Version 1 of the commentary is already stored inside the archive itself.
//
// The commentary file is an import source only; the application reads commentary from
// SQLite. The import is refused unless the commentary names this exact run and every
// cited figure matches the value recomputed from the run's stored history.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { getMetadata, openReadOnlyDatabase } from '../server/database.js';
import { getRunConfig } from '../server/reports/sql.js';
import { buildPerformance } from '../server/reports/performance.js';
import { buildOperations } from '../server/reports/operations.js';
import { recordLookup, verifyCommentary } from '../server/reports/findings.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const arg = (name, fallback) => {
  const index = process.argv.indexOf(`--${name}`);
  return index > -1 ? process.argv[index + 1] : fallback;
};
const fail = (message) => { console.error(message); process.exit(1); };

const archivePath = resolve(root, arg('archive', 'submission/submitted-run.sqlite'));
const targetPath = resolve(root, arg('target', 'submission/commentary.sqlite'));
const file = arg('file', null);
if (!file) fail('Name the commentary file with --file.');
const content = JSON.parse(readFileSync(resolve(root, file), 'utf8'));

const archiveSha = createHash('sha256').update(readFileSync(archivePath)).digest('hex');
const archive = openReadOnlyDatabase(archivePath);
const runId = getMetadata(archive, 'submitted_run_id');
if (content.runId !== runId) fail(`Commentary was written for ${content.runId} but the archive holds Submitted Run ${runId}. Not imported.`);
if (!Array.isArray(content.findings) || content.findings.length !== 3) fail('Commentary must contain exactly three findings.');

const report = { performance: buildPerformance(archive, runId, getRunConfig(archive, runId)), operations: buildOperations(archive, runId) };
const verified = verifyCommentary(content, report, recordLookup(archive, runId));
const mismatches = verified.findings.flatMap((f) => f.evidence.filter((e) => e.verified === false).map((e) => `${f.id}: ${e.metric} cited ${e.cited} but stored history gives ${e.current}`));
if (mismatches.length > 0) fail(`Not imported: ${mismatches.length} cited figure(s) do not match the stored run.\n${mismatches.join('\n')}`);

const target = new DatabaseSync(targetPath);
target.exec(`
  CREATE TABLE IF NOT EXISTS commentary_metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
  CREATE TABLE IF NOT EXISTS run_commentary (
    run_id TEXT NOT NULL,
    version INTEGER NOT NULL,
    authored_at TEXT NOT NULL,
    content_json TEXT NOT NULL,
    archive_sha256 TEXT NOT NULL,
    PRIMARY KEY (run_id, version)
  ) STRICT, WITHOUT ROWID;
  CREATE TRIGGER IF NOT EXISTS run_commentary_no_update BEFORE UPDATE ON run_commentary
    BEGIN SELECT RAISE(ABORT, 'run_commentary is insert-only'); END;
  CREATE TRIGGER IF NOT EXISTS run_commentary_no_delete BEFORE DELETE ON run_commentary
    BEGIN SELECT RAISE(ABORT, 'run_commentary is insert-only'); END;
  CREATE TRIGGER IF NOT EXISTS commentary_metadata_no_update BEFORE UPDATE ON commentary_metadata
    BEGIN SELECT RAISE(ABORT, 'commentary_metadata is insert-only'); END;
  CREATE TRIGGER IF NOT EXISTS commentary_metadata_no_delete BEFORE DELETE ON commentary_metadata
    BEGIN SELECT RAISE(ABORT, 'commentary_metadata is insert-only'); END;
`);
const purpose = target.prepare("SELECT value FROM commentary_metadata WHERE key = 'submitted_run_id'").get();
if (purpose && purpose.value !== runId) fail(`The commentary database belongs to ${purpose.value}, not ${runId}. Not imported.`);
if (!purpose) {
  target.prepare("INSERT INTO commentary_metadata (key, value) VALUES ('submitted_run_id', ?)").run(runId);
  target.prepare("INSERT INTO commentary_metadata (key, value) VALUES ('purpose', ?)").run('Later versions of the written findings for the Submitted Run. Version 1 is stored in the Submitted Run archive, which is never modified.');
}

const latest = (db) => db.prepare('SELECT COALESCE(MAX(version), 0) AS v FROM run_commentary WHERE run_id = ?').get(runId).v;
const version = Math.max(latest(archive), latest(target)) + 1;
if (content.revision && content.revision.from !== version - 1) fail(`The file says it revises version ${content.revision.from}, but the latest stored version is ${version - 1}. Not imported.`);
target.prepare('INSERT INTO run_commentary (run_id, version, authored_at, content_json, archive_sha256) VALUES (?, ?, ?, ?, ?)')
  .run(runId, version, new Date().toISOString(), JSON.stringify(content), archiveSha);
target.exec('PRAGMA journal_mode = DELETE');
target.exec('VACUUM');
target.close();
archive.close();
console.log(`Stored commentary version ${version} for ${runId} in ${targetPath}: ${verified.citations.matched}/${verified.citations.cited} cited figures verified against the archive (SHA-256 ${archiveSha}).`);
