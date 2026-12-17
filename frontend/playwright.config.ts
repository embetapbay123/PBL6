import { defineConfig } from '@playwright/test';
import { readFileSync } from 'node:fs';
// Only load the seed password for test input; never log config/secrets.
try {
  const env=readFileSync(new URL('../infrastructure/.env', import.meta.url),'utf8');
  process.env.SEED_PASSWORD ??= env.match(/^SEED_PASSWORD=(.+)$/m)?.[1].trim();
} catch { /* CI can supply SEED_PASSWORD directly. */ }
// Cookie fixtures and secondary browser contexts must use the same origin as the page.
process.env.WEB_TEST_URL ??= 'http://localhost:8080';

// These mocked tests inspect Vite source modules or exercise the opt-in demo login.
// Keep that flag local to the fixture server, never on the normal app build.
const viteFixtures = /[\\/](demo-login|render-startup|session-lifecycle|store-context)\.spec\.ts$/;
const fixtureOrigin = 'http://127.0.0.1:38574';

export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: process.env.WEB_TEST_URL,
    browserName: 'chromium',
    channel: process.env.PLAYWRIGHT_CHANNEL,
    viewport: { width: 1280, height: 800 },
    screenshot: 'only-on-failure',
    trace: 'off',
  },
  webServer: {
    command: 'node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 38574 --strictPort',
    env: { VITE_DEMO_LOGIN_ENABLED: '1' },
    url: fixtureOrigin,
  },
  projects: [
    { name: 'web', testIgnore: viteFixtures },
    { name: 'vite', testMatch: viteFixtures, use: { baseURL: fixtureOrigin } },
  ],
});
