import { MAX_PURCHASE_QUANTITY } from './purchase-limit';
import { deliveryFeeVnd } from './shipping-fee';
import { COD_LIMIT_VND, requirePickupLocations } from '../shipping/booking-policy';
import { CheckoutRunner, CheckoutPlan, commandId, recoveryPending } from './checkout.runner';
import { queueInventoryCommand } from './order-inventory.runner';
import { randomUUID } from 'node:crypto';
import { database } from '../../../shared/src/database';
import { ApiError } from '../../../shared/src/errors';
import { config } from '../../../shared/src/config';
import { InternalClients } from '../../../shared/src/internal-clients';
import { moneyNumber } from '../../../shared/src/money';
import { fingerprint } from '../../../shared/src/idempotency';
import { CatalogClient, CatalogDirectory } from '../catalog-client';
import { accessToken } from '../scope';
import { PaymentService } from '../payment/payment.service';
import { PaymentPort } from '../payment/payment.port';
import { DataSource, EntityManager } from 'typeorm';
import { QuoteStore, RedisQuoteStore } from './quote-store';
import { audit } from '../../../shared/src/audit';
import { VoucherRepository } from '../voucher/voucher.repository';
import { bestVoucherSelection, voucherDiscount, type VoucherSelection } from '../voucher/voucher-pricing';
import { OrderRepository } from './order.repository';
import type { OperationOutputs, OperationInputs } from '../../../shared/src/operations.generated';
import { toOrderDto } from './order-dto';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface ProcessedItem {
  product_id: string;
  variant_id: string;
  product_title?: string;
  variant_title?: string;
  image_url?: string;
  variant_values?: Record<string, unknown>;
  sku?: string;
  unit_price_vnd: number;
  quantity: number;
  line_total_vnd: number;
  available_quantity?: number;
  version?: number;
  [key: string]: unknown;
}

interface StoreCalculation {
  store_id: string;
  items: ProcessedItem[];
  goods_vnd: number;
  store_discount_vnd: number;
  net_goods_vnd: number;
  platform_discount_vnd: number;
  shipping_vnd: number;
  payable_vnd: number;
  voucher_id?: string;
}

/**
 * Checkout flow of M2: quote, voucher selection, and the idempotent confirm that reserves
 * stock in M1 and creates one Order/Payment per Store (see docs/architecture.md).
 * OrderService delegates its checkout endpoints here.
 */
export class CheckoutService {
  constructor(
    private readonly internalClientsFactory?: (
      caller: 'M2',
      key: string,
      urls: Record<'M1' | 'M2' | 'M3', string>,
    ) => InternalClients,
    private readonly dependencies: CheckoutDependencies = {},
  ) {
    this.quoteStore = dependencies.quotes ?? new RedisQuoteStore();
    this.catalog = dependencies.catalog ?? new CatalogClient();
  }

  private get source(): DataSource {
    return this.dependencies.source ?? database;
  }
  private readonly quoteStore: QuoteStore;
  private readonly catalog: CatalogDirectory;
  private payments(manager: EntityManager): PaymentPort {
    const port = this.dependencies.payments?.(manager) ?? new PaymentService(manager);
    if (port.manager !== manager) throw new Error('TRANSACTION_MANAGER_MISMATCH');
    return port;
  }
  private vouchers(manager: EntityManager): VoucherRepository {
    return this.dependencies.vouchers?.(manager) ?? new VoucherRepository(manager);
  }
  private getInternalClients(): InternalClients {
    if (this.internalClientsFactory) return this.internalClientsFactory('M2', 'test', { M1: '', M2: '', M3: '' });
    const c = config('M2');
    return new InternalClients('M2', c.internalKeys.M2, { M1: c.catalogUrl, M2: '', M3: c.identityUrl });
  }
  async quoteVariants(items: Array<{ variant_id: string; store_id: string; quantity: number }>, correlation: string) {
    if (!items.length) return [];
    return (await this.getInternalClients().call('QuoteVariants', { items }, correlation)).items;
  }
  private quoteInput(input: OperationInputs['quoteCheckout']['body']) {
    return {
      ...(input.source === 'BUY_NOW'
        ? { source: 'BUY_NOW', buy_now: input.buy_now }
        : { cart_item_ids: [...input.cart_item_ids].sort() }),
      address_id: input.address_id,
      payment_methods: input.payment_methods
        ? Object.keys(input.payment_methods)
            .sort()
            .reduce((acc, k) => {
              acc[k] = input.payment_methods[k];
              return acc;
            }, {} as any)
        : undefined,
      store_vouchers: input.store_vouchers
        ? Object.keys(input.store_vouchers)
            .sort()
            .reduce((acc, k) => {
              acc[k] = input.store_vouchers![k];
              return acc;
            }, {} as any)
        : undefined,
      platform_voucher_code: input.platform_voucher_code,
    };
  }

