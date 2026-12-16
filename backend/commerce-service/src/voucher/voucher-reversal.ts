import type {EntityManager} from 'typeorm';

/**
 * BR-30: when an order closes before delivery (CANCELLED or EXPIRED), give back the voucher uses of its
 * purchase group whose orders are all closed. A platform voucher shared with an order that is still open
 * keeps its use and that order keeps its allocated discount (BR-29). Caller holds the closing order lock.
 */
export async function reverseClosedVoucherUses(manager:EntityManager,purchaseGroupId:string,reason:string):Promise<string[]> {
  // D-289: two orders of one group may close in parallel. Take the group lock (same key and order as
  // reserve/commit) before reading which orders are still open, so the later transaction sees the
  // earlier one's committed CANCELLED status and gives the use back exactly once.
  await manager.query("SELECT pg_advisory_xact_lock(hashtextextended('Voucher.Group:' || $1,0))",[purchaseGroupId]);
  const rows:Array<{voucher_id:string}>=await manager.query(
    `SELECT DISTINCT r.voucher_id FROM voucher_redemption r
     WHERE r.purchase_group_id=$1
       AND NOT EXISTS(SELECT 1 FROM voucher_redemption x JOIN "order" o ON o.id=x.order_id
         WHERE x.voucher_id=r.voucher_id AND x.purchase_group_id=r.purchase_group_id AND o.status NOT IN ('CANCELLED','EXPIRED'))
     ORDER BY r.voucher_id`,[purchaseGroupId]);
  const vouchers=rows.map(row=>row.voucher_id);
  if(!vouchers.length)return [];
  await manager.query('SELECT id FROM voucher WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE',[vouchers]);
  await manager.query(
    `WITH moved AS (DELETE FROM voucher_redemption WHERE purchase_group_id=$1 AND voucher_id=ANY($2::uuid[]) RETURNING *)
     INSERT INTO voucher_redemption_reversal(id,voucher_id,purchase_group_id,order_id,customer_user_id,discount_vnd,redeemed_at,reason)
     SELECT id,voucher_id,purchase_group_id,order_id,customer_user_id,discount_vnd,redeemed_at,$3 FROM moved`,
    [purchaseGroupId,vouchers,reason.slice(0,40)]);
  await manager.query("UPDATE voucher_reservation SET status='RELEASED' WHERE purchase_group_id=$1 AND voucher_id=ANY($2::uuid[]) AND status IN ('ACTIVE','RESERVED')",[purchaseGroupId,vouchers]);
  return vouchers;
}
