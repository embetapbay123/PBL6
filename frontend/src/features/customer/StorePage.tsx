import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useParams, useSearchParams } from "react-router-dom";
import { ArrowDown, ArrowLeft, Package, Search, Store, Truck } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { StorePausedNotice } from "../../components/StorePausedNotice";
import { callOperation } from "../../api/operations";
import type { OperationInputs } from "../../api/operations.generated";
import { Empty, ErrorView, Loading, Pagination } from "../../bootstrap/components";
import { CatalogCard } from "../../live/CatalogCard";
import { ProductImage } from "../../components/ProductImage";
import { formatMoney } from "../../live/useLiveData";
import { ContactStoreButton } from "./ContactStoreButton";
import { StorefrontSections } from "./StorefrontSections";
import { useStoreVouchers } from "./useStoreVouchers";
import { voucherDate, voucherMoney, voucherTitle } from "../../components/VoucherTicket";
import "./store-page.css";

type Sort = NonNullable<OperationInputs["listStoreProducts"]["query"]["sort"]>;
const storeSorts: { value: Sort; label: string }[] = [
  { value: "title", label: "Mặc định" },
  { value: "newest", label: "Mới nhất" },
  { value: "best_selling", label: "Bán chạy" },
  { value: "rating", label: "Đánh giá cao" },
  { value: "price_asc", label: "Giá thấp đến cao" },
  { value: "price_desc", label: "Giá cao đến thấp" },
];

