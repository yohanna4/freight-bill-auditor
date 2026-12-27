import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

/** "npm run demo" shows the sample bills, with a stand-in for the Google sign-in. */
export default defineConfig(({ mode }) => {
  const demo = mode === 'demo';
  const server = demo ? 'http://127.0.0.1:3100' : 'http://localhost:3000';
  return {
    plugins: [react()],
    resolve: { alias: demo ? [{ find: /^\.\/lib\/sign-in$/, replacement: fileURLToPath(new URL('./test/demo-sign-in.ts', import.meta.url)) }] : [] },
    server: { port: demo ? 5174 : 5173, strictPort: true, proxy: { '/api': server } },
    test: { environment: 'jsdom' },
  };
});
