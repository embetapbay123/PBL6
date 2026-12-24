import { StorePausedNotice, useStoreOpening } from "../../components/StorePausedNotice";
import { ProductReviews } from "./ProductReviews";
import { MAX_PURCHASE_QUANTITY } from "./checkout-intent";
import { Button as UiButton } from "../../components/ui/Button";
import { StarRating } from "../../components/StarRating";
import { ProductImage } from "../../components/ProductImage";
import { useFavorite } from "./favorite-state";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useParams, Link, useNavigate, useLocation } from "react-router-dom";
import { callOperation } from "../../api/operations";
import type { OperationOutputs } from "../../api/operations.generated";
import { ApiError } from "../../api/client";
import { useAuth } from "../../api/auth-context";
import { ErrorView, Loading } from "../../bootstrap/components";
import { CustomerRecommendations } from "./CustomerRecommendations";
import { useStoreVouchers } from "./useStoreVouchers";
import { ShopVoucherChips, ShopVoucherColumn } from "./ShopVouchers";
import { ArrowUpRight, ChevronRight, Shirt, ImageOff, ShoppingCart, Zap, Minus, Plus, Heart, Truck, RotateCcw } from "lucide-react";
import "../../components/customer/virtual-try-on.css";

import { useQueryClient } from "@tanstack/react-query";
import { ContactStoreButton } from "./ContactStoreButton";
import {
  isBuyNow,
  saveBuyNow,
  variantLabel,
  ownsCheckoutState,
} from "./checkout-intent";
import { rememberAuthReturn } from "./auth/auth-return";
import { StoreLabel } from "../../live/StoreLabel";
import {
  availableUnits,
  variantCanOrder,
  variantAxisDescription,
} from "../../components/variant-availability";
import { VariantPicker } from "../../components/VariantPicker";
import { Modal } from "../../components/Modal";
import { useQuery } from "@tanstack/react-query";

type Product = OperationOutputs["getProduct"];
const VirtualTryOnModal = lazy(() => import("../../components/customer/VirtualTryOnModal"));
// Virtual try-on has not passed acceptance with real generated images; enable only with VITE_TRY_ON_ENABLED=1.
const TRY_ON_VISIBLE = import.meta.env.VITE_TRY_ON_ENABLED === "1";

