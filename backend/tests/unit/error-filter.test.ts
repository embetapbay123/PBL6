import { ErrorFilter } from '../../shared/src/errors';

function run(error: unknown) {
  const written: string[] = [];
  const stderr = jest.spyOn(process.stderr, 'write').mockImplementation(value => (written.push(String(value)), true));
  const res: any = { setHeader: jest.fn(), status: jest.fn(() => res), json: jest.fn() };
  const http = { getRequest: () => ({ correlationId: 'corr-1' }), getResponse: () => res };
  try {
    new ErrorFilter().catch(error, { switchToHttp: () => http } as any);
  } finally {
    stderr.mockRestore();
  }
  return { status: res.status.mock.calls[0][0], body: res.json.mock.calls[0][0], log: written.join('') };
}

test('an oversized body is a 413, not a server failure', () => {
  const error = Object.assign(new Error('request entity too large'), { status: 413, expose: true, type: 'entity.too.large' });
  const result = run(error);
  expect(result).toMatchObject({ status: 413, body: { code: 'PAYLOAD_TOO_LARGE', correlation_id: 'corr-1' }, log: '' });
});

test('an unexpected error logs where it happened but not the message, which can hold user data', () => {
  const error = Object.assign(new Error('duplicate key: private@example.test\nat home, 12 Private street'), { code: '23505' });
  const result = run(error);
  expect(result.status).toBe(500);
  expect(JSON.stringify(result.body)).not.toContain('private@example.test');
  const entry = JSON.parse(result.log);
  expect(entry).toMatchObject({ code: 'UNEXPECTED_ERROR', correlation_id: 'corr-1', error: 'Error', error_code: '23505' });
  expect(entry.stack[0]).toContain('error-filter.test');
  expect(result.log).not.toMatch(/private/i);
});

test('an upstream object carrying a 4xx status is not trusted as a client error', () => {
  expect(run(Object.assign(new Error('upstream'), { status: 404 })).status).toBe(500);
});
