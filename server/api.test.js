import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { after, before, test } from 'node:test';
import { createApp } from './app.js';
import { openDatabase, openReadOnlyDatabase, setMetadata } from './database.js';
import { createStore } from './store.js';
import { freshRun } from './test-helpers.js';

// A temporary "Submitted Run" archive plus a temporary workspace, mirroring how the
// real application starts. The real submission database is never opened by tests.
const directory = mkdtempSync(join(tmpdir(), 'supermarket-api-'));
const archivePath = join(directory, 'archive.sqlite');
const workPath = join(directory, 'workspace.sqlite');
let store; let server; let base; let submittedId;
const sha = () => createHash('sha256').update(readFileSync(archivePath)).digest('hex');
const get = async (path) => { const r = await fetch(`${base}${path}`); return { status: r.status, body: await r.json() }; };

before(async () => {
  const db = openDatabase(archivePath);
  submittedId = freshRun({ db, seed: 4242, runId: 'RUN-TEST-SUBMITTED' }).runId;
  db.prepare('INSERT INTO run_commentary (run_id, version, authored_at, content_json) VALUES (?, 1, ?, ?)').run(submittedId, new Date().toISOString(), JSON.stringify({
    runId: submittedId, summary: 'test', findings: [
      { id: 'f1', kind: 'problem', title: 't', observation: 'o', diagnosis: 'd', implication: 'i', recommendation: 'r', limitation: 'l', evidence: [{ text: 'customers', metric: 'performance.totals.days', cited: 60 }, { text: 'wrong on purpose', metric: 'performance.totals.days', cited: 61 }] },
    ],
  }));
  setMetadata(db, 'submitted_run_id', submittedId);
  db.exec('PRAGMA journal_mode = DELETE');
  db.close();
  store = createStore({ archivePath, workPath });
  server = createApp(store).listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  await new Promise((resolve) => server.close(resolve));
  store.close();
  rmSync(directory, { recursive: true, force: true });
});

test('the Submitted Run is available on startup from a read-only archive', async () => {
  const { body } = await get('/api/runs');
  assert.equal(body.submittedRunId, submittedId);
  assert.deepEqual(body.runs.map((r) => [r.runId, r.isSubmitted, r.location]), [[submittedId, true, 'archive']]);
  assert.throws(() => store.archive.prepare("INSERT INTO application_metadata (key, value) VALUES ('x', 'y')").run(), /readonly|read-only|query_only/i);
  const summary = await get(`/api/runs/${submittedId}`);
  assert.equal(summary.body.run.isSubmitted, true);
  assert.equal(summary.body.assurance.status, 'PASS');
});

test('report-to-history traceability: one day of revenue from report to Daily Report to transactions to lines', async () => {
  const report = (await get(`/api/runs/${submittedId}/report`)).body;
  const day = 17;
  const fromReport = report.performance.daily.find((d) => d.day === day).revenueCents;
  const daily = (await get(`/api/runs/${submittedId}/days/${day}`)).body;
  assert.equal(daily.summary.revenueCents, fromReport);
  assert.ok(daily.checks.every((c) => c.status === 'PASS'));
  let offset = 0; let sum = 0; let count = 0; let sample = null;
  for (;;) {
    const page = (await get(`/api/runs/${submittedId}/days/${day}/transactions?limit=200&offset=${offset}`)).body;
    assert.equal(page.totalCents, fromReport);
    for (const t of page.rows) { sum += t.totalCents; count += 1; sample ??= t; }
    offset += 200;
    if (offset >= page.total) break;
  }
  assert.equal(sum, fromReport);
  assert.equal(count, daily.summary.transactions);
  const txn = (await get(`/api/runs/${submittedId}/transactions/${sample.txnId}`)).body;
  assert.equal(txn.day, day);
  assert.equal(txn.lines.reduce((a, l) => a + l.qty * l.unitPriceCents, 0), txn.totalCents);
  assert.equal(txn.movements.reduce((a, m) => a - m.qty, 0), txn.units);
  assert.equal(report.performance.daily.reduce((a, d) => a + d.revenueCents, 0), report.performance.totals.revenueCents);
  // The same figure is reachable from the product side.
  const line = txn.lines[0];
  const ledger = (await get(`/api/runs/${submittedId}/products/${line.productId}`)).body;
  assert.ok(ledger.days.find((d) => d.day === day).soldQty >= line.qty);
  assert.equal(ledger.totals.reconciles, true);
});

