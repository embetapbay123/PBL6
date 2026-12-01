import { DataSource } from 'typeorm';
import { database } from '../../../shared/src/database';
import { ApiError } from '../../../shared/src/errors';
import { randomBytes, randomUUID } from 'node:crypto';
import { audit } from '../../../shared/src/audit';
import { recordMoneyMovement } from '../payment/money-journal';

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

export class WalletService {
  constructor(private readonly source: DataSource = database) {}

  async getWallet(userId: string) {
    if (!userId) throw new ApiError(401, 'UNAUTHENTICATED', 'Vui lòng đăng nhập.');

    return this.source.transaction(async (manager) => {
      // Ensure wallet exists for this customer
      let [wallet] = await manager.query(
        'SELECT * FROM customer_wallet WHERE user_id = $1 FOR UPDATE',
        [userId]
      );
      if (!wallet) {
        const [created] = await manager.query(
          'INSERT INTO customer_wallet (user_id, balance_vnd, status) VALUES ($1, 0, $2) RETURNING *',
          [userId, 'ACTIVE']
        );
        wallet = created;
      }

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
    if (!Number.isSafeInteger(amountVnd) || amountVnd < 10000) {
      throw new ApiError(422, 'INVALID_AMOUNT', 'Số tiền nạp tối thiểu là 10.000 ₫.');
    }

    // SePay standard reference: PBL6 + 32 uppercase hex characters
    const reference = 'PBL6' + randomBytes(16).toString('hex').toUpperCase();

    const bank = process.env.SEPAY_TEST_BANK || 'MB';
    const account = process.env.SEPAY_TEST_ACCOUNT || '0000000000';
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000); // 15 minutes

    const qrUrl = `https://vietqr.app/img?acc=${encodeURIComponent(account)}&bank=${encodeURIComponent(bank)}&amount=${amountVnd}&des=${encodeURIComponent(reference)}&template=compact`;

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
    const bankCode = input.bank_code?.trim().toUpperCase();
    const accountNumber = input.account_number?.trim();
    const accountHolder = input.account_holder?.trim().toUpperCase();

    if (!bankCode || !accountNumber || !accountHolder) {
      throw new ApiError(422, 'MISSING_FIELDS', 'Vui lòng nhập đầy đủ ngân hàng, số tài khoản và họ tên chủ thẻ.');
    }

    return this.source.transaction(async (manager) => {
      // Check existing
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
    const amount = Number(input.amount_vnd);
    if (!Number.isSafeInteger(amount) || amount < 10000) {
      throw new ApiError(422, 'INVALID_AMOUNT', 'Số tiền rút tối thiểu là 10.000 ₫.');
    }

    return this.source.transaction(async (manager) => {
      let [wallet] = await manager.query(
        'SELECT * FROM customer_wallet WHERE user_id = $1 FOR UPDATE',
        [userId]
      );
      if (!wallet || BigInt(wallet.balance_vnd) < BigInt(amount)) {
        throw new ApiError(409, 'INSUFFICIENT_BALANCE', 'Số dư ví không đủ để rút tiền.');
      }

      let bankInfo = '';
      if (input.bank_link_id) {
        const [link] = await manager.query(
          'SELECT * FROM wallet_bank_link WHERE id = $1 AND user_id = $2',
          [input.bank_link_id, userId]
        );
        if (link) {
          bankInfo = `${link.bank_code} (${link.account_number}) - ${link.account_holder}`;
        }
      }

      if (!bankInfo) {
        bankInfo = `${input.bank_code || 'Ngân hàng'} (${input.account_number || ''}) - ${input.account_holder || ''}`;
      }

      const newBalance = BigInt(wallet.balance_vnd) - BigInt(amount);
      await manager.query(
        'UPDATE customer_wallet SET balance_vnd = $1, updated_at = NOW() WHERE user_id = $2',
        [newBalance.toString(), userId]
      );

      const refCode = 'WD' + Date.now().toString().slice(-8) + Math.floor(1000 + Math.random() * 9000);
      const desc = `Rút tiền về ${bankInfo}`;

      const [tx] = await manager.query(
        `INSERT INTO wallet_transaction (user_id, type, amount_vnd, balance_after_vnd, reference_code, description, status)
         VALUES ($1, 'WITHDRAW', $2, $3, $4, $5, 'COMPLETED') RETURNING *`,
        [userId, amount, newBalance.toString(), refCode, desc]
      );

      return {
        success: true,
        reference_code: refCode,
        amount_vnd: amount,
        new_balance_vnd: Number(newBalance),
        description: desc,
      };
    });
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
      if (payment.status === 'SUCCEEDED' || ['PREPARING', 'SHIPPING', 'DELIVERED'].includes(order.status)) {
        throw new ApiError(409, 'ALREADY_PAID', 'Đơn hàng này đã được ghi nhận thanh toán thành công.');
      }

      const payableVnd = BigInt(order.payable_vnd);
      if (payableVnd <= 0n) {
        throw new ApiError(400, 'ZERO_DUE', 'Đơn hàng không có khoản tiền cần trả.');
      }

      // 2. Lock and check wallet
      let [wallet] = await manager.query(
        'SELECT * FROM customer_wallet WHERE user_id = $1 FOR UPDATE',
        [userId]
      );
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
      const refCode = 'WALLETPAY' + orderId.slice(0, 8).toUpperCase() + Date.now().toString().slice(-4);
      const desc = `Thanh toán đơn hàng #${orderId.slice(0, 8).toUpperCase()} bằng Ví số dư`;

      await manager.query(
        `INSERT INTO wallet_transaction (user_id, type, amount_vnd, balance_after_vnd, reference_code, order_id, description, status)
         VALUES ($1, 'PAYMENT', $2, $3, $4, $5, $6, 'COMPLETED')`,
        [userId, payableVnd.toString(), newBalance.toString(), refCode, orderId, desc]
      );

      // 5. Update Payment and Order records
      let [attempt] = await manager.query(
        "SELECT id FROM payment_attempt WHERE payment_id = $1 ORDER BY created_at DESC LIMIT 1",
        [payment.id]
      );
      if (attempt) {
        await manager.query("UPDATE payment_attempt SET status = 'SUCCEEDED' WHERE id = $1", [attempt.id]);
      } else {
        const attemptId = randomUUID();
        await manager.query(
          "INSERT INTO payment_attempt (id, payment_id, provider, provider_reference, amount_vnd, status) VALUES ($1, $2, 'INTEGRATION', $3, $4, 'SUCCEEDED')",
          [attemptId, payment.id, refCode, payableVnd.toString()]
        );
        attempt = { id: attemptId };
      }

      await manager.query(
        "UPDATE payment SET status = 'SUCCEEDED', collected_vnd = payable_vnd, version = version + 1 WHERE id = $1",
        [payment.id]
      );

      await manager.query(
        "UPDATE \"order\" SET status = 'PREPARING', version = version + 1 WHERE id = $1",
        [orderId]
      );

      await manager.query(
        `INSERT INTO order_status_history (id, order_id, from_status, to_status, actor_user_id, reason, operation_id, created_at)
         VALUES (gen_random_uuid(), $1, $2, 'PREPARING', $3, 'WALLET_PAYMENT_SUCCEEDED', gen_random_uuid(), NOW())`,
        [orderId, order.status, userId]
      );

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
        message: 'Thanh toán bằng Ví số dư thành công!',
      };
    });
  }
}
