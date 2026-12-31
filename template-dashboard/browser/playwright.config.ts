import { resolve } from 'node:path';
import { defineConfig } from '@playwright/test';

// Dev-only browser checks of the dashboard chart labels with real letter widths.
export default defineConfig({
  testDir: import.meta.dirname,
  testMatch: 'charts.spec.ts',
  outputDir: resolve(import.meta.dirname, '../../test-results/dashboard-charts'),
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: Boolean(process.env.CI),
  reporter: [['list']],
  use: {
    browserName: 'chromium',
    baseURL: 'http://127.0.0.1:5298',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: '../node_modules/.bin/vite build --config vite.config.ts && ../node_modules/.bin/vite preview --config vite.config.ts',
    url: 'http://127.0.0.1:5298/',
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