export function StorePage() {
  const { id = "" } = useParams<{ id: string }>();
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const query = params.get("q") ?? "";
  const category = params.get("category_id") ?? "";
  const sort = storeSorts.find(option => option.value === params.get("sort"))?.value ?? "title";
  const rawPage = Number(params.get("page"));
  const page = Number.isSafeInteger(rawPage) && rawPage >= 1 && rawPage <= 1000000 ? rawPage : 1;
  const showShelves = !query && !category && !params.has("sort") && page === 1;
  const [input, setInput] = useState(query);

  // A navigation submitted here can finish after the next keystroke.
  const submittedQuery = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (submittedQuery.current !== query) setInput(query);
    submittedQuery.current = undefined;
  }, [query]);
  useEffect(() => {
    try { sessionStorage.setItem("lastMarketplaceSearch", location.pathname + location.search); }
    catch { /* Storage is optional. */ }
  }, [location.pathname, location.search]);

  const update = (changes: Record<string, string>) => {
    if (changes.q !== undefined && changes.q !== query) submittedQuery.current = changes.q;
    setParams(current => {
      const next = new URLSearchParams(current);
      next.delete("page");
      for (const [key, value] of Object.entries(changes)) {
        if (value) next.set(key, value);
        else next.delete(key);
      }
      return next;
    });
  };
  useEffect(() => {
    if (input.trim() === query) return;
    const timer = setTimeout(() => update({ q: input.trim() }), 350);
    return () => clearTimeout(timer);
  }, [input, query, location.search]);
  const profile = useQuery({
    queryKey: ["public-store", id], enabled: !!id,
    queryFn: () => callOperation("getPublicStore", { path: { id } }),
  });
  const products = useQuery({
    queryKey: ["public-store-products", id, page, query, sort, category],
    enabled: !!profile.data,
    queryFn: ({ signal }) => callOperation("listStoreProducts", {
      path: { id },
      query: { page, size: 20, sort, ...(query ? { q: query } : {}), ...(category ? { category_id: category } : {}) },
    }, { signal }),
  });
  const storefront = useQuery({
    queryKey: ["public-storefront", id], enabled: !!profile.data && showShelves,
    queryFn: ({ signal }) => callOperation("getPublicStorefront", { path: { id } }, { signal }),
  });
  const overview = useQuery({
    queryKey: ["storefront-overview", id],
    enabled: !!profile.data,
    staleTime: 60_000,
    queryFn: ({ signal }) => callOperation("listStoreProducts", {
      path: { id }, query: { page: 1, size: 4, sort: "rating", include_categories: true },
    }, { signal }),
  });
  const storeVouchers = useStoreVouchers(id, !!profile.data);
  const [copiedCode, setCopiedCode] = useState("");
  const copyVoucher = async (code: string) => {
    // The code stays visible on the ticket when the browser blocks copying.
    try { await navigator.clipboard.writeText(code); setCopiedCode(code); } catch { setCopiedCode(""); }
  };
  const publishedStorefront = storefront.data?.content?.enabled ? storefront.data : undefined;
  const categories = overview.data?.categories ?? [];
  const coverProduct = overview.data?.items.find(product => product.images?.[0]?.image_url);
  const cover = coverProduct?.images?.[0]?.image_url;
  const name = profile.data?.name;
  const logo = profile.data?.logo_url;
  function categoryLink(categoryId: string) {
    const next = new URLSearchParams(params);
    next.delete("page");
    next.delete("q");
    if (categoryId) next.set("category_id", categoryId);
    else next.delete("category_id");
    return { pathname: location.pathname, search: next.toString(), hash: "#store-products" };
  }

  return (
    <section className="new-store-page storefront-page">
      <Link to="/" className="storefront-back"><ArrowLeft size={16} aria-hidden="true" /> Mua tiếp</Link>
      {profile.isLoading && <Loading />}
      {profile.error && <ErrorView error={profile.error} onRetry={() => void profile.refetch()} />}
      {profile.data && (
        <section className={cover ? "storefront-hero has-cover" : "storefront-hero"} aria-label="Thông tin gian hàng">
          <StorePausedNotice storeId={profile.data.id} />
          <div className="storefront-hero-identity">
            <div className="storefront-shop-heading">
              <div className="storefront-shop-logo">
                {logo ? (
                  <ProductImage src={logo} name={name ?? "gian hàng"} alt={`Ảnh đại diện ${name}`} />
                ) : <Store size={27} aria-hidden="true" />}
              </div>
              <h1>{name}</h1>
            </div>
            {profile.data.description && <p className="storefront-shop-description">{profile.data.description}</p>}
            <dl className="storefront-shop-facts">
              {overview.data && (
                <div>
                  <Package size={17} aria-hidden="true" />
                  <dt>Sản phẩm</dt><dd>{overview.data.total.toLocaleString("vi-VN")}</dd>
                </div>
              )}
              <div>
                <Truck size={17} aria-hidden="true" />
                <dt>Phí giao hàng cơ bản</dt><dd>{formatMoney(profile.data.shipping_fee_vnd)}</dd>
              </div>
            </dl>
            <div className="storefront-hero-actions">
              <Link to="#store-products" className="ui-button ui-button-primary">Xem sản phẩm <ArrowDown size={16} aria-hidden="true" /></Link>
              <ContactStoreButton storeId={id} />
            </div>
          </div>
          {cover && coverProduct && (
            <div className="storefront-hero-photo">
              <ProductImage src={cover} name={coverProduct.title} alt={coverProduct.title} />
            </div>
          )}
        </section>
      )}
      {profile.data && (
        <>
          {(categories.length > 0 || overview.error) && (
            <section className="storefront-categories" aria-labelledby="shop-categories-title">
              <h2 id="shop-categories-title">Danh mục gian hàng</h2>
              {overview.error ? <ErrorView error={overview.error} onRetry={() => void overview.refetch()} /> : (
                <nav aria-label="Danh mục sản phẩm">
                  <Link to={categoryLink("")} aria-current={!category ? "true" : undefined}>Tất cả</Link>
                  {categories.map(item => (
                    <Link key={item.id} to={categoryLink(item.id)} aria-current={item.id === category ? "true" : undefined}>
                      {item.name} <span>{item.product_count}</span>
                    </Link>
                  ))}
                </nav>
              )}
            </section>
          )}
          {storeVouchers.length > 0 && (
            <ul className="storefront-vouchers" aria-label="Mã giảm giá của Shop">
              {storeVouchers.slice(0, 3).map(voucher => (
                <li key={voucher.id ?? voucher.code}>
                  <div>
                    <strong>{voucherTitle({ ...voucher, max_discount_vnd: undefined })}</strong>
                    <span>Đơn tối thiểu {voucherMoney(voucher.min_goods_vnd ?? 0)}
                      {voucher.discount_type === "PERCENT" && voucher.max_discount_vnd != null && " Giảm tối đa " + voucherMoney(voucher.max_discount_vnd)}</span>
                    <small>HSD: {voucherDate(voucher.ends_at)} · Mã {voucher.code}</small>
                  </div>
                  <button type="button" aria-label={"Sao chép mã " + voucher.code} onClick={() => void copyVoucher(voucher.code)}>
                    {copiedCode === voucher.code ? "Đã chép" : "Sao chép"}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <section className="store-catalog" id="store-products">
            <div className="store-section-heading">
              <h2>{categories.find(item => item.id === category)?.name ?? "Sản phẩm của gian hàng"}</h2>
              <form role="search" className="store-inline-search" onSubmit={event => {
                event.preventDefault();
                event.currentTarget.querySelector("input")?.focus();
                update({ q: input.trim() });
              }}>
                <input type="search" aria-label="Tìm trong gian hàng" placeholder="Tìm trong gian hàng"
                  maxLength={200} value={input} onChange={event => setInput(event.target.value)} />
                <button type="submit" aria-label="Tìm trong gian hàng"><Search size={17} /></button>
              </form>
            </div>
            <label className="store-sort">Sắp xếp
              <select value={sort} onChange={event => update({ sort: event.target.value === "title" ? "" : event.target.value })}>
                {storeSorts.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </label>
            {showShelves && publishedStorefront && <StorefrontSections data={publishedStorefront} />}
            {products.isLoading && <Loading />}
            {products.error && <ErrorView error={products.error} onRetry={() => void products.refetch()} />}
            {products.data && (
              <>
                {products.data.items.length ? (
                  <div className="market-product-grid">
                    {products.data.items.map(product => <CatalogCard key={product.id} product={product} />)}
                  </div>
                ) : <Empty>Không tìm thấy sản phẩm phù hợp.</Empty>}
                {(page > 1 || products.data.total > products.data.size) && (
                  <Pagination page={page} size={products.data.size} total={products.data.total}
                    onPage={value => update({ page: value === 1 ? "" : String(value) })} />
                )}
              </>
            )}
          </section>
        </>
      )}
    </section>
  );
}