  private async calculateQuote(
    cartItemIds: string[],
    userId: string,
    storeVouchersInput: Record<string, string> | undefined,
    platformVoucherCodeInput: string | undefined,
    correlation: string,
    orderRepo: OrderRepository,
    buyNow?: { product_id: string; variant_id: string; quantity: number },
  ): Promise<{
    storeList: StoreCalculation[];
    totalPayableVnd: number;
    platformVoucherId?: string;
  }> {
    const direct = buyNow ? await this.catalog.product(buyNow.product_id, correlation) : undefined;
    if (
      direct &&
      (direct.status !== 'ACTIVE' ||
        direct.moderation_status !== 'VISIBLE' ||
        !direct.variants.some(v => v.id === buyNow!.variant_id && v.status === 'ACTIVE'))
    )
      throw new ApiError(409, 'PRODUCT_NOT_AVAILABLE', 'Sản phẩm hoặc phân loại hiện không thể mua.');
    const cartItems = direct
      ? [
          {
            id: 'buy-now:' + buyNow!.variant_id,
            product_id: direct.id,
            store_id: direct.store_id,
            variant_id: buyNow!.variant_id,
            quantity: buyNow!.quantity,
          },
        ]
      : await orderRepo.findCartItemsWithOwnership(cartItemIds, userId);
    if (!direct && (new Set(cartItemIds).size !== cartItemIds.length || cartItems.length !== cartItemIds.length)) {
      throw new ApiError(
        404,
        'NOT_FOUND',
        'Không tìm thấy một số sản phẩm trong giỏ hàng hoặc sản phẩm không thuộc quyền sở hữu của bạn.',
      );
    }

    cartItems.sort((a, b) => a.store_id.localeCompare(b.store_id) || a.variant_id.localeCompare(b.variant_id));
    if (cartItems.reduce((total, item) => total + item.quantity, 0) > MAX_PURCHASE_QUANTITY)
      throw new ApiError(422, 'PURCHASE_QUANTITY_LIMIT', 'Mỗi lần thanh toán tối đa 19 sản phẩm.');
    const quoteItemsInput = cartItems.map(ci => ({
      variant_id: ci.variant_id,
      store_id: ci.store_id,
      quantity: ci.quantity,
    }));

    const m1Quotes = await this.quoteVariants(quoteItemsInput, correlation);
    const m1QuotesMap = new Map<string, (typeof m1Quotes)[0]>();
    for (const q of m1Quotes) {
      m1QuotesMap.set(q.variant_id, q);
    }

    const storeMap = new Map<string, StoreCalculation>();
    const products = new Map<string, Awaited<ReturnType<CatalogDirectory['product']>>>();
    if (direct) products.set(direct.id, direct);
    for (const item of cartItems) {
      if (!item.product_id)
        throw new ApiError(409, 'CART_MAPPING_REQUIRED', 'Item cũ chưa có Product; hãy xóa và thêm lại.');
      if (!products.has(item.product_id))
        products.set(item.product_id, await this.catalog.product(item.product_id, correlation));
    }

    for (const ci of cartItems) {
      const m1Quote = m1QuotesMap.get(ci.variant_id);
      if (!m1Quote || m1Quote.store_id !== ci.store_id)
        throw new ApiError(503, 'DEPENDENCY_CONTRACT_INVALID', 'Quote không khớp Cart.');
      if (m1Quote) {
        if (m1Quote.available_quantity !== undefined && m1Quote.available_quantity < ci.quantity) {
          throw new ApiError(
            409,
            'INSUFFICIENT_STOCK',
            `Sản phẩm variant ${ci.variant_id} không đủ tồn kho (còn ${m1Quote.available_quantity}, yêu cầu ${ci.quantity}).`,
          );
        }
      }

      const unitPriceVnd = moneyNumber(m1Quote.price_vnd);
      const lineTotalVnd = moneyNumber(BigInt(unitPriceVnd) * BigInt(ci.quantity));
      const storeId = m1Quote.store_id;
      const product = products.get(ci.product_id!)!;
      const variant = product.variants.find(v => v.id === ci.variant_id);
      if (!variant || product.store_id !== storeId)
        throw new ApiError(409, 'CART_PRODUCT_CHANGED', 'Product/Variant/Store không còn khớp.');

      if (!storeMap.has(storeId)) {
        storeMap.set(storeId, {
          store_id: storeId,
          items: [],
          goods_vnd: 0,
          store_discount_vnd: 0,
          net_goods_vnd: 0,
          platform_discount_vnd: 0,
          shipping_vnd: 0,
          payable_vnd: 0,
        });
      }

      const storeCalc = storeMap.get(storeId)!;
      const image = product.images?.find(image => image.variant_id === ci.variant_id) ?? product.images?.[0];
      const values = variant.variant_values ?? {};
      const displayName = values._display_name;
      storeCalc.items.push({
        product_id: product.id,
        product_title: product.title,
        variant_values: variant.variant_values ?? {},
        variant_title:
          product.variants.length === 1
            ? 'Phân loại tiêu chuẩn'
            : typeof displayName === 'string' && displayName.trim()
              ? displayName.trim()
              : Object.values(values)
                  .map(value => (typeof value === 'object' ? JSON.stringify(value) : String(value)))
                  .join(' / ') || 'Phân loại tiêu chuẩn',
        image_url: image?.image_url,
        sku: variant.sku,
        variant_id: ci.variant_id,
        unit_price_vnd: unitPriceVnd,
        quantity: ci.quantity,
        line_total_vnd: lineTotalVnd,
        available_quantity: m1Quote.available_quantity,
        version: m1Quote.version,
      });
      storeCalc.goods_vnd = moneyNumber(BigInt(storeCalc.goods_vnd) + BigInt(lineTotalVnd));
    }

    return this.applyVoucherSelection(
      Array.from(storeMap.values()),
      userId,
      storeVouchersInput,
      platformVoucherCodeInput,
      orderRepo,
    );
  }

