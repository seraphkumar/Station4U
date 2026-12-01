import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

// The Station's page, built into dist/station. The Worker serves it at /station,
// behind the login (src/server/station.ts).
export default defineConfig({
  root: here('src/station'),
  base: '/station/',
  // The Station's icons, copied to /station/ as they are.
  publicDir: here('src/station/public'),
  logLevel: 'warn',
  build: {
    outDir: here('dist/station'),
    emptyOutDir: true,
    assetsDir: 'assets',
  },
});
