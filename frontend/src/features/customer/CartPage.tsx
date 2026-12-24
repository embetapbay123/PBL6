import { useProductBatch } from "./useProductBatch";
import { Pagination } from "../../bootstrap/components";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate,useLocation } from "react-router-dom";
import { ApiError, isUncertainMutation } from "../../api/client";
import { callOperation } from "../../api/operations";
import type { OperationOutputs } from "../../api/operations.generated";
import { useAuth } from "../../api/auth-context";
import { StoreLabel } from "../../live/StoreLabel";
import { CartProduct } from "../../live/CartProduct";
import { Button as UiButton } from "../../components/ui/Button";
import { clearBuyNow, checkoutState, MAX_PURCHASE_QUANTITY, variantLabel } from "./checkout-intent";
import { formatMoney } from "../../live/useLiveData";
import { ContactStoreButton } from "./ContactStoreButton";
import { VoucherPicker, type SelectedVouchers } from "./VoucherPicker";
import { useStoreVouchers } from "./useStoreVouchers";
import { bestOffer } from "../../components/VoucherTicket";
import { Modal } from "../../components/Modal";
import { ChevronUp, Ticket } from "lucide-react";

interface CartItem {
  id: string;
  variant_id: string;
  product_id: string;
  store_id: string;
  quantity: number;
}

const PAGE_SIZE = 100;
const MAX_PAGES = 200;

const getSelectionKey = (userId?: string) =>
  userId ? `pbl6_checkout_selection_${userId}` : null;
// Cart lines the saved selection already knew about. A line missing from it was
// added since, so it starts selected instead of silently left out of checkout.
const getSeenKey = (userId?: string) =>
  userId ? `pbl6_cart_seen_${userId}` : null;

async function fetchAllCartItems(
  onProgress: (loaded: number, total: number) => void,
): Promise<CartItem[]> {
  const byId = new Map<string, CartItem>();
  let total = 0;

  for (let page = 1; page <= MAX_PAGES; page++) {
    const data = await callOperation("listCartItems", {
      query: { page, size: PAGE_SIZE },
    });
    total = data.total;
    for (const item of data.items) {
      if (item.id) byId.set(item.id, item as CartItem);
    }
    onProgress(byId.size, total);
    if (byId.size >= total || data.items.length === 0) break;
  }

  if (byId.size < total) {
    throw new Error(
      `Không thể tải đầy đủ giỏ hàng (${byId.size}/${total} mục). Vui lòng thử lại.`,
    );
  }
  return Array.from(byId.values());
}

const describe = (error: unknown): string => {
  if (error instanceof ApiError) {
    return error.message;
  }
  if (error instanceof Error && error.message) return error.message;
  return "Đã xảy ra lỗi không xác định.";
};

const shortId = (id: string) => id.slice(-8);

