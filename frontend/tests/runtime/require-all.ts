import type { FullConfig, FullResult, Reporter, Suite } from '@playwright/test/reporter';

// Playwright normally exits successfully when a prerequisite silently skips a test.
export default class RequireAll implements Reporter {
  private suite!: Suite;

  onBegin(_config: FullConfig, suite: Suite) {
    this.suite = suite;
  }

  async onEnd(result: FullResult) {
    if (result.status !== 'passed') return;
    const skipped = this.suite.allTests().filter(test => test.outcome() === 'skipped');
    if (!skipped.length) return;
    for (const test of skipped) console.error('Skipped:', test.titlePath().filter(Boolean).join(' > '));
    return { status: 'failed' as const };
  }
}