  private async applyVoucherSelection(
    storeList: StoreCalculation[],
    userId: string,
    storeVouchersInput: Record<string, string> | undefined,
    platformVoucherCodeInput: string | undefined,
    orderRepo: OrderRepository,
  ) {
    const now = new Date();
    if (Object.keys(storeVouchersInput ?? {}).some(id => !storeList.some(store => store.store_id === id)))
      throw new ApiError(422, 'VOUCHER_STORE_NOT_SELECTED', 'Mã gian hàng không thuộc các món đang chọn.');

    // Store vouchers
    for (const storeCalc of storeList) {
      storeCalc.platform_discount_vnd = 0;
      storeCalc.voucher_id = undefined;
      const storeVoucherCode = storeVouchersInput?.[storeCalc.store_id];
      if (storeVoucherCode) {
        const voucher = await orderRepo.findStoreVoucherByCode(storeVoucherCode, storeCalc.store_id);
        if (!voucher) {
          throw new ApiError(
            422,
            'VOUCHER_INVALID',
            `Mã voucher cửa hàng "${storeVoucherCode}" không tồn tại hoặc không thuộc cửa hàng này.`,
            [{ voucher_code: storeVoucherCode, store_id: storeCalc.store_id }],
          );
        }
        if (voucher.status !== 'ACTIVE') {
          throw new ApiError(422, 'VOUCHER_INACTIVE', `Voucher cửa hàng "${storeVoucherCode}" không còn hoạt động.`, [
            { voucher_code: storeVoucherCode, store_id: storeCalc.store_id },
          ]);
        }
        const startsAt = new Date(voucher.starts_at);
        const endsAt = new Date(voucher.ends_at);
        if (now < startsAt || now >= endsAt) {
          throw new ApiError(
            422,
            'VOUCHER_EXPIRED',
            `Voucher cửa hàng "${storeVoucherCode}" đã hết hạn hoặc chưa có hiệu lực.`,
            [{ voucher_code: storeVoucherCode, store_id: storeCalc.store_id }],
          );
        }
        if (!(await orderRepo.voucherAvailable(voucher, userId))) {
          throw new ApiError(
            422,
            'VOUCHER_OUT_OF_QUOTA',
            `Voucher cửa hàng "${storeVoucherCode}" đã hết lượt sử dụng.`,
            [{ voucher_code: storeVoucherCode, store_id: storeCalc.store_id }],
          );
        }

        const minGoodsVnd = moneyNumber(voucher.min_goods_vnd);
        if (storeCalc.goods_vnd < minGoodsVnd) {
          throw new ApiError(
            422,
            'VOUCHER_MIN_SPEND_NOT_MET',
            `Đơn hàng tại cửa hàng chưa đạt giá trị tối thiểu ${minGoodsVnd.toLocaleString('vi-VN')} VND để sử dụng voucher "${storeVoucherCode}".`,
            [{ voucher_code: storeVoucherCode, store_id: storeCalc.store_id }],
          );
        }

        storeCalc.store_discount_vnd = voucherDiscount(voucher, storeCalc.goods_vnd);
        storeCalc.voucher_id = voucher.id;
      } else {
        storeCalc.store_discount_vnd = 0;
      }

      storeCalc.net_goods_vnd = storeCalc.goods_vnd - storeCalc.store_discount_vnd;
    }

    // Platform voucher
    const totalNetGoodsVnd = moneyNumber(storeList.reduce((acc, s) => acc + BigInt(s.net_goods_vnd), 0n));
    let platformVoucherId: string | undefined;

    if (platformVoucherCodeInput) {
      const voucher = await orderRepo.findPlatformVoucherByCode(platformVoucherCodeInput);
      if (!voucher) {
        throw new ApiError(
          422,
          'PLATFORM_VOUCHER_INVALID',
          `Mã voucher sàn "${platformVoucherCodeInput}" không tồn tại.`,
          [{ voucher_code: platformVoucherCodeInput }],
        );
      }
      if (voucher.status !== 'ACTIVE') {
        throw new ApiError(422, 'VOUCHER_INACTIVE', `Voucher sàn "${platformVoucherCodeInput}" không còn hoạt động.`, [
          { voucher_code: platformVoucherCodeInput },
        ]);
      }
      const startsAt = new Date(voucher.starts_at);
      const endsAt = new Date(voucher.ends_at);
      if (now < startsAt || now >= endsAt) {
        throw new ApiError(
          422,
          'VOUCHER_EXPIRED',
          `Voucher sàn "${platformVoucherCodeInput}" đã hết hạn hoặc chưa có hiệu lực.`,
          [{ voucher_code: platformVoucherCodeInput }],
        );
      }
      if (!(await orderRepo.voucherAvailable(voucher, userId))) {
        throw new ApiError(
          422,
          'VOUCHER_OUT_OF_QUOTA',
          `Voucher sàn "${platformVoucherCodeInput}" đã hết lượt sử dụng.`,
          [{ voucher_code: platformVoucherCodeInput }],
        );
      }

      const minGoodsVnd = moneyNumber(voucher.min_goods_vnd);
      if (totalNetGoodsVnd < minGoodsVnd) {
        throw new ApiError(
          422,
          'VOUCHER_MIN_SPEND_NOT_MET',
          `Tổng giá trị hàng sau giảm Store (${totalNetGoodsVnd.toLocaleString('vi-VN')} VND) chưa đạt mức tối thiểu ${minGoodsVnd.toLocaleString('vi-VN')} VND của voucher sàn "${platformVoucherCodeInput}".`,
          [{ voucher_code: platformVoucherCodeInput }],
        );
      }

      const totalPlatformDiscountVnd = voucherDiscount(voucher, totalNetGoodsVnd);

      platformVoucherId = voucher.id;

      if (totalNetGoodsVnd > 0 && totalPlatformDiscountVnd > 0) {
        const shareItems = storeList.map(store => {
          const numerator = BigInt(totalPlatformDiscountVnd) * BigInt(store.net_goods_vnd);
          const baseShare = moneyNumber(numerator / BigInt(totalNetGoodsVnd));
          const remainder = numerator % BigInt(totalNetGoodsVnd);
          return { store, baseShare, remainder };
        });

        const sumBase = shareItems.reduce((acc, it) => acc + it.baseShare, 0);
        let remainingVnd = totalPlatformDiscountVnd - sumBase;

        shareItems.sort((a, b) => {
          if (b.remainder !== a.remainder) {
            return b.remainder > a.remainder ? 1 : -1;
          }
          return a.store.store_id.localeCompare(b.store.store_id);
        });

        for (const item of shareItems) {
          let extra = 0;
          if (remainingVnd > 0) {
            extra = 1;
            remainingVnd--;
          }
          item.store.platform_discount_vnd = item.baseShare + extra;
        }
      }
    } else {
      for (const store of storeList) {
        store.platform_discount_vnd = 0;
      }
    }

    for (const store of storeList) {
      store.payable_vnd = Math.max(
        0,
        store.goods_vnd - store.store_discount_vnd - store.platform_discount_vnd + store.shipping_vnd,
      );
    }

    const totalPayableVnd = storeList.reduce((acc, s) => acc + s.payable_vnd, 0);
    return { storeList, totalPayableVnd, platformVoucherId };
  }