type Variant = NonNullable<OperationOutputs["getProduct"]["variants"]>[number];
function CartVariantPicker({ item, variants, label, disabled, onChange, onDraft }: {
  item: CartItem;
  variants?: Variant[];
  label: string;
  disabled: boolean;
  onChange: (variantId: string) => void;
  onDraft: (key: string, dirty: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState("");
  const selector = useRef<HTMLSelectElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  useEffect(() => {
    if (open) selector.current?.focus();
    else if (restoreFocus.current) {
      toggle.current?.focus();
      restoreFocus.current = false;
    }
  }, [open]);
  const cancel = () => {
    restoreFocus.current = true;
    setOpen(false);
    setChoice("");
  };
  const alternatives = variants?.filter((variant) => variant.id
    && variant.id !== item.variant_id
    && (!variant.status || variant.status === "ACTIVE")
    && (variant.available_quantity === undefined || variant.available_quantity >= item.quantity));

  const value = alternatives?.some((variant) => variant.id === choice) ? choice : "";

  useEffect(() => {
    if (!open || !value) return;
    onDraft(item.id, true);
    return () => onDraft(item.id, false);
  }, [item.id, open, value, onDraft]);

  if (!alternatives?.length) return <span>{label}</span>;
  if (!open) {
    return (
      <div className="cart-variant-toggle">
        <button
          type="button"
          ref={toggle}
          aria-expanded={open}
          aria-label={"Đổi phân loại (" + label + ")"}
          className="text-xs text-brand-600 hover:underline cursor-pointer bg-transparent border-0 p-0 inline-flex items-center gap-1"
          disabled={disabled}
          onClick={() => setOpen(true)}
        >
          {label} ▾
        </button>
      </div>
    );
  }

  return (
    <form className="flex flex-wrap items-center gap-2 mt-1.5 p-2 bg-slate-50 border border-slate-200 rounded text-xs"
      onKeyDown={event => {
        if (event.key === "Escape") { event.preventDefault(); cancel(); }
      }}
      onSubmit={(event) => {
      event.preventDefault();
      if (value) {
        onChange(value);
        setChoice("");
        setOpen(false);
      }
    }}>
      <div className="min-w-0 max-w-full">
        <label htmlFor={`cart-variant-${item.id}`} className="sr-only">Đổi phân loại</label>
        <select ref={selector} id={`cart-variant-${item.id}`} aria-label="Đổi phân loại" className="block max-w-full text-xs p-1 border rounded bg-white" value={value} disabled={disabled} onChange={(event) => setChoice(event.target.value)}>
          <option value="">Chọn phân loại khác</option>
          {alternatives.map((variant) => (
            <option value={variant.id} key={variant.id}>
              {variantLabel(variant.variant_values)} · {variant.price_vnd.toLocaleString("vi-VN")}₫
            </option>
          ))}
        </select>
      </div>
      <div className="flex items-center gap-2">
        <UiButton type="submit" size="sm" variant="primary" disabled={disabled || !value}>Đổi</UiButton>
        <UiButton type="button" size="sm" variant="secondary" onClick={cancel}>Hủy</UiButton>
      </div>
    </form>
  );
}

function QuantityInput({
  quantity,
  maximum,
  disabled,
  onEdit,
  onDirectQuantity,
  detailsId,
  onInvalidDraft,
}: {
  quantity: number;
  maximum: number;
  disabled: boolean;
  onEdit: (quantity: number | null) => void;
  onDirectQuantity: (qty: number) => void;
  detailsId: string;
  onInvalidDraft: (id:string, invalid:boolean) => void;
}) {
  const [val, setVal] = useState(String(quantity));

  useEffect(() => {
    if (!disabled) setVal(String(quantity));
  }, [quantity, disabled]);

  const parsed = Number(val);
  const invalid = !Number.isSafeInteger(parsed) || parsed < 1 || parsed > maximum;
  useEffect(() => {
    if (!invalid || quantity > maximum) return;
    onInvalidDraft(detailsId, true);
    return () => onInvalidDraft(detailsId, false);
  }, [invalid, quantity, maximum, detailsId, onInvalidDraft]);
  const stepFrom = invalid ? quantity : parsed;
  function step(next: number) {
    onEdit(null);
    setVal(String(next));
    if (next !== quantity) onDirectQuantity(next);
  }
  const commit = () => {
    onEdit(null);
    if (!invalid && parsed !== quantity) onDirectQuantity(parsed);
  };

  return (
    <div>
    <div className="cart-qty-control">
      <button
        type="button"
        aria-label="Giảm số lượng"
        aria-describedby={detailsId}
        onMouseDown={event => event.preventDefault()}
        onClick={() => step(Math.min(stepFrom - 1, maximum))}
        disabled={disabled || stepFrom <= 1 || maximum === 0}
      >
        −
      </button>
      <input
        type="number"
        min={1}
        max={Math.max(1, maximum)}
        value={val}
        disabled={disabled || maximum === 0}
        aria-label="Số lượng sản phẩm"
        aria-invalid={invalid}
        aria-describedby={invalid ? detailsId + "-limit" : detailsId}
        onChange={(e) => {
          setVal(e.target.value);
          onEdit(e.target.valueAsNumber);
        }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.currentTarget.blur();
          }
        }}
      />
      <button
        type="button"
        aria-label="Tăng số lượng"
        aria-describedby={detailsId}
        onMouseDown={event => event.preventDefault()}
        onClick={() => step(stepFrom + 1)}
        disabled={disabled || stepFrom >= maximum}
      >
        +
      </button>
    </div>
    {invalid && !disabled && maximum > 0 && (
      <div id={detailsId + "-limit"} className="cart-stock-notice" role="alert">
        Nhập từ 1 đến {maximum}. Giỏ vẫn giữ {quantity}.
        {parsed > maximum && <button type="button" className="underline" onClick={() => {
          setVal(String(maximum));
          if (maximum !== quantity) onDirectQuantity(maximum);
        }}>Dùng {maximum}</button>}
        <button type="button" className="underline ml-2" onClick={() => setVal(String(quantity))}>Đặt lại</button>
      </div>
    )}
    </div>
  );
}

function StoreGroupHeader({
  storeId,
  isSomeStoreSelected,
  isAllStoreSelected,
  toggleStore,
}: {
  storeId: string;
  isSomeStoreSelected: boolean;
  isAllStoreSelected: boolean;
  toggleStore: (storeId: string) => void;
}) {
  const storeQuery = useQuery({
    queryKey: ["public-store", storeId],
    queryFn: () => callOperation("getPublicStore", { path: { id: storeId } }),
    retry: false,
  });
  const storeName = storeQuery.data?.name?.trim();
  const label = storeName
    ? `Chọn tất cả sản phẩm của gian hàng ${storeName}`
    : `Chọn tất cả sản phẩm của gian hàng`;

  return (
    <div className="flex items-center gap-2.5 py-2.5 px-4 bg-white border-b border-slate-100 text-xs">
      <input
        type="checkbox"
        id={"select-store-" + storeId}
        aria-label={label}
        ref={(el) => {
          if (el) el.indeterminate = isSomeStoreSelected;
        }}
        checked={isAllStoreSelected}
        onChange={() => toggleStore(storeId)}
        className="shopee-cart-checkbox"
      />
      <StoreLabel
        id={storeId}
        iconSize={15}
        className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900 hover:text-brand-600 no-underline"
      />
      <ContactStoreButton storeId={storeId} compact />
    </div>
  );
}

/** Shop voucher line under the Shop's products: what is applied or on offer, and the way to choose. */
function StoreVoucherRow({ storeId, code, saving, ready, disabled, onOpen }: {
  storeId: string; code?: string; saving?: number; ready: boolean; disabled: boolean; onOpen: () => void;
}) {
  const offers = useStoreVouchers(storeId), offer = bestOffer(offers);
  return (
    <div className="shopee-cart-store-footer">
      <Ticket size={18} aria-hidden="true" />
      {!ready ? <span>Chọn sản phẩm để dùng voucher của Shop</span> : <>
        {code ? <span className="is-applied">{saving ? "Đã giảm " + formatMoney(saving) : "Đã chọn mã " + code}</span>
          : offer && <span>Voucher giảm đến {offer}</span>}
        <button type="button" className="cart-link" aria-haspopup="dialog" disabled={disabled} onClick={onOpen}>
          {code || offer ? "Xem thêm voucher" : "Thêm Shop Voucher"}
        </button>
      </>}
    </div>
  );
}

