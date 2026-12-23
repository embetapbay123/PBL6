/** Checkout types, draft/attempt persistence and error helpers used by CheckoutPage. */
import { ApiError, request } from "../../api/client";
import { isBuyNow, ownsCheckoutState } from "./checkout-intent";
import type { OperationInputs, OperationOutputs } from "../../api/operations.generated";

export interface CartItem {
  id: string;
  variant_id: string;
  product_id: string;
  store_id: string;
  quantity: number;
}

export interface CartList {
  items: CartItem[];
  page: number;
  size: number;
  total: number;
}

export interface Address {
  id: string;
  recipient_name: string;
  phone: string;
  line1: string;
  ward: string;
  district?: string;
  city: string;
  is_default?: boolean;
}

export interface Quote {
  address_snapshot?: OperationOutputs["quoteCheckout"]["address_snapshot"];
  quote_id: string;
  payable_total_vnd: number;
  expires_at: string;
  stores?: OperationOutputs["quoteCheckout"]["stores"];
}

export type ConfirmPayload = OperationInputs["confirmCheckout"]["body"];

/** Narrow the rejected code to one scope. Don't discard unrelated discounts on an ambiguous failure. */
export function withoutRejectedVoucher(error: ApiError, selection: Pick<ConfirmPayload, "platform_voucher_code" | "store_vouchers">) {
  const platform = selection.platform_voucher_code;
  const stores = { ...selection.store_vouchers };
  const entries = Object.entries(stores);
  if (platform) entries.push(["", platform]);
  const detail = error.details?.[0] as {voucher_code?: string; store_id?: string} | undefined;
  const rejected = detail?.voucher_code
    ? entries.find(([id,code]) => (detail.store_id ?? "") === id && detail.voucher_code === code)
    : entries.length === 1 ? entries[0] : entries.find(([,code]) => error.message.includes(`"${code}"`));
  if (!rejected) return;
  const [store, code] = rejected;
  if (store) delete stores[store];
  return {
    code,
    remaining: {
      ...(store && platform ? {platform_voucher_code: platform} : {}),
      ...(Object.keys(stores).length ? {store_vouchers: stores} : {}),
    },
  };
}

export interface Attempt {
  quote: Quote;
  payload: ConfirmPayload;
  key: string;
  items: CartItem[];
  addressLabel: string;
  userId?: string;
  /** D-290: the buyer chose wallet when sending; recovery shows it and never pays on its own. */
  walletMode?: boolean;
}
export interface CheckoutDraft {
  navigationKey?: string;
  addressId: string;
  methods: Record<string, "COD" | "SANDBOX">;
  voucherDraft: Record<string, string>;
  platformDraft: string;
  vouchers: Pick<ConfirmPayload, "platform_voucher_code" | "store_vouchers">;
  /** D-156: the buyer removed every voucher; do not auto-pick again. */
  voucherOptOut?: boolean;
  walletMode?: boolean;
}
export const stringMap = (value: unknown): Record<string, string> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? Object.fromEntries(
        Object.entries(value).filter(
          ([k, v]) =>
            /^[a-f0-9-]{36}$/i.test(k) &&
            typeof v === "string" &&
            v.length <= 200,
        ),
      )
    : {};
export function readDraft(
  userId: string | undefined,
  source: string,
): CheckoutDraft | undefined {
  if (!userId) return;
  try {
    const d = JSON.parse(
      sessionStorage.getItem("pbl6_checkout_draft_" + userId) ?? "null",
    );
    if (
      !d ||
      d.source !== source ||
      !Number.isFinite(d.savedAt) ||
      Date.now() - d.savedAt > 30 * 60 * 1000
    )
      return;
    return {
      navigationKey: typeof d.navigationKey === "string" ? d.navigationKey : undefined,
      addressId: typeof d.addressId === "string" ? d.addressId : "",
      methods: Object.fromEntries(
        Object.entries(stringMap(d.methods)).filter(
          ([, v]) => v === "COD" || v === "SANDBOX",
        ),
      ) as CheckoutDraft["methods"],
      voucherDraft: stringMap(d.voucherDraft),
      platformDraft:
        typeof d.platformDraft === "string"
          ? d.platformDraft.slice(0, 200)
          : "",
      vouchers: {
        ...(typeof d.vouchers?.platform_voucher_code === "string"
          ? {
              platform_voucher_code: d.vouchers.platform_voucher_code.slice(
                0,
                200,
              ),
            }
          : {}),
        ...(d.vouchers?.store_vouchers
          ? { store_vouchers: stringMap(d.vouchers.store_vouchers) }
          : {}),
      },
      voucherOptOut: d.voucherOptOut === true,
      walletMode: d.walletMode === true,
    };
  } catch {
    return;
  }
}

export const PAGE_SIZE = 100;
export const MAX_PAGES = 200;

