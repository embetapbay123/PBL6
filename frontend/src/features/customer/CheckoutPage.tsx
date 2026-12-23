import { Button as UiButton } from "../../components/ui/Button";
import { CheckCircle2, Wallet } from "lucide-react";
import { useWallet, walletService, WALLET_TOPUP_ENABLED } from "./walletService";
import { paymentMethodLabel } from "../../components/OrderListTools";
import {
  ReturnPolicyNotice,
  orderStatusLabel,
} from "../../components/OrderPresentation";
import { StoreLabel } from "../../live/StoreLabel";
import { PurchaseActionBar } from "../../components/PurchaseActionBar";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { ApiError, request } from "../../api/client";
import { callOperation } from "../../api/operations";
import { useAuth } from "../../api/auth-context";
import { useQueryClient } from "@tanstack/react-query";
import {
  readBuyNow,
  isBuyNow,
  clearBuyNow,
  ownsCheckoutState,
  checkoutState,
  readCheckoutAddress,
  type BuyNowSelection,
} from "./checkout-intent";
import type {
  OperationInputs,
  OperationOutputs,
} from "../../api/operations.generated";
import { CartProduct } from "../../live/CartProduct";
import { readAddressBook } from "./address-book";

import { stringMap, readDraft, PAGE_SIZE, MAX_PAGES, getAttemptKey, getSelectionKey, describe, formatVnd, formatAddress, newUuid, readAttempt, persistAttempt, clearAttempt, isQuoteConflict, isUncertain, rejectedCheckoutConflicts, fetchAllCartItems, readSelection, withoutRejectedVoucher } from "./checkout-state";
import { COD_LIMIT_VND } from "../shipping/policy";
import type { CartItem, CartList, Address, Quote, ConfirmPayload, Attempt, CheckoutDraft } from "./checkout-state";


// Native hash navigation drops the router key used to isolate successive checkouts.
function CheckoutJump({ section, children }: {
  section: "address" | "items" | "payment" | "vouchers";
  children: React.ReactNode;
}) {
  const id = "checkout-" + section;
  return (
    <a href={"#" + id} onClick={event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
      event.preventDefault();
      const target = document.getElementById(id);
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "start" });
    }}>
      {children}
    </a>
  );
}

export const CheckoutPage: React.FC = () => {
  const { session } = useAuth();
  const userId = session?.context?.user_id;
  const location = useLocation();

  return <CheckoutInner key={userId + ":" + location.key} userId={userId} />;
};

interface InnerProps {
  userId?: string;
}

