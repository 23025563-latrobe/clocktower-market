import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { test } from 'node:test';
import { createApp } from './app.js';
import { openDatabase, setMetadata, SCHEMA_VERSION } from './database.js';
import { createStore } from './store.js';

test('status reads persisted SQLite metadata and returns 503 on a failed query', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'supermarket-status-'));
  const filename = join(directory, 'status.sqlite');
  let db = openDatabase(filename);
  setMetadata(db, 'probe', 'persisted');
  db.close();
  db = openDatabase(filename);
  assert.equal(db.prepare("SELECT value FROM application_metadata WHERE key = 'probe'").get().value, 'persisted');
  const server = createApp(createStore({ workDb: db })).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = `http://127.0.0.1:${server.address().port}/api/status`;
  try {
    const response = await fetch(url);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('cache-control'), /no-store/);
    const data = await response.json();
    assert.equal(data.database.schemaVersion, SCHEMA_VERSION);
    assert.equal(data.database.status, 'connected');
    assert.match(data.database.sqliteVersion, /^\d+\.\d+\.\d+$/);
    const missing = await fetch(`${url}/missing`);
    assert.equal(missing.status, 404);
    db.exec('DROP TABLE application_metadata');
    const failed = await fetch(url);
    assert.equal(failed.status, 503);
    assert.equal((await failed.json()).status, 'error');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
