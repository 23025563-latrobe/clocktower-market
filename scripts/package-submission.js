// Builds the submission ZIP from an explicit allowlist and then inspects it.
//   node scripts/package-submission.js
// Included: source, tests, scripts, README and its ten screenshots (evidence/screenshots/), docs (not the
// assignment brief), the Submitted Run database, the separate commentary database and
// the commentary sources. Excluded: node_modules, dist,
// the workspace/development databases, IDE files, git data, secrets and personal files.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const root = fileURLToPath(new URL('..', import.meta.url));
const name = 'Assignment4_AutonomousSupermarket_23025563_RuixinHuang.zip';
const outDir = resolve(root, 'release');
const out = resolve(outDir, name);
const include = [
  'README.md', 'package.json', 'package-lock.json', '.nvmrc', '.gitignore',
  'client', 'server', 'scripts',
  'docs/requirements.md', 'docs/build-plan.md', 'docs/decisions.md', 'docs/research-record.md', 'docs/video-walkthrough.md',
  'submission/README.md', 'submission/commentary.json', 'submission/commentary-v2.json', 'submission/commentary-v3.json',
  'submission/submitted-run.sqlite', 'submission/commentary.sqlite',
];
// The README's figures, named one by one so that no other evidence files are packaged.
const SCREENSHOTS = [
  '01-overview', '02-store-setup', '03-model-declaration', '04-business-performance', '05-inventory-operations',
  '06-commercial-findings', '07-daily-report', '08-store-brain-decision', '09-transaction-evidence', '10-commercial-assurance',
].map((n) => `evidence/screenshots/${n}.png`);
include.push(...SCREENSHOTS);
for (const path of include) if (!existsSync(resolve(root, path))) throw new Error(`Missing from project: ${path}`);

const archive = new DatabaseSync(resolve(root, 'submission/submitted-run.sqlite'), { readOnly: true });
const runId = archive.prepare("SELECT value FROM application_metadata WHERE key = 'submitted_run_id'").get()?.value;
const days = archive.prepare('SELECT COUNT(*) AS n FROM run_days WHERE run_id = ?').get(runId).n;
const commentary = archive.prepare('SELECT COUNT(*) AS n FROM run_commentary WHERE run_id = ?').get(runId).n;
const integrity = Object.values(archive.prepare('PRAGMA integrity_check').get())[0];
archive.close();
if (!runId || days !== 60 || commentary < 1 || integrity !== 'ok') throw new Error(`Submitted Run database is not ready: run ${runId}, ${days} days, ${commentary} commentary version(s), integrity ${integrity}`);
const later = new DatabaseSync(resolve(root, 'submission/commentary.sqlite'), { readOnly: true });
const laterRun = later.prepare("SELECT value FROM commentary_metadata WHERE key = 'submitted_run_id'").get()?.value;
const laterVersions = later.prepare('SELECT COUNT(*) AS n FROM run_commentary WHERE run_id = ?').get(runId).n;
later.close();
if (laterRun !== runId || laterVersions < 1) throw new Error(`Commentary database is not ready: it belongs to ${laterRun} and holds ${laterVersions} version(s) for ${runId}`);
for (const file of ['submitted-run.sqlite', 'commentary.sqlite']) {
  for (const sidecar of ['-wal', '-shm', '-journal']) {
    if (existsSync(resolve(root, `submission/${file}${sidecar}`))) throw new Error(`Close the app first: found ${file}${sidecar}`);
  }
}

mkdirSync(outDir, { recursive: true });
rmSync(out, { force: true });
execFileSync('zip', ['-r', '-q', '-X', out, ...include, '-x', '*.DS_Store', '-x', '*/node_modules/*', '-x', '*.sqlite-*'], { cwd: root, stdio: 'inherit' });

const listing = execFileSync('unzip', ['-Z1', out], { encoding: 'utf8' }).trim().split('\n');
const forbidden = listing.filter((f) => /(^|\/)(node_modules|dist|\.git|\.idea|data|release)\//.test(f) || /\.env|\.DS_Store|workspace\.sqlite|development\.sqlite|docs\/brief|Personal-AI-Hub/.test(f));
if (forbidden.length) throw new Error(`Forbidden files in ZIP: ${forbidden.join(', ')}`);
const evidence = listing.filter((f) => f.startsWith('evidence/') && !f.endsWith('/'));
if (evidence.length !== SCREENSHOTS.length || !SCREENSHOTS.every((f) => evidence.includes(f))) throw new Error(`Unexpected evidence files in ZIP: ${evidence.join(', ')}`);
const databases = listing.filter((f) => /\.(sqlite|db)/.test(f));
console.log(JSON.stringify({ zip: out, megabytes: +(statSync(out).size / 1048576).toFixed(2), files: listing.length, submittedRunId: runId, databases }, null, 2));