test('a Store Brain order traces from event to order to ledger to receipt batch', async () => {
  const events = (await get(`/api/runs/${submittedId}/events?type=SOLD_OUT&action=ORDER_PLACED&limit=1`)).body;
  assert.ok(events.total > 0);
  const detail = (await get(`/api/runs/${submittedId}/events/${events.rows[0].eventId}`)).body;
  assert.equal(detail.order.placedDay, detail.event.day);
  assert.equal(detail.order.receiveDay, detail.event.day + 1);
  assert.equal(detail.order.chargedOnce, true);
  assert.equal(detail.order.batch.receivedDay, detail.event.day + 1);
  assert.equal(detail.order.batch.qtyReceived, detail.order.qtyOrdered);
  assert.equal(detail.outcome.receivedQty >= detail.order.qtyOrdered, true);
  assert.ok(detail.event.inputs.demandRate > 0);
});

test('every required event type is reported, with zero shown when it did not occur', async () => {
  const { operations } = (await get(`/api/runs/${submittedId}/report`)).body;
  const types = operations.brain.map((b) => b.type);
  for (const type of ['LOW_STOCK', 'SOLD_OUT', 'NEAR_EXPIRY', 'EXPIRED', 'SLOW_MOVER', 'CASH_CONSTRAINT']) assert.ok(types.includes(type), type);
  assert.equal(operations.brain.find((b) => b.type === 'CASH_CONSTRAINT').count, 0);
  assert.equal(operations.cases.find((c) => c.kind === 'cash').occurred, false);
  assert.equal(operations.replenishment.lastOrderDay, 59);
  assert.equal(operations.cases.length, 5);
});

test('creating a run stores it separately and leaves the Submitted Run and its file untouched', async () => {
  const before = sha();
  const reportBefore = JSON.stringify((await get(`/api/runs/${submittedId}/report`)).body.performance.totals);
  const response = await fetch(`${base}/api/runs`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ label: 'Marker check', seed: 77 }) });
  assert.equal(response.status, 201);
  const created = await response.json();
  assert.notEqual(created.runId, submittedId);
  assert.ok(created.durationMs < 5000);
  const list = (await get('/api/runs')).body;
  assert.equal(list.submittedRunId, submittedId);
  assert.deepEqual(list.runs.map((r) => r.location).sort(), ['archive', 'workspace']);
  assert.equal(sha(), before, 'archive file bytes must not change');
  assert.equal(JSON.stringify((await get(`/api/runs/${submittedId}/report`)).body.performance.totals), reportBefore);
  const newSummary = (await get(`/api/runs/${created.runId}`)).body;
  assert.equal(newSummary.run.isSubmitted, false);
  assert.equal(newSummary.assurance.status, 'PASS');
  assert.equal(store.archive.prepare('SELECT COUNT(*) AS n FROM runs').get().n, 1);
  // Commentary belongs to the Submitted Run only.
  const own = (await get(`/api/runs/${submittedId}/findings`)).body;
  assert.equal(own.commentary.runId, submittedId);
  assert.deepEqual(own.commentary.findings[0].evidence.map((e) => e.verified), [true, false], 'a cited figure that disagrees with history is flagged');
  const other = (await get(`/api/runs/${created.runId}/findings`)).body;
  assert.equal(other.commentary, null);
  assert.equal(other.submittedRunId, submittedId);
  assert.ok(other.indicators.length >= 3);
});

test('the API exposes no way to edit or delete history, and rejects bad input clearly', async () => {
  for (const method of ['PUT', 'PATCH', 'DELETE']) {
    for (const path of [`/api/runs/${submittedId}`, `/api/runs/${submittedId}/days/3`, `/api/runs/${submittedId}/transactions/1`]) {
      const r = await fetch(`${base}${path}`, { method });
      assert.equal(r.status, 404, `${method} ${path}`);
    }
  }
  assert.equal((await get('/api/runs/NOPE')).status, 404);
  assert.equal((await get(`/api/runs/${submittedId}/days/61`)).status, 404);
  assert.equal((await get(`/api/runs/${submittedId}/days/abc`)).status, 400);
  assert.equal((await get(`/api/runs/${submittedId}/products/NOPE`)).status, 404);
  const bad = await fetch(`${base}/api/runs`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ seed: 'abc' }) });
  assert.equal(bad.status, 400);
  const malformed = await fetch(`${base}/api/runs`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{' });
  assert.equal(malformed.status, 400);
});

