import { defineConfig } from '@playwright/test';
import { readFileSync } from 'node:fs';
// Only load the seed password for test input; never log config/secrets.
try {
  const env=readFileSync(new URL('../infrastructure/.env', import.meta.url),'utf8');
  process.env.SEED_PASSWORD ??= env.match(/^SEED_PASSWORD=(.+)$/m)?.[1].trim();
} catch { /* CI can supply SEED_PASSWORD directly. */ }
// Cookie fixtures and secondary browser contexts must use the same origin as the page.
process.env.WEB_TEST_URL ??= 'http://localhost:8080';
// Try-on and wallet top-up are hidden in demo builds; their test suites still exercise the code behind the flags.
const hiddenFeatures = { VITE_TRY_ON_ENABLED: '1', VITE_WALLET_TOPUP_ENABLED: '1' };

// These mocked tests inspect Vite source modules or exercise the opt-in demo login.
// Keep that flag local to the fixture server, never on the normal app build.
const viteFixtures = /[\\/](demo-login|render-startup|session-lifecycle|store-context)\.spec\.ts$/;
const fixtureOrigin = 'http://127.0.0.1:38574';

const runtimeFiles = /[\\/](?:[^/\\]+-runtime|runtime-fixture-rate|ui-review-live)\.spec\.ts$/;
const curated = /[\\/](?:marketplace-refresh-runtime|ui-review-live)\.spec\.ts$/;
const suite = process.env.PBL6_PLAYWRIGHT_SUITE;
const runtime = suite === 'curated' || suite === 'runtime';
const runtimePort = suite === 'curated' ? 3119 : 3109;
const runtimeUrl = 'http://127.0.0.1:'+runtimePort;
if (runtime && process.env.WEB_TEST_URL !== runtimeUrl) {
  throw new Error('Use the disposable Playwright stack for live scenarios');
}

export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: suite ? [['list'], ['./tests/runtime/require-all.ts']] : 'list',
  use: {
    baseURL: process.env.WEB_TEST_URL,
    browserName: 'chromium',
    channel: process.env.PLAYWRIGHT_CHANNEL,
    viewport: { width: 1280, height: 800 },
    screenshot: 'only-on-failure',
    trace: 'off',
  },
  webServer: runtime ? {
    command: 'node node_modules/vite/bin/vite.js --host 127.0.0.1 --port '+runtimePort+' --strictPort',
    env: { ...hiddenFeatures, VITE_DEMO_LOGIN_ENABLED: '1', VITE_DEV_PROXY_TARGET: suite === 'curated' ? 'http://127.0.0.1:18084' : 'http://127.0.0.1:18080' },
    url: runtimeUrl,
  } : [...(suite === 'web' ? [{
    command: 'node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 38572 --strictPort',
    env: { ...hiddenFeatures, VITE_DEMO_LOGIN_ENABLED: '0', VITE_DEV_PROXY_TARGET: 'http://127.0.0.1:18082' },
    url: 'http://127.0.0.1:38572',
  }] : []), {
    command: 'node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 38574 --strictPort',
    env: { ...hiddenFeatures, VITE_DEMO_LOGIN_ENABLED: '1' },
    url: fixtureOrigin,
  }, {
    command: 'node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 38575 --strictPort',
    env: { ...hiddenFeatures, VITE_API_MODE: 'fixture' },
    url: 'http://127.0.0.1:38575',
  }],
  projects: runtime ? [
    { name: suite, testMatch: suite === 'curated' ? curated : runtimeFiles,
      testIgnore: suite === 'runtime' ? curated : [] },
  ] : [
    { name: 'web', testIgnore: suite === 'web' ? [viteFixtures, runtimeFiles] : viteFixtures },
    { name: 'vite', testMatch: viteFixtures, use: { baseURL: fixtureOrigin } },
  ],
});