  private validateSelection(
    input: OperationInputs['quoteCheckout']['body'] | OperationInputs['suggestCheckoutVouchers']['body'],
  ) {
    if (input?.source === 'BUY_NOW') {
      const line = input.buy_now;
      if (
        'cart_item_ids' in input ||
        !line ||
        !UUID_REGEX.test(line.product_id) ||
        !UUID_REGEX.test(line.variant_id) ||
        !Number.isSafeInteger(line.quantity) ||
        line.quantity < 1 ||
        line.quantity > MAX_PURCHASE_QUANTITY
      )
        throw new ApiError(422, 'VALIDATION_FAILED', 'Lựa chọn mua ngay không hợp lệ.');
      return;
    }
    if (
      (input?.source !== undefined && input.source !== 'CART') ||
      !input ||
      'buy_now' in input ||
      !Array.isArray(input.cart_item_ids) ||
      !input.cart_item_ids.length ||
      input.cart_item_ids.length > 100 ||
      input.cart_item_ids.some(id => !UUID_REGEX.test(id))
    )
      throw new ApiError(422, 'VALIDATION_FAILED', 'Danh sách giỏ hàng không hợp lệ.');
  }

  async revalidateQuote(
    input: OperationInputs['quoteCheckout']['body'],
    auth: any,
    correlation: string,
    orderRepo: OrderRepository,
    calculated?: Awaited<ReturnType<CheckoutService['calculateQuote']>>,
  ): Promise<{
    storeList: StoreCalculation[];
    context: any;
    payable: number;
    platformVoucherId?: string;
    snapshotHash: string;
    legacySnapshotHash: string;
  }> {
    const userId = auth?.user_id;
    if (!userId) throw new ApiError(401, 'UNAUTHENTICATED', 'Vui lòng đăng nhập.');

    this.validateSelection(input);
    const cartItemIds = input.source === 'BUY_NOW' ? [] : input.cart_item_ids;

    const addressId = input?.address_id;
    if (!addressId || !UUID_REGEX.test(addressId)) {
      throw new ApiError(422, 'VALIDATION_FAILED', 'address_id không hợp lệ.');
    }

    const { storeList, platformVoucherId } =
      calculated ??
      (await this.calculateQuote(
        cartItemIds,
        userId,
        input.store_vouchers,
        input.platform_voucher_code,
        correlation,
        orderRepo,
        input.source === 'BUY_NOW' ? input.buy_now : undefined,
      ));

    const context = await this.getInternalClients().call(
      'ResolveCheckoutContext',
      {
        token: accessToken(auth),
        address_id: addressId,
        store_ids: storeList.map(s => s.store_id),
      },
      correlation,
    );

    // Canonical sorting of storeList and items for snapshot stability
    storeList.sort((a, b) => a.store_id.localeCompare(b.store_id));
    for (const store of storeList) {
      store.items.sort((a, b) => a.variant_id.localeCompare(b.variant_id));
    }

    const contextStores = Array.isArray(context?.stores)
      ? [...context.stores].sort((a: any, b: any) => (a.id ?? '').localeCompare(b.id ?? ''))
      : context?.stores;

    for (const store of storeList) {
      const snapshot = contextStores?.find((s: any) => s.id === store.store_id);
      if (!snapshot) throw new ApiError(503, 'DEPENDENCY_CONTRACT_INVALID', 'Lookup thiếu Store.');
      if (
        !snapshot.return_address ||
        ['recipient_name', 'phone', 'line1', 'ward', 'city'].some(
          key =>
            typeof snapshot.return_address![key as keyof typeof snapshot.return_address] !== 'string' ||
            !snapshot.return_address![key as keyof typeof snapshot.return_address]!.trim(),
        )
      )
        throw new ApiError(
          409,
          'STORE_RETURN_ADDRESS_REQUIRED',
          'Cửa hàng chưa hoàn thiện địa chỉ nhận trả để nhận đơn mới.',
        );
      store.shipping_vnd = moneyNumber(
        deliveryFeeVnd(snapshot.shipping_fee_vnd, snapshot.return_address.city, context?.address_snapshot?.city),
      );
      store.payable_vnd = moneyNumber(
        BigInt(store.goods_vnd) -
          BigInt(store.store_discount_vnd) -
          BigInt(store.platform_discount_vnd) +
          BigInt(store.shipping_vnd),
      );
      if (input.payment_methods[store.store_id] === 'COD' && store.payable_vnd > COD_LIMIT_VND) {
        const excess = (store.payable_vnd - COD_LIMIT_VND).toLocaleString('vi-VN');
        throw new ApiError(
          422,
          'COD_LIMIT_EXCEEDED',
          `Đơn tại ${snapshot.name || 'cửa hàng'} vượt hạn mức COD ${COD_LIMIT_VND.toLocaleString('vi-VN')} ₫ thêm ${excess} ₫. Hãy chọn trả trước hoặc giảm số lượng.`,
        );
      }
    }
    await requirePickupLocations(this.source.manager, contextStores);

    const canonicalSnapshot = {
      stores: storeList.map(s => ({
        store_id: s.store_id,
        goods_vnd: s.goods_vnd,
        store_discount_vnd: s.store_discount_vnd,
        net_goods_vnd: s.net_goods_vnd,
        platform_discount_vnd: s.platform_discount_vnd,
        shipping_vnd: s.shipping_vnd,
        payable_vnd: s.payable_vnd,
        voucher_id: s.voucher_id,
        items: s.items.map(it => ({
          product_id: it.product_id,
          variant_id: it.variant_id,
          unit_price_vnd: it.unit_price_vnd,
          quantity: it.quantity,
          line_total_vnd: it.line_total_vnd,
          available_quantity: it.available_quantity,
          version: it.version,
        })),
      })),
      context: {
        address_snapshot: context?.address_snapshot,
        stores: contextStores,
      },
    };

    const payable = moneyNumber(storeList.reduce((sum, s) => sum + BigInt(s.payable_vnd), 0n));
    const legacySnapshotHash = fingerprint(canonicalSnapshot);
    const snapshotHash = fingerprint({
      ...canonicalSnapshot,
      identity: storeList.map(s => ({
        store_id: s.store_id,
        items: s.items.map(it => ({
          product_id: it.product_id,
          variant_id: it.variant_id,
          title: it.product_title,
          sku: it.sku,
          variant_values: it.variant_values,
        })),
      })),
    });

    return { storeList, context, payable, platformVoucherId, snapshotHash, legacySnapshotHash };
  }

