import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

// Defaults: web 5173, API 3002. Override both servers with WEB_PORT and PORT if a port is busy.
const apiPort = Number(process.env.PORT) || 3002;
const webPort = Number(process.env.WEB_PORT) || 5173;

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: webPort,
    strictPort: true,
    proxy: { '/api': `http://127.0.0.1:${apiPort}` },
  },
  build: { outDir: '../dist', emptyOutDir: true },
});
