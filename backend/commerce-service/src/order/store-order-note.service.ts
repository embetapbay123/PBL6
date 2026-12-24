import type { DataSource, EntityManager } from 'typeorm';
import { audit } from '../../../shared/src/audit';
import { database } from '../../../shared/src/database';
import { ApiError } from '../../../shared/src/errors';
import type { OperationInputs, OperationOutputs } from '../../../shared/src/operations.generated';
import { requireStorePermission } from '../scope';

/** The Shop's private note on one of its orders. */
export class StoreOrderNoteService {
  constructor(private readonly source: DataSource = database) {}

  private async read(manager: Pick<EntityManager, 'query'>, orderId: string): Promise<OperationOutputs['getStoreOrderNote']> {
    const [row] = await manager.query('SELECT note,version,updated_at FROM store_order_note WHERE order_id=$1', [orderId]);
    return row
      ? { note: row.note, version: row.version, updated_at: new Date(row.updated_at).toISOString() }
      : { note: '', version: 0 };
  }

  private async authorize(manager: Pick<EntityManager, 'query'>, orderId: string, auth: any, lock = '') {
    const storeId = requireStorePermission(auth, 'order.store.read_status_cancel');
    const [order] = await manager.query('SELECT id FROM "order" WHERE id=$1 AND store_id=$2' + lock, [orderId, storeId]);
    if (!order) throw new ApiError(404, 'NOT_FOUND', 'Không tìm thấy đơn hàng.');
  }

  async get(orderId: string, auth: any) {
    await this.authorize(this.source.manager, orderId, auth);
    return this.read(this.source.manager, orderId);
  }

  async save(orderId: string, input: OperationInputs['saveStoreOrderNote']['body'], auth: any, trace: string) {
    return this.source.transaction(async (manager) => {
      // The order row serializes two people writing the first note.
      await this.authorize(manager, orderId, auth, ' FOR UPDATE');
      const before = await this.read(manager, orderId);
      if (before.version !== input.expected_version)
        throw new ApiError(409, 'VERSION_CONFLICT', 'Ghi chú vừa được người khác sửa. Hãy tải lại.');
      await manager.query(
        `INSERT INTO store_order_note(order_id,note,updated_by) VALUES($1,$2,$3)
         ON CONFLICT(order_id) DO UPDATE SET note=excluded.note,updated_by=excluded.updated_by,
           version=store_order_note.version+1,updated_at=now()`,
        [orderId, input.note.trim(), auth.user_id],
      );
      // The text stays out of the audit log; it may hold personal details.
      await audit(manager, 'M2', auth.user_id, 'Order', orderId, 'SAVE_STORE_NOTE', trace, {}, { version: before.version + 1 });
      return this.read(manager, orderId);
    });
  }
}
