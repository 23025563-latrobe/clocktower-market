import express from 'express';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { createApp } from './app.js';
import { createStore } from './store.js';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const archivePath = resolve(projectRoot, process.env.SUBMITTED_DB || 'submission/submitted-run.sqlite');
const workPath = resolve(projectRoot, process.env.DATABASE_PATH || 'data/workspace.sqlite');
const commentaryPath = resolve(projectRoot, process.env.COMMENTARY_DB || 'submission/commentary.sqlite');
const port = Number(process.env.PORT) || 3002;

const store = createStore({ archivePath, workPath, commentaryPath });
const app = createApp(store);
const dist = resolve(projectRoot, 'dist');
if (existsSync(resolve(dist, 'index.html'))) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(resolve(dist, 'index.html')));
}
const server = app.listen(port, '127.0.0.1', () => {
  console.log(`API: http://127.0.0.1:${port}`);
  console.log(store.archiveInfo.present
    ? `Submitted Run: ${store.submittedRunId} (read-only) in ${archivePath}`
    : `Submitted Run database not found at ${archivePath}`);
  if (store.commentary) console.log(`Written findings (later versions): ${commentaryPath} (read-only)`);
  console.log(`Workspace database for new runs: ${workPath}`);
});
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close(() => { store.close(); process.exit(0); }));
}
server.on('error', (error) => { console.error(error.message); store.close(); process.exit(1); });