  async suggestCheckoutVouchers(
    input: OperationInputs['suggestCheckoutVouchers']['body'],
    auth: any,
    correlation: string,
  ): Promise<OperationOutputs['suggestCheckoutVouchers']> {
    const userId = auth?.user_id;
    if (!userId) throw new ApiError(401, 'UNAUTHENTICATED', 'Vui lòng đăng nhập.');
    this.validateSelection(input);
    if (!['AUTO', 'MANUAL'].includes(input.mode) || (input.mode === 'AUTO' && input.code !== undefined))
      throw new ApiError(422, 'VALIDATION_FAILED', 'Chế độ chọn voucher không hợp lệ.');
    if (Boolean(input.address_id) !== Boolean(input.payment_methods))
      throw new ApiError(422, 'VALIDATION_FAILED', 'Cần đủ địa chỉ và phương thức thanh toán để tính tổng đơn.');

    const repo = new OrderRepository(this.source.manager);
    const base = await this.calculateQuote(
      input.source === 'BUY_NOW' ? [] : input.cart_item_ids,
      userId,
      undefined,
      undefined,
      correlation,
      repo,
      input.source === 'BUY_NOW' ? input.buy_now : undefined,
    );
    let selected: VoucherSelection = {};
    let optimality: OperationOutputs['suggestCheckoutVouchers']['optimality'] = 'MANUAL';
    if (input.mode === 'AUTO') {
      const candidates = await repo.suggestionCandidates(
        base.storeList.map(store => store.store_id),
        userId,
      );
      const suggestion = bestVoucherSelection(base.storeList, candidates.slice(0, 500), {
        candidatesComplete: candidates.length <= 500,
      });
      selected = suggestion.selected;
      optimality = suggestion.optimality;
    } else {
      const stores = Object.fromEntries(
        Object.entries(input.store_vouchers ?? {})
          .map(([id, code]) => [id, code.trim()])
          .filter(([, code]) => code),
      );
      const platform = input.platform_voucher_code?.trim();
      selected = {
        ...(Object.keys(stores).length ? { store_vouchers: stores } : {}),
        ...(platform ? { platform_voucher_code: platform } : {}),
      };
      if (input.code !== undefined) {
        const voucher = await repo.findVoucherByCode(input.code);
        if (!voucher) throw new ApiError(422, 'VOUCHER_INVALID', 'Mã giảm giá không tồn tại.');
        if (voucher.scope === 'PLATFORM') selected.platform_voucher_code = voucher.code;
        else if (
          voucher.scope === 'STORE' &&
          voucher.store_id &&
          base.storeList.some(store => store.store_id === voucher.store_id)
        )
          selected.store_vouchers = { ...selected.store_vouchers, [voucher.store_id]: voucher.code };
        else throw new ApiError(422, 'VOUCHER_STORE_NOT_SELECTED', 'Mã không thuộc gian hàng của các món đang chọn.');
      }
    }
    // Recheck current eligibility, quotas and thresholds using the exact quote path. No
    // per-combination catalog calls or quota reservations are made by the optimizer.
    const calculated = await this.applyVoucherSelection(
      base.storeList,
      userId,
      selected.store_vouchers,
      selected.platform_voucher_code,
      repo,
    );
    const goods = moneyNumber(calculated.storeList.reduce((sum, store) => sum + BigInt(store.goods_vnd), 0n));
    const netGoods = moneyNumber(
      calculated.storeList.reduce(
        (sum, store) => sum + BigInt(store.net_goods_vnd) - BigInt(store.platform_discount_vnd),
        0n,
      ),
    );
    let quote: OperationOutputs['quoteCheckout'] | undefined;
    if (input.address_id && input.payment_methods) {
      const {
        mode: _mode,
        code: _code,
        store_vouchers: _stores,
        platform_voucher_code: _platform,
        ...selection
      } = input;
      const quoteInput = { ...selection, ...selected } as OperationInputs['quoteCheckout']['body'];
      const validated = await this.revalidateQuote(quoteInput, auth, correlation, repo, calculated);
      quote = await this.persistQuote(quoteInput, userId, validated);
    }
    return {
      selected,
      goods_total_vnd: goods,
      discount_total_vnd: goods - netGoods,
      net_goods_total_vnd: netGoods,
      optimality,
      ...(quote ? { quote } : {}),
    };
  }

