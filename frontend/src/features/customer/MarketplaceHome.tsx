import { Button as UiButton } from "../../components/ui/Button";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Heart,
  LayoutGrid,
  Lightbulb,
  List,
  MapPin,
  Package,
  SlidersHorizontal,
  Store,
  Tag,
  Wallet,
  X,
} from "lucide-react";
import { callOperation } from "../../api/operations";
import type { OperationOutputs } from "../../api/operations.generated";
import {
  Empty,
  ErrorView,
  Loading,
  Pagination,
} from "../../bootstrap/components";
import { CatalogCard } from "../../live/CatalogCard";
import { Modal } from "../../components/Modal";
import { CustomerRecommendations } from "./CustomerRecommendations";
import { CatalogPriceFilter } from "./CatalogPriceFilter";

const collectionPhotos: Record<string, string> = {
  "Thời trang": "rack-of-blank-tshirts",
  "Thời trang nam": "rack-of-blank-tshirts",
  "Thời trang nữ": "floral-sun-dress",
  "Mẹ & Bé": "girls-striped-dress",
  "Giày dép": "pair-of-navy-blue-skate-shoes",
  "Đồng hồ & trang sức": "stone-finish-analogue-watch",
  "Thiết bị điện tử": "wireless-headphones",
  "Nhà bếp": "beautiful-kitchen-utensils-in-bright-wooden-kitchen",
  "Túi & phụ kiện": "black-fashion-backpack",
  "Nhà cửa & đời sống": "plants-and-table-decorations",
  "Góc làm việc": "a-minimal-yet-cosy-workspace",
  "Chăm sóc cá nhân": "makeup-brushes-on-marble",
};
const shortcuts = [
  ["/customer/orders", "Đơn mua", Package],
  ["/customer/favorites", "Yêu thích", Heart],
  ["/customer/wallet", "Ví số dư", Wallet],
  ["/customer/addresses", "Sổ địa chỉ", MapPin],
  ["/customer/store-applications", "Mở shop", Store],
] as const;
const mobileCatalog = "(max-width: 1023px)";
const priceValue = (value: string | null) =>
  value !== null &&
  value !== "" &&
  Number.isSafeInteger(Number(value)) &&
  Number(value) >= 0
    ? Number(value)
    : undefined;
