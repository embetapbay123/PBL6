import { test as base } from '@playwright/test';
import { execFileSync } from 'node:child_process';

export * from '@playwright/test';

// These scenarios share global platform vouchers, provider controls and rate buckets.
// Only run the reset in the dedicated, serial Compose project created by the runner.
export const test = base.extend<{ isolatedState: void }>({
  isolatedState: [async ({ baseURL }, use) => {
    if (process.env.PBL6_PLAYWRIGHT_SUITE === 'runtime') {
      if (baseURL !== 'http://127.0.0.1:3109') throw Error('Disposable stack required');
      execFileSync('docker', ['exec', 'pbl6-pw-redis-1', 'sh', '-c',
        'redis-cli --scan --pattern "rate:*" | xargs -r redis-cli del && redis-cli --scan --pattern "edge:v1:*:email:*" | xargs -r redis-cli del']);
      execFileSync('docker', ['exec', 'pbl6-pw-postgres-1', 'psql', '-v', 'ON_ERROR_STOP=1', '-U', 'm2', '-d', 'm2', '-c',
        "UPDATE voucher SET status='STOPPED' WHERE scope='PLATFORM' AND status='ACTIVE'"]);
    }
    await use();
  }, { auto: true }],
});
