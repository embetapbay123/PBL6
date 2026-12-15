import { Button as UiButton } from "../../components/ui/Button";
import { ActionMenu } from "../../components/ActionMenu";
import { variantLabel } from "../../components/variant-identity";
import { useCurrentOrderImages } from "../../components/useCurrentOrderImages";
import { ProductImage } from "../../components/ProductImage";
import { SortHeader } from '../../components/SortHeader';
import { InventoryReconciliation, inventoryPeriod } from "../../features/seller/InventoryReconciliation";
import { StockCommitments } from "../../features/seller/StockCommitments";
import { AuditActor, useAuditActorLabels } from "../../features/admin/AuditActors";
import { FormEvent, useId, useRef, useState } from "react";
import { Link, useSearchParams, useLocation } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Store } from "lucide-react";
import { callOperation } from "../../api/operations";
import { ApiError } from "../../api/client";
import type { OperationInputs, OperationOutputs } from "../../api/operations.generated";
import { ErrorView, Loading, Pagination } from "../../bootstrap/components";
import { useCommand, useStoreAccess } from "../useLiveData";
import { Modal } from "../../components/Modal";

type InventoryRow = OperationOutputs["listStoreInventory"]["items"][number];
/** Variants of one product sit together, in the order the page returned them. */
function groupByProduct(items: InventoryRow[]) {
  const groups = new Map<string, InventoryRow[]>();
  for (const item of items) {
    const key = item.product_id ?? item.variant_id;
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return [...groups.values()];
}

export function StoreInventory() {
  const cache = useQueryClient();
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const view =
    params.get("view") ??
    (location.hash === "#stock-history"
      ? "history"
      : location.hash === "#stock-reconciliation"
        ? "reconciliation"
        : params.has("history_page")
          ? "history"
          : "inventory");
  const sectionLink = (section: string) => {
    const next = new URLSearchParams(params);
    next.set("view", section);
    return "/seller/inventory?" + next;
  };

  const parsed = (key: string) => {
    const value = Number(params.get(key));
    return Number.isSafeInteger(value) && value >= 1 && value <= 1000000
      ? value
      : 1;
  };
  const page = parsed("page"),
    movementsPage = parsed("history_page");
  const setPage = (value: number) =>
    setParams((current) => {
      const next = new URLSearchParams(current);
      next.set("page", String(value));
      return next;
    });
  const setMovementsPage = (value: number) =>
    setParams((current) => {
      const next = new URLSearchParams(current);
      next.set("history_page", String(value));
      next.set("view", "history");
      return next;
    });
  const filters = {
    ...(params.get("q") ? { q: params.get("q")! } : {}),
    ...(params.get("product_id")
      ? { product_id: params.get("product_id")! }
      : {}),
    ...(params.get("variant_id")
      ? { variant_id: params.get("variant_id")! }
      : {}),
  };
  const historyPeriod = inventoryPeriod(
    params.get("stock_from"),
    params.get("stock_to"),
  );
  const access = useStoreAccess(),
    [adjustmentNotice, setAdjustmentNotice] = useState(""),
    [selected, setSelected] =
      useState<OperationOutputs["listStoreInventory"]["items"][number]>();
  const sortValue = params.get('sort');
  const sort = sortValue === 'NAME_ASC' || sortValue === 'NAME_DESC' || sortValue === 'AVAILABLE_ASC' || sortValue === 'AVAILABLE_DESC' ? sortValue : undefined;
  const stockValue=params.get('stock');
  const stock=stockValue==='IN_STOCK'||stockValue==='LOW'||stockValue==='OUT'?stockValue:undefined;
  const setInventoryFilter=(key:string,value:string)=>setParams(current=>{const next=new URLSearchParams(current);value?next.set(key,value):next.delete(key);next.set('page','1');return next;});
  const inventory = useQuery({
    queryKey: ["store-inventory", page, filters, sort,stock],
    queryFn: ({ signal }) =>
      callOperation(
        "listStoreInventory",
        { query: { page, size: 20, ...filters, ...(sort ? {sort} : {}),...(stock?{stock}:{}) } },
        { signal },
      ),
    enabled: access.can("inventory.store.read_adjust"),
  });
  const inventoryImages = useCurrentOrderImages(inventory.data?.items ?? []);
  const movements = useQuery({
    queryKey: ["store-stock-movements", movementsPage, filters, historyPeriod],
    queryFn: ({ signal }) =>
      callOperation(
        "listStockMovements",
        {
          query: {
            page: movementsPage,
            size: 10,
            ...filters,
            ...historyPeriod,
          },
        },
        { signal },
      ),
    enabled: access.can("inventory.store.read_adjust"),
  });
  const actors = useAuditActorLabels(
    "STORE",
    access.owner
      ? (movements.data?.items.map((row) => row.actor_user_id) ?? [])
      : [],
  );
  const variantName = (item: {
    product_title?: string;
    sku?: string;
    variant_values?: Record<string, string>;
    variant_id: string;
  }) => {
    const values = variantLabel(item.variant_values, "");
    return item.product_title
      ? `${item.product_title} · ${values || "Phân loại tiêu chuẩn"}${item.sku ? ` · SKU: ${item.sku}` : ""}`
      : `Chưa tải được thông tin phân loại (${item.variant_id})`;
  };
  if (!access.can("inventory.store.read_adjust"))
    return (
      <ErrorView
        error={
          new ApiError(403, "FORBIDDEN", "Bạn chưa có quyền quản lý tồn kho.")
        }
      />
    );
  return (
    <section className="seller-inventory-page">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <h1 style={{ margin: 0 }}>Quản lý tồn kho</h1>
        <button
          type="button"
          className="ui-button ui-button-secondary text-xs"
          disabled={inventory.isFetching || movements.isFetching}
          onClick={() =>
            void Promise.all(
              [
                "store-inventory",
                "store-stock-movements",
                "inventory-reconciliation",
                "stock-commitments",
              ].map((key) => cache.invalidateQueries({ queryKey: [key] })),
            )
          }
        >
          Đọc lại tồn kho và đối chiếu
        </button>
      </div>
      {adjustmentNotice && (
        <div role="status" className="ui-alert ui-alert-success mb-3">
          <span>Đã ghi nhận điều chỉnh: {adjustmentNotice}. </span>
          <Link to={sectionLink("history")}>Xem bút toán mới nhất</Link>
        </div>
      )}
      {inventory.isFetching && inventory.data && (
        <p role="status">
          Đang cập nhật số lượng tồn kho. Vui lòng chờ trước khi điều chỉnh
          tiếp.
        </p>
      )}
      {view === "inventory" && (
        <details className="inventory-explanation">
          <summary>Cách tính tồn</summary>
          <p>Có thể bán = tồn kho − hàng đang giữ cho đơn chưa giao.</p>
        </details>
      )}
      {view === "inventory" && inventory.data?.items && (() => {
        const outOfStockCount = inventory.data.items.filter(i => i.available_quantity === 0).length;
        const lowStockCount = inventory.data.items.filter(i => i.available_quantity > 0 && i.available_quantity < 5).length;
        if (outOfStockCount === 0 && lowStockCount === 0 && stock !== 'LOW' && stock !== 'OUT') return null;
        return (
          <div style={{
            background: '#fffbeb',
            border: '1px solid #fde68a',
            borderRadius: '8px',
            padding: '12px 16px',
            marginBottom: '14px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '12px'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <span style={{ fontSize: '20px' }}>⚠️</span>
              <div>
                <div style={{ fontWeight: 700, fontSize: '13.5px', color: '#92400e' }}>
                  Cảnh báo tồn kho thấp
                </div>
                <div style={{ fontSize: '13px', color: '#78350f', marginTop: '2px' }}>
                  {outOfStockCount > 0 && <span style={{ color: '#dc2626', fontWeight: 600 }}>• Có {outOfStockCount} phân loại đã hết hàng. </span>}
                  {lowStockCount > 0 && <span style={{ color: '#d97706', fontWeight: 600 }}>• Có {lowStockCount} phân loại sắp hết hàng (tồn &lt; 5). </span>}
                  Kịp thời nhập hàng để tránh đơn bị hủy do hết hàng.
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                type="button"
                className="ui-button ui-button-secondary text-xs"
                onClick={() => setInventoryFilter("stock", "LOW")}
                style={{ borderColor: '#f59e0b', color: '#b45309' }}
              >
                Lọc phân loại sắp hết
              </button>
              <button
                type="button"
                className="ui-button ui-button-secondary text-xs"
                onClick={() => setInventoryFilter("stock", "OUT")}
                style={{ borderColor: '#ef4444', color: '#b91c1c' }}
              >
                Lọc phân loại hết hàng
              </button>
            </div>
          </div>
        );
      })()}
      <div className="inventory-filter-bar">
        <form
          key={JSON.stringify(filters)}
          onSubmit={(event) => {
            event.preventDefault();
            const q = String(
              new FormData(event.currentTarget).get("q") ?? "",
            ).trim();
            setParams((current) => {
              const next = new URLSearchParams(current);
              next.delete("page");
              next.delete("history_page");
              next.delete("commitments_page");
              if (q) next.set("q", q);
              else next.delete("q");
              return next;
            });
          }}
        >
          <input
            type="search"
            name="q"
            maxLength={200}
            defaultValue={filters.q ?? ""}
            placeholder="Tìm theo tên, SKU, phân loại..."
          />
          <button type="submit">Tìm</button>
          {Object.keys(filters).length > 0 && (
            <Link to="/seller/inventory">Bỏ lọc</Link>
          )}
        </form>
        {view === "inventory" && (
          <div className="inventory-stock-chips">
            {[
              ["", "Tất cả", ""],
              ["IN_STOCK", "Còn hàng", "is-ok"],
              ["LOW", "Sắp hết", "is-low"],
              ["OUT", "Hết hàng", "is-out"],
            ].map(([value, label, cls]) => (
              <button
                key={value}
                type="button"
                className={`inv-stock-chip${cls ? " " + cls : ""}`}
                aria-pressed={(stock ?? "") === value}
                onClick={() => setInventoryFilter("stock", value)}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>
      {(filters.product_id || filters.variant_id) && (
        <p role="note">
          Đang xem{" "}
          {filters.variant_id
            ? "một phân loại"
            : "các phân loại của một sản phẩm"}{" "}
          từ liên kết. Bộ lọc áp dụng cho cả tồn và lịch sử; bỏ lọc để tìm toàn
          Store.
        </p>
      )}
      <nav className="workspace-sections" aria-label="Khu vực quản lý kho">
        <Link
          aria-current={view === "inventory" ? "page" : undefined}
          to={sectionLink("inventory")}
        >
          Tồn có thể bán
        </Link>
        <span className="workspace-sections-divider" aria-hidden="true" style={{ color: '#cbd5e1', margin: '0 4px' }}>|</span>
        {[
          ["history", "Lịch sử biến động"],
          ["reconciliation", "Đối chiếu theo kỳ"],
          ["commitments", "Hàng đang giữ / đã trừ"],
          ["stats", "Thống kê theo kỳ"],
        ].map(([key, label]) => (
          <Link
            key={key}
            aria-current={view === key ? "page" : undefined}
            to={sectionLink(key)}
          >
            {label}
          </Link>
        ))}
      </nav>
      {inventory.error ? (
        <ErrorView
          error={inventory.error}
          onRetry={() => void inventory.refetch()}
        />
      ) : !inventory.data ? (
        <Loading />
      ) : (
        <>
          {view === "inventory" && (
            <>
              <p className="inventory-result-count">
                {inventory.data.total.toLocaleString("vi-VN")} phân loại
              </p>
              <div className="boot-card market-table-scroll inv-table">
                <table>
                  <thead>
                    <tr>
                      <SortHeader label="Sản phẩm / phân loại" value={sort} ascending="NAME_ASC" descending="NAME_DESC" onChange={value=>setInventoryFilter('sort',value)}/>
                      <th style={{ width: '12%' }}>Tồn kho</th>
                      <th style={{ width: '12%' }}>Đang giữ cho đơn</th>
                      <SortHeader label="Có thể bán" value={sort} ascending="AVAILABLE_ASC" descending="AVAILABLE_DESC" onChange={value=>setInventoryFilter('sort',value)}/>
                      <th style={{ width: '22%', textAlign: 'right' }}>Thao tác</th>
                    </tr>
                  </thead>
                  {groupByProduct(inventory.data.items).map((group, index, groups) => {
                    const first = group[0];
                    // A product at either end of the page may have more variants on the next or previous page.
                    const mayContinue =
                      inventory.data.total > inventory.data.items.length && (index === 0 || index === groups.length - 1);
                    const image = group.map((item) => inventoryImages.get(item.variant_id)).find(Boolean);
                    const total = group.reduce((sum, item) => sum + item.available_quantity, 0);
                    const out = group.filter((item) => item.available_quantity === 0).length;
                    return (
                      <tbody key={first.product_id ?? first.variant_id} className="inv-group">
                        <tr className="inv-product-row">
                          <td colSpan={5}>
                            <div className="inv-product">
                              <span className="inv-product-thumb">
                                {image && <ProductImage src={image} name={first.product_title ?? "sản phẩm"} alt="" />}
                              </span>
                              <span className="inv-product-text">
                                <strong>{first.product_title ?? "Chưa tải được tên sản phẩm"}</strong>
                                <span className="inv-product-meta">
                                  {group.length} phân loại{mayContinue ? " trên trang này" : ""} · Có thể bán {total.toLocaleString("vi-VN")}
                                  {out > 0 && <span className="inv-out"> · {out} hết hàng</span>}
                                </span>
                              </span>
                              {first.product_id && (
                                <span className="inv-product-links">
                                  {access.can("product.store.read_write") && (
                                    <Link to={"/seller/products/" + first.product_id + "/edit"}>Sửa sản phẩm</Link>
                                  )}
                                  <Link to={"/products/" + first.product_id} target="_blank" rel="noopener">
                                    Xem trên gian hàng
                                  </Link>
                                </span>
                              )}
                            </div>
                          </td>
                        </tr>
                        {group.map((item) => {
                          const values = variantLabel(item.variant_values, "");
                          return (
                            <tr key={item.variant_id} className="inv-variant-row">
                              <td>
                                <span className="inv-variant">
                                  <span>{item.product_title ? values || "Phân loại tiêu chuẩn" : variantName(item)}</span>
                                  {item.sku && <span className="inv-sku">SKU: {item.sku}</span>}
                                </span>
                              </td>
                              <td className="inv-num" data-label="Tồn kho">{item.quantity}</td>
                              <td className="inv-num inv-muted" data-label="Đang giữ">{item.reserved_quantity}</td>
                              <td className="inv-num" data-label="Có thể bán">
                                <strong className={item.available_quantity === 0 ? "inv-out" : item.available_quantity < 5 ? "inv-low" : undefined}>
                                  {item.available_quantity}
                                </strong>
                                {item.available_quantity === 0 ? (
                                  <span className="inv-flag inv-out">Hết hàng</span>
                                ) : (
                                  item.available_quantity < 5 && <span className="inv-flag inv-low">Sắp hết</span>
                                )}
                              </td>
                              <td className="inventory-row-actions">
                                <UiButton
                                  variant="secondary"
                                  disabled={!item.product_title || inventory.isFetching}
                                  onClick={() => setSelected(item)}
                                >
                                  Điều chỉnh
                                </UiButton>
                                <ActionMenu label={`Thao tác khác cho ${variantName(item)}`} triggerText="Khác">
                                  <Link
                                    className="ui-button ui-button-secondary"
                                    to={`/seller/inventory?variant_id=${item.variant_id}&view=history#stock-history`}
                                  >
                                    Xem biến động
                                  </Link>
                                  <Link
                                    className="ui-button ui-button-secondary"
                                    to={`/seller/inventory?variant_id=${item.variant_id}&view=reconciliation#stock-reconciliation`}
                                  >
                                    Đối chiếu kỳ
                                  </Link>
                                </ActionMenu>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    );
                  })}
                </table>
                {!inventory.data.items.length && (
                  <p>Chưa có phân loại nào trong kho.</p>
                )}
              </div>
              <Pagination
                page={page}
                size={inventory.data.size}
                total={inventory.data.total}
                showTotal={false}
                onPage={setPage}
              />
            </>
          )}
          {view === "reconciliation" && (
            <InventoryReconciliation variantId={filters.variant_id} />
          )}
          {view === "commitments" && <StockCommitments filters={filters} />}
          {view === "history" && (
            <div id="stock-history" className="boot-card mt-4">
              <h2>Lịch sử biến động kho</h2>
              <form key={(params.get("stock_from")??"")+":"+(params.get("stock_to")??"")} className="stock-period-filter" onSubmit={event=>{event.preventDefault();const data=new FormData(event.currentTarget),from=String(data.get('from')??''),to=String(data.get('to')??'');const end=event.currentTarget.elements.namedItem('to') as HTMLInputElement;end.setCustomValidity(!inventoryPeriod(from,to)?'Chọn kỳ hợp lệ: ngày kết thúc không trước ngày bắt đầu, tối đa 366 ngày.':'');if(!event.currentTarget.reportValidity())return;setParams(current=>{const next=new URLSearchParams(current);next.set('stock_from',from);next.set('stock_to',to);next.set('history_page','1');return next;});}}><label>Từ ngày<input name="from" type="date" required defaultValue={params.get('stock_from')??''}/></label><label>Đến hết ngày<input name="to" type="date" required defaultValue={params.get('stock_to')??''} onChange={event=>event.target.setCustomValidity('')}/></label><button type="submit">Lọc lịch sử</button><button type="button" onClick={()=>setParams(current=>{const next=new URLSearchParams(current);next.delete('stock_from');next.delete('stock_to');next.set('history_page','1');return next;})}>Bỏ lọc ngày</button></form>
              {filters.variant_id &&
                inventory.data?.items.some(
                  (item) => item.variant_id === filters.variant_id,
                ) && (
                  <button
                    type="button"
                    disabled={inventory.isFetching}
                    onClick={() =>
                      setSelected(
                        inventory.data!.items.find(
                          (item) => item.variant_id === filters.variant_id,
                        ),
                      )
                    }
                  >
                    Điều chỉnh
                  </button>
                )}
              {historyPeriod && (
                <p role="note">
                  Đang lọc bút toán từ {params.get("stock_from")} đến hết{" "}
                  {params.get("stock_to")} theo giờ Việt Nam. Bút toán ngoài kỳ
                  này không xuất hiện trong lịch sử đang xem.
                </p>
              )}
              <p className="text-slate-500">
                Nhật ký các lần nhập, xuất và điều chỉnh kho.
              </p>
              {movements.isPending && <Loading />}
              {movements.error && (
                <ErrorView
                  error={movements.error}
                  onRetry={() => void movements.refetch()}
                />
              )}
              {movements.data && (
                <>
                  <div className="market-table-scroll mt-4">
                    <table>
                      <thead>
                        <tr>
                          <th>Thời gian</th>
                          <th>Phân loại / SKU</th>
                          <th>Δ tồn / giữ</th>
                          <th>Tồn / giữ trước → sau</th>
                          <th>Nguồn / người thao tác</th>
                          <th>Lý do</th>
                        </tr>
                      </thead>
                      <tbody>
                        {movements.data.items.map((m) => (
                          <tr key={m.id}>
                            <td>
                              {m.recorded_at || m.occurred_at
                                ? new Date(
                                    (m.recorded_at ?? m.occurred_at)!,
                                  ).toLocaleString("vi-VN", {
                                    timeZone: "Asia/Ho_Chi_Minh",
                                  })
                                : "—"}
                              {!m.recorded_at && (
                                <p>
                                  Thời điểm lịch sử cũ, chưa có mốc ghi bút toán
                                  xác định
                                </p>
                              )}
                            </td>
                            <td>{variantName(m)}{m.product_id&&<span className="inventory-item-links"><Link to={'/products/'+m.product_id}>Xem sản phẩm</Link><Link to={'/seller/inventory?variant_id='+m.variant_id}>Xem tồn hiện tại</Link></span>}</td>
                            <td
                              style={{
                                color:
                                  m.delta_quantity > 0 ? "green" : "crimson",
                                fontWeight: 600,
                              }}
                            >
                              {m.delta_quantity > 0
                                ? `+${m.delta_quantity}`
                                : m.delta_quantity}{" "}
                              /{" "}
                              {m.delta_reserved == null
                                ? "Chưa có dữ liệu giữ"
                                : m.delta_reserved > 0
                                  ? `+${m.delta_reserved}`
                                  : m.delta_reserved}
                            </td>
                            <td>
                              {m.quantity_before == null ? "Lịch sử cũ chưa có mốc đối chiếu" : <div className="stock-change"><span>Tồn: {m.quantity_before} → {m.quantity_after}</span><span>Đang giữ: {m.reserved_before} → {m.reserved_after}</span></div>}
                            </td>
                            <td>
                              {m.order_id && access.can('order.store.read_status_cancel') ? <Link to={'/seller/orders?q='+m.order_id}>Đơn #{m.order_id.slice(-8).toUpperCase()}</Link> : m.order_id ? `Đơn #${m.order_id.slice(-8).toUpperCase()}` : "Điều chỉnh"}
                              <br />
                              {!m.actor_user_id ? (
                                "Lịch sử cũ chưa có người thao tác"
                              ) : access.owner ? (
                                <AuditActor
                                  id={m.actor_user_id}
                                  labels={actors.labels}
                                  loading={actors.isPending}
                                  error={actors.error}
                                />
                              ) : m.actor_user_id === access.userId ? (
                                "Bạn"
                              ) : m.actor_user_id ===
                                "00000000-0000-0000-0000-000000000000" ? (
                                "Hệ thống"
                              ) : (
                                <>
                                  Nhân sự cửa hàng
                                  <br />
                                  <small>{m.actor_user_id}</small>
                                </>
                              )}
                            </td>
                            <td>{m.reason ?? "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {!movements.data.items.length && (
                      <p>Chưa có biến động kho nào được ghi nhận.</p>
                    )}
                  </div>
                  <Pagination
                    page={movementsPage}
                    size={movements.data.size}
                    total={movements.data.total}
                    onPage={setMovementsPage}
                  />
                </>
              )}
            </div>
          )}
          {view === "stats" && (() => {
            const day = (() => {
              const parts = Object.fromEntries(
                new Intl.DateTimeFormat("en", {
                  timeZone: "Asia/Ho_Chi_Minh",
                  year: "numeric", month: "2-digit", day: "2-digit",
                }).formatToParts(new Date()).map((p) => [p.type, p.value]),
              );
              return parts.year + "-" + parts.month + "-" + parts.day;
            })();
            const defaultFrom = day.slice(0, 7) + "-01";
            const defaultTo = day;
            const statFrom = params.get("stock_from") ?? defaultFrom;
            const statTo = params.get("stock_to") ?? defaultTo;
            const items = movements.data?.items ?? [];
            const totalIn = items
              .filter((m) => m.delta_quantity > 0)
              .reduce((s, m) => s + m.delta_quantity, 0);
            const totalOut = items
              .filter((m) => m.delta_quantity < 0)
              .reduce((s, m) => s + Math.abs(m.delta_quantity), 0);
            const net = totalIn - totalOut;
            const uniqueVariants = new Set(items.map((m) => m.variant_id)).size;
            return (
              <div className="boot-card mt-4" id="inventory-stats">
                <h2>Thống kê theo kỳ</h2>
                <form
                  className="inventory-stats-period"
                  key={statFrom + ":" + statTo}
                  onSubmit={(event) => {
                    event.preventDefault();
                    const data = new FormData(event.currentTarget);
                    const from = String(data.get("from") ?? "");
                    const to = String(data.get("to") ?? "");
                    if (!inventoryPeriod(from, to)) return;
                    setParams((current) => {
                      const next = new URLSearchParams(current);
                      next.set("stock_from", from);
                      next.set("stock_to", to);
                      next.set("history_page", "1");
                      next.set("view", "stats");
                      return next;
                    });
                  }}
                >
                  <label>
                    Từ ngày
                    <input name="from" type="date" required defaultValue={statFrom} />
                  </label>
                  <label>
                    Đến hết ngày
                    <input name="to" type="date" required defaultValue={statTo} />
                  </label>
                  <button type="submit">Xem thống kê</button>
                  {(params.get("stock_from") || params.get("stock_to")) && (
                    <button
                      type="button"
                      onClick={() =>
                        setParams((current) => {
                          const next = new URLSearchParams(current);
                          next.delete("stock_from");
                          next.delete("stock_to");
                          next.set("history_page", "1");
                          next.set("view", "stats");
                          return next;
                        })
                      }
                    >
                      Bỏ lọc ngày
                    </button>
                  )}
                </form>
                {movements.isPending && <Loading />}
                {movements.error && (
                  <ErrorView error={movements.error} onRetry={() => void movements.refetch()} />
                )}
                {movements.data && (
                  <>
                    <p role="note" style={{ fontSize: 13, color: "#64748b", marginBottom: 12 }}>
                      Tổng hợp trên {items.length.toLocaleString("vi-VN")} bút toán ở trang {movementsPage} (tổng {movements.data.total.toLocaleString("vi-VN")} bút toán trong kỳ). Chuyển trang bên dưới để xem thêm.
                    </p>
                    <dl className="inventory-stats-grid">
                      <div className="inv-stat-card is-in">
                        <dt>Tổng nhập kho</dt>
                        <dd>+{totalIn.toLocaleString("vi-VN")}</dd>
                      </div>
                      <div className="inv-stat-card is-out">
                        <dt>Tổng xuất kho</dt>
                        <dd>-{totalOut.toLocaleString("vi-VN")}</dd>
                      </div>
                      <div className={`inv-stat-card ${net > 0 ? "is-net-positive" : net < 0 ? "is-net-negative" : "is-neutral"}`}>
                        <dt>Biến động ròng</dt>
                        <dd>{net > 0 ? "+" : ""}{net.toLocaleString("vi-VN")}</dd>
                      </div>
                      <div className="inv-stat-card is-neutral">
                        <dt>Số bút toán</dt>
                        <dd>{movements.data.total.toLocaleString("vi-VN")}</dd>
                      </div>
                      <div className="inv-stat-card is-neutral">
                        <dt>Phân loại có biến động</dt>
                        <dd>{uniqueVariants.toLocaleString("vi-VN")}</dd>
                      </div>
                    </dl>
                    <div className="market-table-scroll mt-4">
                      <table>
                        <thead>
                          <tr>
                            <th>Thời gian</th>
                            <th>Phân loại / SKU</th>
                            <th>Δ tồn / giữ</th>
                            <th>Lý do</th>
                          </tr>
                        </thead>
                        <tbody>
                          {items.map((m) => (
                            <tr key={m.id}>
                              <td>
                                {m.recorded_at || m.occurred_at
                                  ? new Date((m.recorded_at ?? m.occurred_at)!).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })
                                  : "—"}
                              </td>
                              <td>
                                {variantName(m)}
                                {m.product_id && (
                                  <span className="inventory-item-links">
                                    <Link to={"/products/" + m.product_id}>Xem sản phẩm</Link>
                                    <Link to={"/seller/inventory?variant_id=" + m.variant_id}>Xem tồn</Link>
                                  </span>
                                )}
                              </td>
                              <td>
                                <span className={m.delta_quantity > 0 ? "inv-delta-pos" : "inv-delta-neg"}>
                                  {m.delta_quantity > 0 ? `+${m.delta_quantity}` : m.delta_quantity}
                                </span>
                                {" / "}
                                {m.delta_reserved == null ? "—" : m.delta_reserved > 0 ? `+${m.delta_reserved}` : m.delta_reserved}
                              </td>
                              <td>{m.reason ?? "—"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {!items.length && <p>Chưa có biến động kho nào trong kỳ này.</p>}
                    </div>
                    <Pagination
                      page={movementsPage}
                      size={movements.data.size}
                      total={movements.data.total}
                      onPage={setMovementsPage}
                    />
                  </>
                )}
              </div>
            );
          })()}
        </>
      )}
      {selected && (
        <StockAdjustment
          key={selected.variant_id + ":" + selected.version}
          item={selected}
          name={variantName(selected)}
          close={() => setSelected(undefined)}
          done={(reason) => {
            setAdjustmentNotice(reason);
            setSelected(undefined);
            void cache.invalidateQueries({ queryKey: ["store-inventory"] });
            if (movementsPage !== 1) setMovementsPage(1);
            void cache.invalidateQueries({
              queryKey: ["store-stock-movements"],
            });
            void cache.invalidateQueries({
              queryKey: ["inventory-reconciliation"],
            });
            void cache.invalidateQueries({ queryKey: ["stock-commitments"] });
          }}
        />
      )}
    </section>
  );
}
function StockAdjustment({
  item,
  name,
  close,
  done,
}: {
  item: OperationOutputs["listStoreInventory"]["items"][number];
  name: string;
  close: () => void;
  done: (reason: string) => void;
}) {
  const access = useStoreAccess(),
    command = useCommand();
  const storageKey = `pbl6_stock_attempt_${access.userId}_${access.id}_${item.variant_id}`;
  const [restored] = useState<
    OperationInputs["adjustInventory"]["body"] | undefined
  >(() => {
    try {
      const v = JSON.parse(sessionStorage.getItem(storageKey) ?? "null");
      return v?.variant_id === item.variant_id &&
        typeof v.operation_id === "string" &&
        Number.isInteger(v.delta_quantity) &&
        Number.isInteger(v.expected_version) &&
        typeof v.reason === "string"
        ? v
        : undefined;
    } catch {
      return undefined;
    }
  });
  const [mode, setMode] = useState<"ADD" | "REMOVE" | "DELTA">(
    restored ? "DELTA" : "ADD",
  );
  const [amount, setAmount] = useState(restored?.delta_quantity ?? 1),
    [reason, setReason] = useState(restored?.reason ?? ""),
    [uncertain, setUncertain] = useState(!!restored),
    [stale, setStale] = useState(false);
  const pending = useRef<
    OperationInputs["adjustInventory"]["body"] | undefined
  >(restored);
  const clear = () => {
    try {
      sessionStorage.removeItem(storageKey);
    } catch {
      /* storage may be unavailable */
    }
  };
  const delta = mode === "REMOVE" ? -amount : amount;
  const nextQuantity = item.quantity + delta;
  const amountHelpId = useId();
  const amountError =
    !Number.isInteger(delta) || delta === 0 || (mode !== "DELTA" && amount < 0)
      ? mode === "DELTA" ? "Nhập số nguyên khác 0." : "Nhập số nguyên lớn hơn 0."
      : Math.abs(delta) > 2147483647 || nextQuantity > 2147483647
        ? "Số lượng vượt giới hạn cho phép."
        : nextQuantity < item.reserved_quantity
          ? `Tồn sau điều chỉnh không được thấp hơn ${item.reserved_quantity} đang giữ.`
          : null;
  const showAmountError = !uncertain && !stale && !!amountError;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (stale || !reason.trim() || (!pending.current && amountError)) return;
    void command.run(async () => {
      if (!pending.current)
        pending.current = {
          variant_id: item.variant_id,
          delta_quantity: delta,
          reason: reason.trim(),
          operation_id: crypto.randomUUID(),
          expected_version: item.version,
        };
      try {
        sessionStorage.setItem(storageKey, JSON.stringify(pending.current));
      } catch {
        /* Keep the immutable request in memory if storage is unavailable. */
      }
      try {
        await callOperation("adjustInventory", { body: pending.current });
        const submittedReason = pending.current.reason;
        clear();
        done(submittedReason);
      } catch (e) {
        if (
          !(e instanceof ApiError) ||
          e.status === 0 ||
          e.status === 408 ||
          e.status >= 500
        )
          setUncertain(true);
        else if (e.status === 409) {
          setStale(true);
          setUncertain(false);
          clear();
        } else if (!uncertain) {
          pending.current = undefined;
          clear();
        }
        throw e;
      }
    });
  };
  return (
    <Modal
      label="Điều chỉnh tồn kho"
      onClose={close}
      busy={command.busy || uncertain}
    >
      <form onSubmit={submit}>
        <h2>Điều chỉnh tồn kho</h2>
        <p>{name}</p>
        <label>
          Loại điều chỉnh
          <select
            value={mode}
            disabled={uncertain || stale || command.busy}
            onChange={(e) => {
              setMode(e.target.value as typeof mode);
              setAmount(1);
            }}
          >
            <option value="ADD">Nhập thêm</option>
            <option value="REMOVE">Giảm hàng hỏng / thiếu</option>
            <option value="DELTA">Điều chỉnh bù có dấu (+ / −)</option>
          </select>
        </label>
        <label>
          {mode === "DELTA" ? "Số lượng thay đổi có dấu" : "Số lượng"}
          <input
            type="number"
            min={mode === "DELTA" ? -2147483647 : 1}
            max={2147483647}
            step={1}
            required
            aria-invalid={showAmountError || undefined}
            aria-describedby={!uncertain && !stale ? amountHelpId : undefined}
            value={Number.isNaN(amount) ? "" : amount}
            disabled={uncertain || stale || command.busy}
            onChange={(e) =>
              setAmount(e.target.value === "" ? NaN : Number(e.target.value))
            }
          />
        </label>
        {!uncertain && !stale && (
          <p id={amountHelpId} role="status" className={showAmountError ? "inventory-amount-error" : "inventory-amount-help"}>
            {amountError ?? (mode === "ADD" ? "Nhập số lượng nhập thêm vào kho (số nguyên dương)." : mode === "REMOVE" ? "Nhập số lượng giảm trừ do hỏng hoặc thất thoát (số nguyên dương)." : "Nhập số lượng chênh lệch cần bù (+ để tăng, − để giảm).")}
          </p>
        )}
        <label>
          Lý do
          <input
            required
            maxLength={200}
            value={reason}
            disabled={uncertain || stale || command.busy}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
        {command.error != null && <ErrorView error={command.error} />}{" "}
        {uncertain && (
          <p role="status">
            Chưa xác định kết quả. Thử lại sẽ dùng đúng yêu cầu trước đó.
          </p>
        )}
        {stale && (
          <p>
            Dữ liệu đã thay đổi. Đóng và tải lại kho trước khi điều chỉnh tiếp.
          </p>
        )}
        <div className="inventory-adjust-footer">
          <p role="status" className="inventory-adjust-preview">
            {!uncertain && !stale && !amountError && (
              <>Có thể bán {item.available_quantity} → {nextQuantity - item.reserved_quantity} · Đang giữ {item.reserved_quantity}</>
            )}
          </p>
          <div className="ui-actions">
            <UiButton variant="secondary" disabled={command.busy || uncertain} onClick={close}>
              Đóng
            </UiButton>
            <UiButton type="submit" disabled={command.busy || stale || (!uncertain && !!amountError) || !reason.trim()}>
              {uncertain ? "Thử lại điều chỉnh" : "Lưu điều chỉnh"}
            </UiButton>
          </div>
        </div>
      </form>
    </Modal>
  );
}
