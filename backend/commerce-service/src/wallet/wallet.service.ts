import { DataSource } from 'typeorm';
import { database } from '../../../shared/src/database';
import { ApiError } from '../../../shared/src/errors';
import { randomBytes, randomUUID } from 'node:crypto';
import { audit } from '../../../shared/src/audit';
import { recordMoneyMovement } from '../payment/money-journal';
import { sepayTestQr } from '../payment/qr.provider';

export interface AddBankLinkDto {
  bank_code: string;
  account_number: string;
  account_holder: string;
  is_default?: boolean;
}

export interface WithdrawDto {
  amount_vnd: number;
  bank_link_id?: string;
  bank_code?: string;
  account_number?: string;
  account_holder?: string;
}

/** Real-money top-up and bank links stay off unless WALLET_TOPUP_ENABLED=1. The wallet then holds refunds only. */
function assertWalletFundingEnabled() {
  if (process.env.WALLET_TOPUP_ENABLED !== '1') {
    throw new ApiError(503, 'WALLET_TOPUP_UNAVAILABLE', 'Ví chỉ nhận tiền hoàn của đơn hàng. Chưa hỗ trợ nạp tiền hoặc liên kết ngân hàng.');
  }
}

export class WalletService {
  constructor(private readonly source: DataSource = database) {}

  async getWallet(userId: string) {
    if (!userId) throw new ApiError(401, 'UNAUTHENTICATED', 'Vui lòng đăng nhập.');

    return this.source.transaction(async (manager) => {
      // Ensure wallet exists for this customer safely under concurrency
      await manager.query(
        'INSERT INTO customer_wallet (user_id, balance_vnd, status) VALUES ($1, 0, $2) ON CONFLICT (user_id) DO NOTHING',
        [userId, 'ACTIVE']
      );
      const [wallet] = await manager.query(
        'SELECT * FROM customer_wallet WHERE user_id = $1 FOR UPDATE',
        [userId]
      );

      // Fetch linked bank accounts
      const bankLinks = await manager.query(
        'SELECT * FROM wallet_bank_link WHERE user_id = $1 ORDER BY is_default DESC, linked_at DESC',
        [userId]
      );

      // Fetch recent 50 transactions
      const transactions = await manager.query(
        'SELECT * FROM wallet_transaction WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50',
        [userId]
      );

      return {
        user_id: userId,
        balance_vnd: Number(wallet.balance_vnd),
        status: wallet.status,
        created_at: wallet.created_at,
        updated_at: wallet.updated_at,
        bank_links: bankLinks.map((b: any) => ({
          id: b.id,
          bank_code: b.bank_code,
          account_number: b.account_number,
          account_holder: b.account_holder,
          is_default: b.is_default,
          linked_at: b.linked_at,
        })),
        transactions: transactions.map((t: any) => ({
          id: t.id,
          type: t.type,
          amount_vnd: Number(t.amount_vnd),
          balance_after_vnd: Number(t.balance_after_vnd),
          reference_code: t.reference_code,
          order_id: t.order_id,
          description: t.description,
          status: t.status,
          created_at: t.created_at,
        })),
      };
    });
  }

  async createTopupQr(userId: string, amountVnd: number) {
    if (!userId) throw new ApiError(401, 'UNAUTHENTICATED', 'Vui lòng đăng nhập.');
    assertWalletFundingEnabled();
    if (!Number.isSafeInteger(amountVnd) || amountVnd < 10000) {
      throw new ApiError(422, 'INVALID_AMOUNT', 'Số tiền nạp tối thiểu là 10.000 ₫.');
    }

    // SePay standard reference: PBL6 + 32 uppercase hex characters
    const reference = 'PBL6' + randomBytes(16).toString('hex').toUpperCase();

    const qrUrl = sepayTestQr(reference, amountVnd);
    const bank = process.env.SEPAY_TEST_BANK!;
    const account = process.env.SEPAY_TEST_ACCOUNT!;
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000); // 15 minutes