  async quoteCheckout(
    input: OperationInputs['quoteCheckout']['body'],
    auth: any,
    correlation: string,
  ): Promise<OperationOutputs['quoteCheckout']> {
    const orderRepo = new OrderRepository(this.source.manager);
    const validated = await this.revalidateQuote(input, auth, correlation, orderRepo);
    return this.persistQuote(input, auth.user_id, validated);
  }

  private async persistQuote(
    input: OperationInputs['quoteCheckout']['body'],
    userId: string,
    { storeList, payable, snapshotHash, context }: Awaited<ReturnType<CheckoutService['revalidateQuote']>>,
  ): Promise<OperationOutputs['quoteCheckout']> {
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

    const quoteId = randomUUID();
    await this.quoteStore.put(quoteId, {
      user_id: userId,
      request_hash: fingerprint(this.quoteInput(input)),
      snapshot_hash: snapshotHash,
      snapshot_version: 2,
      expires_at: expiresAt,
    });
    return {
      quote_id: quoteId,
      address_snapshot: context.address_snapshot,
      stores: storeList.map(store => ({
        store_id: store.store_id,
        ...(context.stores.find((row: any) => row.id === store.store_id)?.return_address
          ? {
              return_policy_snapshot: {
                version: 'PLATFORM_2026_10_30' as const,
                window_hours: 168 as const,
                full_refund_includes_original_shipping: true as const,
                fault_fee_rule: 'STORE_IF_STORE_FAULT_CUSTOMER_IF_CHANGE_OF_MIND_ADMIN_IF_DISPUTED' as const,
                return_address: context.stores.find((row: any) => row.id === store.store_id)!.return_address!,
              },
            }
          : {}),
        amounts: {
          goods_vnd: store.goods_vnd,
          store_discount_vnd: store.store_discount_vnd,
          platform_discount_vnd: store.platform_discount_vnd,
          shipping_vnd: store.shipping_vnd,
          payable_vnd: store.payable_vnd,
        },
        items: store.items.map(({ available_quantity, version, image_url, ...item }) => item),
      })),
      payable_total_vnd: payable,
      expires_at: expiresAt,
    };
  }

  checkoutRunner() {
    return new CheckoutRunner(
      this.source,
      (op, body, corr) => this.getInternalClients().call(op, body, corr),
      (plan, reservations, manager) => this.commitCheckout(plan, reservations, manager),
    );
  }