export const CartPage: React.FC = () => {
  const navigate = useNavigate();
  const { session } = useAuth();
  const userId = session?.context?.user_id;
  const cache = useQueryClient(),
    mutationInFlight = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null),
    choices = useRef(new Map<string, HTMLInputElement>());
  const focusAfterRemove = useRef<string | null | undefined>(undefined);

  const [cartPage, setCartPage] = useState(1),
    [loadProgress, setLoadProgress] = useState("");
  const [items, setItems] = useState<CartItem[] | null>(null);
  const [confirmRemoval, setConfirmRemoval] = useState(false);
  const quantityDraft = useRef<{id: string; quantity: number} | null>(null);
  const [checkoutReady, setCheckoutReady] = useState(false);
  const [variantDrafts, setVariantDrafts] = useState<Set<string>>(new Set());
  const onVariantDraft = useCallback((id: string, dirty: boolean) => {
    setVariantDrafts(previous => {
      const next = new Set(previous);
      if (dirty) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);
  const [invalidDrafts, setInvalidDrafts] = useState<Set<string>>(new Set());
  const onInvalidDraft = useCallback((key: string, invalid: boolean) => {
    setInvalidDrafts(previous => {
      const next = new Set(previous);
      if (invalid) next.add(key);
      else next.delete(key);
      return next;
    });
  }, []);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [needsReconcile, setNeedsReconcile] = useState(false);
  const message=useLocation().state?.repurchaseMessage;
  const [notice, setNotice] = useState(typeof message==='string'?message:'');
  /** A Shop id opens the vouchers of that Shop. */
  const [voucherModalOpen, setVoucherModalOpen] = useState<boolean | string>(false);
  const [savingsOpen, setSavingsOpen] = useState(false);
  const [manualVouchers, setManualVouchers] = useState(() => {
    try { return !!userId && sessionStorage.getItem("pbl6_cart_vouchers_none_" + userId) === "1"; }
    catch { return false; }
  });
  const [savedVouchers, setPickedVouchers] = useState<SelectedVouchers>(() => {
    if (!userId) return {};
    try {
      return JSON.parse(sessionStorage.getItem("pbl6_cart_vouchers_" + userId) || "{}");
    } catch {
      return {};
    }
  });

  const handleVoucherPick = (v: SelectedVouchers, result: OperationOutputs["suggestCheckoutVouchers"]) => {
    if (result.goods_total_vnd !== subtotal) return false;
    cache.setQueryData(voucherKey(v), result);
    setManualVouchers(true);
    setPickedVouchers(v);
    if (userId) {
      try {
        sessionStorage.setItem("pbl6_cart_vouchers_" + userId, JSON.stringify(v));
        // D-156: an explicit "Bỏ tất cả" must reach checkout as "no voucher", not as "pick for me".
        if (!v.platform_voucher_code && !Object.keys(v.store_vouchers ?? {}).length)
          sessionStorage.setItem("pbl6_cart_vouchers_none_" + userId, "1");
        else sessionStorage.removeItem("pbl6_cart_vouchers_none_" + userId);
      } catch {
        /* storage optional */
      }
    }
  };

  useEffect(() => {
    if (focusAfterRemove.current === undefined) return;
    const next = focusAfterRemove.current;
    focusAfterRemove.current = undefined;
    (next ? choices.current.get(next) : heading.current)?.focus();
  }, [items]);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    setActionError(null);
    try {
      const all = await fetchAllCartItems((loaded, total) =>
        setLoadProgress(`${loaded}/${total} món`),
      );
      setItems(all);
      // A readback also settles a DELETE whose acknowledgement was lost. Publish
      // the complete read to the header instead of leaving its cached count stale.
      cache.setQueryData(["cart-summary"], {
        items: all.slice(0, 1),
        page: 1,
        size: 1,
        total: all.length,
      });
      let previous: string[] | undefined;
      let seen: string[] | undefined;
      const readIds = (key: string | null) => {
        const raw = sessionStorage.getItem(key ?? "");
        if (raw === null) return undefined;
        const values = JSON.parse(raw);
        return Array.isArray(values) ? values.filter((x): x is string => typeof x === "string") : undefined;
      };
      try {
        previous = readIds(getSelectionKey(userId));
        seen = readIds(getSeenKey(userId));
      } catch {
        /* Select defaults only when no valid saved choice exists. */
      }
      setSelected(
        new Set(
          previous
            ? all
                .filter((item) => previous!.includes(item.id) || (seen !== undefined && !seen.includes(item.id)))
                .map((item) => item.id)
            : all.map((item) => item.id),
        ),
      );
      setNeedsReconcile(false);
    } catch (error) {
      setItems(null);
      setLoadError(describe(error));
    } finally {
      setLoading(false);
    }
  }, [userId, cache]);

  useEffect(() => {
    void load();
    const refresh = () => {
      if (mutationInFlight.current) setNeedsReconcile(true);
      else void load();
    };
    window.addEventListener("pbl6-cart-changed", refresh);
    return () => window.removeEventListener("pbl6-cart-changed", refresh);
  }, [load]);
  useEffect(() => {
    if (items !== null && !loading && userId)
      try {
        sessionStorage.setItem(
          getSelectionKey(userId)!,
          JSON.stringify([...selected]),
        );
        sessionStorage.setItem(getSeenKey(userId)!, JSON.stringify(items.map((item) => item.id)));
      } catch {
        /* Optional storage. */
      }
  }, [items, selected, loading, userId]);

  const setDirectQuantity = async (item: CartItem, newQty: number, checkout = false) => {
    const quantity = Math.max(1, Math.min(MAX_PURCHASE_QUANTITY, Math.floor(newQty)));
    if (quantity === item.quantity || !Number.isSafeInteger(newQty) || newQty < 1 || newQty > maximumFor(item) || mutationInFlight.current || needsReconcile) return;
    mutationInFlight.current = true;
    setBusyId(item.id);
    setActionError(null);
    try {
      await callOperation("updateCartItem", {
        path: { id: item.id },
        body: { quantity, expected_quantity: item.quantity, expected_variant_id: item.variant_id },
      });
      setItems(
        (prev) =>
          prev && prev.map((i) => (i.id === item.id ? { ...i, quantity } : i)),
      );
      if (checkout) setCheckoutReady(true);
      setNotice(`Đã cập nhật ${itemLabel(item)}. Số lượng: ${quantity}.`);
    } catch (error) {
      setActionError(describe(error));
      if (error instanceof ApiError && error.status === 409) void batch.refetch();
      if (
        !(error instanceof ApiError) ||
        error.status === 0 ||
        error.status === 408 || error.code === "CART_ITEM_CHANGED" ||
        error.status >= 500
      )
        setNeedsReconcile(true);
    } finally {
      mutationInFlight.current = false;
      setBusyId(null);
    }
  };

  const changeVariant = async (item: CartItem, variantId: string) => {
    if (!items || mutationInFlight.current || needsReconcile) return;
    const target = items.find(row => row.variant_id === variantId);
    if (target && selected.has(target.id) !== selected.has(item.id)) {
      setActionError("Phân loại này đã có trong giỏ. Hãy chọn cả hai dòng hoặc bỏ chọn cả hai trước khi gộp.");
      return;
    }
    mutationInFlight.current = true;
    setBusyId(item.id);
    setActionError(null);
    setNotice("");
    try {
      const result = await callOperation("updateCartItem", {
        path: { id: item.id },
        body: { variant_id: variantId, quantity: item.quantity, expected_quantity: item.quantity,
          expected_variant_id: item.variant_id, expected_target_quantity: target?.quantity ?? 0 },
      });
      if (!result.id || result.variant_id !== variantId) throw new Error("Chưa xác nhận được phân loại mới.");
      const line = { ...item, id: result.id, variant_id: result.variant_id, quantity: result.quantity };
      const next = items.flatMap(row => {
        if (row.id === line.id) return [line];
        if (row.id !== item.id) return [row];
        return items.some(other => other.id === line.id) ? [] : [line];
      });
      setCartPage(1 + Math.floor(next.findIndex(row => row.id === line.id) / 25));
      focusAfterRemove.current = line.id;
      setSelected(previous => {
        const updated = new Set(previous);
        if (updated.delete(item.id)) updated.add(line.id);
        return updated;
      });
      setItems(next);
      setNotice(`Đã đổi sang ${itemLabel(line)}. Số lượng: ${line.quantity}.`);
      void cache.invalidateQueries({ queryKey: ["cart-summary"] });
    } catch (error) {
      if (isUncertainMutation(error) || (error instanceof ApiError && error.code === "CART_ITEM_CHANGED")) {
        setNeedsReconcile(true);
        setActionError("Hãy tải lại giỏ trước khi đổi phân loại lần nữa.");
      } else {
        setActionError(describe(error));
        if (error instanceof ApiError && error.status === 409) void batch.refetch();
      }
    } finally {
      mutationInFlight.current = false;
      setBusyId(null);
    }
  };

  const removeItems = async (targets: CartItem[]) => {
    if (!targets.length || mutationInFlight.current || needsReconcile) return;
    mutationInFlight.current = true;
    setBusyId(targets.length === 1 ? targets[0].id : 'bulk');
    setActionError(null);
    setNotice('');
    const removed = new Set<string>();
    try {
      for (const item of targets) {
        try {
          await callOperation("removeCartItem", { path: { id: item.id }, query: { expected_quantity: item.quantity, expected_variant_id: item.variant_id } });
        } catch (error) {
          if (!(error instanceof ApiError && error.status === 404)) throw error;
        }
        removed.add(item.id);
      }
      setNotice(targets.length === 1 ? `Đã xóa ${itemLabel(targets[0])} khỏi giỏ.` : `Đã xóa ${removed.size} dòng khỏi giỏ.`);
    } catch (error) {
      setActionError(`${removed.size ? `Đã xóa ${removed.size}/${targets.length} dòng. ` : ''}${describe(error)}`);
      if (isUncertainMutation(error) || (error instanceof ApiError && error.code === "CART_ITEM_CHANGED")) setNeedsReconcile(true);
    } finally {
      if (removed.size) {
        const remaining = (items ?? []).filter(item => !removed.has(item.id));
        const index = (items ?? []).findIndex(item => item.id === targets[0].id);
        focusAfterRemove.current = remaining[Math.min(index, remaining.length - 1)]?.id ?? null;
        setItems(previous => previous && previous.filter(item => !removed.has(item.id)));
        setSelected(previous => new Set([...previous].filter(id => !removed.has(id))));
      }
      void cache.invalidateQueries({ queryKey: ["cart-summary"] });
      mutationInFlight.current = false;
      setBusyId(null);
    }
  };
  const removeItem = (item: CartItem) => removeItems([item]);

  const toggleItem = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allSelected =
    !!items && items.length > 0 && items.every((item) => selected.has(item.id));

  const toggleAll = () => {
    if (!items) return;
    setSelected(
      allSelected ? new Set() : new Set(items.map((item) => item.id)),
    );
  };

  const toggleStore = (storeId: string) => {
    if (!items) return;
    const storeItems = items.filter((item) => item.store_id === storeId);
    const allStoreSelected = storeItems.length > 0 && storeItems.every((item) => selected.has(item.id));
    setSelected((prev) => {
      const next = new Set(prev);
      for (const item of storeItems) {
        if (allStoreSelected) {
          next.delete(item.id);
        } else {
          next.add(item.id);
        }
      }
      return next;
    });
  };

  const pendingVariant = Array.from(variantDrafts).some(id => selected.has(id));
  const goCheckout = () => {
    if (pendingVariant) return;
    const draft = quantityDraft.current;
    const line = items?.find(row => row.id === draft?.id);
    if (draft && line && draft.quantity !== line.quantity) {
      quantityDraft.current = null;
      void setDirectQuantity(line, draft.quantity, true);
      return;
    }
    if (!userId || mutationInFlight.current || needsReconcile || loading || purchaseLimitExceeded || invalidSelection || selectionUnavailable || subtotal === null || !Number.isSafeInteger(subtotal))
      return;
    const cartItemIds = Array.from(selected);
    if (cartItemIds.length === 0) return;
    clearBuyNow(userId);
    const key = getSelectionKey(userId);
    if (key) {
      try {
        sessionStorage.setItem(key, JSON.stringify(cartItemIds));
      } catch {
        /* storage can be unavailable */
      }
    }
    if (userId) {
      try {
        sessionStorage.setItem("pbl6_cart_vouchers_" + userId, JSON.stringify(pickedVouchers));
      } catch {
        /* storage optional */
      }
    }
    navigate("/checkout", {
      state: {
        ...checkoutState(userId, { cartItemIds }),
        vouchers: pickedVouchers,
        vouchersNone: (() => {
          try {
            return !!userId && sessionStorage.getItem("pbl6_cart_vouchers_none_" + userId) === "1";
          } catch {
            return false;
          }
        })(),
      },
    });
  };

  // Only continue with the recalculated cart after a successful quantity write.
  useEffect(() => {
    if (!checkoutReady) return;
    setCheckoutReady(false);
    goCheckout();
  }, [checkoutReady]);

  const selectedQuantity = (items ?? [])
    .filter((item) => selected.has(item.id))
    .reduce((sum, item) => sum + item.quantity, 0);
  const productIds = [...new Set((items ?? []).map((item) => item.product_id))];
  const batch = useProductBatch(productIds),
    metadata = [batch];
  const productFor = (item: CartItem) =>
    batch.error
      ? undefined
      : batch.data?.find((product) => product.id === item.product_id);
  const purchaseLimitExceeded = selectedQuantity > MAX_PURCHASE_QUANTITY;
  const maximumFor = (item: CartItem) => Math.max(0, Math.min(MAX_PURCHASE_QUANTITY,
    productFor(item)?.variants?.find(variant => variant.id === item.variant_id)?.available_quantity ?? MAX_PURCHASE_QUANTITY));
  const pages = Math.max(1, Math.ceil((items?.length ?? 0) / 25));
  useEffect(() => {
    if (cartPage > pages) setCartPage(pages);
  }, [cartPage, pages]);
  const visibleItems = (items ?? []).slice((cartPage - 1) * 25, cartPage * 25);
  function itemLabel(item: CartItem) {
    const product = productFor(item),
      variant = product?.variants?.find((v) => v.id === item.variant_id);
    return `${product?.title ?? "Sản phẩm mã " + shortId(item.product_id)} · ${variant ? variantLabel(variant.variant_values, "Phân loại tiêu chuẩn", product?.title) : "Phân loại mã " + shortId(item.variant_id)}`;
  }
  const selectedRows = (items ?? []).filter((item) => selected.has(item.id));
  // A shop voucher is valid only for selected lines from that shop.
  const selectedStores = new Set(selectedRows.map(item => item.store_id));
  const pickedVouchers: SelectedVouchers = savedVouchers.store_vouchers ? {
    ...savedVouchers,
    store_vouchers: Object.fromEntries(Object.entries(savedVouchers.store_vouchers)
      .filter(([storeId]) => selectedStores.has(storeId))),
  } : savedVouchers;
  const invalidSelection = selectedRows.some(item => invalidDrafts.has("cart-details-" + item.id));
  const selectionUnavailable = batch.isPending || !!batch.error || selectedRows.some(item => {
    const product = productFor(item), variant = product?.variants?.find(value => value.id === item.variant_id);
    return !product || !variant || product.status !== 'ACTIVE' || (!!variant.status && variant.status !== 'ACTIVE') || item.quantity > maximumFor(item);
  });
  const values = selectedRows.map(
    (item) =>
      productFor(item)?.variants?.find((v) => v.id === item.variant_id)
        ?.price_vnd,
  );
  const subtotal = values.some((value) => value === undefined)
    ? null
    : values.reduce<number>(
        (sum, value, index) => sum + value! * selectedRows[index].quantity,
        0,
      );
  const voucherCount = (pickedVouchers.platform_voucher_code ? 1 : 0) + Object.values(pickedVouchers.store_vouchers ?? {}).filter(Boolean).length;
  const hasVoucher = voucherCount > 0;
  const voucherKey = (codes: SelectedVouchers) => ["cart-savings", userId, codes, selectedRows.map(
    (row, index) => [row.id, row.variant_id, row.quantity, values[index]],
  )];
  const savings = useQuery({
    queryKey: voucherKey(pickedVouchers),
    enabled: hasVoucher && !!selectedRows.length && !selectionUnavailable && !purchaseLimitExceeded && !needsReconcile,
    staleTime: 30_000, retry: false,
    queryFn: ({signal}) => callOperation("suggestCheckoutVouchers", {
      body: {cart_item_ids: selectedRows.map(row => row.id), ...pickedVouchers, mode: "MANUAL"},
    }, {signal}),
  });
  const estimate = hasVoucher && !selectionUnavailable && !purchaseLimitExceeded && !needsReconcile &&
    !savings.isFetching && !savings.error && savings.data?.goods_total_vnd === subtotal ? savings.data : undefined;

  return (
    <div className="cart-page">
      <h1 ref={heading} tabIndex={-1} className="text-2xl font-bold mb-6">
        Giỏ hàng
      </h1>
      <p
        role="status"
        className={notice ? "mb-4 text-sm text-slate-700" : "sr-only"}
      >
        {notice}
      </p>

      {loading && (
        <p className="text-gray-500">Đang tải giỏ hàng… {loadProgress}</p>
      )}
      {needsReconcile && (
        <p role="alert">
          {actionError ?? "Chưa rõ kết quả cập nhật. Kiểm tra giỏ trước khi tiếp tục."}{" "}
          <button type="button" disabled={!!busyId} onClick={() => void load()}>
            Làm mới
          </button>
        </p>
      )}

      {!loading && loadError && (
        <div
          role="alert"
          className="bg-red-50 border border-red-200 text-red-700 p-4 rounded-lg space-y-3"
        >
          <p>{loadError}</p>
          <button
            type="button"
            onClick={() => void load()}
            className="bg-red-600 text-white px-4 py-1.5 rounded text-sm font-medium hover:bg-red-700"
          >
            Thử lại
          </button>
        </div>
      )}

      {!loading && !loadError && items && items.length === 0 && (
        <div className="bg-white p-8 rounded-lg shadow text-center space-y-4">
          <p className="text-gray-500 text-lg">Giỏ hàng của bạn đang trống.</p>
          <Link
            to="/"
            className="inline-block bg-brand-600 text-white px-6 py-2.5 rounded-md font-medium hover:bg-brand-700 transition"
          >
            Mua tiếp
          </Link>
        </div>
      )}

      {!loading && !loadError && items && items.length > 0 && (
        <div className="shopee-cart-layout w-full space-y-4">
          <div className="cart-store-groups space-y-3">
            {actionError && !needsReconcile && (
              <div
                role="alert"
                className="bg-red-50 border border-red-200 text-red-700 p-3 rounded text-sm"
              >
                {actionError}
              </div>
            )}
            {metadata.some((result) => result.error) && (
              <p role="alert">
                Chưa đọc đủ thông tin hàng để tính tạm tính.{" "}
                <button
                  type="button"
                  disabled={metadata.some((result) => result.isFetching)}
                  onClick={() => {
                    for (const result of metadata)
                      if (result.error) void result.refetch();
                  }}
                >
                  Tải lại
                </button>
              </p>
            )}

            {/* Shopee-style Table Header */}
            <div className="cart-table-head hidden sm:grid grid-cols-12 gap-3 px-4 py-3 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-600 shadow-sm items-center">
              <div className="col-span-5 flex items-center">
                <label htmlFor="cart-select-all" className="shopee-cart-select-all-label">
                  <input
                    type="checkbox"
                    id="cart-select-all"
                    checked={allSelected}
                    onChange={toggleAll}
                    className="shopee-cart-checkbox"
                  />
                  <span>Sản phẩm</span>
                </label>
              </div>
              <div className="col-span-2 text-right">Đơn giá</div>
              <div className="col-span-2 text-center">Số lượng</div>
              <div className="col-span-2 text-right">Số tiền</div>
              <div className="col-span-1 text-center">Thao tác</div>
            </div>



            {Array.from(new Set(visibleItems.map((item) => item.store_id))).map(
              (storeId) => {
                const storeItems = visibleItems.filter((item) => item.store_id === storeId);
                const storeSelectedCount = storeItems.filter((item) => selected.has(item.id)).length;
                const isAllStoreSelected = storeItems.length > 0 && storeSelectedCount === storeItems.length;
                const isSomeStoreSelected = storeSelectedCount > 0 && storeSelectedCount < storeItems.length;

                return (
                  <section className="cart-store-group bg-white border border-slate-200 rounded-lg overflow-hidden shadow-sm" key={storeId}>
                    <StoreGroupHeader
                      storeId={storeId}
                      isSomeStoreSelected={isSomeStoreSelected}
                      isAllStoreSelected={isAllStoreSelected}
                      toggleStore={toggleStore}
                    />
                    <div className="divide-y divide-slate-100">
                      {visibleItems
                        .filter((item) => item.store_id === storeId)
                        .map((item) => {
                          const prod = productFor(item);
                          const variant = prod?.variants?.find((v) => v.id === item.variant_id);
                          return (
                            <div
                              key={item.id}
                              role="group"
                              aria-label={"Dòng giỏ: " + itemLabel(item)}
                              className="p-3.5 flex flex-col sm:grid sm:grid-cols-12 sm:gap-3 sm:items-center hover:bg-slate-50/50 transition-colors"
                            >
                              <div className="sm:col-span-5 flex items-start sm:items-center gap-3 min-w-0">
                                <input
                                  type="checkbox"
                                  ref={(element) => {
                                    if (element)
                                      choices.current.set(item.id, element);
                                    else choices.current.delete(item.id);
                                  }}
                                  aria-label={"Chọn " + itemLabel(item)}
                                  checked={selected.has(item.id)}
                                  onChange={() => toggleItem(item.id)}
                                  className="shopee-cart-checkbox"
                                />
                                <div className="min-w-0 flex-1">
                                  <div id={"cart-details-" + item.id}>
                                    <CartProduct
                                      metadataProvided
                                      metadataLoading={batch.isPending}
                                      metadataError={batch.error}
                                      metadata={prod}
                                      productId={item.product_id}
                                      variantId={item.variant_id}
                                      quantity={item.quantity}
                                      hideInlinePrices
                                      renderVariant={(label) => (
                                        <CartVariantPicker
                                          onDraft={onVariantDraft}
                                          item={item}
                                          variants={prod?.variants}
                                          label={label}
                                          disabled={busyId !== null || needsReconcile}
                                          onChange={(variantId) => void changeVariant(item, variantId)}
                                        />
                                      )}
                                    />
                                  </div>
                                  {variant && item.quantity > maximumFor(item) && (
                                    <p className="cart-stock-notice" role="alert">
                                      {maximumFor(item) === 0 ? "Phân loại này đã hết hàng." : `Giảm số lượng xuống còn tối đa ${maximumFor(item)} sản phẩm.`}
                                    </p>
                                  )}
                                  {variant?.available_quantity !== undefined && item.quantity <= maximumFor(item) && variant.available_quantity <= 3 && (
                                    <p className="cart-stock-notice" role="status">{variant.available_quantity === 0 ? 'Phân loại này đã hết hàng.' : `Chỉ còn ${variant.available_quantity} sản phẩm.`}</p>
                                  )}
                                </div>
                              </div>

                              {/* Unit price */}
                              <div className="sm:col-span-2 sm:text-right text-xs my-1 sm:my-0">
                                <span className="sm:hidden text-slate-500 mr-1">Đơn giá:</span>
                                <span className="text-slate-700 font-medium whitespace-nowrap">
                                  {variant ? formatMoney(variant.price_vnd) : batch.isPending ? <span className="ui-skeleton-line inline-block w-16 h-3 mb-0" aria-label="Đang tải giá" /> : "—"}
                                </span>
                                {estimate && selected.has(item.id) && pickedVouchers.store_vouchers?.[storeId] && <small className="cart-line-voucher">Đã áp dụng mã giảm giá</small>}
                              </div>

                              {/* Quantity */}
                              <div className="sm:col-span-2 flex sm:justify-center my-1 sm:my-0">
                                <QuantityInput
                                  quantity={item.quantity}
                                  maximum={maximumFor(item)}
                                  disabled={busyId !== null || needsReconcile || !variant || !!batch.error || batch.isFetching}
                                  onEdit={quantity => { quantityDraft.current = quantity === null ? null : { id: item.id, quantity }; }}
                                  onDirectQuantity={(qty) => void setDirectQuantity(item, qty)}
                                  detailsId={"cart-details-" + item.id}
                                  onInvalidDraft={onInvalidDraft}
                                />
                              </div>

                              {/* Total line price in Shopee Orange */}
                              <div className="sm:col-span-2 sm:text-right text-sm font-bold cart-line-total my-1 sm:my-0 whitespace-nowrap">
                                <span className="sm:hidden text-slate-500 mr-1 font-normal text-xs">Thành tiền:</span>
                                {variant ? formatMoney(variant.price_vnd * item.quantity) : batch.isPending ? <span className="ui-skeleton-line inline-block w-16 h-3 mb-0" aria-label="Đang tải giá" /> : "—"}
                              </div>

                              {/* Actions */}
                              <div className="sm:col-span-1 sm:text-center mt-1 sm:mt-0">
                                <button
                                  type="button"
                                  aria-describedby={"cart-details-" + item.id}
                                  onClick={() => void removeItem(item)}
                                  disabled={busyId !== null || needsReconcile}
                                  className="cart-remove-line text-xs text-slate-600 hover:text-brand-600 disabled:opacity-50 font-medium cursor-pointer transition-colors"
                                >
                                  Xóa
                                </button>
                              </div>
                            </div>
                          );
                        })}
                    </div>

                    <StoreVoucherRow
                      storeId={storeId}
                      code={pickedVouchers.store_vouchers?.[storeId]}
                      saving={voucherCount === 1 ? estimate?.discount_total_vnd : undefined}
                      ready={selectedStores.has(storeId)}
                      disabled={purchaseLimitExceeded || busyId !== null || needsReconcile}
                      onOpen={() => setVoucherModalOpen(storeId)}
                    />
                  </section>
                );
              },
            )}

            {pages > 1 && (
              <Pagination
                page={cartPage}
                size={25}
                total={items.length}
                onPage={setCartPage}
              />
            )}
          </div>

          {/* Shopee-style Full-width Sticky Bottom Payment Bar */}
          <div className="shopee-cart-sticky-bar">
            {/* Top Voucher Sub-row */}
            <div className="shopee-cart-sticky-voucher-row">
              <button
                type="button"
                className="cart-voucher-trigger"
                aria-haspopup="dialog"
                aria-expanded={voucherModalOpen === true}
                disabled={!selectedRows.length || purchaseLimitExceeded}
                onClick={() => setVoucherModalOpen(true)}
              >
                <Ticket size={15} className="text-brand-600" />
                <span className="font-semibold text-slate-800">PBL6 Voucher</span>
                <span className="cart-voucher-action">
                  {pickedVouchers.platform_voucher_code ? "Đã chọn mã " + pickedVouchers.platform_voucher_code + " · Đổi mã" : "Chọn hoặc nhập mã"}
                </span>
              </button>
            </div>

            {/* Main Action Bar */}
            <div className="shopee-cart-sticky-main-row">
              <div className="shopee-cart-sticky-actions">
                <label className="shopee-cart-select-all-label">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={toggleAll}
                    className="shopee-cart-checkbox"
                  />
                  <span>Chọn tất cả ({items.length})</span>
                </label>

                {selected.size > 0 && (
                  <>
                    <span className="shopee-cart-divider">|</span>
                    <button
                      type="button"
                      onClick={() => selectedRows.length > 1 ? setConfirmRemoval(true) : void removeItems(selectedRows)}
                      disabled={busyId !== null || needsReconcile}
                      className="shopee-cart-clear-btn"
                    >
                      Xóa ({selected.size})
                    </button>
                  </>
                )}
              </div>

              <div className="cart-summary-purchase">
                <div className="cart-summary-total">
                  <div className="cart-summary-amount">
                    <span className="text-sm text-slate-700">
                      Tổng cộng ({selectedQuantity.toLocaleString("vi-VN")} sản phẩm):
                    </span>
                    <span className="shopee-cart-total-price">
                      {subtotal !== null && Number.isSafeInteger(subtotal)
                        ? formatMoney(estimate?.net_goods_total_vnd ?? subtotal)
                        : batch.isFetching
                          ? "..."
                          : "Chưa có giá"}
                    </span>
                  </div>
                  {estimate && <div className="cart-savings" onMouseEnter={() => setSavingsOpen(true)} onMouseLeave={() => setSavingsOpen(false)}
                    onKeyDown={event => { if (event.key === "Escape") setSavingsOpen(false); }}
                    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setSavingsOpen(false); }}>
                    <button type="button" className="cart-savings-toggle" aria-expanded={savingsOpen} aria-controls="cart-savings-detail"
                      onFocus={() => setSavingsOpen(true)} onClick={() => setSavingsOpen(true)}>
                      Tiết kiệm <span>{formatMoney(estimate.discount_total_vnd)}</span><ChevronUp size={14} aria-hidden="true" />
                    </button>
                    <section id="cart-savings-detail" hidden={!savingsOpen} aria-label="Chi tiết khuyến mãi">
                      <h2>Chi tiết khuyến mãi</h2>
                      <dl>
                        <div><dt>Tổng tiền hàng</dt><dd>{formatMoney(estimate.goods_total_vnd)}</dd></div>
                        <div><dt>Voucher giảm giá</dt><dd>-{formatMoney(estimate.discount_total_vnd)}</dd></div>
                        <div className="is-saving"><dt>Tiết kiệm</dt><dd>-{formatMoney(estimate.discount_total_vnd)}</dd></div>
                        <div className="is-total"><dt>Tổng số tiền</dt><dd>{formatMoney(estimate.net_goods_total_vnd)}</dd></div>
                      </dl>
                      <p>Chưa gồm phí giao hàng</p>
                    </section>
                  </div>}
                  {hasVoucher && !estimate && !!selectedRows.length && <small role="status">
                    {savings.isFetching ? "Đang tính mức giảm…" : "Chưa xác nhận mức giảm. Hãy kiểm tra lại mã."}
                  </small>}
                  {purchaseLimitExceeded && (
                    <p className="cart-stock-notice" role="alert">Mỗi lần thanh toán tối đa {MAX_PURCHASE_QUANTITY} sản phẩm.</p>
                  )}
                  {pendingVariant && <p role="status" className="cart-stock-notice">Bấm Đổi hoặc Hủy phân loại trước khi mua hàng.</p>}
                  {invalidSelection && <p className="cart-stock-notice">Sửa hoặc đặt lại số lượng để mua hàng.</p>}
                </div>

                <button
                  type="button"
                  className="shopee-cart-checkout-btn ui-button ui-button-primary"
                  onMouseDown={event => { if (quantityDraft.current) event.preventDefault(); }}
                  onClick={goCheckout}
                  disabled={
                    pendingVariant || selected.size === 0 ||
                    busyId !== null ||
                    needsReconcile ||
                    loading || purchaseLimitExceeded || invalidSelection || selectionUnavailable || subtotal === null || !Number.isSafeInteger(subtotal)
                  }
                >
                  Mua hàng
                </button>
              </div>
            </div>
          </div>

          {confirmRemoval && (
            <Modal label="Xóa sản phẩm đã chọn" onClose={() => setConfirmRemoval(false)}>
              <h2 tabIndex={-1}>Xóa {selectedRows.length} dòng hàng khỏi giỏ?</h2>
              <p>Bạn sẽ xóa {selectedQuantity} sản phẩm đã chọn.</p>
              <div className="ui-actions justify-end">
                <UiButton variant="secondary" onClick={() => setConfirmRemoval(false)}>Giữ lại</UiButton>
                <UiButton variant="danger" onClick={() => {
                  setConfirmRemoval(false);
                  void removeItems(selectedRows);
                }}>Xóa khỏi giỏ</UiButton>
              </div>
            </Modal>
          )}
          {/* Shopee-style Voucher Modal */}
          {voucherModalOpen && selectedRows.length > 0 && (
            <VoucherPicker
              storeId={typeof voucherModalOpen === "string" ? voucherModalOpen : undefined}
              storeIds={Array.from(new Set(selectedRows.map((it) => it.store_id)))}
              selection={{ cart_item_ids: selectedRows.map(item => item.id), mode: manualVouchers ? "MANUAL" : "AUTO" }}
              initialVouchers={pickedVouchers}
              onClose={() => setVoucherModalOpen(false)}
              onPick={handleVoucherPick}
            />
          )}
        </div>
      )}
    </div>
  );
};

export default CartPage;