export function ProductDetail() {
  const { id } = useParams<{ id: string }>();
  const { session } = useAuth();
  const customer = !!session?.context?.roles.includes("CUSTOMER");
  const navigate = useNavigate();
  const location = useLocation();
  const returnTo =
    (location.state as { from?: string } | null)?.from ||
    (() => {
      try {
        return sessionStorage.getItem("lastMarketplaceSearch") || "/";
      } catch {
        return "/";
      }
    })();
  const cache = useQueryClient();
  const [product, setProduct] = useState<Product>();
  const [partial, setPartial] = useState<Record<string, unknown>>({});
  const [variantId, setVariantId] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [quantityCapped, setQuantityCapped] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [success, setSuccess] = useState<string>();
  const rememberedQuantities = useRef(new Map<string, number>());
  const [uncertain, setUncertain] = useState(false);
  const favorite = useFavorite(id ?? ""),
    favoriteSaved = favorite.saved,
    favoriteBusy = favorite.busy || favorite.loading || !favorite.ready;
  const [favoriteError, setFavoriteError] = useState<unknown>();
  const [retry, setRetry] = useState(0);
  const [imageIndex, setImageIndex] = useState(0);
  const [zoom, setZoom] = useState(false);
  const [tryOnOpen, setTryOnOpen] = useState(false);
  const swipeStart = useRef<{ x: number; y: number } | null>(null);
  const inFlight = useRef(false);
  const generation = useRef(0),
    availabilityFlight = useRef(false);
  const [choiceMissing, setChoiceMissing] = useState(false);
  const [checkingStock, setCheckingStock] = useState(false),
    [stockError, setStockError] = useState<unknown>();
  const [storeProductIds, setStoreProductIds] = useState<string[]>([]);
  const storeId = product?.id === id ? product?.store_id : undefined;
  const shop = useQuery({
    queryKey: ["public-store", storeId], enabled: !!storeId, retry: false,
    queryFn: () => callOperation("getPublicStore", { path: { id: storeId! } }),
  });
  const shopProducts = useQuery({
    queryKey: ["storefront-overview", storeId], enabled: !!storeId, retry: false, staleTime: 60_000,
    queryFn: ({ signal }) => callOperation("listStoreProducts", {
      path: { id: storeId! }, query: { page: 1, size: 4, sort: "rating", include_categories: true },
    }, { signal }),
  });
  const storeVouchers = useStoreVouchers(storeId);


  useEffect(() => {
    let active = true;
    const current = ++generation.current;
    availabilityFlight.current = false;
    setCheckingStock(false);
    setStockError(undefined);
    setLoading(true);
    setProduct(undefined);
    setVariantId("");
    setQuantity(1);
    setQuantityCapped(null);
    resumedAdd.current = false;
    setPartial({});
    setImageIndex(0);
    setTryOnOpen(false);
    setError(undefined);
    setSuccess(undefined);
    setUncertain(false);
    setFavoriteError(undefined);
    setStoreProductIds([]);
    if (!id) {
      setLoading(false);
      return;
    }
    callOperation("getProduct", { path: { id } })
      .then((value) => {
        if (!active) return;
        setProduct(value);
        const variants =
          value.variants?.filter(
            (item) => item.id && item.status === "ACTIVE",
          ) ?? [];
        const intent = (location.state as { buyNow?: unknown } | null)?.buyNow;
        const route = location.state as { checkoutUserId?: unknown } | null;
        const remembered =
          (!route?.checkoutUserId ||
            ownsCheckoutState(session?.context?.user_id, route)) &&
          isBuyNow(intent) &&
          intent.product_id === id &&
          variants.some((v) => v.id === intent.variant_id)
            ? intent
            : undefined;
        const orderable = variants.filter(variantCanOrder);
        const searchParams = new URLSearchParams(location.search);
        const requestedVariantId =
          searchParams.get("variant") ??
          searchParams.get("variant_id") ??
          (location.state as { variant_id?: string } | null)?.variant_id;

        let minFilter: number | undefined;
        let maxFilter: number | undefined;
        try {
          const returnUrl = new URL(returnTo, window.location.origin);
          const minStr = returnUrl.searchParams.get("min");
          const maxStr = returnUrl.searchParams.get("max");
          if (minStr && !isNaN(Number(minStr))) minFilter = Number(minStr);
          if (maxStr && !isNaN(Number(maxStr))) maxFilter = Number(maxStr);
        } catch {
          /* ignore */
        }
        const inRangeOrderable =
          minFilter !== undefined || maxFilter !== undefined
            ? orderable.filter(
                (v) =>
                  (minFilter === undefined || v.price_vnd >= minFilter) &&
                  (maxFilter === undefined || v.price_vnd <= maxFilter),
              )
            : [];

        const targetVariant =
          (requestedVariantId
            ? variants.find((v) => v.id === requestedVariantId)
            : undefined) ??
          inRangeOrderable.find((item) => item.is_default) ??
          inRangeOrderable[0] ??
          orderable.find((item) => item.is_default) ??
          orderable[0] ??
          variants[0];

        setVariantId(
          remembered?.variant_id ?? targetVariant?.id ?? "",
        );
        if (remembered) setQuantity(remembered.quantity);
        else if (targetVariant?.id) setQuantity(rememberedQuantities.current.get(targetVariant.id) ?? 1);
      })
      .catch((value) => {
        if (active) setError(value);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      if (generation.current === current) generation.current++;
    };
  // The URL and entry state also track local selection changes. They must not reset
  // the editor or start another product request when a quantity or size changes.
  }, [id, retry]);

  const variant = product?.variants?.find((item) => item.id === variantId);
  useEffect(() => setChoiceMissing(false), [id, variantId]);
  const matching = !variant && Object.keys(partial).length
    ? product?.variants?.filter(row => variantCanOrder(row) && Object.entries(partial).every(
        ([axis, value]) => String(row.variant_values[axis]) === String(value))) ?? []
    : [];
  const previewId = variantId || matching.find(row => product?.images?.some(image => image.variant_id === row.id))?.id;
  const prices = (matching.length || variant ? matching : product?.variants?.filter(variantCanOrder) ?? []).map(row => row.price_vnd);
  const images = (product?.images ?? []).filter(
    (image, index, all) =>
      all.findIndex((item) => item.image_url === image.image_url) === index,
  );
  const taxonomy = useQuery({
    queryKey: ["catalog-types"],
    enabled: !!product,
    queryFn: () =>
      callOperation("listProductTypes", { query: { page: 1, size: 100 } }),
  });
  const productType = taxonomy.data?.items.find(
    (type) => type.id === product?.product_type_id,
  );
  const tryOnCategory = /\b(ao|quan|shirt|pants|jeans|hoodie|trousers|jacket)\b/.test(
    `${productType?.name ?? ""} ${product?.title ?? ""}`.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(),
  );
  const definitions =
    taxonomy.data?.items.find((type) => type.id === product?.product_type_id)
      ?.attribute_definitions ?? [];
  const formatAttributeValue = (value: unknown): string => {
    if (value == null) return "—";
    if (typeof value !== "object") return String(value);
    if (Array.isArray(value)) return value.map(formatAttributeValue).join(", ");
    const obj = value as Record<string, unknown>;
    if (typeof obj.label === "string" && obj.label.trim()) return obj.label;
    if (typeof obj.name === "string" && obj.name.trim()) return obj.name;
    if (typeof obj.value === "string" && obj.value.trim()) return obj.value;
    return Object.entries(obj)
      .map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`)
      .join("; ");
  };
  const attributeName = (key: string) =>
    definitions.find((d) => d.code === key)?.name ??
    (
      {
        color: "Màu sắc",
        size: "Kích cỡ",
        material: "Chất liệu",
        dimensions: "Quy cách",
        care: "Bảo quản",
        brand: "Thương hiệu",
      } as Record<string, string>
    )[key] ??
    key.replaceAll("_", " ");
  useEffect(() => {
    if (!previewId) return;
    const associated = product?.images?.find(
      (image) => image.variant_id === previewId,
    );
    if (associated) {
      const index = images.findIndex(
        (image) => image.image_url === associated.image_url,
      );
      if (index >= 0) setImageIndex(index);
    }
  }, [previewId, product?.id]);
  const stock = availableUnits(variant),
    maximum = Math.min(MAX_PURCHASE_QUANTITY, stock ?? MAX_PURCHASE_QUANTITY),
    tooMany = quantity > maximum;
  // Preserve the chosen quantity on a live read. A reduced limit blocks checkout.
  const [canRefresh, setCanRefresh] = useState(false);
  useEffect(() => {
    setCanRefresh(false);
    const timer = window.setTimeout(() => setCanRefresh(true), 60_000);
    return () => window.clearTimeout(timer);
  }, [id]);
  const available =
    product?.id === id &&
    product?.status === "ACTIVE" &&
    !!variant?.id &&
    variant.status === "ACTIVE" &&
    stock !== 0;
  const canSubmit =
    available && !tooMany && !checkingStock && stockError === undefined;
  const shopPaused = !!useStoreOpening(product?.store_id)?.paused;
  /** Buying stays pressable without a choice, and then points at what is missing. */
  const needsChoice = product?.status === "ACTIVE" && !variant && !!product.variants?.some(variantCanOrder);
  async function refreshAvailability() {
    if (!id || availabilityFlight.current || busy) return;
    const current = generation.current;
    availabilityFlight.current = true;
    setCheckingStock(true);
    setStockError(undefined);
    try {
      const fresh = await callOperation("getProduct", { path: { id } });
      if (generation.current === current) {
        setQuantityCapped(null);
        setProduct(fresh);
        cache.setQueryData(["product", id], fresh);
      }
    } catch (error) {
      if (generation.current === current) setStockError(error);
    } finally {
      if (generation.current === current) {
        availabilityFlight.current = false;
        setCheckingStock(false);
      }
    }
  }

  function saveSelection(nextId: string, units: number) {
    if (!id) return;
    const params = new URLSearchParams(location.search);
    params.delete("variant_id");
    if (nextId) params.set("variant", nextId);
    else params.delete("variant");
    const {addToCart, buyNow, variant_id, ...rest} = location.state ?? {};
    if (nextId) rememberedQuantities.current.set(nextId, units);
    navigate({pathname: location.pathname, search: params.toString(), hash: location.hash}, {
      replace: true, preventScrollReset: true,
      state: {...rest, ...(nextId && {buyNow: {product_id:id,variant_id:nextId,quantity:units}})},
    });
  }
  function chooseQuantity(next: number) {
    setSuccess(undefined);
    setQuantityCapped(next > maximum ? next : null);
    const units = Math.min(maximum, next);
    setQuantity(units);
    saveSelection(variantId, units);
  }
  function chooseVariant(next: string, values: Record<string, unknown> = {}) {
    setPartial(values);
    setStockError(undefined);
    setSuccess(undefined);
    if (variantId) rememberedQuantities.current.set(variantId,quantity);
    const nextVariant=product?.variants?.find(v=>v.id===next);
    const limit=availableUnits(nextVariant);
    const units=Math.min(rememberedQuantities.current.get(next) ?? quantity, limit || MAX_PURCHASE_QUANTITY);
    setQuantityCapped(null);
    setQuantity(units);
    setVariantId(next);
    saveSelection(next,units);
  }

  // D-12: finish the add-to-cart the shopper started before signing in, once.
  const resumedAdd = useRef(false);
  useEffect(() => {
    const state = location.state as { addToCart?: boolean; buyNow?: unknown } | null;
    if (!state?.addToCart || resumedAdd.current || !session || !customer || product?.id !== id || !product) return;
    if (!isBuyNow(state.buyNow) || state.buyNow.product_id !== id) return;
    resumedAdd.current = true;
    const line = state.buyNow;
    saveSelection(line.variant_id,line.quantity);
    const chosen = product.variants?.find(v => v.id === line.variant_id);
    if (!chosen || !variantCanOrder(chosen) || (availableUnits(chosen) ?? Infinity) < line.quantity) {
      setError(new Error("Phân loại vừa chọn không đủ hàng. Hãy kiểm tra lại số lượng."));
      return;
    }
    setBusy(true);
    inFlight.current=true;
    void callOperation("addCartItem", { body: line })
      .then(async () => {
        setSuccess(variantLabel(chosen.variant_values) + " × " + line.quantity);
        await cache.invalidateQueries({ queryKey: ["cart-summary"] });
      })
      .catch(error => {
        setError(error);
        if (!(error instanceof ApiError) || !error.status || error.status === 408 || error.status >= 500) setUncertain(true);
      })
      .finally(()=>{inFlight.current=false;setBusy(false);});
  }, [location.state, location.pathname, location.search, session, customer, product, id, navigate, cache]);
  const add = async (buyNow = false) => {
    if (
      !canSubmit ||
      !session ||
      !customer ||
      inFlight.current ||
      uncertain ||
      !product?.id ||
      !variant?.id
    )
      return;
    inFlight.current = true;
    setBusy(true);
    setError(undefined);
    setSuccess(undefined);
    try {
      if (buyNow) {
        const intent = {
          product_id: product.id,
          variant_id: variant.id,
          quantity,
        };
        const state = saveBuyNow(session.context!.user_id, intent);
        navigate("/checkout", { state });
        return;
      }
      const result = await callOperation("addCartItem", {
        body: { product_id: product.id, variant_id: variant.id, quantity },
      });
      setSuccess(variantLabel(variant.variant_values) + " × " + quantity);
      cache.setQueryData(["product", product.id], product);
      await cache.invalidateQueries({ queryKey: ["cart-summary"] });
    } catch (value) {
      setError(value);
      if (
        !(value instanceof ApiError) ||
        value.status === 0 ||
        value.status === 408 ||
        value.status >= 500
      )
        setUncertain(true);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };
  const addFavorite = async () => {
    if (!id || favoriteBusy) return;
    setFavoriteError(undefined);
    try {
      await favorite.toggle();
    } catch (value) {
      setFavoriteError(value);
    }
  };

  if (loading || (product && product.id !== id)) return <Loading />;
  if (!product)
    return (
      <section className="boot-card">
        {error instanceof ApiError && error.status === 404 && (
          <h1>404 - Không tìm thấy sản phẩm</h1>
        )}
        {error != null && (
          <ErrorView
            error={error}
            onRetry={() => setRetry((value) => value + 1)}
          />
        )}
        <Link to={returnTo}>Quay lại</Link>
      </section>
    );
  const hasStock = product.variants?.some(variantCanOrder);
  const attributes = Object.entries({
    ...product.attributes,
    ...Object.fromEntries(Object.entries(variant?.variant_values ?? {}).filter(([key]) => key !== "_display_name")),
  });

  return (
    <section className="product-detail-page">
      <div className="product-page-top">
      <nav className="product-breadcrumb" aria-label="Đường dẫn sản phẩm">
        <Link to="/">Sản phẩm</Link>
        {productType?.category_id && (
          <>
            <ChevronRight size={14} aria-hidden="true" />
            <Link to={"/?category=" + productType.category_id}>
              {productType.name}
            </Link>
          </>
        )}
        <ChevronRight size={14} aria-hidden="true" />
        <span aria-current="page">{product.title}</span>
      </nav>
      <Link className="product-back" to={returnTo}>Quay lại</Link>
      </div>
      <div className="market-detail-columns boot-card mt-5">
        <div>
          <div className="market-detail-image">
            <div className="product-gallery-main">
              <ProductImage
                src={images[imageIndex]?.image_url}
                alt={product.title}
                name={product.title}
                retry
              />
              <button
                type="button"
                className="product-gallery-zoom"
                disabled={!images.length}
                onClick={() => setZoom(true)}
                aria-label={"Phóng to ảnh " + product.title}
              >
                Phóng to
              </button>
            </div>
          </div>
          {images.length > 1 && <div className="market-detail-thumbnails">
            {images.map((image, index) => (
              <button
                className="market-image-thumb"
                key={image.id ?? image.image_url}
                aria-label={"Xem ảnh " + (index + 1)}
                aria-pressed={imageIndex === index}
                onClick={() => setImageIndex(index)}
              >
                <ProductImage
                  src={image.image_url}
                  alt=""
                  name={"Ảnh " + (index + 1)}
                />
              </button>
            ))}
          </div>}
          {session?.context?.roles.includes("CUSTOMER") && (
            <div className="purchase-secondary-actions">
              <UiButton
                variant="secondary"
                type="button"
                aria-pressed={favoriteSaved}
                disabled={favoriteBusy}
                onClick={() => void addFavorite()}
              >
                <Heart size={16} />
                {favoriteSaved
                  ? "Bỏ yêu thích"
                  : favoriteBusy
                    ? "Đang lưu…"
                    : "Lưu yêu thích"}
              </UiButton>
            </div>
          )}
        </div>
        <div className="product-buy-panel">
          <h1>{product.title}</h1>
          <div className="product-facts">
            {product.status !== "ACTIVE" && <span className="market-badge">{product.status}</span>}
            {product.review_summary && (product.review_summary.count ?
              <a href="#reviews" className="product-rating-summary">
                <StarRating rating={product.review_summary.average} count={product.review_summary.count} split/>
              </a> : <span>Chưa có đánh giá</span>)}
            <span>{product.sold_count?.toLocaleString("vi-VN") ?? 0} đã bán</span>
          </div>
          {(variant || prices.length > 0) && (
            <p className="market-detail-price">
              {variant
                ? variant.price_vnd.toLocaleString("vi-VN") + "₫"
                : Math.min(...prices).toLocaleString("vi-VN") +
                  (Math.max(...prices) !== Math.min(...prices) ? "₫ - " + Math.max(...prices).toLocaleString("vi-VN") : "") + "₫"}
            </p>
          )}
          {!available && stock !== 0 && (variantId || (product?.variants?.length ?? 0) <= 1) && (
            <p>Sản phẩm hoặc phân loại này hiện không được bán.</p>
          )}
          {stockError !== undefined && <ErrorView error={stockError} />}
          {tooMany && stock !== 0 && (
            <p role="alert" className="text-xs text-rose-600 font-medium">
              Số lượng đã chọn vượt quá số lượng còn lại trong kho.
            </p>
          )}
          <dl className="product-policy-summary">
            {storeVouchers.length > 0 && <div>
              <dt>Mã giảm giá của Shop</dt>
              <dd><ShopVoucherChips vouchers={storeVouchers} /></dd>
            </div>}
            <div>
              <dt>Vận chuyển</dt>
              <dd><Truck size={16} aria-hidden="true" />{shop.data ? "Phí giao " + shop.data.shipping_fee_vnd.toLocaleString("vi-VN") + "₫ · Giao toàn quốc" : "Giao toàn quốc · Phí tính khi thanh toán"}</dd>
            </div>
            <div>
              <dt>Đổi trả</dt>
              <dd><RotateCcw size={16} aria-hidden="true" />Trong 7 ngày theo chính sách Shop và sàn</dd>
            </div>
          </dl>
          <div className={"product-choice" + (choiceMissing ? " is-missing" : "")}>
          <VariantPicker
            productTitle={product.title}
            images={product.images}
            variants={product.variants ?? []}
            axes={product.variant_axes}
            value={variantId}
            disabled={busy || checkingStock}
            onChange={chooseVariant}
          />

          {TRY_ON_VISIBLE && tryOnCategory && product.status === "ACTIVE" && variant?.status === "ACTIVE" && (
            <button type="button" className="product-try-on-entry" onClick={() => setTryOnOpen(true)}>
              <Shirt size={22} aria-hidden="true" />
              <span><strong>Thử với ảnh của bạn</strong><small>Xem cách phối trước khi chọn mua</small></span>
              <ArrowUpRight size={17} aria-hidden="true" />
            </button>
          )}
          {(hasStock || variant) && <div className="purchase-quantity-row">
            {hasStock && <><label htmlFor="purchase-quantity">Số lượng</label>
            <div className="cart-qty-control purchase-quantity-control">
              <button
                type="button"
                aria-label="Giảm số lượng"
                disabled={!available || busy || quantity <= 1}
                onClick={() => chooseQuantity(Math.max(1, quantity - 1))}
              >
                −
              </button>
              <input
                id="purchase-quantity"
                type="number"
                min={1}
                max={maximum}
                value={quantity}
                disabled={!available || busy}
                onChange={(event) => {
                  const typed = Math.max(1, Number.parseInt(event.target.value, 10) || 1);
                  chooseQuantity(typed);
                }}
              />
              <button
                type="button"
                aria-label="Tăng số lượng"
                disabled={!available || busy || quantity >= (maximum)}
                onClick={() => chooseQuantity(quantity + 1)}
              >
                +
              </button>
            </div></>}
            {!variant && hasStock && <div className="product-stock-bar">CÒN HÀNG</div>}
            {variant && <div className="product-stock-bar" role="status">
              <span>
                {stock === 0
                  ? "Hết hàng"
                  : stock !== undefined
                    ? stock.toLocaleString("vi-VN") + " sản phẩm có sẵn"
                    : "Đang kiểm tra tồn kho"}
              </span>
              {(stock === undefined || canRefresh || stockError !== undefined) && (
                <button
                  type="button"
                  aria-label="Kiểm tra lại giá và tồn"
                  disabled={busy || checkingStock}
                  onClick={() => void refreshAvailability()}
                >
                  {checkingStock ? "Đang cập nhật…" : "Kiểm tra"}
                </button>
              )}
            </div>}
          </div>}
          {choiceMissing && <p role="alert" className="product-choice-error">Vui lòng chọn Phân loại hàng</p>}
          </div>
          {quantityCapped !== null && (
            <p className="purchase-hint" role="status">
              {stock !== undefined && stock < MAX_PURCHASE_QUANTITY
                ? `Chỉ còn ${maximum} sản phẩm.`
                : `Mỗi lần mua tối đa ${maximum} sản phẩm.`} Đã đổi số lượng từ {quantityCapped} thành {maximum}.
            </p>
          )}
          {session && (!canSubmit || !customer) && !(customer && hasStock && !variant) && (
            <p className="purchase-hint">
              {!customer
                ? "Mua hàng cần tài khoản khách hàng."
                : !hasStock ? "Sản phẩm tạm hết hàng."
                : stock === 0
                    ? "Phân loại này đã hết hàng. Hãy chọn phân loại còn hàng."
                    : "Chọn số lượng phù hợp với hàng còn sẵn để tiếp tục."}
            </p>
          )}
          <StorePausedNotice storeId={product.store_id} />
          <div className="purchase-actions">
            {session ? (
              <>
                <div className="ui-actions">
                  <UiButton
                    variant="secondary"
                    type="submit"
                    disabled={(!canSubmit && !needsChoice) || busy || uncertain || !customer || shopPaused}
                    onClick={() => needsChoice ? setChoiceMissing(true) : void add()}
                  >
                    <ShoppingCart size={19} />
                    {busy ? "Đang xử lý…" : "Thêm vào giỏ hàng"}
                  </UiButton>
                  <UiButton
                    variant="primary"
                    type="submit"
                    disabled={(!canSubmit && !needsChoice) || busy || uncertain || !customer || shopPaused}
                    onClick={() => needsChoice ? setChoiceMissing(true) : void add(true)}
                  >
                    <Zap size={18} />
                    {busy ? "Đang xử lý…" : "Mua ngay"}
                  </UiButton>
                </div>
              </>
            ) : shopPaused ? null : canSubmit ? (
              <>
                <Link
                  aria-label="Đăng nhập để thêm vào giỏ hàng"
                  className="ui-button ui-button-secondary"
                  to="/login"
                  onClick={() =>
                    rememberAuthReturn("/products/" + id, {
                      addToCart: true,
                      buyNow: {
                        product_id: id,
                        variant_id: variantId,
                        quantity,
                      },
                    })
                  }
                >
                  Thêm vào giỏ hàng
                </Link>
                <Link
                  aria-label="Đăng nhập để mua ngay"
                  className="ui-button ui-button-primary"
                  to="/login"
                  onClick={() =>
                    rememberAuthReturn("/products/" + id, {
                      buyNow: {
                        product_id: id,
                        variant_id: variantId,
                        quantity,
                      },
                    })
                  }
                >
                  Mua ngay
                </Link>
              </>
            ) : (
              <p>{hasStock ? "Chọn phân loại và số lượng còn khả dụng trước khi tiếp tục." : "Sản phẩm tạm hết hàng."}</p>
            )}
          </div>
          {uncertain && (
            <p>
              Chưa xác định kết quả. <Link to="/cart">Kiểm tra giỏ hàng</Link>{" "}
              trước khi thêm lại.
            </p>
          )}
          {success && <p role="status"><span>Đã thêm sản phẩm vào giỏ hàng.</span> {success} · <Link to="/cart">Xem giỏ</Link></p>}
          {(favoriteError ?? favorite.error) != null && (
            <ErrorView
              error={favoriteError ?? favorite.error}
              onRetry={() => void favorite.retry()}
            />
          )}
          {error != null && <ErrorView error={error} />}
        </div>
      </div>
      {product.store_id && (
        <section className="product-shop-strip" aria-label="Gian hàng">
          <StoreLabel id={product.store_id} iconSize={34} />
          <div className="product-store-actions">
            <ContactStoreButton storeId={product.store_id} product={product.id ? { id: product.id, title: product.title } : undefined} />
            <Link className="ui-button ui-button-secondary" to={"/stores/" + product.store_id}>Xem shop</Link>
          </div>
          <dl className="product-shop-facts">
            {shopProducts.data && <div><dt>Sản phẩm</dt><dd>{shopProducts.data.total.toLocaleString("vi-VN")}</dd></div>}
            {shop.data && <div><dt>Phí giao hàng</dt><dd>{shop.data.shipping_fee_vnd.toLocaleString("vi-VN")}₫</dd></div>}
          </dl>
        </section>
      )}
      <div className="product-lower">
      <div className="product-lower-main">
      <div className="product-information-grid" style={{gridTemplateColumns:"1fr"}}>
        <section className="boot-card">
          <div className="product-attributes">
            <h2>Chi tiết sản phẩm</h2>
            <dl>
              {productType && <div><dt>Danh mục</dt><dd className="product-attribute-path">
                <Link to="/">Sản phẩm</Link><ChevronRight size={14} aria-hidden="true" />
                <Link to={"/?category=" + productType.category_id}>{productType.name}</Link>
              </dd></div>}
              {attributes.map(([key, value]) => (
                <div key={key}>
                  <dt>{attributeName(key)}</dt>
                  <dd>
                    {formatAttributeValue(value)}
                  </dd>
                </div>
              ))}
              {stock !== undefined && <div><dt>Kho</dt><dd>{stock.toLocaleString("vi-VN")}</dd></div>}
            </dl>
          </div>
        </section>
        <section className="boot-card product-description">
          <h2>Mô tả sản phẩm</h2>
          <p>
            {product.description ??
              "Gian hàng chưa bổ sung mô tả cho sản phẩm này."}
          </p>
        </section>
      </div>
      {product.id && <ProductReviews productId={product.id} summary={product.review_summary} />}
      </div>
      {product.store_id && product.id && (
        <aside className="product-lower-side">
        <ShopVoucherColumn vouchers={storeVouchers} />
        <StoreProductsSection
          storeId={product.store_id}
          currentProductId={product.id}
          returnTo={returnTo}
          onLoadedIds={setStoreProductIds}
        />
        </aside>
      )}
      </div>
      {TRY_ON_VISIBLE && tryOnOpen && (
        <Suspense fallback={null}>
          <VirtualTryOnModal
            key={`${session?.context?.user_id ?? "guest"}:${session?.context?.token_version ?? ""}:${session?.context?.roles.join(",") ?? ""}:${product.id}:${variant?.id}`}
            product={product}
            selectedVariant={variant}
            onClose={() => setTryOnOpen(false)}
            canAddToCart={canSubmit && !busy && !uncertain && customer}
            onAddToCart={() => { setTryOnOpen(false); void add(); }}
          />
        </Suspense>
      )}
      {zoom && (
        <Modal
          label={"Ảnh sản phẩm " + product.title}
          onClose={() => setZoom(false)}
        >
          <div
            className="product-image-viewer"
            onTouchStart={(e) => {
              swipeStart.current =
                e.touches.length === 1
                  ? { x: e.touches[0].clientX, y: e.touches[0].clientY }
                  : null;
            }}
            onTouchEnd={(e) => {
              const start = swipeStart.current;
              swipeStart.current = null;
              if (!start || e.changedTouches.length !== 1 || images.length < 2)
                return;
              const dx = e.changedTouches[0].clientX - start.x,
                dy = e.changedTouches[0].clientY - start.y;
              if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5)
                setImageIndex(
                  (index) =>
                    (index + (dx < 0 ? 1 : images.length - 1)) % images.length,
                );
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowRight") {
                event.preventDefault();
                setImageIndex(
                  (index) => (index + 1) % Math.max(images.length, 1),
                );
              }
              if (event.key === "ArrowLeft") {
                event.preventDefault();
                setImageIndex(
                  (index) =>
                    (index + images.length - 1) % Math.max(images.length, 1),
                );
              }
            }}
          >
            <div className="product-viewer-toolbar">
              <span>
                {imageIndex + 1} / {images.length || 1}
              </span>
              <button type="button" onClick={() => setZoom(false)}>
                Đóng ảnh
              </button>
            </div>
            <ProductImage
              src={images[imageIndex]?.image_url}
              alt={product.title}
              name={product.title}
              retry
            />
            {images.length > 1 && (
              <div className="ui-actions">
                <button
                  type="button"
                  aria-label="Ảnh trước"
                  onClick={() =>
                    setImageIndex(
                      (index) => (index + images.length - 1) % images.length,
                    )
                  }
                >
                  ←
                </button>
                <button
                  type="button"
                  aria-label="Ảnh tiếp theo"
                  onClick={() =>
                    setImageIndex((index) => (index + 1) % images.length)
                  }
                >
                  →
                </button>
              </div>
            )}
          </div>
        </Modal>
      )}

      {product?.id && (
        <CustomerRecommendations
          productId={product.id}
          excludeIds={Array.from(new Set([product.id, ...storeProductIds]))}
        />
      )}
    </section>
  );
}

function StoreProductsSection({
  storeId,
  currentProductId,
  returnTo,
  onLoadedIds,
}: {
  storeId: string;
  currentProductId: string;
  returnTo?: string;
  onLoadedIds?: (ids: string[]) => void;
}) {
  const products = useQuery({
    queryKey: ["store-products", storeId, "related"],
    staleTime: 60000,
    queryFn: () =>
      callOperation("listStoreProducts", {
        path: { id: storeId },
        query: { page: 1, size: 7 },
      }),
  });
  useEffect(() => {
    if (products.data?.items) {
      const ids = products.data.items
        .map((p) => p.id)
        .filter((id): id is string => typeof id === "string");
      onLoadedIds?.(ids);
    }
  }, [products.data?.items, onLoadedIds]);
  const items = (products.data?.items ?? []).filter(
    (p) => p.id !== currentProductId,
  ).sort((a,b) => Number(!!b.variants?.some(variantCanOrder)) - Number(!!a.variants?.some(variantCanOrder)));
  if (products.error)
    return (
      <section>
        <h3>Sản phẩm khác của Shop</h3>
        <ErrorView
          error={products.error}
          onRetry={() => void products.refetch()}
        />
      </section>
    );
  if (!items.length) return null;

  return (
    <div className="store-related">
      <h3>Sản phẩm khác của Shop</h3>
      <div className="store-related-grid">
        {items.slice(0, 6).map((p) => (
          <Link
            key={p.id}
            to={`/products/${p.id}`} state={{ from: returnTo }}
            className="store-related-card"
          >
            {p.images?.[0]?.image_url ? (
              <img
                src={p.images[0].image_url}
                alt={p.title}
                loading="lazy"
              />
            ) : (
              <div className="store-related-empty">
                <ImageOff size={24} />
              </div>
            )}
            <h4>{p.title}</h4>
            {!p.variants?.some(variantCanOrder) && <p>Tạm hết hàng</p>}
            {p.variants?.[0]?.price_vnd && (
              <p className="market-price">
                {p.variants[0].price_vnd.toLocaleString("vi-VN")}<small className="price-currency">₫</small>
              </p>
            )}
          </Link>
        ))}
      </div>
    </div>
  );
}
