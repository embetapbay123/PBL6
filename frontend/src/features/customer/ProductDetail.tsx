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
import { ArrowUpRight, Shirt, ImageOff, ShoppingCart, Zap, Minus, Plus, Heart, Truck, RotateCcw } from "lucide-react";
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
  const [checkingStock, setCheckingStock] = useState(false),
    [stockError, setStockError] = useState<unknown>();
  const [storeProductIds, setStoreProductIds] = useState<string[]>([]);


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
  const matching = !variant && Object.keys(partial).length
    ? product?.variants?.filter(row => variantCanOrder(row) && Object.entries(partial).every(
        ([axis, value]) => String(row.variant_values[axis]) === String(value))) ?? []
    : [];
  const previewId = variantId || matching.find(row => product?.images?.some(image => image.variant_id === row.id))?.id;
  const prices = matching.map(row => row.price_vnd);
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
        <Link to={returnTo}>Quay lại kết quả</Link>
      </section>
    );
  const hasStock = product.variants?.some(variantCanOrder);
  const attributes = Object.entries({
    ...product.attributes,
    ...Object.fromEntries(Object.entries(variant?.variant_values ?? {}).filter(([key]) => key !== "_display_name")),
  });

  return (
    <section className="product-detail-page">
      <nav className="product-breadcrumb" aria-label="Đường dẫn sản phẩm">
        <Link to="/">Sản phẩm</Link>
        {productType?.category_id && (
          <>
            <span aria-hidden="true">/</span>
            <Link to={"/?category=" + productType.category_id}>
              {productType.name}
            </Link>
          </>
        )}
        <span aria-hidden="true">/</span>
        <span aria-current="page">{product.title}</span>
      </nav>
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
                Xem ảnh lớn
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
        </div>
        <div className="product-buy-panel">
          <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "6px" }}>
            <span className="market-badge" style={{ margin: 0 }}>
              {product.status === "ACTIVE" ? "Đang bán" : product.status}
            </span>
            {product.review_summary && (product.review_summary.count ?
              <a href="#reviews" className="product-rating-summary" style={{margin:0}}>
                <StarRating rating={product.review_summary.average} count={product.review_summary.count}/>
              </a> : <span>Chưa có đánh giá</span>)}
            <span style={{ fontSize: "13px", color: "#64748b" }}>
              • Đã bán {product.sold_count?.toLocaleString("vi-VN") ?? 0}
            </span>
          </div>
          <h1>{product.title}</h1>
          <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", flexWrap: "wrap", gap: "8px", margin: "6px 0 8px" }}>
            {variant && (
              <p className="market-detail-price" style={{ margin: 0 }}>
                {variant.price_vnd.toLocaleString("vi-VN")} ₫
              </p>
            )}
            {!variant && prices.length > 0 && (
              <p className="market-detail-price" style={{ margin: 0 }}>
                {Math.min(...prices).toLocaleString("vi-VN")}
                {Math.max(...prices) !== Math.min(...prices) && " – " + Math.max(...prices).toLocaleString("vi-VN")} ₫
              </p>
            )}
            {variant && <div className="product-stock-bar flex items-center gap-2 text-xs text-slate-600" role="status" style={{ margin: 0 }}>
              <span>
                {stock === 0
                  ? "Hết hàng"
                  : stock !== undefined
                    ? "Còn " + stock.toLocaleString("vi-VN") + " sản phẩm"
                    : "Đang kiểm tra tồn kho"}
              </span>
              {(stock === undefined || canRefresh || stockError !== undefined) && (
                <button
                  type="button"
                  className="text-xs text-indigo-600 hover:underline p-0 border-0 bg-transparent cursor-pointer"
                  aria-label="Kiểm tra lại giá và tồn"
                  disabled={busy || checkingStock}
                  onClick={() => void refreshAvailability()}
                >
                  {checkingStock ? "Đang cập nhật…" : "Kiểm tra"}
                </button>
              )}
            </div>}
          </div>
          {!available && stock !== 0 && (variantId || (product?.variants?.length ?? 0) <= 1) && (
            <p>Sản phẩm hoặc phân loại này hiện không được bán.</p>
          )}
          {stockError !== undefined && <ErrorView error={stockError} />}
          {tooMany && stock !== 0 && (
            <p role="alert" className="text-xs text-rose-600 font-medium">
              Số lượng đã chọn vượt quá số lượng còn lại trong kho.
            </p>
          )}
          <VariantPicker
            productTitle={product.title}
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
          {hasStock && <div style={{ display: "flex", alignItems: "center", gap: "12px", margin: "8px 0 10px" }}>
            <label htmlFor="purchase-quantity" style={{ margin: 0, fontWeight: 500, fontSize: "13px" }}>Số lượng</label>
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
            </div>
          </div>}
          {quantityCapped !== null && (
            <p className="purchase-hint" role="status">
              {stock !== undefined && stock < MAX_PURCHASE_QUANTITY
                ? `Chỉ còn ${maximum} sản phẩm.`
                : `Mỗi lần mua tối đa ${maximum} sản phẩm.`} Đã đổi số lượng từ {quantityCapped} thành {maximum}.
            </p>
          )}
          {session && (!canSubmit || !customer) && (
            <p className="purchase-hint">
              {!customer
                ? "Mua hàng cần tài khoản khách hàng."
                : !hasStock ? "Sản phẩm tạm hết hàng."
                : !variant
                  ? "Chọn đủ phân loại trước khi mua."
                  : stock === 0
                    ? "Phân loại này đã hết hàng. Hãy chọn phân loại còn hàng."
                    : "Chọn số lượng phù hợp với hàng còn sẵn để tiếp tục."}
            </p>
          )}
          {!session && canSubmit && <p className="purchase-hint">Đăng nhập để tiếp tục</p>}
          <div className="purchase-actions">
            {session ? (
              <>
                <div className="ui-actions">
                  <UiButton
                    variant="secondary"
                    type="submit"
                    disabled={!canSubmit || busy || uncertain || !customer}
                    onClick={() => void add()}
                  >
                    <ShoppingCart size={19} />
                    {busy ? "Đang xử lý…" : "Thêm vào giỏ hàng"}
                  </UiButton>
                  <UiButton
                    variant="primary"
                    type="submit"
                    disabled={!canSubmit || busy || uncertain || !customer}
                    onClick={() => void add(true)}
                  >
                    <Zap size={18} />
                    {busy ? "Đang xử lý…" : "Mua ngay"}
                  </UiButton>
                </div>
              </>
            ) : canSubmit ? (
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
          {product.store_id && (
            <div className="product-store-actions mt-3 pt-3 border-t border-slate-100 flex items-center gap-2">
              <StoreLabel
                id={product.store_id}
                prefix="Gian hàng: "
                className="ui-button ui-button-secondary"
              />
              <ContactStoreButton storeId={product.store_id} product={product.id ? { id: product.id, title: product.title } : undefined} />
            </div>
          )}
          <div className="product-policy-summary mt-3 pt-3 border-t border-slate-100 text-xs text-slate-600 space-y-1.5">
            <div className="flex items-center gap-2">
              <Truck size={15} className="text-slate-500 shrink-0" />
              <span>Giao hàng toàn quốc · Phí vận chuyển hiển thị tại bước thanh toán</span>
            </div>
            <div className="flex items-center gap-2">
              <RotateCcw size={15} className="text-slate-500 shrink-0" />
              <span>Đổi trả linh hoạt trong 7 ngày theo chính sách gian hàng và sàn</span>
            </div>
          </div>
          {session?.context?.roles.includes("CUSTOMER") && (
            <div className="purchase-secondary-actions flex items-center justify-between text-xs text-slate-500 pt-2 border-t border-slate-100">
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
              </UiButton>{" "}
              <Link to="/customer/favorites" className="text-slate-500 hover:underline">Mục đã lưu →</Link>
            </div>
          )}
          {(favoriteError ?? favorite.error) != null && (
            <ErrorView
              error={favoriteError ?? favorite.error}
              onRetry={() => void favorite.retry()}
            />
          )}
          {error != null && <ErrorView error={error} />}
        </div>
      </div>
      <div className="product-information-grid" style={attributes.length ? undefined : {gridTemplateColumns:"1fr"}}>
        <section className="boot-card product-description">
          <h2>Mô tả sản phẩm</h2>
          <p>
            {product.description ??
              "Gian hàng chưa bổ sung mô tả cho sản phẩm này."}
          </p>
        </section>
        {attributes.length > 0 && <section className="boot-card">
          <div className="product-attributes">
            <h3>Thông số sản phẩm</h3>
            <dl>
              {attributes.map(([key, value]) => (
                <div className="flex gap-3" key={key}>
                  <dt>{attributeName(key)}</dt>
                  <dd>
                    {formatAttributeValue(value)}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </section>}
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

      {product?.id && <ProductReviews productId={product.id} />}
      {product?.store_id && product?.id && (
        <StoreProductsSection
          storeId={product.store_id}
          currentProductId={product.id}
          returnTo={returnTo}
          onLoadedIds={setStoreProductIds}
        />
      )}
      {product?.id && (
        <CustomerRecommendations
          productId={product.id}
          excludeIds={Array.from(new Set([product.id, ...storeProductIds]))}
        />
      )}

      <div className="mt-4 space-x-4">
        <Link to={returnTo}>Quay lại kết quả</Link>
      </div>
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
        query: { page: 1, size: 6 },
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
        <h3>Sản phẩm cùng gian hàng</h3>
        <ErrorView
          error={products.error}
          onRetry={() => void products.refetch()}
        />
      </section>
    );
  if (!items.length) return null;

  return (
    <div className="mt-8 border-t border-slate-100 pt-6">
      <h3 className="text-lg font-bold mb-4">Sản phẩm khác cùng gian hàng</h3>
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
        {items.slice(0, 4).map((p) => (
          <Link
            key={p.id}
            to={`/products/${p.id}`} state={{ from: returnTo }}
            className="boot-card block hover:shadow-md transition"
          >
            {p.images?.[0]?.image_url ? (
              <img
                src={p.images[0].image_url}
                alt={p.title}
                className="w-full aspect-square object-cover rounded mb-2"
              />
            ) : (
              <div className="w-full aspect-square bg-slate-100 flex items-center justify-center rounded mb-2 text-slate-400">
                <ImageOff size={24} />
              </div>
            )}
            <h4 className="font-medium text-sm line-clamp-2">{p.title}</h4>
            {!p.variants?.some(variantCanOrder) && <p>Tạm hết hàng</p>}
            {p.variants?.[0]?.price_vnd && (
              <p className="text-emerald-600 font-bold text-sm mt-1">
                {new Intl.NumberFormat("vi-VN", {
                  style: "currency",
                  currency: "VND",
                }).format(p.variants[0].price_vnd)}
              </p>
            )}
          </Link>
        ))}
      </div>
    </div>
  );
}
