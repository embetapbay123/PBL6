import { Button as UiButton } from "../../components/ui/Button";
import { Fragment, useEffect, useState } from "react";
import { Link, useSearchParams, useLocation, useNavigate } from "react-router-dom";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, SquarePen, Package, Store, CheckCircle2, ChevronDown, ChevronRight } from "lucide-react";
import { parseVariantPrice } from "./variant-price";
import { Modal } from "../../components/Modal";
import { useStoreAccess } from "../../live/useLiveData";
import type { OperationOutputs } from "../../api/operations.generated";
import { callOperation } from "../../api/operations";
import { ApiError } from "../../api/client";
import { writeStock } from "./ProductForm";
import "./product-form.css";
import {
  Loading,
  Empty,
  ErrorView,
  Pagination,
} from "../../bootstrap/components";
import { SellerSubNav } from "../../live/SellerWorkspace";
import { SellerPageHeader, SellerRefreshButton, SellerTabs, SellerTopPager } from "../../components/seller/SellerPage";
import { SortHeader } from '../../components/SortHeader';
import { variantLabel } from '../../components/variant-identity';

type ManagedProduct = OperationOutputs["listOwnStoreProducts"]["items"][number];
export function SellerProductList() {
  const [params, setParams] = useSearchParams(),
    access = useStoreAccess(),
    cache = useQueryClient(),
    location = useLocation();
  const parsed = Number(params.get("page")),
    page = Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : 1;
  const setPage = (value: number) =>
    setParams((current) => {
      const next = new URLSearchParams(current);
      next.set("page", String(value));
      return next;
    });
  const search = params.get("q") ?? "",
    status = params.get("status") ?? "";
  const rawSort=params.get('sort');
  const sort=rawSort==='NAME_DESC'||rawSort==='PRICE_ASC'||rawSort==='PRICE_DESC'?rawSort:'NAME_ASC';
  const setFilter = (key: string, value: string) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete("page");
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );
  const returnTo = location.pathname + location.search;
  const [open, setOpen] = useState<string>(),
    [decision, setDecision] = useState<ManagedProduct>(),
    [busy, setBusy] = useState(false),
    [blocked, setBlocked] = useState(false),
    [actionError, setActionError] = useState<unknown>();
  const { data, isFetching, error, refetch } = useQuery({
    queryKey: ["own-store-products", page, search, status, sort],
    queryFn: ({ signal }) =>
      callOperation(
        "listOwnStoreProducts",
        {
          query: {
            page,
            size: 20,
            sort,
            ...(search ? { q: search } : {}),
            ...(status
              ? { status: status as "ACTIVE" | "DRAFT" | "STOPPED" }
              : {}),
          },
        },
        { signal },
      ),
  });
  // Tab counts follow the search box, like the status tabs of a marketplace product list.
  const counts = useQuery({
    queryKey: ["own-store-products", "counts", search],
    queryFn: async ({ signal }) => {
      const read = (value?: "ACTIVE" | "DRAFT" | "STOPPED") =>
        callOperation(
          "listOwnStoreProducts",
          { query: { page: 1, size: 1, ...(search ? { q: search } : {}), ...(value ? { status: value } : {}) } },
          { signal },
        ).then((result) => result.total);
      const [all, active, draft, stopped] = await Promise.all([read(), read("ACTIVE"), read("DRAFT"), read("STOPPED")]);
      return { "": all, ACTIVE: active, DRAFT: draft, STOPPED: stopped } as Record<string, number>;
    },
  });
  const showCreate = params.get("create") === "1",
    canWrite = access.can("product.store.read_write");
  const navigate = useNavigate();

  useEffect(() => {
    if (showCreate && canWrite) {
      navigate("/seller/products/new", { replace: true });
    }
  }, [showCreate, canWrite, navigate]);

  function create(open: boolean) {
    if (open) {
      navigate("/seller/products/new");
    } else {
      setParams((current) => {
        const next = new URLSearchParams(current);
        next.delete("create");
        return next;
      });
    }
  }
  const items = data?.items ?? [];
  const canStock = access.can("inventory.store.read_adjust");
  // Same cache key as the product page, so opening a product does not read its stock again.
  const stock = useQueries({
    queries: items.map((product) => ({
      queryKey: ["store-inventory", "product-form", product.id],
      enabled: canStock && !!product.id,
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        callOperation("listStoreInventory", { query: { product_id: product.id!, size: 100 } }, { signal }),
    })),
  });
  const stockOf = (index: number) => {
    const list = stock[index]?.data?.items;
    const selling = new Set(items[index].variants?.filter(v => v.status === "ACTIVE").map(v => v.id));
    return list ? list.filter(item => selling.has(item.variant_id)).reduce((sum, item) => sum + item.available_quantity, 0) : undefined;
  };
  async function changeStatus() {
    if (!decision?.id || decision.version === undefined || busy || blocked)
      return;
    setBusy(true);
    setActionError(undefined);
    try {
      await callOperation("updateProduct", {
        path: { id: decision.id },
        body: {
          status: decision.status === "ACTIVE" ? "STOPPED" : "ACTIVE",
          expected_version: decision.version,
        },
      });
      await Promise.all([
        refetch(),
        counts.refetch(),
        cache.invalidateQueries({
          queryKey: ["own-store-product", decision.id],
        }),
        cache.invalidateQueries({ queryKey: ["products"] }),
        cache.invalidateQueries({ queryKey: ["public-store-products"] }),
      ]);
      setDecision(undefined);
    } catch (e) {
      setActionError(e);
      if (
        !(e instanceof ApiError) ||
        e.status === 0 ||
        e.status === 409 ||
        e.status >= 500
      )
        setBlocked(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="seller-product-list">
      <SellerSubNav />
      <SellerPageHeader
        title="Sản phẩm"
        actions={
          <>
            <SellerRefreshButton onClick={() => { void refetch(); void counts.refetch(); stock.forEach((query) => void query.refetch()); }} busy={isFetching || stock.some((query) => query.isFetching)} />
            {access.id && (
              <Link className="ui-button ui-button-secondary" to={"/stores/" + access.id}>
                <Store size={15} />
                Xem trang Shop
              </Link>
            )}
            {canWrite && (
              <Link
                className="ui-button ui-button-primary inline-flex items-center gap-1.5"
                to="/seller/products/new"
                style={{ textDecoration: "none" }}
              >
                <Plus size={17} />
                Thêm 1 sản phẩm mới
              </Link>
            )}
          </>
        }
      />
      {Boolean(location.state?.notice) && (
        <div className="mb-4 p-3.5 bg-emerald-50 border border-emerald-300 rounded-xl text-emerald-800 text-sm flex items-center gap-2">
          <CheckCircle2 size={18} className="text-emerald-600 shrink-0" />
          <span>{String(location.state?.notice)}</span>
        </div>
      )}
      <SellerTabs
        label="Lọc nhanh sản phẩm"
        value={status}
        onChange={(value) => setFilter("status", value)}
        items={([["", "Tất cả"], ["ACTIVE", "Đang hoạt động"], ["DRAFT", "Bản nháp"], ["STOPPED", "Dừng bán"]] as const).map(([value, label]) => ({
          value: value as string,
          label,
          count: counts.data?.[value],
        }))}
      />
      <div className="seller-product-filters seller-filter-bar">
        <input
          type="search"
          maxLength={200}
          aria-label="Tìm tên hoặc SKU trong Shop"
          placeholder="Tìm Tên sản phẩm, SKU sản phẩm, SKU phân loại, Mã sản phẩm"
          value={search}
          onChange={(event) => setFilter("q", event.target.value)}
        />
        {(
          <UiButton variant="secondary" disabled={!search && !status && sort === "NAME_ASC"} onClick={() => setParams((current) => {
            const next = new URLSearchParams(current);
            for (const key of ["q", "status", "sort", "page"]) next.delete(key);
            return next;
          }, { replace: true })}>Đặt lại</UiButton>
        )}
        <span className="pl-count">
          {data
            ? data.total.toLocaleString("vi-VN") + " Sản phẩm"
            : "Đang tải danh sách"}
        </span>
        {data && <SellerTopPager page={page} size={data.size} total={data.total} onPage={setPage} />}
      </div>
      {isFetching && <Loading />}
      {error && (
        <ErrorView
          error={error}
          onRetry={() => void refetch()}
          retryBusy={isFetching}
        />
      )}
      {data && (
        <>
          <div
            className="market-table-scroll"
            tabIndex={0}
            role="region"
            aria-label="Bảng sản phẩm, cuộn ngang để xem đủ cột"
          >
            <table>
              <thead>
                <tr>
                  <SortHeader label="Tên sản phẩm" value={sort} ascending="NAME_ASC" descending="NAME_DESC" onChange={value=>setFilter('sort',value)}/>
                  <SortHeader label="Giá" value={sort} ascending="PRICE_ASC" descending="PRICE_DESC" onChange={value=>setFilter('sort',value)}/>
                  {canStock && <th scope="col">Kho hàng</th>}
                  <th scope="col">Đã bán</th>
                  <th scope="col">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {items.map((product, index) => {
                  const prices = (product.variants ?? []).filter(v => v.status === "ACTIVE").map((variant) => variant.price_vnd);
                  const low = prices.length ? Math.min(...prices) : undefined,
                    high = prices.length ? Math.max(...prices) : undefined;
                  const multiple = (product.variants?.length ?? 0) > 1;
                  const sku = product.variants?.[0]?.sku ?? "—";
                  const expanded = open === product.id,
                    total = stockOf(index);
                  return (
                  <Fragment key={product.id}>
                  <tr className={expanded ? "pl-row-open" : undefined}>
                    <td>
                      <div className="seller-product-title">
                        {product.images?.[0]?.image_url ? (
                          <img src={product.images[0].image_url} alt="" loading="lazy" />
                        ) : (
                          <span className="seller-product-placeholder">
                            <Package size={20} />
                          </span>
                        )}
                        <div className="pl-text">
                          {(product.status !== "ACTIVE" || product.moderation_status === "HIDDEN") && <span className="pl-tags">
                            {product.status !== "ACTIVE" && <span className="pl-tag">{product.status === "DRAFT" ? "Bản nháp" : "Dừng bán"}</span>}
                            {product.moderation_status === "HIDDEN" && <span className="pl-tag is-blocked">Đang bị ẩn</span>}
                          </span>}
                          <Link className="pl-title" state={{ returnTo }} to={"/seller/products/" + product.id + "/edit"}>
                            {product.title}
                          </Link>
                          {!multiple && <span className="pl-sku">SKU sản phẩm: {sku}</span>}
                          {product.id && <span className="pl-sku">ID sản phẩm: {product.id.slice(-8).toUpperCase()}</span>}
                          <button
                            type="button"
                            className="pl-toggle"
                            aria-label={multiple ? undefined : "Sửa giá, kho · SKU: " + sku}
                            aria-expanded={expanded}
                            onClick={() => setOpen(expanded ? undefined : product.id)}
                          >
                            {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                            Sửa giá, kho{multiple && ` · ${product.variants!.length} phân loại`}
                          </button>
                        </div>
                      </div>
                    </td>
                    <td className="product-price-range" data-label="Giá bán">
                      {low === undefined
                        ? "Chưa có giá"
                        : low === high
                          ? low.toLocaleString("vi-VN") + "₫"
                          : `${low.toLocaleString("vi-VN")} – ${high!.toLocaleString("vi-VN")}₫`}
                    </td>
                    {canStock && (
                      <td data-label="Kho" className={total === 0 ? "pl-out" : undefined}>
                        {total === undefined ? "…" : total === 0 ? "Hết hàng" : total.toLocaleString("vi-VN")}
                      </td>
                    )}
                    <td data-label="Đã bán">{product.sold_count ?? 0}</td>
                    <td>
                      <div className="seller-row-actions">
                        <Link
                          className="ui-button ui-button-secondary"
                          state={{ returnTo }}
                          to={"/seller/products/" + product.id + "/edit"}
                          aria-label={"Cập nhật " + product.title}
                        >
                          Cập nhật
                        </Link>
                          <UiButton
                            variant="secondary"
                            type="button"
                            disabled={
                              !canWrite ||
                              product.version === undefined ||
                              (product.status !== "ACTIVE" &&
                                product.moderation_status === "HIDDEN")
                            }
                            aria-label={
                              (product.status === "ACTIVE"
                                ? "Dừng bán "
                                : product.status === "DRAFT" ? "Đăng bán " : "Mở bán ") + product.title
                            }
                            onClick={() => {
                              setDecision(product);
                              setBlocked(false);
                              setActionError(undefined);
                            }}
                          >
                            {product.status === "ACTIVE"
                              ? "Dừng bán"
                              : product.status === "DRAFT"
                                ? "Đăng bán"
                                : "Mở bán"}
                          </UiButton>
                      </div>
                    </td>
                  </tr>
                  <QuickEdit expanded={expanded}
                      product={product}
                      inventory={stock[index]?.data?.items}
                      canWrite={canWrite}
                      canStock={canStock}
                      columns={canStock ? 5 : 4}
                      onSaved={async () => {
                        await Promise.all([
                          refetch(),
                          stock[index]?.refetch(),
                          cache.invalidateQueries({ queryKey: ["own-store-product", product.id] }),
                          cache.invalidateQueries({ queryKey: ["products"] }),
                        ]);
                      }}
                    />
                  </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          {!items.length && (
            <Empty>
              {search || status
                ? "Không có sản phẩm phù hợp với bộ lọc."
                : "Shop chưa có sản phẩm nào."}
            </Empty>
          )}
          <Pagination
            page={page}
            size={data.size}
            total={data.total}
            onPage={setPage}
          />
        </>
      )}
      {decision && (
        <Modal
          label={
            decision.status === "ACTIVE"
              ? "Dừng bán sản phẩm"
              : "Mở bán sản phẩm"
          }
          busy={busy}
          onClose={() => setDecision(undefined)}
        >
          <h2>
            {decision.status === "ACTIVE"
              ? "Dừng bán sản phẩm?"
              : "Mở bán sản phẩm?"}
          </h2>
          <p>{decision.title}</p>
          <p>
            {decision.status === "ACTIVE"
              ? "Sản phẩm sẽ ngừng xuất hiện trong danh sách mua sắm."
              : "Sản phẩm và phân loại cần đáp ứng điều kiện bán hàng của hệ thống."}
          </p>
          {actionError !== undefined && <ErrorView error={actionError} />}
          <div className="ui-actions">
            <UiButton
              variant="secondary"
              type="submit"
              disabled={busy}
              onClick={() => setDecision(undefined)}
            >
              Quay lại
            </UiButton>
            {blocked ? (
              <UiButton
                variant="primary"
                type="submit"
                onClick={() =>
                  void refetch().then((result) => {
                    if (!result.error) setDecision(undefined);
                  })
                }
              >
                Tải lại danh sách
              </UiButton>
            ) : (
              <UiButton
                variant="primary"
                type="submit"
                disabled={busy}
                onClick={() => void changeStatus()}
              >
                {busy
                  ? "Đang cập nhật…"
                  : decision.status === "ACTIVE"
                    ? "Xác nhận dừng bán"
                    : "Xác nhận mở bán"}
              </UiButton>
            )}
          </div>
        </Modal>
      )}
    </section>
  );
}

type Inventory = OperationOutputs["listStoreInventory"]["items"][number];

/** Price and stock of every classification, edited in place and saved together. */
function QuickEdit({
  expanded,
  product,
  inventory,
  canWrite,
  canStock,
  columns,
  onSaved,
}: {
  expanded: boolean;
  product: ManagedProduct;
  inventory: Inventory[] | undefined;
  canWrite: boolean;
  canStock: boolean;
  columns: number;
  onSaved: () => Promise<unknown>;
}) {
  const variants = product.variants ?? [];
  type Cell = { price: string; basePrice: number; stock: string; priceTouched?: boolean; stockTouched?: boolean; base?: { quantity: number; version: number } };
  const fromInventory = (variantId: string) => {
    const row = inventory?.find((item) => item.variant_id === variantId);
    return row ? { quantity: row.quantity, version: row.version ?? 0 } : undefined;
  };
  const initial = (): Record<string, Cell> =>
    Object.fromEntries(
      variants.map((variant) => {
        const base = fromInventory(variant.id!);
        return [variant.id!, { price: String(variant.price_vnd), basePrice: variant.price_vnd, stock: base ? String(base.quantity) : "", base }];
      }),
    );
  const [draft, setDraft] = useState(initial);
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState<{ ok: boolean; text: string }>();
  // D-232: every read of stock refreshes cells the Shop has not touched. A touched cell keeps its text and the
  // quantity it was based on, so the change is sent as typed − seen, guarded by the version that was seen (D-152).
  useEffect(() => {
    setDraft((current) =>
      Object.fromEntries(
        variants.map((variant) => {
          const cell = current[variant.id!] ?? { price: String(variant.price_vnd), basePrice: variant.price_vnd, stock: "" };
          const base = fromInventory(variant.id!);
          return [variant.id!, {
            ...cell,
            ...(!cell.priceTouched && { price: String(variant.price_vnd), basePrice: variant.price_vnd }),
            ...(!cell.stockTouched && { stock: base ? String(base.quantity) : "", base }),
          }];
        }),
      ),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inventory, product.variants]);
  const priceConflict = variants.some(v => {
    const cell = draft[v.id!];
    return cell?.priceTouched && cell.basePrice !== v.price_vnd && Number(cell.price) !== v.price_vnd;
  });
  const priceChanged = variants.filter((variant) => draft[variant.id!]?.priceTouched && Number(draft[variant.id!]?.price) !== variant.price_vnd);
  const stockChanges = canStock && inventory
    ? variants.flatMap((variant) => {
        const cell = draft[variant.id!];
        if (!cell?.stockTouched || cell.stock === "" || !cell.base) return [];
        const delta = Number(cell.stock) - cell.base.quantity;
        return delta ? [{ variantId: variant.id!, delta, version: cell.base.version }] : [];
      })
    : [];
  const movedElsewhere = variants.filter((variant) => {
    const cell = draft[variant.id!], now = fromInventory(variant.id!);
    return cell?.stockTouched && cell.base && now && now.quantity !== cell.base.quantity;
  });
  // D-153: text is kept as typed; anything but plain digits is an error at the field, never silently rewritten.
  const badPrice = (variant: (typeof variants)[number]) => {
    const value = draft[variant.id!]?.price ?? "";
    return parseVariantPrice(value) === undefined;
  };
  const badStock = (variant: (typeof variants)[number]) => {
    const value = draft[variant.id!]?.stock ?? "";
    return canStock && (value === "" ? !!draft[variant.id!]?.base : !/^\d{1,9}$/.test(value));
  };
  const invalid = variants.some((variant) => badPrice(variant) || badStock(variant));
  const changed = priceChanged.length + stockChanges.length;

  async function save() {
    if (busy || !changed || invalid || priceConflict || movedElsewhere.length) return;
    setBusy(true);
    setMessage(undefined);
    try {
      if (priceChanged.length) {
        await callOperation("updateProduct", {
          path: { id: product.id! },
          body: {
            expected_version: product.version!,
            variants: variants.map((variant) => ({
              id: variant.id,
              sku: variant.sku,
              price_vnd: draft[variant.id!]?.priceTouched ? Number(draft[variant.id!].price) : variant.price_vnd,
              variant_values: variant.variant_values,
              is_default: !!variant.is_default,
              status: variant.status,
            })),
          },
        });
      }
      const failed = await writeStock(stockChanges);
      // Release the cells first so the stock read that follows fills in the saved numbers.
      setDraft((all) => Object.fromEntries(Object.entries(all).map(([key, cell]) => [key, { ...cell, priceTouched: false, stockTouched: false }])));
      await onSaved();
      setMessage(failed ? { ok: false, text: `Đã lưu giá; kho của ${failed} phân loại chưa lưu được, tải lại rồi thử lại.` } : { ok: true, text: "Đã lưu." });
    } catch (error) {
      setMessage({
        ok: false,
        text:
          error instanceof ApiError && error.status === 409
            ? "Sản phẩm vừa được sửa ở nơi khác. Tải lại danh sách rồi sửa lại."
            : error instanceof Error
              ? error.message
              : "Chưa lưu được.",
      });
    } finally {
      setBusy(false);
    }
  }

  if (!expanded) return null;
  const editable = canWrite && product.version !== undefined;
  return (
    <tr className="pl-quick">
      <td colSpan={columns}>
        <table className="pl-quick-table" aria-label={"Phân loại của " + product.title}>
          <thead>
            <tr>
              <th scope="col">Phân loại</th>
              <th scope="col">SKU</th>
              <th scope="col">Giá (₫)</th>
              {canStock && <th scope="col">Kho</th>}
              {canStock && <th scope="col">Có thể bán</th>}
              <th scope="col">Trạng thái</th>
            </tr>
          </thead>
          <tbody>
            {variants.map((variant) => {
              const label = variantLabel(variant.variant_values, "Tiêu chuẩn", product.title),
                current = inventory?.find((item) => item.variant_id === variant.id);
              const set = (key: "price" | "stock", value: string) => {
                setMessage(undefined);
                setDraft((all) => ({ ...all, [variant.id!]: { ...all[variant.id!], [key]: value, [key + "Touched"]: true } }));
              };
              return (
                <tr key={variant.id}>
                  <td>{label}</td>
                  <td data-label="SKU"><code>{variant.sku || "—"}</code></td>
                  <td data-label="Giá (₫)">
                    <input inputMode="numeric" aria-label={"Giá " + label} aria-invalid={badPrice(variant)} disabled={!editable || busy} value={draft[variant.id!]?.price ?? ""} onChange={(event) => set("price", event.target.value)} />
                    {badPrice(variant) && <small className="pl-error">Giá phải là số nguyên từ 0.</small>}
                  </td>
                  {canStock && (
                    <td data-label="Kho">
                      <input inputMode="numeric" aria-label={"Kho " + label} aria-invalid={badStock(variant)} disabled={!current || busy} value={draft[variant.id!]?.stock ?? ""} onChange={(event) => set("stock", event.target.value)} />
                      {badStock(variant) && <small className="pl-error">Nhập 1 đến 9 chữ số.</small>}
                    </td>
                  )}
                  {canStock && <td data-label="Có thể bán">{variant.status !== "ACTIVE" ? "—" : current ? current.available_quantity.toLocaleString("vi-VN") : "…"}{current?.reserved_quantity ? <small> · {current.reserved_quantity} đang giữ</small> : null}</td>}
                  <td>{variant.status === "ACTIVE" ? "Đang bán" : "Dừng bán"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div className="pl-quick-bar" role="status">
          <span className={message && !message.ok ? "pl-error" : undefined}>
            {priceConflict ? "Giá đang sửa vừa thay đổi ở nơi khác. Bấm Bỏ thay đổi để xem giá mới." : message?.text ?? (invalid
              ? "Chỉ nhập chữ số. Giá 0₫ là miễn phí. Nhập 0 nếu hết hàng."
              : movedElsewhere.length
                ? `Kho ${movedElsewhere.map((variant) => variantLabel(variant.variant_values, "Tiêu chuẩn")).join(", ")} vừa đổi ở nơi khác. Bấm Bỏ thay đổi để xem số mới rồi nhập lại.`
                : changed ? `${changed} thay đổi chưa lưu` : "Sửa giá hoặc kho rồi bấm Lưu.")}
          </span>
          <UiButton variant="secondary" size="sm" disabled={busy || (!invalid && !changed && !movedElsewhere.length)} onClick={() => { setDraft(initial()); setMessage(undefined); }}>
            Bỏ thay đổi
          </UiButton>
          <UiButton variant="primary" size="sm" disabled={busy || !changed || invalid || priceConflict || movedElsewhere.length > 0} onClick={() => void save()}>
            {busy ? "Đang lưu…" : "Lưu"}
          </UiButton>
        </div>
      </td>
    </tr>
  );
}