    await this.source.query(
      `INSERT INTO wallet_topup_intent (user_id, reference_code, amount_vnd, qr_url, status, expires_at)
       VALUES ($1, $2, $3, $4, 'PENDING', $5)`,
      [userId, reference, amountVnd, qrUrl, expiresAt.toISOString()]
    );

    return {
      reference_code: reference,
      amount_vnd: amountVnd,
      qr_url: qrUrl,
      bank_account: account,
      bank_name: bank,
      expires_at: expiresAt.toISOString(),
      instructions: `Quét mã VietQR hoặc chuyển khoản đúng số tiền ${amountVnd.toLocaleString('vi-VN')} ₫ với nội dung chuyển khoản "${reference}". Số dư sẽ tự động cộng vào ví trong vài giây.`,
    };
  }

  async addBankLink(userId: string, input: AddBankLinkDto) {
    if (!userId) throw new ApiError(401, 'UNAUTHENTICATED', 'Vui lòng đăng nhập.');
    assertWalletFundingEnabled();
    const bankCode = input.bank_code?.trim().toUpperCase();
    const accountNumber = input.account_number?.trim();
    const accountHolder = input.account_holder?.trim().toUpperCase();

    if (!bankCode || !accountNumber || !accountHolder) {
      throw new ApiError(422, 'MISSING_FIELDS', 'Vui lòng nhập đầy đủ ngân hàng, số tài khoản và họ tên chủ thẻ.');
    }

    try {
      return await this.source.transaction(async (manager) => {
        // Serialize links of one customer: the table has no unique key on the account itself.
        await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', ['wallet-bank-link:' + userId]);
        const [existing] = await manager.query(
          'SELECT id FROM wallet_bank_link WHERE user_id = $1 AND bank_code = $2 AND account_number = $3',
          [userId, bankCode, accountNumber]
        );
        if (existing) {
          throw new ApiError(409, 'BANK_ALREADY_LINKED', 'Tài khoản ngân hàng này đã được liên kết trước đó.');
        }

        if (input.is_default) {
          await manager.query('UPDATE wallet_bank_link SET is_default = FALSE WHERE user_id = $1', [userId]);
        }

        const [row] = await manager.query(
          `INSERT INTO wallet_bank_link (user_id, bank_code, account_number, account_holder, is_default)
           VALUES ($1, $2, $3, $4, $5) RETURNING *`,
          [userId, bankCode, accountNumber, accountHolder, !!input.is_default]
        );

        return {
          id: row.id,
          bank_code: row.bank_code,
          account_number: row.account_number,
          account_holder: row.account_holder,
          is_default: row.is_default,
          linked_at: row.linked_at,
        };
      });
    } catch (error: any) {
      const dbError = error?.driverError ?? error;
      if (dbError?.code === '23505') {
        throw new ApiError(409, 'BANK_ALREADY_LINKED', 'Tài khoản ngân hàng này đã được liên kết trước đó.');
      }
      throw error;
    }
  }

  async deleteBankLink(userId: string, id: string) {
    if (!userId) throw new ApiError(401, 'UNAUTHENTICATED', 'Vui lòng đăng nhập.');
    const result = await this.source.query(
      'DELETE FROM wallet_bank_link WHERE id = $1 AND user_id = $2 RETURNING id',
      [id, userId]
    );
    if (!result[0]?.length && !result[1]) {
      throw new ApiError(404, 'NOT_FOUND', 'Không tìm thấy tài khoản liên kết.');
    }
    return { success: true };
  }

  async withdraw(userId: string, input: WithdrawDto) {
    if (!userId) throw new ApiError(401, 'UNAUTHENTICATED', 'Vui lòng đăng nhập.');
    throw new ApiError(503, 'WITHDRAWAL_UNAVAILABLE', 'Rút tiền chưa khả dụng. Số dư ví chưa bị trừ.');
  }

  async payOrder(userId: string, orderId: string, correlationId: string) {
    if (!userId) throw new ApiError(401, 'UNAUTHENTICATED', 'Vui lòng đăng nhập.');
    if (!orderId) throw new ApiError(422, 'MISSING_ORDER_ID', 'Thiếu mã đơn hàng.');

    return this.source.transaction(async (manager) => {
      // 1. Lock order and payment
      const [order] = await manager.query(
        'SELECT * FROM "order" WHERE id = $1 AND customer_user_id = $2 FOR UPDATE',
        [orderId, userId]
      );
      if (!order) throw new ApiError(404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn hàng của bạn.');

      const [payment] = await manager.query(
        'SELECT * FROM payment WHERE order_id = $1 FOR UPDATE',
        [orderId]
      );
      if (!payment) throw new ApiError(404, 'PAYMENT_NOT_FOUND', 'Không tìm thấy bản ghi thanh toán của đơn hàng.');
      const [paid] = await manager.query(
        "SELECT * FROM wallet_transaction WHERE order_id=$1 AND user_id=$2 AND type='PAYMENT' AND status='COMPLETED'",
        [orderId, userId]
      );
      if (paid) {
        if (['CANCELLED', 'EXPIRED'].includes(order.status) || payment.status === 'REFUNDED') {
          throw new ApiError(409, 'ORDER_STATE_CONFLICT', 'Đơn hàng đã đóng hoặc đã hoàn tiền.');
        }
        return { success: true, order_id: orderId, amount_paid_vnd: Number(paid.amount_vnd), new_wallet_balance_vnd: Number(paid.balance_after_vnd), message: 'Đã ghi nhận thanh toán bằng ví.' };
      }
      if (payment.status === 'SUCCEEDED') {
        throw new ApiError(409, 'ALREADY_PAID', 'Đơn hàng này đã được ghi nhận thanh toán thành công.');
      }

      if (order.payment_method !== 'SANDBOX' || order.status !== 'AWAITING_PAYMENT')
        throw new ApiError(409, 'ORDER_STATE_CONFLICT', 'Đơn hàng không còn chờ thanh toán online.');
      if (!order.payment_expires_at || new Date(order.payment_expires_at).getTime() <= Date.now())
        throw new ApiError(409, 'PAYMENT_EXPIRED', 'Đơn hàng đã hết hạn thanh toán.');
      if (payment.method !== 'SANDBOX' || !['PENDING', 'FAILED'].includes(payment.status) || BigInt(payment.collected_vnd) !== 0n || BigInt(payment.refunded_vnd) !== 0n || BigInt(payment.payable_vnd) !== BigInt(order.payable_vnd))
        throw new ApiError(409, 'PAYMENT_STATE_CONFLICT', 'Khoản thanh toán cần được đối soát.');
      const uncertain = await manager.query("SELECT id FROM payment_attempt WHERE payment_id=$1 AND status IN ('UNKNOWN','SUCCEEDED') FOR UPDATE", [payment.id]);
      if (uncertain.length) throw new ApiError(409, 'PAYMENT_RECONCILIATION_REQUIRED', 'Giao dịch trước cần đối soát trước khi trả bằng ví.');

      const payableVnd = BigInt(order.payable_vnd);
      if (payableVnd <= 0n) {
        throw new ApiError(400, 'ZERO_DUE', 'Đơn hàng không có khoản tiền cần trả.');
      }

      // 2. Lock and check wallet
      let [wallet] = await manager.query(
        'SELECT * FROM customer_wallet WHERE user_id = $1 FOR UPDATE',
        [userId]
      );
      if (!order.payment_expires_at || new Date(order.payment_expires_at).getTime() <= Date.now())
        throw new ApiError(409, 'PAYMENT_EXPIRED', 'Đơn hàng đã hết hạn thanh toán.');
      if (wallet && wallet.status !== 'ACTIVE') throw new ApiError(409, 'WALLET_UNAVAILABLE', 'Ví hiện không thể thanh toán.');
      if (!wallet || BigInt(wallet.balance_vnd) < payableVnd) {
        const currentBal = wallet ? Number(wallet.balance_vnd) : 0;
        throw new ApiError(
          409,
          'INSUFFICIENT_WALLET_BALANCE',
          `Số dư ví (${currentBal.toLocaleString('vi-VN')} ₫) không đủ để thanh toán đơn hàng (${Number(payableVnd).toLocaleString('vi-VN')} ₫). Vui lòng nạp thêm tiền qua SePay.`
        );
      }

      // 3. Deduct wallet balance
      const newBalance = BigInt(wallet.balance_vnd) - payableVnd;
      await manager.query(
        'UPDATE customer_wallet SET balance_vnd = $1, updated_at = NOW() WHERE user_id = $2',
        [newBalance.toString(), userId]
      );

      // 4. Record wallet transaction
      const refCode = 'WALLETPAY' + orderId.replace(/-/g, '').toUpperCase();
      const desc = `Thanh toán đơn hàng #${orderId.slice(-8).toUpperCase()} bằng Ví số dư`;

      await manager.query(
        `INSERT INTO wallet_transaction (user_id, type, amount_vnd, balance_after_vnd, reference_code, order_id, description, status)
         VALUES ($1, 'PAYMENT', $2, $3, $4, $5, $6, 'COMPLETED')`,
        [userId, payableVnd.toString(), newBalance.toString(), refCode, orderId, desc]
      );

      // Preserve bank attempts and their references for late-transfer reconciliation.
      const attempt = { id: randomUUID() };
      await manager.query(
        "INSERT INTO payment_attempt (id, payment_id, provider, provider_reference, amount_vnd, status) VALUES ($1, $2, 'WALLET', $3, $4, 'SUCCEEDED')",
        [attempt.id, payment.id, refCode, payableVnd.toString()]
      );
      await manager.query(
        "UPDATE payment SET status = 'SUCCEEDED', collected_vnd = payable_vnd, version = version + 1 WHERE id = $1",
        [payment.id]
      );
      // The inventory runner owns the transition to PENDING after consuming stock.
      await manager.query("UPDATE order_inventory_state SET next_attempt_at=now() WHERE order_id=$1", [orderId]);

      await manager.query(
        `INSERT INTO payment_followup (attempt_id, payment_id, order_id, kind, correlation_id)
         VALUES ($1, $2, $3, 'CONSUME_REQUIRED', $4)
         ON CONFLICT (attempt_id) DO UPDATE SET kind = 'CONSUME_REQUIRED', status = 'PENDING'`,
        [attempt.id, payment.id, orderId, correlationId || randomUUID()]
      );

      // 6. Record journal & audit
      const [existingMm] = await manager.query(
        "SELECT id FROM money_movement WHERE payment_id = $1 AND kind = 'COLLECTION'",
        [payment.id]
      );
      if (!existingMm) {
        await recordMoneyMovement(manager, {
          paymentId: payment.id,
          orderId,
          storeId: order.store_id,
          kind: 'COLLECTION',
          amount: payableVnd.toString(),
          sourceType: 'CUSTOMER_WALLET',
          sourceId: refCode,
          timeSource: 'SYSTEM_RECEIVED',
        });
      }

      await audit(manager, 'M2', userId, 'Order', orderId, 'WALLET_PAYMENT_SUCCEEDED', correlationId, {}, {
        amount_vnd: Number(payableVnd),
        new_wallet_balance_vnd: Number(newBalance),
        reference_code: refCode,
      });

      return {
        success: true,
        order_id: orderId,
        amount_paid_vnd: Number(payableVnd),
        new_wallet_balance_vnd: Number(newBalance),
        message: 'Đã ghi nhận thanh toán bằng ví.',
      };
    });
  }
}