test('the current model and a run declaration expose the frozen catalogue and constraints', async () => {
  const model = (await get('/api/model')).body;
  assert.ok(model.setup.withinBudget);
  assert.equal(model.setup.inventoryBudgetCents, 4000000);
  assert.equal(model.setup.openingCashCents, 1500000);
  const declaration = (await get(`/api/runs/${submittedId}/declaration`)).body;
  assert.equal(declaration.products.length, model.products.length);
  assert.ok(declaration.config.sources.length >= 5);
  assert.ok(declaration.products.every((p) => p.priceCents > p.costCents && p.openingQty % p.casePack === 0));
  assert.ok(declaration.products.filter((p) => p.perishable).every((p) => p.shelfLifeDays >= 1));
});

test('a later commentary version is stored in a separate database, verified against stored records, and the archive file is unchanged', async () => {
  const before = sha();
  const ro = openReadOnlyDatabase(archivePath);
  const event = ro.prepare("SELECT event_id, json_extract(inputs_json, '$.orderedUnits') AS units FROM brain_events WHERE run_id = ? AND order_id IS NOT NULL ORDER BY event_id LIMIT 1").get(submittedId);
  ro.close();
  const finding = (id, evidence) => ({ id, kind: 'problem', title: id, observation: 'o', diagnosis: 'd', implication: 'i', recommendation: 'r', limitation: 'l', evidence,
    nextSteps: [{ action: 'a', measure: 'm', tradeoff: 't', limitation: 'l' }] });
  const content = (units) => ({ runId: submittedId, summary: 'v2', revision: { from: 1, reason: 'test', changes: ['c'] }, findings: [
    finding('f1', [{ text: 'event units', record: { kind: 'event', eventId: event.event_id, field: 'orderedUnits' }, cited: units }]),
    finding('f2', [{ text: 'days', metric: 'performance.totals.days', cited: 60 }]),
    finding('f3', [{ text: 'stock count', record: { kind: 'state', productId: 'DRK-01', day: 1, field: 'opening_qty' }, cited: openingQty }]),
  ] });
  const db = openReadOnlyDatabase(archivePath);
  const openingQty = db.prepare("SELECT opening_qty AS q FROM day_product_state WHERE run_id = ? AND product_id = 'DRK-01' AND day = 1").get(submittedId).q;
  db.close();
  const script = fileURLToPath(new URL('../scripts/attach-commentary.js', import.meta.url));
  const sidecar = join(directory, 'commentary.sqlite');
  const attach = (units) => {
    const file = join(directory, `c-${units}.json`);
    writeFileSync(file, JSON.stringify(content(units)));
    return spawnSync(process.execPath, ['--no-warnings', script, '--archive', archivePath, '--target', sidecar, '--file', file], { encoding: 'utf8' });
  };
  const wrong = attach(event.units + 1);
  assert.notEqual(wrong.status, 0, 'a citation that disagrees with the stored record is refused');
  assert.match(wrong.stderr, /do not match/);
  const ok = attach(event.units);
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(sha(), before, 'the archive file is byte-for-byte unchanged');

  const second = createStore({ archivePath, workPath: join(directory, 'w2.sqlite'), commentaryPath: sidecar });
  const app = createApp(second).listen(0, '127.0.0.1');
  await once(app, 'listening');
  try {
    const body = await (await fetch(`http://127.0.0.1:${app.address().port}/api/runs/${submittedId}/findings`)).json();
    assert.equal(body.commentary.version, 2);
    assert.deepEqual(body.commentary.history.map((h) => [h.version, h.location]), [[1, 'run database'], [2, 'commentary database']]);
    assert.equal(body.commentary.citations.allMatch, true);
    assert.equal(body.commentary.findings[0].evidence[0].metric, `Store Brain event ${event.event_id}: orderedUnits`);
  } finally {
    await new Promise((resolve) => app.close(resolve));
    second.close();
  }
  const side = new DatabaseSync(sidecar);
  assert.throws(() => side.exec("UPDATE run_commentary SET authored_at = 'x'"), /insert-only/);
  side.close();
});
