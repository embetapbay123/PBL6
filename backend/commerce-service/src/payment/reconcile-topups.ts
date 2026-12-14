import {readFileSync} from 'node:fs';
import {database, initializeDatabase} from '../../../shared/src/database';
import { entities } from '../entities';
import {assertSchema} from '../../../shared/src/contract-validation';
import {operationContracts} from '../../../shared/src/request-contract';
import type {OperationInputs} from '../../../shared/src/operations.generated';
import {PaymentCallbackService} from './payment.callback.service';

async function main() {
  const action = process.argv[2];
  if (action !== 'list' && action !== 'replay') throw new Error('Expected list or replay');
  process.env.SERVICE_ID = 'M2';
  await initializeDatabase(entities);
  try {
    if (action === 'list') {
      const rows = await database.query('SELECT * FROM pending_wallet_topup_reconciliation ORDER BY received_at,event_id');
      console.log(JSON.stringify(rows));
      return;
    }
    const payload = JSON.parse(readFileSync(0, 'utf8'));
    assertSchema(payload, operationContracts.sepayCallback.body);
    const result = await new PaymentCallbackService(database).reconcileRecordedTopup(payload as OperationInputs['sepayCallback']['body']);
    console.log(JSON.stringify({event_id: payload.id, ...result}));
  } finally {
    await database.destroy();
  }
}

main().catch(error => {
  // Parsing errors can include excerpts from the provider payload.
  console.error(error instanceof SyntaxError ? 'Invalid callback JSON' : error.message);
  process.exitCode = 1;
});