  async confirmCheckout(
    input: OperationInputs['confirmCheckout']['body'],
    key: string | undefined,
    auth: any,
    correlation: string,
  ): Promise<OperationOutputs['confirmCheckout']> {
    if (!auth?.user_id) throw new ApiError(401, 'UNAUTHENTICATED', 'Vui lòng đăng nhập.');
    if (!key?.trim() || key.trim().length > 200)
      throw new ApiError(422, 'VALIDATION_FAILED', 'Idempotency-Key không hợp lệ.');
    this.validateSelection(input);
    const normalized =
      input.source === 'BUY_NOW' ? { ...input } : { ...input, cart_item_ids: [...input.cart_item_ids].sort() };
    try {
      return await this.checkoutRunner().confirm(
        auth.user_id,
        key.trim(),
        fingerprint(normalized),
        correlation,
        async () => {
          const quote = await this.quoteStore.get(input.quote_id);
          if (!quote || quote.user_id !== auth.user_id)
            throw new ApiError(404, 'QUOTE_NOT_FOUND', 'Không tìm thấy quote của Customer.');
          if (Date.parse(quote.expires_at) <= Date.now()) throw new ApiError(409, 'QUOTE_EXPIRED', 'Quote đã hết hạn.');
          if (quote.request_hash !== fingerprint(this.quoteInput(input)))
            throw new ApiError(409, 'QUOTE_CHANGED', 'Nội dung khác quote.');
          const calculated = await this.revalidateQuote(
            input,
            auth,
            correlation,
            new OrderRepository(this.source.manager),
          );
          if (
            (quote.snapshot_version === 2 ? calculated.snapshotHash : calculated.legacySnapshotHash) !==
              quote.snapshot_hash ||
            calculated.payable !== input.expected_payable_total_vnd
          )
            throw new ApiError(409, 'QUOTE_CHANGED', 'Giá, tồn kho hoặc địa chỉ đã thay đổi; vui lòng tạo quote mới.');
          const storeIds = new Set(calculated.storeList.map(x => x.store_id));
          if (
            Object.keys(input.payment_methods).length !== storeIds.size ||
            Object.keys(input.payment_methods).some(x => !storeIds.has(x))
          )
            throw new ApiError(
              422,
              'PAYMENT_SCOPE_MISMATCH',
              'Phương thức thanh toán phải khớp đúng các Store đã chọn.',
            );
          const purchaseGroupId = randomUUID();
          const paymentExpiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
          const storeOrders = calculated.storeList.map(store => ({
            ...store,
            orderId: randomUUID(),
            paymentMethod: input.payment_methods[store.store_id],
            status:
              input.payment_methods[store.store_id] === 'COD' || store.payable_vnd === 0
                ? 'PREPARING'
                : 'AWAITING_PAYMENT',
            paymentExpiresAt:
              input.payment_methods[store.store_id] === 'COD' || store.payable_vnd === 0 ? null : paymentExpiresAt,
          }));
          return {
            userId: auth.user_id,
            purchaseGroupId,
            correlation,
            input: normalized,
            storeOrders,
            context: calculated.context,
            payable: calculated.payable,
            platformVoucherId: calculated.platformVoucherId,
            reserve: {
              operation_id: commandId('reserve:' + purchaseGroupId),
              purchase_group_id: purchaseGroupId,
              expires_at: paymentExpiresAt,
              items: storeOrders.flatMap(store =>
                store.items.map(item => ({
                  variant_id: item.variant_id,
                  store_id: store.store_id,
                  order_id: store.orderId,
                  quantity: item.quantity,
                })),
              ),
            },
          };
        },
      );
    } catch (e) {
      if (e instanceof ApiError) throw e;
      throw recoveryPending();
    }
  }