const CheckoutInner: React.FC<InnerProps> = ({ userId }) => {
  const location = useLocation();
  const cache = useQueryClient();

  const [validatingVouchers, setValidatingVouchers] = useState(false);
  const voucherFlight = useRef(false);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const [attempt, setAttempt] = useState<Attempt | null>(() =>
    readAttempt(userId),
  );
  const hasAttempt = attempt !== null;
  const [buyNow] = useState<BuyNowSelection | undefined>(() =>
    attempt?.payload.source === "BUY_NOW"
      ? attempt.payload.buy_now
      : readBuyNow(userId, location.state),
  );
  const [selectedIds] = useState<string[]>(() =>
    attempt
      ? attempt.payload.source === "BUY_NOW"
        ? []
        : attempt.payload.cart_item_ids
      : readSelection(userId, location.state),
  );
  const sourceKey = buyNow
    ? "BUY_NOW:" + JSON.stringify(buyNow)
    : "CART:" + JSON.stringify([...selectedIds].sort());
  const addressReturnState = userId
    ? checkoutState(userId, buyNow ? { buyNow } : { cartItemIds: selectedIds })
    : undefined;
  const [draft] = useState(() => readDraft(userId, sourceKey));
  const [savedResult] = useState(() => {
    try {
      const saved = JSON.parse(
        sessionStorage.getItem("pbl6_checkout_result_" + userId) ?? "null",
      );
      return saved?.navigationKey === location.key &&
        Array.isArray(saved.orders)
        ? saved
        : null;
    } catch {
      return null;
    }
  });

  const [items, setItems] = useState<CartItem[]>(() => attempt?.items ?? []);
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [addressId, setAddressId] = useState<string>(
    () =>
      attempt?.payload.address_id ??
      readCheckoutAddress(userId, location.state) ??
      draft?.addressId ??
      "",
  );
  const [showAddressPicker, setShowAddressPicker] = useState(false);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quotedInput, setQuotedInput] = useState("");
  const acceptedVoucherQuote = useRef<{fingerprint: string; quote: Quote} | null>(null);
  const [selectedMethods, setSelectedMethods] = useState<
    Record<string, "COD" | "SANDBOX">
  >(draft?.methods ?? {});
  // A new trip from the cart takes precedence over a previous checkout draft.
  const cartChoice = !buyNow && draft?.navigationKey !== location.key && location.state?.vouchers !== undefined && location.state?.checkoutUserId === userId
    ? location.state : undefined;
  const voucherEdit = useRef(0);
  const [voucherSearch, setVoucherSearch] = useState("");
  const [voucherError, setVoucherError] = useState("");
  const [voucherOptOut, setVoucherOptOut] = useState<boolean>(() => {
    if (cartChoice) return cartChoice.vouchersNone === true;
    return draft?.voucherOptOut === true;
  });
  const triedAutomatic = useRef(voucherOptOut);
  const [vouchers, setVouchers] = useState<
    Pick<ConfirmPayload, "platform_voucher_code" | "store_vouchers">
  >(() => {
    if (voucherOptOut) return {};
    if (!cartChoice) return draft?.vouchers ?? {};
    const choice = cartChoice.vouchers;
    return {
      ...(typeof choice?.platform_voucher_code === "string" ? { platform_voucher_code: choice.platform_voucher_code } : {}),
      ...(choice?.store_vouchers ? { store_vouchers: stringMap(choice.store_vouchers) } : {}),
    };
  });
  const [createdOrders, setCreatedOrders] = useState<
    OperationOutputs["confirmCheckout"]["orders"]
  >(savedResult?.orders ?? []);

  const [isWalletMode, setIsWalletMode] = useState(draft?.walletMode === true);
  const { wallet, error: walletError, hasLoaded: walletLoaded, reload: refreshWallet } = useWallet();
  const [payingWalletOrders, setPayingWalletOrders] = useState(false);
  const [walletPaidMap, setWalletPaidMap] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(createdOrders.filter(order => savedResult?.walletReceipts?.[order.id] === true).map(order => [order.id, true])),
  );

  // The wallet can acknowledge a debit before the order read model catches up.
  // Keep that receipt only for this buyer, navigation and order.
  const rememberWalletReceipt = (orderId: string) => {
    setWalletPaidMap(prev => ({ ...prev, [orderId]: true }));
    try {
      const key = "pbl6_checkout_result_" + userId;
      const saved = JSON.parse(sessionStorage.getItem(key) ?? "null");
      if (saved?.navigationKey !== location.key || !saved.order_ids?.includes(orderId)) return;
      saved.walletReceipts = { ...saved.walletReceipts, [orderId]: true };
      sessionStorage.setItem(key, JSON.stringify(saved));
    } catch {
      // Storage is optional. Keep the in-memory receipt.
    }
  };
  const [walletPayError, setWalletPayError] = useState<string | null>(null);

  const [canResend, setCanResend] = useState(false);
  const [loading, setLoading] = useState(false);
  const [quoting, setQuoting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [created, setCreated] = useState(!!savedResult);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!created) return;
    resultHeading.current?.focus({preventScroll:true});
    window.scrollTo({top:0, behavior:"instant"});
  }, [created]);

  const [loadError, setLoadError] = useState<string | null>(null);
  const [missingAddress, setMissingAddress] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [quoteIssue, setQuoteIssue] = useState("");
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [conflictNotice, setConflictNotice] = useState<string | null>(null);
  const [staleTotal, setStaleTotal] = useState<number | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [quoteTick, setQuoteTick] = useState(0);

  const inFlight = useRef(false);
  const lastQuoteTotal = useRef<number | null>(null);
  const [voucherNotice, setVoucherNotice] = useState<string | null>(null);
  // D-291: orders whose payment state is being re-read; no pay button while unknown.
  const [verified, setVerified] = useState<Record<string, boolean>>({});
  const [checkingOrders, setCheckingOrders] = useState<Record<string, boolean>>({});
  useEffect(() => {
    if (!userId || hasAttempt || created) return;
    try {
      sessionStorage.setItem(
        "pbl6_checkout_draft_" + userId,
        JSON.stringify({
          source: sourceKey,
          navigationKey: location.key,
          savedAt: Date.now(),
          addressId,
          methods: selectedMethods,
          walletMode: isWalletMode,
          voucherDraft: vouchers.store_vouchers ?? {},
          platformDraft: vouchers.platform_voucher_code ?? "",
          vouchers,
          voucherOptOut,
        }),
      );
    } catch {
      /* The form remains usable without storage. */
    }
  }, [
    userId,
    sourceKey,
    location.key,
    hasAttempt,
    created,
    addressId,
    selectedMethods,
    isWalletMode,
    vouchers,
    voucherOptOut,
  ]);

  const paymentMethods = useMemo(
    () =>
      items.reduce<Record<string, "COD" | "SANDBOX">>((acc, item) => {
        acc[item.store_id] = selectedMethods[item.store_id] ?? "COD";
        return acc;
      }, {}),
    [items, selectedMethods],
  );
  // D-197: wallet is in effect only while every Store is prepaid; the button, summary and payload agree.
  const walletActive =
    isWalletMode &&
    Object.keys(paymentMethods).length > 0 &&
    Object.values(paymentMethods).every((method) => method === "SANDBOX");
  const quoteInput = useMemo<OperationInputs["quoteCheckout"]["body"]>(
    () => ({
      ...(buyNow
        ? { source: "BUY_NOW" as const, buy_now: buyNow }
        : { cart_item_ids: items.map((item) => item.id) }),
      address_id: addressId,
      payment_methods: paymentMethods,
      ...vouchers,
    }),
    [items, buyNow, addressId, paymentMethods, vouchers],
  );
  // Bind a quote to the exact input displayed, including the render before its effect starts.
  const inputFingerprint = JSON.stringify(quoteInput);
  const latestInput = useRef(inputFingerprint);
  latestInput.current = inputFingerprint;

  const storeGroups = useMemo(() => {
    const groups = new Map<string, CartItem[]>();
    items.forEach((item) =>
      groups.set(item.store_id, [...(groups.get(item.store_id) ?? []), item]),
    );
    return Array.from(groups.entries());
  }, [items]);

  useEffect(() => {
    if (
      !userId ||
      hasAttempt ||
      created ||
      (selectedIds.length === 0 && !buyNow)
    )
      return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setMissingAddress(false);
      setSelectionMissing(false);
      setLoadError(null);
      setQuote(null);
      setQuoteError(null);
      try {
        const [cart, book] = await Promise.all([
          buyNow
            ? callOperation("getProduct", {
                path: { id: buyNow.product_id },
              }).then((product) => {
                if (
                  !product.store_id ||
                  !product.variants?.some(
                    (v) => v.id === buyNow.variant_id && v.status === "ACTIVE" &&
                      (v.available_quantity == null || v.available_quantity >= buyNow.quantity),
                  )
                )
                  throw new Error(
                    "Phân loại mua ngay không còn khả dụng. Hãy quay lại sản phẩm để chọn lại.",
                  );
                return [
                  {
                    id: "buy-now:" + buyNow.variant_id,
                    product_id: buyNow.product_id,
                    variant_id: buyNow.variant_id,
                    store_id: product.store_id,
                    quantity: buyNow.quantity,
                  },
                ];
              })
            : fetchAllCartItems(),
          readAddressBook().then((items) => ({ items })),
        ]);
        if (cancelled) return;
        const wanted = new Set(selectedIds);
        const chosen = buyNow
          ? cart
          : cart.filter((item) => wanted.has(item.id));
        if (!buyNow && chosen.length !== wanted.size) {
          setSelectionMissing(true);
          setLoadError(
            `${wanted.size - chosen.length} sản phẩm đã chọn không còn trong giỏ hàng. Vui lòng quay lại giỏ hàng và chọn lại.`,
          );
          return;
        }
        if (book.items.length === 0) {
          setMissingAddress(true);
          setItems([]);
          setAddresses([]);
          setAddressId("");
          return;
        }
        setItems(chosen);
        setAddresses(book.items);
        setAddressId((prev) =>
          prev && book.items.some((a) => a.id === prev)
            ? prev
            : (book.items.find((a) => a.is_default) ?? book.items[0]).id,
        );
      } catch (error) {
        if (!cancelled)
          setLoadError(
            error instanceof Error && !(error instanceof ApiError)
              ? error.message
              : describe(error),
          );
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId, hasAttempt, selectedIds, buyNow, reloadTick, created]);

  useEffect(() => {
    if (!savedResult?.purchase_group_id) return;
    let active = true;
    callOperation("getPurchaseGroupOrders", {
      path: { id: savedResult.purchase_group_id },
    })
      .then((result) => {
        if (active) {
          if (!Array.isArray(result?.orders) || !result.orders.length ||
              result.purchase_group_id !== savedResult.purchase_group_id ||
              result.orders.length !== savedResult.orders.length ||
              !result.orders.every(order => savedResult.order_ids?.includes(order.id) && order.amounts)) {
            throw new Error("Incomplete purchase group");
          }
          setCreatedOrders(result.orders);
          setVerified(Object.fromEntries(result.orders.map(order => [order.id, true])));
        }
      })
      .catch(() => {
        if (active)
          setLoadError(
            "Đơn đã được ghi nhận; chưa tải lại được trạng thái mới. Bạn có thể kiểm tra trong Đơn hàng của tôi.",
          );
      });
    return () => {
      active = false;
    };
  }, [savedResult]);

  useEffect(() => {
    if (hasAttempt || created || items.length === 0 || !addressId) return;
    if (acceptedVoucherQuote.current?.fingerprint === inputFingerprint) {
      setQuote(acceptedVoucherQuote.current.quote);
      setQuotedInput(inputFingerprint);
      setQuoteError(null);
      setQuoting(false);
      acceptedVoucherQuote.current = null;
      return;
    }
    acceptedVoucherQuote.current = null;
    let cancelled = false;
    setQuote(null);
    setQuoteError(null);
    setQuoting(true);
    const readQuote = async () => {
      setQuoteIssue("");
      try {
        const input: OperationInputs["quoteCheckout"]["body"] = JSON.parse(inputFingerprint);
        if (!triedAutomatic.current && !input.platform_voucher_code && !Object.keys(input.store_vouchers ?? {}).length) {
          try {
            const result = await callOperation("suggestCheckoutVouchers", { body: { ...input, mode: "AUTO" } });
            if (cancelled) return;
            triedAutomatic.current = true;
            if (result.quote) {
              if (result.selected.platform_voucher_code || Object.keys(result.selected.store_vouchers ?? {}).length) {
                acceptedVoucherQuote.current = {
                  fingerprint: JSON.stringify({ ...input, ...result.selected }), quote: result.quote,
                };
                setVouchers(result.selected);
              } else {
                setQuote(result.quote);
                setQuotedInput(inputFingerprint);
              }
              return;
            }
          } catch {
            if (cancelled) return;
            triedAutomatic.current = true;
          }
        }
        const result = await callOperation("quoteCheckout", { body: input });
        if (!cancelled) { setQuote(result); setQuotedInput(inputFingerprint); }
      } catch (error) {
        if (cancelled) return;
        if (error instanceof ApiError && error.status === 422 && error.code.includes("VOUCHER") &&
            (vouchers.platform_voucher_code || vouchers.store_vouchers)) {
          const rejected = withoutRejectedVoucher(error, vouchers);
          if (!rejected) {
            setQuoteError("Chưa xác định được mã không hợp lệ. Hãy kiểm tra ưu đãi hoặc chọn lại mã.");
            return;
          }
          triedAutomatic.current = true;
          if (lastQuoteTotal.current !== null) setStaleTotal(lastQuoteTotal.current);
          setVoucherNotice(previous => [previous, `Đã bỏ mã ${rejected.code} vì không còn đủ điều kiện.`].filter(Boolean).join(" "));
          setVouchers(rejected.remaining);
        } else {
          if (error instanceof ApiError) setQuoteIssue(error.code);
          setQuoteError(describe(error));
          void cache.invalidateQueries({queryKey:["product"]});
        }
      } finally {
        if (!cancelled) setQuoting(false);
      }
    };
    void readQuote();
    return () => {
      cancelled = true;
    };
  }, [hasAttempt, created, items, addressId, inputFingerprint, quoteTick]);

  useEffect(() => {
    if (quote) lastQuoteTotal.current = quote.payable_total_vnd;
  }, [quote]);

  /** D-217/D-291: read the order again; when it was just paid, wait (bounded) for the status to follow the receipt. */
  const refreshOrder = async (orderId: string, paid = false) => {
    for (let round = 0; round < (paid ? 4 : 1); round++) {
      if (round) await new Promise((resolve) => setTimeout(resolve, 1500));
      try {
        const latest = await callOperation("getOwnOrder", { path: { id: orderId } });
        try {
          const key = "pbl6_checkout_result_" + userId;
          const saved = JSON.parse(sessionStorage.getItem(key) ?? "null");
          if (saved?.navigationKey === location.key && saved.order_ids?.includes(orderId)) {
            saved.orders = saved.orders.map((row: typeof latest) => row.id === orderId ? {...row,...latest} : row);
            sessionStorage.setItem(key, JSON.stringify(saved));
          }
        } catch { /* Keep the verified result in memory if storage is unavailable. */ }
        setVerified(prev => ({ ...prev, [orderId]: true }));
        setCreatedOrders((rows) => rows.map((row) => (row.id === orderId ? { ...row, ...latest } : row)));
        if (!paid || latest.status !== "AWAITING_PAYMENT") return latest;
      } catch {
        if (round === (paid ? 3 : 0)) return undefined;
      }
    }
    return undefined;
  };

  const payWithWallet = async (orderId: string) => {
    setWalletPayError(null);
    setVerified(prev => ({ ...prev, [orderId]: false }));
    setCheckingOrders((prev) => ({ ...prev, [orderId]: true }));
    try {
      const receipt = await walletService.payOrder(orderId);
      if (!receipt.success) throw new Error(receipt.message);
      rememberWalletReceipt(orderId);
      const latest = await refreshOrder(orderId, true);
      if (!latest) setLoadError("Đã nhận thanh toán. Chưa tải được trạng thái đơn; hãy kiểm tra trong Đơn hàng của tôi.");
    } catch (err: any) {
      // The charge may have happened or the order may have changed elsewhere: read it before offering payment again.
      const latest = await refreshOrder(orderId);
      if (latest?.payment_status === "SUCCEEDED" && latest.paid_via === "WALLET") rememberWalletReceipt(orderId);
      else if (latest?.payment_status === "SUCCEEDED") setWalletPayError(null);
      else if (latest && latest.status !== "AWAITING_PAYMENT") setWalletPayError(`Đơn #${orderId.slice(-8).toUpperCase()} không còn chờ thanh toán (${orderStatusLabel(latest.status)}). Không trừ ví.`);
      else setWalletPayError(err?.message || "Không thể thanh toán bằng ví.");
    } finally {
      setCheckingOrders((prev) => ({ ...prev, [orderId]: false }));
      refreshWallet();
    }
  };

  const dropAttempt = () => {
    clearAttempt(userId);
    setAttempt(null);
    setItems([]);
    setQuote(null);
  };

  const confirmOrder = async (resend = false) => {
    if (inFlight.current || !userId) return;

    let current = attempt;
    const recovering = !!current;
    if (!current) {
      if (
        !quote || mismatch ||
        !addressId ||
        quotedInput !== inputFingerprint ||
        voucherFlight.current || overLimit
      )
        return;
      if (Date.parse(quote.expires_at) <= Date.now()) {
        setStaleTotal(quote.payable_total_vnd);
        setConflictNotice(
          "Báo giá đã hết hạn. Đang tính lại, vui lòng kiểm tra tổng mới rồi xác nhận lại.",
        );
        setQuote(null);
        setQuoteTick((n) => n + 1);
        return;
      }
      if (walletActive && (!walletLoaded || walletError)) {
        setConfirmError("Chưa kiểm tra được số dư ví. Hãy làm mới trước khi thanh toán.");
        return;
      }
      const walletPayableVnd = (quote.stores ?? [])
        .filter((s) => paymentMethods[s.store_id] === "SANDBOX")
        .reduce((sum, s) => sum + s.amounts.payable_vnd, 0);
      if (walletActive && walletPayableVnd > 0 && wallet.balance_vnd < walletPayableVnd) {
        setConfirmError(
          `Số dư ví (${walletLoaded ? formatVnd(wallet.balance_vnd) : "Chưa tải"}) không đủ để thanh toán phần trả trước (${formatVnd(walletPayableVnd)}). ${WALLET_TOPUP_ENABLED ? "Vui lòng nạp thêm tiền vào ví hoặc chuyển sang Chuyển khoản / COD." : "Vui lòng chuyển sang Chuyển khoản / COD."}`,
        );
        return;
      }
      const address = addresses.find((a) => a.id === addressId);
      current = {
        quote,
        key: newUuid(),
        items,
        addressLabel: address ? formatAddress(address) : addressId,
        userId,
        walletMode: walletActive,
        payload: {
          ...quoteInput,
          quote_id: quote.quote_id,
          expected_payable_total_vnd: quote.payable_total_vnd,
        },
      };
      persistAttempt(userId, current);
      setAttempt(current);
    }

    inFlight.current = true;
    setSubmitting(true);
    setConfirmError(null);
    setConflictNotice(null);
    setStaleTotal(null);
    setVoucherNotice(null);
    try {
      const headers = { "idempotency-key": current.key };
      setCanResend(false);
      const result = recovering && !resend
        ? await callOperation("getCheckoutByKey", { headers })
        : await callOperation("confirmCheckout", { headers, body: current.payload });
      const rawOrders = result.orders ?? [];
      setCreatedOrders(rawOrders);
      // D-290: only the first send pays automatically. "Kiểm tra đơn đã gửi" only reads, then offers the next step.
      const autoPay = !recovering && current.walletMode === true;
      const toCheck = rawOrders.map((ord) => ord.id);
      setCheckingOrders(Object.fromEntries(toCheck.map((id) => [id, true])));
      void (async () => {
        for (const ord of rawOrders) {
          if (autoPay && ord.payment_method === "SANDBOX" && ord.status === "AWAITING_PAYMENT" && ord.amounts.payable_vnd > 0)
            await payWithWallet(ord.id);
          else {
            // D-291: the saved create response can be stale (paid or cancelled elsewhere).
            await refreshOrder(ord.id);
            setCheckingOrders((prev) => ({ ...prev, [ord.id]: false }));
          }
        }
      })();
      try {
        sessionStorage.setItem(
          "pbl6_checkout_result_" + userId,
          JSON.stringify({ ...result, orders: rawOrders, navigationKey: location.key }),
        );
      } catch {
        /* Server purchase-group lookup remains available. */
      }
      clearBuyNow(userId);
      try {
        sessionStorage.removeItem("pbl6_checkout_draft_" + userId);
      } catch {
        /* Optional storage. */
      }
      await cache.invalidateQueries({ queryKey: ["cart-summary"] });
      clearAttempt(userId);
      const selKey = getSelectionKey(userId);
      if (selKey && current.payload.source !== "BUY_NOW") {
        try {
          sessionStorage.removeItem(selKey);
          sessionStorage.removeItem("pbl6_cart_vouchers_" + userId);
          sessionStorage.removeItem("pbl6_cart_vouchers_none_" + userId);
        } catch {
          /* ignore */
        }
      }
      setCreated(true);
    } catch (error) {
      if (recovering && !resend) {
        if (error instanceof ApiError && error.code === "CHECKOUT_FAILED") {
          dropAttempt();
          setConfirmError(describe(error));
        } else if (error instanceof ApiError && error.code === "CHECKOUT_NOT_FOUND") {
          setCanResend(true);
          setConfirmError("Chưa tìm thấy đơn. Bạn có thể kiểm tra lại hoặc gửi lại cùng yêu cầu. Ví chưa bị trừ ở bước này.");
        } else {
          setConfirmError("Chưa xác nhận được kết quả. Hãy kiểm tra lại sau.");
        }
        return;
      }
      // The request may already have committed before auth changed/was lost.
      // Keep this user's immutable attempt; a later login must reconcile it.
      if (error instanceof ApiError && error.code === "SESSION_CHANGED") return;
      if (error instanceof ApiError && error.status === 422 && error.code.includes("VOUCHER")) {
        const rejected = withoutRejectedVoucher(error, current.payload);
        setStaleTotal(current.quote.payable_total_vnd);
        setVoucherNotice((rejected ? `Đã bỏ mã ${rejected.code} vì không còn đủ điều kiện.` : "Cần kiểm tra lại ưu đãi.") + " Chưa tạo đơn, chưa trừ tiền.");
        triedAutomatic.current = true;
        dropAttempt();
        if (rejected) setVouchers(rejected.remaining);
      } else if (isQuoteConflict(error)) {
        setStaleTotal(current.quote.payable_total_vnd);
        setConflictNotice(
          error.code === "QUOTE_EXPIRED"
            ? "Báo giá đã hết hạn. Đã tính lại, vui lòng kiểm tra tổng mới rồi xác nhận lại."
            : "Giá hoặc tồn kho đã thay đổi. Đã tính lại, vui lòng kiểm tra tổng mới rồi xác nhận lại.",
        );
        dropAttempt();
      } else if (isUncertain(error)) {
        setConfirmError(
          `${describe(error)} Chưa xác định được đơn hàng đã được tạo hay chưa. ` +
            'Bấm Kiểm tra đơn đã gửi để xem kết quả.',
        );
      } else {
        setConfirmError(describe(error));
        void cache.invalidateQueries({queryKey:["product"]});
        dropAttempt();
      }
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  };

  const applyVoucher = async (override?: string) => {
    if (!addressId || submitting || quoting || voucherFlight.current) return;
    const code = (override ?? voucherSearch).trim().toUpperCase();
    if (!code && override === undefined && voucherOptOut) {
      setVoucherError("Nhập mã cần áp dụng, hoặc bấm Tự chọn lại.");
      return;
    }
    const { platform_voucher_code: _platform, store_vouchers: _stores, ...base } = quoteInput;
    const editAtSubmit = voucherEdit.current;
    voucherFlight.current = true;
    setValidatingVouchers(true);
    setVoucherError("");
    try {
      const result = await callOperation("suggestCheckoutVouchers", {
        body: code ? { ...base, ...vouchers, mode: "MANUAL", code } : { ...base, mode: "AUTO" },
      });
      if (voucherEdit.current !== editAtSubmit) return;
      if (latestInput.current !== inputFingerprint || !result.quote) {
        setVoucherError("Thông tin đơn vừa thay đổi. Hãy áp dụng lại mã.");
        return;
      }
      acceptedVoucherQuote.current = { fingerprint: JSON.stringify({ ...base, ...result.selected }), quote: result.quote };
      setVoucherNotice(null);
      setStaleTotal(null);
      setConflictNotice(null);
      if (code) setVoucherOptOut(false);
      setVouchers(result.selected);
      setQuoteTick(value => value + 1);
    } catch (error) {
      if (voucherEdit.current !== editAtSubmit) return;
      setVoucherError(error instanceof Error ? error.message : "Chưa áp dụng được mã.");
    } finally {
      voucherFlight.current = false;
      setValidatingVouchers(false);
    }
  };

  const candidate = !attempt && quotedInput === inputFingerprint ? quote : null;
  const destination = addresses.find(row => row.id === addressId);
  const snapshot = candidate?.address_snapshot;
  const lines = candidate?.stores?.flatMap(store =>
    (store.items ?? []).map(line => ({ ...line, store_id: store.store_id }))) ?? [];
  const addressChanged = snapshot && (!destination || (["recipient_name","phone","line1","ward","district","city"] as const)
    .some(field => (snapshot[field] ?? "") !== (destination[field] ?? "")));
  const itemsChanged = (!!snapshot || lines.length > 0) && (lines.length !== items.length || items.some(item =>
    !lines.some(line => line.store_id === item.store_id && line.variant_id === item.variant_id &&
      line.quantity === item.quantity && (!line.product_id || line.product_id === item.product_id))));
  const mismatch = addressChanged ? "Thông tin người nhận đã thay đổi. Tải lại để kiểm tra địa chỉ trước khi đặt hàng."
    : itemsChanged ? "Phân loại hoặc số lượng trong giỏ đã thay đổi. Tải lại để kiểm tra trước khi đặt hàng." : null;
  const shownQuote = attempt ? attempt.quote : mismatch ? null : candidate;
  const error = loadError ?? mismatch ?? confirmError ?? quoteError;
  const [selectionMissing,setSelectionMissing] = useState(false);
  const failure = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error && !loading && !submitting) failure.current?.focus();
  },[error,loading,submitting]);
  function retrySelection() {
    if (walletError) void refreshWallet();
    acceptedVoucherQuote.current = null;
    setQuote(null);
    setQuotedInput("");
    setConfirmError(null);
    setConflictNotice(null);
    setLoadError(null);
    void cache.invalidateQueries({queryKey:["product"]});
    setReloadTick(n=>n+1);
  }
  const summaryError = !hasAttempt && !loadError && !!items.length && !shownQuote && !!error;
  const prepaidTotal = (shownQuote?.stores ?? [])
    .filter((st) => paymentMethods[st.store_id] === "SANDBOX")
    .reduce((sum, st) => sum + st.amounts.payable_vnd, 0);
  const codTotal = (shownQuote?.stores ?? [])
    .filter((st) => paymentMethods[st.store_id] !== "SANDBOX")
    .reduce((sum, st) => sum + st.amounts.payable_vnd, 0);
  const overLimit = !attempt && shownQuote?.stores?.find(st =>
    paymentMethods[st.store_id] === "COD" && st.amounts.payable_vnd > COD_LIMIT_VND);
  // D-197: a selected wallet that cannot cover the order must be changed before ordering.
  const walletBlocked = !attempt && walletActive && walletLoaded && prepaidTotal > wallet.balance_vnd;
  const totalChanged =
    !!shownQuote && staleTotal !== null && staleTotal !== shownQuote.payable_total_vnd;

  // The order worker can finish after the first read. Never replay a write here.
  const waitingIds = created ? createdOrders
    .filter(order => ["PREPARING", "RECOVERING"].includes(order.status) && !checkingOrders[order.id])
    .map(order => order.id).join(",") : "";
  useEffect(() => {
    if (!waitingIds) return;
    let stopped = false;
    let timer: number;
    const check = async (round: number) => {
      await Promise.all(waitingIds.split(",").map(id => refreshOrder(id)));
      if (!stopped && round < 4) timer = window.setTimeout(() => void check(round + 1), 2000);
    };
    timer = window.setTimeout(() => void check(1), 1000);
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [waitingIds]);

  if (created) {
    return (
      <div className="checkout-page space-y-4">
        <header className="checkout-success">
          <CheckCircle2 size={48} aria-hidden="true" />
          <div>
            <h1 ref={resultHeading} tabIndex={-1} className="text-2xl font-bold">
              {createdOrders.length === 1 && createdOrders[0].status === "CANCELLED" ? "Đã hủy đơn hàng"
                : createdOrders.length === 1 && createdOrders[0].status === "EXPIRED" ? "Đơn hàng đã hết hạn"
                : createdOrders.length > 1 ? "Trạng thái "+createdOrders.length+" đơn hàng"
                : createdOrders.some(row => ["PREPARING", "RECOVERING"].includes(row.status)) ? "Đã nhận yêu cầu đặt hàng" : "Đặt hàng thành công"}
            </h1>
            {createdOrders.length > 1 && (
              <p>Mỗi cửa hàng xử lý một đơn riêng.</p>
            )}
            {createdOrders.filter((row) => verified[row.id] && !checkingOrders[row.id] && !walletPaidMap[row.id] && row.payment_status !== "SUCCEEDED" && row.payment_method === "SANDBOX" && row.status === "AWAITING_PAYMENT" && row.amounts.payable_vnd > 0).length > 1 && (
              <p>
                Chuyển khoản SePay cần {createdOrders.filter((row) => verified[row.id] && !checkingOrders[row.id] && !walletPaidMap[row.id] && row.payment_status !== "SUCCEEDED" && row.payment_method === "SANDBOX" && row.status === "AWAITING_PAYMENT" && row.amounts.payable_vnd > 0).length} lần, mỗi đơn một mã QR và đúng số tiền của đơn.
              </p>
            )}
          </div>
        </header>
        {loadError && <p role="alert">{loadError}</p>}
        {walletPayError && <p role="alert">{walletPayError}</p>}

        {createdOrders.map((order) => (
          <div key={order.id} className="boot-card">
            <p>
              <StoreLabel id={order.store_id} />
            </p>
            <p>
              Đơn #{order.id.slice(-8).toUpperCase()} ·{" "}
              {(walletPaidMap[order.id] || order.payment_status === "SUCCEEDED") && order.status === "AWAITING_PAYMENT"
                ? "Đã nhận tiền, đang cập nhật đơn"
                : orderStatusLabel(order.status)} ·{" "}
              {paymentMethodLabel(order.payment_method, order.paid_via ?? (walletPaidMap[order.id] ? "WALLET" : undefined))}
            </p>
            <p>Còn phải trả {formatVnd(["CANCELLED","EXPIRED"].includes(order.status) || order.payment_status==="SUCCEEDED" || walletPaidMap[order.id] ? 0 : order.amounts.payable_vnd)}</p>
            {!!order.refunded_vnd && <p>Đã hoàn {formatVnd(order.refunded_vnd)} · <Link to="/customer/wallet">Xem lịch sử ví</Link></p>}
            {order.amounts.payable_vnd === 0 && (
              <p>
                  Đơn 0đ, không cần thanh toán.
              </p>
            )}
            <div className="checkout-result-actions">
            <Link className="ui-button ui-button-secondary" to={`/customer/orders/${order.id}`}>Xem chi tiết đơn</Link>
            {walletPaidMap[order.id] || order.payment_status === "SUCCEEDED" ? (
              <p className="text-emerald-700 font-semibold text-xs flex items-center gap-1 mt-2">
                ✓ Đã nhận thanh toán.
              </p>
            ) : checkingOrders[order.id] ? (
              <p role="status" className="text-xs text-slate-600 mt-2">Đang kiểm tra trạng thái thanh toán…</p>
            ) : ["PREPARING", "RECOVERING"].includes(order.status) ? (
              <UiButton variant="secondary" onClick={async () => {
                setCheckingOrders(prev => ({ ...prev, [order.id]: true }));
                const latest = await refreshOrder(order.id);
                setLoadError(latest ? null : "Chưa tải được trạng thái đơn. Hãy kiểm tra lại.");
                setCheckingOrders(prev => ({ ...prev, [order.id]: false }));
              }}>Cập nhật trạng thái</UiButton>
            ) : !verified[order.id] && order.payment_method === "SANDBOX" && order.amounts.payable_vnd > 0 ? (
              <div role="status">
                Chưa xác minh được thanh toán.
                <UiButton type="button" variant="secondary" onClick={async () => {
                  setCheckingOrders(prev => ({ ...prev, [order.id]: true }));
                  const latest = await refreshOrder(order.id);
                  if (latest) { setLoadError(null); setWalletPayError(null); }
                  setCheckingOrders(prev => ({ ...prev, [order.id]: false }));
                }}>Kiểm tra lại</UiButton>
              </div>
            ) : order.payment_method === "SANDBOX" &&
              order.status === "AWAITING_PAYMENT" &&
              order.amounts.payable_vnd > 0 ? (
                <>
                  {walletLoaded && wallet.balance_vnd >= order.amounts.payable_vnd && (
                  <button
                    type="button"
                    className="ui-button ui-button-primary text-xs py-1.5 px-3 flex items-center gap-1.5"
                    disabled={payingWalletOrders || Object.values(checkingOrders).some(Boolean)}
                    onClick={async () => {
                      setPayingWalletOrders(true);
                      try {
                        await payWithWallet(order.id);
                      } finally {
                        setPayingWalletOrders(false);
                      }
                    }}
                  >
                    <Wallet size={14} />
                    Trả {formatVnd(order.amounts.payable_vnd)} bằng ví
                  </button>
                  )}
                  <Link
                    to={`/orders/${order.id}/pay`}
                    className="ui-button ui-button-primary"
                  >
                    Chuyển khoản SePay
                  </Link>
                </>
              ) : null}
            </div>
          </div>
        ))}
        <div className="checkout-result-actions">
          <Link className="ui-button ui-button-secondary" to="/customer/orders">Xem đơn hàng của tôi</Link>
          <Link className="ui-button ui-button-ghost" to="/">Tiếp tục mua sắm</Link>
        </div>
      </div>
    );
  }

  if (selectedIds.length === 0 && !buyNow) {
    return (
      <div className="checkout-page space-y-4">
        <h1 className="text-2xl font-bold">Kiểm tra và đặt hàng</h1>
        <p className="text-gray-600">
          Chưa có sản phẩm nào được chọn để thanh toán.
        </p>
        <Link to="/cart" className="text-indigo-600 hover:underline">
          &larr; Quay lại giỏ hàng
        </Link>
      </div>
    );
  }

  return (
    <div className="checkout-page">
      <Link
        to={buyNow ? "/products/" + buyNow.product_id : "/cart"}
        state={buyNow && userId ? checkoutState(userId, { buyNow }) : undefined}
        className="text-indigo-600 hover:underline mb-4 inline-block text-sm"
      >
        &larr; {buyNow ? "Quay lại sản phẩm" : "Quay lại giỏ hàng"}
      </Link>
      <h1 className="text-2xl font-bold mb-6">Kiểm tra và đặt hàng</h1>

      {!loading && !loadError && !missingAddress && items.length > 0 && <ol
        className="checkout-steps"
        aria-label="Các phần cần kiểm tra trước khi đặt"
      >
        <li>
          <CheckoutJump section="address">1. Địa chỉ</CheckoutJump>
        </li>
        <li>
          <CheckoutJump section="items">2. Sản phẩm</CheckoutJump>
        </li>
        <li>
          <CheckoutJump section="payment">3. Thanh toán</CheckoutJump>
        </li>
        <li>
          <CheckoutJump section="vouchers">4. Ưu đãi và tổng tiền</CheckoutJump>
        </li>
      </ol>}
      {error && !summaryError && !hasAttempt && (
        <div ref={failure} tabIndex={-1}
          role="alert"
          className="bg-red-50 border border-red-200 text-red-700 p-3 rounded mb-4 text-sm"
        >
          {error}
        </div>
      )}

      {hasAttempt && canResend && (
        <UiButton disabled={submitting} onClick={() => void confirmOrder(true)}>
          Gửi lại yêu cầu đặt hàng
        </UiButton>
      )}

      {(conflictNotice || voucherNotice) && !hasAttempt && !shownQuote && (
        <div
          role="status"
          className="bg-amber-50 border border-amber-200 text-amber-800 p-3 rounded mb-4 text-sm"
        >
          {voucherNotice ?? conflictNotice}
        </div>
      )}

      {loading && (
        <p className="text-gray-500">Đang tải thông tin thanh toán...</p>
      )}

      {!loading && missingAddress && (
        <section id="checkout-address" className="bg-white p-6 rounded-lg shadow space-y-3">
          <h2 className="text-lg font-bold">Địa chỉ nhận hàng</h2>
          <p role="alert">Bạn chưa có địa chỉ nhận hàng.</p>
          <Link
            to="/customer/addresses?returnTo=%2Fcheckout&add=1"
            state={addressReturnState}
            className="ui-button ui-button-primary"
          >
            Thêm địa chỉ nhận hàng
          </Link>
        </section>
      )}

      {!loading && loadError && (
        <div className="ui-actions">
          <UiButton variant="secondary" onClick={retrySelection}>Thử lại</UiButton>
          {selectionMissing && <><Link to="/customer/orders">Xem các đơn vừa đặt</Link><Link to="/cart">Quay lại giỏ hàng</Link></>}
        </div>
      )}

      {!loading && !loadError && !missingAddress && items.length > 0 && (
        <div className="checkout-layout">
          <div className="checkout-sections space-y-6">
            <div
              id="checkout-address"
              tabIndex={-1}
              className="bg-white p-6 rounded-lg shadow"
            >
              <h2 className="text-lg font-bold mb-3">1. Địa chỉ nhận hàng</h2>
              {attempt ? (
                <p className="text-sm text-gray-700">{attempt.addressLabel}</p>
              ) : (
                <>
                  {(() => {
                    const selectedAddress = addresses.find((a) => a.id === addressId);
                    if (selectedAddress && !showAddressPicker) {
                      return (
                        <div className="flex items-start justify-between gap-3 p-3 bg-slate-50 border border-slate-200 rounded">
                          <div>
                            <div className="flex items-center gap-2">
                              <strong className="text-sm font-semibold text-slate-900">
                                {selectedAddress.recipient_name} · {selectedAddress.phone}
                              </strong>
                              {selectedAddress.is_default && (
                                <span className="text-xs bg-slate-200 text-slate-700 px-1.5 py-0.5 rounded">Mặc định</span>
                              )}
                            </div>
                            <p className="text-xs text-slate-600 mt-1">
                              {[selectedAddress.line1, selectedAddress.ward, selectedAddress.district, selectedAddress.city]
                                .filter(Boolean)
                                .join(", ")}
                            </p>
                          </div>
                          {addresses.length === 1 ? <Link to="/customer/addresses?returnTo=%2Fcheckout" state={addressReturnState}>Quản lý địa chỉ</Link> :
                          <UiButton
                            type="button"
                            variant="secondary"
                            className="text-xs py-1 px-2.5 shrink-0"
                            onClick={() => setShowAddressPicker(true)}
                          >
                            Thay đổi
                          </UiButton>}
                        </div>
                      );
                    }
                    return (
                      <>
                        <fieldset className="checkout-addresses">
                          <legend className="sr-only">Địa chỉ nhận hàng</legend>
                          {addresses.map((a) => (
                            <label
                              className={
                                "checkout-address-option " +
                                (addressId === a.id ? "is-selected" : "")
                              }
                              key={a.id}
                            >
                              <input
                                type="radio"
                                name="checkout-address"
                                value={a.id}
                                checked={addressId === a.id}
                                onChange={() => {
                                  setConfirmError(null);
                                  setAddressId(a.id);
                                  setShowAddressPicker(false);
                                }}
                              />
                              <span>
                                <strong>
                                  {a.recipient_name} · {a.phone}
                                </strong>
                                {a.is_default && <small>Mặc định</small>}
                                <span>
                                  {[a.line1, a.ward, a.district, a.city]
                                    .filter(Boolean)
                                    .join(", ")}
                                </span>
                              </span>
                            </label>
                          ))}
                        </fieldset>
                        <div className="flex items-center gap-3 mt-2">
                          {selectedAddress && (
                            <UiButton
                              type="button"
                              variant="secondary"
                              className="text-xs py-1 px-2.5"
                              onClick={() => setShowAddressPicker(false)}
                            >
                              Thu gọn
                            </UiButton>
                          )}
                          <Link
                            to="/customer/addresses?returnTo=%2Fcheckout"
                            state={addressReturnState}
                            className="text-xs text-indigo-600 hover:underline"
                          >
                            Quản lý địa chỉ
                          </Link>
                        </div>
                      </>
                    );
                  })()}
                </>
              )}
            </div>

            <div
              id="checkout-items"
              tabIndex={-1}
              className="bg-white p-6 rounded-lg shadow space-y-4"
            >
              <h2 className="text-lg font-bold mb-1">
                2. Sản phẩm từ các cửa hàng
              </h2>
              {storeGroups.length > 1 && (
                <p className="text-xs text-indigo-700 bg-indigo-50 border border-indigo-100 rounded px-3 py-1.5 mb-2">
                  Đơn hàng gồm {storeGroups.length} gian hàng. Hệ thống sẽ tạo {storeGroups.length} đơn hàng riêng biệt với phí giao và phương thức thanh toán tương ứng.
                </p>
              )}
              {storeGroups.map(([storeId, storeItems]) => (
                <div key={storeId} className="border-t pt-3">
                  <h3 className="checkout-store-heading">
                    <StoreLabel id={storeId} />
                  </h3>
                  {storeItems.map((item) => (
                    <div
                      key={item.id}
                      className="checkout-line flex justify-between text-sm py-1 border-b border-gray-100"
                    >
                      <CartProduct
                        productId={item.product_id}
                        variantId={item.variant_id}
                        quantity={item.quantity}
                        quotedLine={shownQuote?.stores
                          ?.find((s) => s.store_id === item.store_id)
                          ?.items?.find(
                            (line) => line.variant_id === item.variant_id,
                          )}
                      />
                      <span className="text-gray-500">
                        Số lượng: {item.quantity}
                      </span>
                    </div>
                  ))}
                </div>
              ))}
            </div>

            <section
              id="checkout-payment"
              tabIndex={-1}
              className="bg-white p-6 rounded-lg shadow space-y-4"
            >
              <h2 className="text-lg font-bold">3. Phương thức thanh toán</h2>
              {!attempt && (
                <div className="checkout-global-payment my-3 p-3 bg-slate-50 border border-slate-200 rounded">
                  {storeGroups.length > 1 && <span className="block text-xs font-semibold mb-2">Áp dụng cho tất cả gian hàng</span>}
                  <div className="checkout-method-options flex flex-wrap gap-2">
                    {(() => {
                      const allSame = storeGroups.every(
                        ([storeId]) => paymentMethods[storeId] === paymentMethods[storeGroups[0]?.[0]],
                      );
                      const currentUnified = allSame ? paymentMethods[storeGroups[0]?.[0]] : undefined;
                      const applyUnified = (method: "COD" | "SANDBOX") => {
                        setSelectedMethods((curr) => {
                          const next = { ...curr };
                          storeGroups.forEach(([sid]) => {
                            next[sid] = method;
                          });
                          return next;
                        });
                      };
                      const quoteTotal = (quote?.stores ?? []).reduce((sum, s) => sum + s.amounts.payable_vnd, 0);
                      const walletShort = walletLoaded && quoteTotal > 0 && wallet.balance_vnd < quoteTotal;
                      return (
                        <>
                          <button
                            type="button"
                            className={`ui-button text-xs py-1.5 px-3 rounded ${
                              !walletActive && currentUnified === "COD"
                                ? "ui-button-primary"
                                : "ui-button-secondary bg-white"
                            }`}
                            aria-pressed={!walletActive && currentUnified === "COD"}
                            disabled={submitting}
                            onClick={() => {
                              setIsWalletMode(false);
                              applyUnified("COD");
                            }}
                          >
                            Thanh toán khi nhận hàng (COD)
                          </button>
                          <button
                            type="button"
                            className={`ui-button text-xs py-1.5 px-3 rounded ${
                              !walletActive && currentUnified === "SANDBOX"
                                ? "ui-button-primary"
                                : "ui-button-secondary bg-white"
                            }`}
                            aria-pressed={!walletActive && currentUnified === "SANDBOX"}
                            disabled={submitting}
                            onClick={() => {
                              setIsWalletMode(false);
                              applyUnified("SANDBOX");
                            }}
                          >
                            Chuyển khoản qua SePay
                          </button>
                          <button
                            type="button"
                            className={`ui-button text-xs py-1.5 px-3 rounded flex items-center gap-1.5 ${
                              walletActive && !walletShort
                                ? "ui-button-primary"
                                : "ui-button-secondary bg-white"
                            }`}
                            aria-pressed={walletActive && !walletShort}
                            disabled={submitting || walletShort}
                            title={walletShort ? "Số dư ví không đủ cho đơn này" : undefined}
                            onClick={() => {
                              setIsWalletMode(true);
                              applyUnified("SANDBOX");
                            }}
                          >
                            <Wallet size={14} />
                            Ví số dư ({walletError ? "Lỗi tải ví" : walletLoaded ? formatVnd(wallet.balance_vnd) : "Đang tải"})
                          </button>
                          {walletShort && (
                            WALLET_TOPUP_ENABLED ? <Link to="/customer/wallet" className="text-xs underline self-center">
                              Số dư không đủ · Nạp tiền
                            </Link> : <span className="text-xs self-center">Số dư không đủ</span>
                          )}
                        </>
                      );
                    })()}
                  </div>
                  {walletActive && (
                    <div className="mt-3 p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs space-y-2">
                      <div className="flex items-center justify-between">
                        <Link
                          to="/customer/wallet"
                          target="_blank"
                          className="text-emerald-700 hover:text-emerald-900 underline font-medium"
                        >
                          {WALLET_TOPUP_ENABLED ? "Quản lý ví & Nạp tiền ↗" : "Xem lịch sử ví ↗"}
                        </Link>
                      </div>
                      {(!walletLoaded || walletError) ? (
                        <div role="alert">{walletError || "Đang tải số dư ví."} <button type="button" onClick={() => void refreshWallet()}>Làm mới</button></div>
                      ) : !shownQuote ? (
                        <p className="text-slate-600 m-0">Đang tính báo giá đơn hàng…</p>
                      ) : (() => {
                        const sandboxNeed = (shownQuote.stores ?? [])
                          .filter((st) => paymentMethods[st.store_id] === "SANDBOX")
                          .reduce((sum, st) => sum + st.amounts.payable_vnd, 0);
                        return sandboxNeed === 0 ? (
                          <p className="text-slate-600 m-0">Các gian hàng đang chọn thanh toán khi nhận hàng (COD).</p>
                        ) : wallet.balance_vnd >= sandboxNeed ? (
                          <p className="text-emerald-700 m-0">
                            Ví chỉ bị trừ khi thanh toán thành công.
                          </p>
                        ) : (
                          <div className="text-amber-800 flex items-center justify-between pt-1">
                            <span>
                              ⚠️ Số dư hiện tại không đủ (cần {formatVnd(sandboxNeed)}, còn thiếu {formatVnd(Math.max(0, sandboxNeed - wallet.balance_vnd))}).
                            </span>
                            {WALLET_TOPUP_ENABLED && <Link
                              to="/customer/wallet"
                              target="_blank"
                              className="ui-button ui-button-secondary text-xs py-1 px-2 bg-white"
                            >
                              Nạp tiền ngay
                            </Link>}
                          </div>
                        );
                      })()}
                    </div>
                  )}
                </div>
              )}
              {storeGroups.length > 1 && !attempt ? (
                <details className="text-xs text-slate-600 mt-2">
                  <summary className="cursor-pointer text-slate-500 hover:text-slate-700 font-medium">
                    Tùy chỉnh riêng cho từng gian hàng ({storeGroups.length} gian hàng)
                  </summary>
                  <div className="mt-2 space-y-2">
                    {storeGroups.map(([storeId]) => {
                      const storeQuote = shownQuote?.stores?.find((s) => s.store_id === storeId);
                      return (
                        <div key={storeId} className="p-2 border rounded bg-white flex items-center justify-between gap-2">
                          <div>
                            <strong><StoreLabel id={storeId} /></strong>
                            {storeQuote && <span className="text-xs text-slate-500 ml-2">Phí giao {formatVnd(storeQuote.amounts.shipping_vnd)}</span>}
                          </div>
                          <select
                            aria-label={"Thanh toán cửa hàng " + storeId}
                            value={paymentMethods[storeId]}
                            disabled={submitting}
                            className="text-xs p-1 border rounded"
                            onChange={(e) => {
                              const nextMethod = e.target.value as "COD" | "SANDBOX";
                              setIsWalletMode(false);
                              setSelectedMethods(current => ({ ...current, [storeId]: nextMethod }));
                            }}
                          >
                            <option value="COD">COD</option>
                            <option value="SANDBOX">{walletActive ? "Ví PBL6" : "SePay"}</option>
                          </select>
                        </div>
                      );
                    })}
                  </div>
                </details>
              ) : attempt ? (
                <div className="space-y-1 mt-2">
                  {storeGroups.map(([storeId]) => (
                    <p key={storeId} className="text-xs text-slate-600">
                      <StoreLabel id={storeId} />: {attempt.payload.payment_methods[storeId] === "SANDBOX" ? (attempt.walletMode ? "Ví số dư (bấm trả sau khi kiểm tra)" : "Chuyển khoản qua SePay") : "COD"}
                    </p>
                  ))}
                </div>
              ) : null}
            </section>
            <div
              id="checkout-vouchers"
              tabIndex={-1}
              className="bg-white p-6 rounded-lg shadow"
            >
              <h2 className="text-lg font-bold">4. Mã ưu đãi</h2>
              {attempt ? (
                <>
                  <p>
                    Voucher sàn:{" "}
                    {attempt.payload.platform_voucher_code ?? "Không dùng"}
                  </p>
                  {Object.entries(attempt.payload.store_vouchers ?? {}).map(
                    ([id, code]) => (
                      <p key={id}>Voucher gian hàng: {code}</p>
                    ),
                  )}
                  <p>
                    Giữ nguyên lựa chọn khi kiểm tra lại đơn này.
                  </p>
                </>
              ) : (
                <>
                  {(vouchers.platform_voucher_code || (vouchers.store_vouchers && Object.keys(vouchers.store_vouchers).length > 0)) && (
                    <div className="checkout-applied-codes flex flex-wrap gap-2 mb-2">
                      {vouchers.platform_voucher_code && (
                        <span className="inline-flex items-center gap-1 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded">
                          Sàn: <strong>{vouchers.platform_voucher_code}</strong>
                        </span>
                      )}
                      {Object.entries(vouchers.store_vouchers ?? {}).map(([id, code]) => (
                        <span key={id} className="inline-flex items-center gap-1 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded">
                          <span className="checkout-code-store"><StoreLabel id={id} />:</span> <strong>{code}</strong>
                        </span>
                      ))}
                    </div>
                  )}
                  <form className="checkout-voucher-search" onSubmit={event => {
                    event.preventDefault();
                    void applyVoucher();
                  }}>
                    <label className="sr-only" htmlFor="checkout-voucher-code">Tìm mã ưu đãi</label>
                    <input id="checkout-voucher-code" type="search" maxLength={50}
                      placeholder="Tìm mã ưu đãi" value={voucherSearch}
                      onChange={event => { voucherEdit.current++; setVoucherError(""); setVoucherSearch(event.target.value); }} />
                    <UiButton type="submit" variant="secondary"
                      disabled={!addressId || submitting || quoting || validatingVouchers}>
                      Áp dụng
                    </UiButton>
                    {(vouchers.platform_voucher_code || Object.keys(vouchers.store_vouchers ?? {}).length > 0) && (
                      <UiButton type="button" variant="secondary" disabled={submitting || quoting || validatingVouchers}
                        onClick={() => { triedAutomatic.current = true; setVoucherOptOut(true); setVoucherNotice(null); setConflictNotice(null); setStaleTotal(null); setVouchers({}); }}>
                        Bỏ mã
                      </UiButton>
                    )}
                    {voucherOptOut && !vouchers.platform_voucher_code && !Object.keys(vouchers.store_vouchers ?? {}).length && (
                      <UiButton type="button" variant="secondary" disabled={submitting || quoting || validatingVouchers}
                        onClick={() => { setVoucherOptOut(false); setVoucherSearch(""); void applyVoucher(""); }}>
                        Tự chọn lại
                      </UiButton>
                    )}
                  </form>
                  {voucherOptOut && !vouchers.platform_voucher_code && !Object.keys(vouchers.store_vouchers ?? {}).length && (
                    <p className="text-xs text-slate-600">Không dùng mã cho đơn này.</p>
                  )}
                  {validatingVouchers && <p role="status">Đang kiểm tra ưu đãi…</p>}
                  {voucherError && <p role="alert">{voucherError}</p>}

                </>
              )}
            </div>
          </div>

          <div
            className="purchase-summary space-y-4"
            role="region"
            aria-label="Tóm tắt thanh toán"
            tabIndex={0}
          >
            <h2 className="text-lg font-bold border-b pb-2">
              Tóm tắt thanh toán
            </h2>

            {quoting && (
              <p className="text-sm text-gray-500">Đang tính báo giá...</p>
            )}

            {shownQuote && (
              <div className="text-sm space-y-2.5">
                <div className="space-y-1.5 text-slate-700">
                  <div className="flex justify-between">
                    <span>Tiền hàng</span>
                    <span>{formatVnd(shownQuote.stores?.reduce((s, st) => s + st.amounts.goods_vnd, 0) ?? 0)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Phí giao hàng</span>
                    <span>{formatVnd(shownQuote.stores?.reduce((s, st) => s + st.amounts.shipping_vnd, 0) ?? 0)}</span>
                  </div>
                  {(shownQuote.stores?.reduce((s, st) => s + st.amounts.store_discount_vnd, 0) ?? 0) > 0 && (
                    <div className="flex justify-between text-emerald-700 font-medium">
                      <span>Giảm từ cửa hàng:</span>
                      <span>-{formatVnd(shownQuote.stores?.reduce((s, st) => s + st.amounts.store_discount_vnd, 0) ?? 0)}</span>
                    </div>
                  )}
                  {(shownQuote.stores?.reduce((s, st) => s + st.amounts.platform_discount_vnd, 0) ?? 0) > 0 && (
                    <div className="flex justify-between text-emerald-700 font-medium">
                      <span>Giảm từ sàn:</span>
                      <span>-{formatVnd(shownQuote.stores?.reduce((s, st) => s + st.amounts.platform_discount_vnd, 0) ?? 0)}</span>
                    </div>
                  )}
                </div>

                {staleTotal !== null &&
                  staleTotal !== shownQuote.payable_total_vnd && (
                    <p className="text-xs text-amber-700">
                      Tổng cũ {formatVnd(staleTotal)} &rarr; tổng mới{" "}
                      {formatVnd(shownQuote.payable_total_vnd)}
                    </p>
                  )}

                <div className="flex justify-between items-baseline font-bold text-base text-gray-900 border-t pt-2">
                  <span>Tổng thanh toán</span>
                  <span className="text-indigo-600 text-lg">
                    {formatVnd(shownQuote.payable_total_vnd)}
                  </span>
                </div>


                {/* Combined single-line expiration notice */}
                {!hasAttempt && (
                  <p
                    className={
                      Date.parse(shownQuote.expires_at) <= now
                        ? "text-xs text-red-700 font-medium"
                        : "text-xs text-slate-500"
                    }
                    role="timer"
                    aria-live="off"
                  >
                    {Date.parse(shownQuote.expires_at) <= now
                      ? "Báo giá đã hết hạn. Vui lòng bấm Tính lại."
                      : `Báo giá có hiệu lực đến ${new Date(shownQuote.expires_at).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })} (còn ${Math.floor(Math.max(0, Date.parse(shownQuote.expires_at) - now) / 60000)}:${String(Math.floor(Math.max(0, Date.parse(shownQuote.expires_at) - now) / 1000) % 60).padStart(2, "0")})`}
                  </p>
                )}

                {!hasAttempt &&
                  !quoting &&
                  (quoteError ||
                    conflictNotice ||
                    (!!shownQuote && Date.parse(shownQuote.expires_at) <= now)) && (
                    <UiButton
                      type="button"
                      onClick={() => { setStaleTotal(shownQuote?.payable_total_vnd ?? lastQuoteTotal.current); setQuoteTick((n) => n + 1); }}
                      variant="secondary"
                      className="w-full text-xs py-1.5"
                    >
                      Tính lại
                    </UiButton>
                  )}

                {!hasAttempt && (voucherNotice || conflictNotice) && (
                  <p role="alert" className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded p-2 m-0">
                    {voucherNotice ?? conflictNotice}
                    {totalChanged && staleTotal !== null && (
                      <> Tổng {staleTotal < shownQuote.payable_total_vnd ? "tăng" : "giảm"} từ {formatVnd(staleTotal)} {staleTotal < shownQuote.payable_total_vnd ? "lên" : "xuống"} {formatVnd(shownQuote.payable_total_vnd)}.</>
                    )}
                    {voucherNotice && " Bạn có thể chọn mã khác ở mục 4."}
                  </p>
                )}
                {overLimit && <p role="alert" className="text-sm text-red-700">
                  <StoreLabel id={overLimit.store_id} /> vượt hạn mức COD {formatVnd(COD_LIMIT_VND)} thêm {formatVnd(overLimit.amounts.payable_vnd-COD_LIMIT_VND)}. <CheckoutJump section="payment">Chọn trả trước</CheckoutJump> hoặc giảm số lượng.
                </p>}
                {walletBlocked && (
                  <p role="alert" className="text-xs text-red-700 m-0">
                    Ví còn {formatVnd(wallet.balance_vnd)}, chưa đủ {formatVnd(prepaidTotal)}. Chọn COD hoặc chuyển khoản{WALLET_TOPUP_ENABLED ? ", hoặc nạp thêm" : ""}.
                  </p>
                )}
                {!hasAttempt && !walletBlocked && (
                  <p className="text-xs text-slate-700 m-0">
                    {[
                      codTotal > 0 ? `Trả khi nhận ${formatVnd(codTotal)}` : "",
                      prepaidTotal > 0 ? (walletActive ? `Trừ ví ${formatVnd(prepaidTotal)}` : `Chuyển khoản SePay ${formatVnd(prepaidTotal)} sau khi đặt`) : "",
                    ].filter(Boolean).join(" · ")}
                  {" · "}<CheckoutJump section="payment">Đổi phương thức</CheckoutJump>
                  </p>
                )}
                {hasAttempt && <div ref={failure} tabIndex={-1} role={confirmError ? "alert" : "status"}>
                  {confirmError ?? "Chưa rõ kết quả đặt hàng. Bấm Kiểm tra đơn đã gửi để xem trạng thái."}
                </div>}
                <PurchaseActionBar
                  summary={
                    shownQuote
                      ? formatVnd(shownQuote.payable_total_vnd)
                      : quoting
                        ? "Đang tính…"
                        : "Chưa có báo giá"
                  }
                  label="Tổng thanh toán"
                  onAction={() => void confirmOrder()}
                  disabled={
                    submitting ||
                    validatingVouchers ||
                    !!overLimit ||
                    walletBlocked ||
                    (!hasAttempt &&
                      (!shownQuote ||
                        quoting ||
                        Date.parse(shownQuote.expires_at) <= now))
                  }
                >
                  {submitting
                    ? "Đang xử lý đơn hàng..."
                    : hasAttempt
                      ? "Kiểm tra đơn đã gửi"
                      : totalChanged
                        ? `Đặt với giá ${formatVnd(shownQuote.payable_total_vnd)}`
                        : "Đặt hàng"}
                </PurchaseActionBar>

                {/* Return policy for single-store checkout */}
                {shownQuote.stores?.length === 1 && shownQuote.stores[0].return_policy_snapshot && (
                  <details className="checkout-policy-details text-xs text-slate-600 border-t pt-2">
                    <summary className="cursor-pointer text-indigo-600 hover:text-indigo-800 font-medium py-1">
                      Chính sách đổi trả
                    </summary>
                    <div className="mt-2 pl-1 bg-slate-50 p-2 rounded">
                      <ReturnPolicyNotice policy={shownQuote.stores[0].return_policy_snapshot} />
                    </div>
                  </details>
                )}

                {/* Per-store breakdown available on demand */}
                {(shownQuote.stores ?? []).length > 1 && (
                  <details className="checkout-store-breakdown text-xs text-slate-600 border-t pt-2">
                    <summary className="cursor-pointer text-indigo-600 hover:text-indigo-800 font-medium py-1">
                      Xem chi tiết theo từng shop ({(shownQuote.stores ?? []).length} shop)
                    </summary>
                    <div className="mt-2 space-y-3 pl-1">
                      {shownQuote.stores?.map((store) => (
                        <div key={store.store_id} className="border-b border-slate-100 pb-2 space-y-1">
                          <strong className="text-slate-800 block">
                            <StoreLabel id={store.store_id} />
                          </strong>
                          <div className="flex justify-between">
                            <span>Hàng hóa:</span>
                            <span>{formatVnd(store.amounts.goods_vnd)}</span>
                          </div>
                          {store.amounts.store_discount_vnd > 0 && (
                            <div className="flex justify-between text-emerald-700">
                              <span>Giảm từ cửa hàng:</span>
                              <span>-{formatVnd(store.amounts.store_discount_vnd)}</span>
                            </div>
                          )}
                          {store.amounts.platform_discount_vnd > 0 && (
                            <div className="flex justify-between text-emerald-700">
                              <span>Giảm từ sàn:</span>
                              <span>-{formatVnd(store.amounts.platform_discount_vnd)}</span>
                            </div>
                          )}
                          <div className="flex justify-between">
                            <span>Phí giao hàng:</span>
                            <span>{formatVnd(store.amounts.shipping_vnd)}</span>
                          </div>
                          <div className="flex justify-between font-semibold text-slate-800 pt-0.5">
                            <span>Phải trả ({(attempt?.payload.payment_methods ?? paymentMethods)[store.store_id] === "SANDBOX" ? ((attempt ? attempt.walletMode : walletActive) ? "ví PBL6" : "chuyển khoản") : "COD"}):</span>
                            <span>{formatVnd(store.amounts.payable_vnd)}</span>
                          </div>
                          {store.return_policy_snapshot && (
                            <details className="checkout-policy-details">
                              <summary>Chính sách đổi trả</summary>
                              <ReturnPolicyNotice policy={store.return_policy_snapshot} />
                            </details>
                          )}
                        </div>
                      ))}
                    </div>
                  </details>
                )}
              </div>
            )}

            {summaryError ? <div role="alert" ref={failure} tabIndex={-1} className="space-y-2">
              <p>{error}</p>
              {mismatch ? <UiButton disabled={quoting} onClick={retrySelection}>Tải lại đơn và địa chỉ</UiButton> : quoteIssue==="COD_LIMIT_EXCEEDED"?<CheckoutJump section="payment">Đổi phương thức thanh toán</CheckoutJump>
                :quoteIssue==="PICKUP_NOT_AVAILABLE"?<UiButton disabled={quoting} onClick={retrySelection}>Kiểm tra lại kho</UiButton>
                :<>
                  {items.map(item => <CartProduct key={item.id} productId={item.product_id} variantId={item.variant_id} quantity={item.quantity} checkAvailability hideInlinePrices />)}
                  <UiButton disabled={quoting} onClick={retrySelection}>Kiểm tra lại tồn</UiButton>
                </>}
              <Link to="/cart">Quay lại giỏ hàng</Link>
            </div> : !shownQuote && (
              <PurchaseActionBar
                summary="Chưa có báo giá"
                label="Tổng thanh toán"
                onAction={() => void confirmOrder()}
                disabled={true}
              >
                Đặt hàng
              </PurchaseActionBar>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default CheckoutPage;
