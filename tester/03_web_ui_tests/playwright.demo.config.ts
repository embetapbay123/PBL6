import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  testMatch: 'web.spec.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list'], ['json', { outputFile: process.env.PBL6_TEST_RESULTS }]],
  outputDir: process.env.PBL6_REPORT_DIR,
  use: {
    baseURL: process.env.PBL6_WEB_URL ?? 'http://localhost:8080',
    browserName: 'chromium',
    headless: process.env.PBL6_HEADED !== '1',
    launchOptions: { slowMo: Number(process.env.PBL6_SLOWMO ?? 0) },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
});