export const getAttemptKey = (userId?: string) =>
  userId ? `pbl6_checkout_attempt_${userId}` : null;
export const getSelectionKey = (userId?: string) =>
  userId ? `pbl6_checkout_selection_${userId}` : null;

export const describe = (error: unknown): string => {
  if (error instanceof ApiError) {
    if (error.status === 429) return error.message;
    return error.correlationId
      ? `${error.message} (${error.correlationId})`
      : error.message;
  }
  return "Đã xảy ra lỗi không xác định.";
};

export const formatVnd = (value: number) => `${value.toLocaleString("vi-VN")} ₫`;
export const formatAddress = (a: Address) =>
  `${a.recipient_name} (${a.phone}) — ${[a.line1, a.ward, a.district, a.city].filter(Boolean).join(", ")}`;

export const newUuid = (): string =>
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
      });

export const readAttempt = (userId?: string): Attempt | null => {
  if (!userId) return null;
  try {
    const key = getAttemptKey(userId);
    if (!key) return null;
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const a = JSON.parse(raw) as Partial<Attempt> | null;
    if (
      a &&
      a.quote &&
      a.payload &&
      (a.payload.source === "BUY_NOW"
        ? isBuyNow(a.payload.buy_now)
        : Array.isArray(a.payload.cart_item_ids)) &&
      typeof a.key === "string" &&
      Array.isArray(a.items) &&
      typeof a.addressLabel === "string" &&
      (!a.userId || a.userId === userId)
    ) {
      return a as Attempt;
    }
  } catch {
    /* ignore */
  }
  return null;
};

export const persistAttempt = (userId: string | undefined, attempt: Attempt) => {
  if (!userId) return;
  try {
    const key = getAttemptKey(userId);
    if (key) {
      sessionStorage.setItem(key, JSON.stringify({ ...attempt, userId }));
    }
  } catch {
    /* ignore */
  }
};

export const clearAttempt = (userId?: string) => {
  if (!userId) return;
  try {
    const key = getAttemptKey(userId);
    if (key) sessionStorage.removeItem(key);
  } catch {
    /* ignore */
  }
};

export const isQuoteConflict = (error: unknown): error is ApiError =>
  error instanceof ApiError &&
  error.status === 409 &&
  (error.code === "QUOTE_CHANGED" || error.code === "QUOTE_EXPIRED");

export const isUncertain = (error: unknown): boolean => {
  if (!(error instanceof ApiError)) return true;
  if (error.status === 0) return true;
  return (
    error.status >= 500 ||
    error.status === 408 ||
    error.status === 401 ||
    error.status === 403 ||
    (error.status === 409 && !rejectedCheckoutConflicts.has(error.code))
  );
};

// These codes are returned before creating an attempt, or after the runner has
// durably FAILED and compensated it. Other conflicts keep their original key/body.
export const rejectedCheckoutConflicts = new Set([
  "INSUFFICIENT_STOCK",
  "PRODUCT_NOT_AVAILABLE",
  "PRODUCT_UNAVAILABLE",
  "VARIANT_UNAVAILABLE",
  "VARIANT_CONFIGURATION_INVALID",
  "STORE_UNAVAILABLE",
  "STORE_RETURN_ADDRESS_REQUIRED",
  "CART_MAPPING_REQUIRED",
  "CART_PRODUCT_CHANGED",
  "CART_CHANGED",
]);

export async function fetchAllCartItems(): Promise<CartItem[]> {
  const byId = new Map<string, CartItem>();
  let total = 0;
  for (let page = 1; page <= MAX_PAGES; page++) {
    const data = await request<CartList>(
      `/cart/items?page=${page}&size=${PAGE_SIZE}`,
    );
    total = data.total;
    for (const item of data.items) byId.set(item.id, item);
    if (byId.size >= total || data.items.length === 0) break;
  }
  if (byId.size < total) {
    throw new Error(
      `Không thể tải đầy đủ giỏ hàng (${byId.size}/${total} mục). Vui lòng thử lại.`,
    );
  }
  return Array.from(byId.values());
}

export const readSelection = (userId?: string, state?: unknown): string[] => {
  if (
    state &&
    typeof state === "object" &&
    "checkoutUserId" in state &&
    !ownsCheckoutState(userId, state)
  )
    return [];
  const fromState = (state as { cartItemIds?: unknown } | null)?.cartItemIds;
  if (
    ownsCheckoutState(userId, state) &&
    Array.isArray(fromState) &&
    fromState.length > 0
  ) {
    return fromState.filter(
      (value): value is string => typeof value === "string",
    );
  }
  if (!userId) return [];
  try {
    const key = getSelectionKey(userId);
    if (!key) return [];
    const raw = sessionStorage.getItem(key);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter((value): value is string => typeof value === "string")
      : [];
  } catch {
    return [];
  }
};
