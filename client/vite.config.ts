import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: {
    port: 5173,
    strictPort: true,
    // Same-origin API in development: no CORS, and SameSite=Strict cookies just work.
    // E2E runs its own API on another port (see e2e/playwright.config.ts).
    // By address: the proxy looks the name up for every request, and on macOS «localhost» at times
    // takes 5 s to resolve (2026-12-26).
    proxy: { '/api': process.env.API_PROXY_TARGET ?? 'http://127.0.0.1:4000' },
  },
  build: {
    rolldownOptions: {
      output: {
        // Libraries change far less often than the app: separate chunks stay cached across
        // releases. React is split from the rest to keep each chunk under the 500 KB warning.
        codeSplitting: {
          groups: [
            {
              name: 'react',
              test: /node_modules[\\/](react|react-dom|scheduler|react-router)[\\/]/,
              priority: 2,
            },
            // Only for the calculation's Excel file, loaded when asked for (2026-11-22).
            { name: 'exceljs', test: /node_modules[\\/]exceljs[\\/]/, priority: 3 },
            // Only for the calculation's PDF (2026-11-23).
            { name: 'pdfmake', test: /node_modules[\\/]pdfmake[\\/]/, priority: 3 },
            // Only for the additional agreement's Word document (2026-11-27).
            { name: 'docx', test: /node_modules[\\/]docx[\\/]/, priority: 3 },
            // Only for looking at the conditions' Word document (2026-12-21).
            {
              name: 'docx-preview',
              test: /node_modules[\\/](docx-preview|jszip)[\\/]/,
              priority: 4,
            },
            { name: 'vendor', test: /node_modules[\\/]/, priority: 1 },
          ],
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    // Above asyncUtilTimeout in setup.ts, so a missing element is named, not «timed out».
    testTimeout: 15_000,
  },
});
