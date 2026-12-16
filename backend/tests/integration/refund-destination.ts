/** Provider reconciliation is opt-in. Keep the wallet default for unrelated cases. */
export function testWithRefundDestination(destination: 'provider' | 'wallet', name: string, run: () => Promise<void>) {
  test(name, async () => {
    const original = process.env.REFUND_DESTINATION;
    process.env.REFUND_DESTINATION = destination;
    try {
      await run();
    } finally {
      if (original === undefined) delete process.env.REFUND_DESTINATION;
      else process.env.REFUND_DESTINATION = original;
    }
  });
}