  private async commitCheckout(
    plan: CheckoutPlan,
    result: any,
    manager: EntityManager,
  ): Promise<OperationOutputs['confirmCheckout']> {
    const repo = new OrderRepository(manager),
      { storeOrders, purchaseGroupId, userId } = plan;
    // A location can be disabled while inventory is reserved outside this transaction.
    await requirePickupLocations(manager, plan.context.stores, true);
    // A second key must not purchase a Cart snapshot already removed or edited by another checkout.
    if (plan.input.source !== 'BUY_NOW') {
      await manager.query(
        `SELECT ci.id FROM cart_item ci JOIN cart c ON c.id=ci.cart_id
        WHERE ci.id=ANY($1::uuid[]) AND c.customer_user_id=$2 ORDER BY ci.id FOR UPDATE OF ci`,
        [plan.input.cart_item_ids, userId],
      );
      const current = await repo.findCartItemsWithOwnership(plan.input.cart_item_ids, userId);
      if (
        current.length !== plan.input.cart_item_ids.length ||
        current.some(
          ci =>
            !plan.reserve.items.some(
              line =>
                line.variant_id === ci.variant_id && line.store_id === ci.store_id && line.quantity === ci.quantity,
            ),
        )
      )
        throw new ApiError(409, 'CART_CHANGED', 'Giỏ hàng đã thay đổi trong lúc xác nhận.');
    }
    const voucherRepo = this.vouchers(manager),
      holds: any[] = [],
      redemptions: any[] = [];
    for (const store of storeOrders) {
      if (store.voucher_id && store.store_discount_vnd > 0) {
        holds.push({
          voucher_id: store.voucher_id,
          purchase_group_id: purchaseGroupId,
          customer_user_id: userId,
          store_id: store.store_id,
          discount_vnd: store.store_discount_vnd,
          expires_at: new Date(plan.reserve.expires_at),
        });
        redemptions.push({
          voucher_id: store.voucher_id,
          order_id: store.orderId,
          customer_user_id: userId,
          discount_vnd: store.store_discount_vnd,
        });
      }
      if (plan.platformVoucherId && store.platform_discount_vnd > 0)
        redemptions.push({
          voucher_id: plan.platformVoucherId,
          order_id: store.orderId,
          customer_user_id: userId,
          discount_vnd: store.platform_discount_vnd,
        });
    }
    const platformTotal = storeOrders.reduce((sum, x) => sum + x.platform_discount_vnd, 0);
    if (plan.platformVoucherId && platformTotal > 0)
      holds.push({
        voucher_id: plan.platformVoucherId,
        purchase_group_id: purchaseGroupId,
        customer_user_id: userId,
        store_id: null,
        discount_vnd: platformTotal,
        expires_at: new Date(plan.reserve.expires_at),
      });
    holds.sort((a, b) => a.voucher_id.localeCompare(b.voucher_id));
    for (const hold of holds) await voucherRepo.reserveVoucher(hold);
    for (const store of storeOrders) {
      await repo.createOrder({
        id: store.orderId,
        purchase_group_id: purchaseGroupId,
        customer_user_id: userId,
        store_id: store.store_id,
        address_snapshot: plan.context.address_snapshot,
        status: store.status,
        payment_method: store.paymentMethod,
        payment_expires_at: store.paymentExpiresAt ? new Date(store.paymentExpiresAt) : null,
        goods_vnd: store.goods_vnd,
        store_discount_vnd: store.store_discount_vnd,
        platform_discount_vnd: store.platform_discount_vnd,
        shipping_vnd: store.shipping_vnd,
        payable_vnd: store.payable_vnd,
        version: 0,
      });
      const returnAddress = plan.context.stores.find((row: any) => row.id === store.store_id)?.return_address;
      // Existing durable attempts prepared by the old writer remain legacy/case-by-case.
      if (returnAddress)
        await manager.query('UPDATE "order" SET return_policy_snapshot=$2 WHERE id=$1', [
          store.orderId,
          {
            version: 'PLATFORM_2026_10_30',
            window_hours: 168,
            full_refund_includes_original_shipping: true,
            fault_fee_rule: 'STORE_IF_STORE_FAULT_CUSTOMER_IF_CHANGE_OF_MIND_ADMIN_IF_DISPUTED',
            return_address: returnAddress,
          },
        ]);
      for (const item of store.items)
        await repo.createOrderItem({
          order_id: store.orderId,
          product_id: item.product_id,
          variant_id: item.variant_id,
          product_snapshot: {
            title: item.product_title,
            variant_values: item.variant_values,
            variant_title: item.variant_title,
            image_url: item.image_url,
          },
          sku_snapshot: item.sku,
          unit_price_vnd: item.unit_price_vnd,
          quantity: item.quantity,
          line_total_vnd: item.line_total_vnd,
        });
      await manager.query(
        `INSERT INTO order_status_history(order_id,from_status,to_status,actor_user_id,reason,operation_id)
        VALUES($1,NULL,$2,$3,'ORDER_CREATED',$4)`,
        [store.orderId, store.status, userId, commandId('created:' + store.orderId)],
      );
      await this.payments(manager).createForOrder({
        order_id: store.orderId,
        method: store.paymentMethod,
        payable_vnd: BigInt(store.payable_vnd),
        operation_id: commandId('payment:' + store.orderId),
        correlation_id: plan.correlation,
      });
      const ids = [
        ...new Set<string>(result.reservations.filter((r: any) => r.order_id === store.orderId).map((r: any) => r.id)),
      ].sort();
      const items = store.items.map((x: any) => ({
        variant_id: x.variant_id,
        store_id: store.store_id,
        quantity: x.quantity,
      }));
      await manager.query(
        `INSERT INTO order_inventory_state(order_id,reservation_ids,items_json,state,correlation_id)
        VALUES($1,$2,$3,'RESERVED',$4)`,
        [store.orderId, ids, JSON.stringify(items), plan.correlation],
      );
      if (store.paymentMethod === 'COD' || store.payable_vnd === 0)
        await queueInventoryCommand(manager, store.orderId, 'CONSUME', plan.correlation);
      await audit(
        manager,
        'M2',
        userId,
        'Order',
        store.orderId,
        'CONFIRM_CHECKOUT',
        plan.correlation,
        {},
        { status: store.status, payable_vnd: store.payable_vnd },
      );
    }
    await voucherRepo.commitVoucherRedemptions(purchaseGroupId, redemptions);
    if (plan.input.source !== 'BUY_NOW') await repo.removeCartItems(plan.input.cart_item_ids, userId);
    const orders = await repo.findOrdersByPurchaseGroupId(purchaseGroupId, userId);
    return {
      purchase_group_id: purchaseGroupId,
      order_ids: storeOrders.map(x => x.orderId),
      orders: orders.map(o => toOrderDto(o)),
      payable_total_vnd: plan.payable,
    };
  }
}

export type CheckoutDependencies = {
  source?: DataSource;
  catalog?: CatalogDirectory;
  quotes?: QuoteStore;
  payments?: (manager: EntityManager) => PaymentPort;
  vouchers?: (manager: EntityManager) => VoucherRepository;
};