export function MarketplaceHome() {
  const [params, setParams] = useSearchParams(),
    location = useLocation();
  const view = params.get("view") === "list" ? "list" : "grid";
  function setView(mode:"list"|"grid") {
    const updated = new URLSearchParams(params);
    if (mode === "list") updated.set("view","list");
    else updated.delete("view");
    setParams(updated, {replace:true,preventScrollReset:true});
  }
  const [usesFilterDrawer, setUsesFilterDrawer] = useState(() => matchMedia(mobileCatalog).matches),
    [filterOpen, setFilterOpen] = useState(false),
    [filterCategory, setFilterCategory] = useState("");
  const query = params.get("q") ?? "",
    category = params.get("category") ?? params.get("category_id") ?? "",
    rawPage = Number(params.get("page"));
  const page =
    Number.isSafeInteger(rawPage) && rawPage >= 1 && rawPage <= 1000000
      ? rawPage
      : 1;
  const sort =
    params.get("sort") === "price_asc"
      ? "price_asc"
      : params.get("sort") === "price_desc"
        ? "price_desc"
        : "title";
  const min = priceValue(params.get("min")),
    max = priceValue(params.get("max")),
    filtered = !!query || !!category || min !== undefined || max !== undefined;
  // The home page shows suggestions only; "Xem thêm" opens the full list with filters and sorting.
  const landing = !filtered && page === 1 && !params.has("sort") && !params.has("view") && !params.has("all"),
    Heading = landing ? "h2" : "h1";
  const update = (values: Record<string, string>) =>
    setParams((current) => {
      const next = new URLSearchParams(current);
      next.delete("page");
      for (const [key, value] of Object.entries(values))
        value ? next.set(key, value) : next.delete(key);
      return next;
    });
  useEffect(() => {
    const media = matchMedia(mobileCatalog);
    const syncLayout = () => {
      setUsesFilterDrawer(media.matches);
      if (!media.matches) setFilterOpen(false);
    };
    syncLayout();
    media.addEventListener("change", syncLayout);
    return () => media.removeEventListener("change", syncLayout);
  }, []);
  useEffect(() => {
    if (location.hash === "#danh-muc" && matchMedia(mobileCatalog).matches) {
      setFilterCategory(category);
      setFilterOpen(true);
    }
  }, [location.key]);
  useEffect(() => {
    const currentPath = location.pathname + location.search;
    if (location.search) {
      try {
        sessionStorage.setItem("lastMarketplaceSearch", currentPath);
      } catch {
        /* Storage is optional. */
      }
    }
  }, [location.pathname, location.search]);
  const products = useQuery({
    queryKey: ["products", query, category, page, sort, min, max],
    placeholderData: keepPreviousData,
    queryFn: () =>
      callOperation("listProducts", {
        query: {
          page,
          size: 20,
          q: query,
          ...(category ? { category_id: category } : {}),
          sort,
          ...(min !== undefined ? { min_price_vnd: min } : {}),
          ...(max !== undefined ? { max_price_vnd: max } : {}),
        },
      }),
  });
  const categories = useQuery({
    queryKey: ["catalog-categories"],
    queryFn: async ({ signal }) => {
      const items: OperationOutputs["listCategories"]["items"] = [];
      for (let p = 1; ; p++) {
        const result = await callOperation(
          "listCategories",
          { query: { page: p, size: 100 } },
          { signal },
        );
        items.push(...result.items);
        if (!result.items.length || items.length >= result.total) return items;
      }
    },
  });
  const leaves =
    categories.data?.filter(
      (item) => !categories.data?.some((child) => child.parent_id === item.id),
    ) ?? [];
  const selectedCategory = leaves.find((item) => item.id === category)?.name;
  const collection = (name: string) => leaves.find((c) => c.name === name);
  const categoryLink = (...names: string[]) => {
    const found = names.map(collection).find(Boolean);
    return found ? "/?category=" + found.id : "/#san-pham";
  };
  const pageCount = products.data ? Math.ceil(products.data.total / products.data.size) : 0;
  const goToPage = (value: number) =>
    setParams((current) => {
      const next = new URLSearchParams(current);
      next.set("page", String(value));
      return next;
    });
  const revealPrices = useRef(false);
  function applyPrices(values: Record<string, string>) {
    revealPrices.current = true;
    update(values);
  }
  useEffect(() => {
    if (!revealPrices.current) return;
    const frame = requestAnimationFrame(() => {
      // Keep the view controls above the filter chips clear of the sticky header.
      document.getElementById("san-pham")?.scrollIntoView({ block: "start", behavior: "instant" });
      revealPrices.current = false;
    });
    return () => cancelAnimationFrame(frame);
  }, [location.key]);
  const priceFilter = (
    <CatalogPriceFilter
      key={`${min}-${max}`}
      min={min}
      max={max}
      onApply={(min, max) => applyPrices({ min, max })}
    />
  );
  return (
    <div
      className={
        "new-home marketplace-refresh" + (landing ? " landing-home" : "")
      }
    >
      {landing && (
        <div className="market-intro">
          <section
            className="market-discovery"
            aria-label="Khám phá bộ sưu tập"
          >
            <div className="discovery-main">
              <div className="discovery-copy">
                <h1>Áo thun nhiều màu</h1>
                <Link to={categoryLink("Thời trang nam", "Thời trang")}>
                  Xem ngay <ArrowRight size={17} />
                </Link>
              </div>
              <img
                src="/catalog/rack-of-blank-tshirts.webp"
                alt="Bộ sưu tập áo thun nhiều màu"
                fetchPriority="high"
              />
            </div>
            {!usesFilterDrawer && ["Góc làm việc", "Túi & phụ kiện"].map((name) => (
              <Link key={name} className="discovery-side" to={categoryLink(name)}>
                <img src={"/catalog/" + collectionPhotos[name] + ".webp"} alt="" />
                <strong>{name}</strong>
              </Link>
            ))}
          </section>
          {!usesFilterDrawer && <nav className="home-shortcuts" aria-label="Lối tắt">
            {shortcuts.map(([to, label, Icon]) => (
              <Link key={to} to={to}><span><Icon size={24} aria-hidden="true" /></span>{label}</Link>
            ))}
          </nav>}
          {leaves.length > 0 && <section
            className="discovery-categories"
            aria-label="Khám phá danh mục"
          >
            <div className="section-heading">
              <h2>Danh mục</h2>
              <a href="#san-pham">
                Xem tất cả <ArrowRight size={15} />
              </a>
            </div>
            <div className="discovery-category-grid">
              {leaves.map((item) => (
                <Link to={"/?category=" + item.id} key={item.id}>
                  {collectionPhotos[item.name] ? (
                    <img
                      src={"/catalog/" + collectionPhotos[item.name] + ".webp"}
                      alt=""
                      loading="lazy"
                    />
                  ) : (
                    <span className="category-placeholder">
                      <Tag size={28} />
                    </span>
                  )}
                  <strong>{item.name}</strong>
                  <ArrowRight size={16} />
                </Link>
              ))}
            </div>
          </section>}
        </div>
      )}
      {!landing && <nav className="catalog-breadcrumb" aria-label="Breadcrumb">
        <Link to="/">Trang chủ</Link>
        <span>/</span>
        <span>
          {query ? "Kết quả tìm kiếm" : (selectedCategory ?? "Tất cả sản phẩm")}
        </span>
      </nav>}
      {!landing && <header className="catalog-heading">
        <div>
          <Heading>
            {query ? <>
              <Lightbulb size={20} aria-hidden="true" />
              <span>Kết quả cho “<em>{query}</em>”</span>
            </> : (selectedCategory ?? "Khám phá sản phẩm")}
          </Heading>
        </div>

      </header>}
      <div className="catalog-layout">
        {(!landing || usesFilterDrawer) && <aside
          id="danh-muc"
          className="catalog-filters"
          aria-label="Bộ lọc sản phẩm"
        >
          <h2>
            <SlidersHorizontal size={17} />
            Bộ lọc tìm kiếm
          </h2>
          <h3>Danh mục</h3>
          <button
            aria-pressed={!category}
            onClick={() => update({ category: "" })}
          >
            Tất cả sản phẩm
          </button>
          {leaves.map((item) => (
            <button
              key={item.id}
              aria-pressed={category === item.id}
              onClick={() => update({ category: item.id })}
            >
              {item.name}
            </button>
          ))}
          {categories.error && (
            <ErrorView
              error={categories.error}
              onRetry={() => void categories.refetch()}
            />
          )}
          <div className="catalog-price-area">{priceFilter}</div>
        </aside>}
        <section
          id="san-pham"
          className="new-catalog"
          aria-label="Danh sách sản phẩm"
          aria-busy={products.isFetching}
        >
          <div className="catalog-toolbar">
            {landing && <h2 className="catalog-feed-title">Khám phá sản phẩm</h2>}
            {usesFilterDrawer && (
              <UiButton
                variant="secondary"
                className="catalog-filter-trigger"
                aria-haspopup="dialog"
                onClick={() => {
                  setFilterCategory(category);
                  setFilterOpen(true);
                }}
              >
                <SlidersHorizontal size={17} />
                Bộ lọc
              </UiButton>
            )}
            {(!landing || usesFilterDrawer) && <>
            <span className="catalog-sort-title" aria-hidden="true">Sắp xếp theo</span>
            <button
              type="button"
              className="catalog-sort-default"
              aria-pressed={sort === "title"}
              onClick={() => update({ sort: "title" })}
            >
              {query ? "Liên quan" : "Mặc định"}
            </button>
            <label>
              <span className="catalog-sort-label">Sắp xếp</span>
              <select
                value={sort}
                className={sort === "title" ? undefined : "is-active"}
                onChange={(event) => update({ sort: event.target.value })}
              >
                <option value="title">Giá</option>
                <option value="price_asc">Giá: Thấp đến cao</option>
                <option value="price_desc">Giá: Cao đến thấp</option>
              </select>
            </label>
            <div
              className="commerce-view-toggle"
              aria-label="Cách hiển thị sản phẩm"
            >
              <button
                type="button"
                aria-label="Xem dạng lưới"
                aria-pressed={view === "grid"}
                onClick={() => setView("grid")}
              >
                <LayoutGrid size={17} />
              </button>
              <button
                type="button"
                aria-label="Xem dạng danh sách"
                aria-pressed={view === "list"}
                onClick={() => setView("list")}
              >
                <List size={17} />
              </button>
            </div>
            {pageCount > 1 && <div className="catalog-quick-pages">
              <span aria-hidden="true"><b>{page}</b>/{pageCount}</span>
              <button type="button" aria-label="Trang trước đó" disabled={page <= 1} onClick={() => goToPage(page - 1)}><ChevronLeft size={16} /></button>
              <button type="button" aria-label="Trang kế tiếp" disabled={page >= pageCount} onClick={() => goToPage(page + 1)}><ChevronRight size={16} /></button>
            </div>}
            </>}
          </div>
          {(category || min !== undefined || max !== undefined) && (
            <div className="catalog-active-filters">
              {query && (
                <button onClick={() => update({ q: "" })}>
                  Từ khóa: {query}
                  <X size={13} />
                </button>
              )}
              {category && (
                <button onClick={() => update({ category: "" })}>
                  {selectedCategory ?? "Danh mục"}
                  <X size={13} />
                </button>
              )}
              {(min !== undefined || max !== undefined) && (
                <button onClick={() => update({ min: "", max: "" })}>
                  {min?.toLocaleString("vi-VN") ?? "0"} –{" "}
                  {max?.toLocaleString("vi-VN") ?? "không giới hạn"}₫
                  <X size={13} />
                </button>
              )}
              {(category || min !== undefined || max !== undefined) && (
                <button onClick={() => update({ category: "", category_id: "", min: "", max: "" })}>Xóa bộ lọc</button>
              )}
            </div>
          )}
          {products.isFetching && !products.isPending && (
            <div className="catalog-read-status" role="status">
              Đang cập nhật kết quả…
            </div>
          )}
          {products.error && (
            <ErrorView
              error={products.error}
              onRetry={() => void products.refetch()}
              retryBusy={products.isFetching}
            />
          )}
          {products.isPending && (
            <Loading variant="cards" label="Đang tải sản phẩm" />
          )}
          {!products.error && products.data && (
            <>
              {products.data.match === "PARTIAL" && products.data.items.length > 0 && (
                <p className="catalog-partial-note" role="status">
                  Không có sản phẩm chứa đủ mọi từ khóa. Đây là các sản phẩm gần đúng nhất.
                </p>
              )}
              <div
                className={
                  "market-product-grid" +
                  (view === "list" ? " product-list-view" : "") +
                  (products.isPlaceholderData ? " catalog-stale" : "")
                }
              >
                {(landing && !usesFilterDrawer ? products.data.items.slice(0, 18) : products.data.items).map((product) => (
                  <CatalogCard key={product.id} product={product} />
                ))}
              </div>
              {products.data.items.length === 0 && (
                <Empty>
                  <h2>Chưa tìm thấy món phù hợp</h2>
                  <p>Thử từ khóa ngắn hơn hoặc mở rộng khoảng giá.</p>
                  <button onClick={() => setParams({ all: "1" })}>
                    Xem tất cả
                  </button>
                </Empty>
              )}
            </>
          )}
          {landing && !usesFilterDrawer && !products.error && (products.data?.total ?? 0) > 18 && (
            <Link className="ui-button ui-button-secondary home-more" to="/?all=1">Xem thêm</Link>
          )}
          {(!landing || usesFilterDrawer) && products.data && !products.error && (page > 1 || products.data.total > products.data.size) && (
            <Pagination
              page={page}
              size={products.data.size}
              total={products.data.total}
              showTotal={false}
              onPage={goToPage}
            />
          )}
        </section>
      </div>
      {usesFilterDrawer && filterOpen && (
        <Modal
          variant="drawer"
          label="Bộ lọc sản phẩm"
          onClose={() => setFilterOpen(false)}
        >
          <h2>Lọc sản phẩm</h2>
          <label>
            Danh mục
            <select
              value={filterCategory}
              onChange={(event) => setFilterCategory(event.target.value)}
            >
              <option value="">Tất cả sản phẩm</option>
              {leaves.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <CatalogPriceFilter
            min={min}
            max={max}
            onApply={(min, max) => {
              applyPrices({ category: filterCategory, min, max });
              setFilterOpen(false);
            }}
          />
          <div className="ui-actions">
            <UiButton
              variant="secondary"
              type="submit"
              onClick={() => {
                setFilterCategory("");
                update({ category: "", min: "", max: "" });
              }}
            >
              Xóa lọc
            </UiButton>
            <UiButton
              variant="secondary"
              type="submit"
              onClick={() => setFilterOpen(false)}
            >
              Đóng
            </UiButton>
          </div>
        </Modal>
      )}
      {!products.isPending && (!filtered || products.data?.items?.length === 0) && (
        <CustomerRecommendations
          excludeIds={products.data?.items?.map((p) => p.id).filter((id): id is string => !!id)}
          compact={page > 1 || products.data?.items?.length === 0}
          limit={page > 1 ? 4 : undefined}
        />
      )}
    </div>
  );
}
