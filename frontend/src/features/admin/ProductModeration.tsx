import { Modal } from "../../components/Modal";
import { useConfirm } from "../../components/ConfirmDialog";
import { useUnsavedChanges } from "../../components/useUnsavedChanges";
import { FormEvent, useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { OperationOutputs } from "../../api/operations.generated";
import { callOperation } from "../../api/operations";
import { useSearchParams } from "react-router-dom";
import { useAdminParties, AdminStoreIdentity } from "./AdminParties";
import { ApiError, isUncertainMutation } from "../../api/client";
import {
  Empty,
  ErrorView,
  Loading,
  Pagination,
} from "../../bootstrap/components";
import { ProductModerationNotice } from "../seller/ProductModerationNotice";
import { ImagePreview } from "../../components/ImagePreview";
import { ProductImage } from "../../components/ProductImage";
import { SellerRefreshButton, SellerTabs } from "../../components/seller/SellerPage";
type Product = OperationOutputs["listAdminProducts"]["items"][number];
export function ProductModeration() {
  const [notice,setNotice] = useState("");
  const [params, setParams] = useSearchParams(),
    raw = Number(params.get("page")),
    page = Number.isSafeInteger(raw) && raw > 0 ? raw : 1,
    q = params.get("q") ?? "",
    status =
      params.get("moderation_status") === "HIDDEN"
        ? "HIDDEN"
        : params.get("moderation_status") === "VISIBLE"
          ? "VISIBLE"
          : "";
  const [search, setSearch] = useState(q),
    [revision, setRevision] = useState(0),
    [selectedId, setSelectedId] = useState("");
  useEffect(() => setSearch(q), [q]);
  const setFilter = (key: string, value: string) =>
    setParams((current) => {
      const next = new URLSearchParams(current);
      next.delete("page");
      value ? next.set(key, value) : next.delete(key);
      return next;
    });
  const setPage = (value: number) => setFilter("page", String(value));
  const query = useQuery({
    queryKey: ["admin-products", page, q, status],
    refetchOnWindowFocus: false,
    queryFn: () =>
      callOperation("listAdminProducts", {
        query: {
          page,
          size: 20,
          ...(q ? { q } : {}),
          ...(status ? { moderation_status: status } : {}),
        },
      }),
  });
  const parties = useAdminParties(
    query.data?.items.map((p) => p.store_id) ?? [],
  );
  async function reload() {
    const result = await query.refetch();
    if (result.error) throw result.error;
    setRevision((value) => value + 1);
  }
  const selected = query.error ? undefined : query.data?.items.find((product) => product.id === selectedId);
  return (
    <section
      id="moderation-products"
      className="seller-panel admin-panel"
      aria-label="Kiểm duyệt sản phẩm"
    >
      <SellerTabs
        variant="chips"
        label="Lọc theo hiển thị"
        value={status}
        onChange={(value) => setFilter("moderation_status", value)}
        items={[
          { value: "", label: "Tất cả" },
          { value: "VISIBLE", label: "Được hiển thị" },
          { value: "HIDDEN", label: "Bị ẩn" },
        ]}
      />
      <form
        className="admin-filters"
        onSubmit={(event) => {
          event.preventDefault();
          setFilter("q", search.trim());
        }}
      >
        <label className="inset-field">
          <span>Tìm sản phẩm</span>
          <input
            type="search" placeholder="Tên, mã sản phẩm hoặc SKU"
            maxLength={200}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <button className="ui-button ui-button-secondary">Tìm kiếm</button>
        <button type="button" className="ui-button ui-button-secondary" disabled={!q && !search}
          onClick={() => { setSearch(""); setFilter("q", ""); }}>Đặt lại</button>
        <SellerRefreshButton busy={query.isFetching} onClick={() => void reload().catch(() => {})} />
      </form>
      {notice && <p role="status">{notice}</p>}
      {query.isLoading && <Loading />}
      {query.error && (
        <ErrorView error={query.error} onRetry={() => void query.refetch()} />
      )}
      {parties.error && (
        <ErrorView
          error={parties.error}
          onRetry={() => void parties.refetch()}
        />
      )}
      {query.data && !query.error && (
        <>
          {!query.data.items.length ? (
            <Empty>Không tìm thấy sản phẩm trong bộ lọc này.</Empty>
          ) : (
            <>
              <h2 className="admin-count">{query.data.total.toLocaleString("vi-VN")} sản phẩm</h2>
              <div className="market-table-scroll" role="region" aria-label="Danh sách sản phẩm, cuộn ngang để xem đủ cột" tabIndex={0}>
                <table className="admin-moderation-table">
                  <thead>
                    <tr>
                      <th>Sản phẩm</th>
                      <th>Shop</th>
                      <th>Giá</th>
                      <th>Bán hàng</th>
                      <th>Hiển thị</th>
                      <th>Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {query.data.items.map((product) => (
                      <tr key={product.id}>
                        <td>
                          <div className="admin-product">
                            <ProductImage src={product.images?.[0]?.image_url} name={product.title} alt="" />
                            <div>
                              <span className="admin-product-title">{product.title}</span>
                              <small className="admin-muted">{product.variants?.length ?? 0} phân loại · Mã {product.id ? "#" + product.id.slice(-8).toUpperCase() : "—"}</small>
                            </div>
                          </div>
                        </td>
                        <td><AdminStoreIdentity compact id={product.store_id} parties={parties} /></td>
                        <td className="whitespace-nowrap">{priceRange(product)}</td>
                        <td>{sellingLabel(product)}</td>
                        <td>
                          <span className={"market-badge " + (product.moderation_status === "VISIBLE" ? "is-success" : "is-warning")}>
                            {product.moderation_status === "VISIBLE" ? "Được hiển thị" : "Bị ẩn"}
                          </span>
                        </td>
                        <td>
                          <button type="button" className="ui-button ui-button-secondary" aria-label={"Kiểm duyệt " + product.title}
                            onClick={() => { setNotice(""); setSelectedId(product.id ?? ""); }}>
                            Kiểm duyệt
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
          <Pagination
            page={page}
            size={query.data.size}
            total={query.data.total}
            showTotal={false}
            onPage={setPage}
          />
        </>
      )}
      {selected && (
        <ProductDecision
          key={selected.id + ":" + selected.version + ":" + revision}
          product={selected}
          onClose={() => setSelectedId("")}
          onSaved={() => { setSelectedId(""); setNotice((selected.moderation_status==="HIDDEN"?"Đã bỏ ẩn ":"Đã ẩn ") + selected.title + "."); }}
          reload={reload}
          parties={parties}
        />
      )}
    </section>
  );
}
const sellingLabel = (product: Product) =>
  product.status === "ACTIVE" ? "Đang bán" : product.status === "DRAFT" ? "Bản nháp" : "Dừng bán";
function priceRange(product: Product) {
  const prices = (product.variants ?? []).map((variant) => variant.price_vnd);
  if (!prices.length) return "—";
  const money = (value: number) => value.toLocaleString("vi-VN") + "₫";
  const low = Math.min(...prices), high = Math.max(...prices);
  return low === high ? money(low) : money(low) + " - " + money(high);
}
function ProductFacts({product}: {product: Product}) {
  const variants = product.variants ?? [];
  const axes = new Map(product.variant_axes?.map(axis => [axis.code,axis.name]));
  const labels: Record<string,string> = {color:"Màu",size:"Kích cỡ",brand:"Thương hiệu",material:"Chất liệu",origin:"Xuất xứ",care:"Bảo quản",dimensions:"Quy cách"};
  const name = (key: string) => axes.get(key) || labels[key.toLowerCase()] || key;
  const variantKeys = new Set([...axes.keys(), ...variants.flatMap(v => Object.keys(v.variant_values ?? {}))]);
  const general = Object.entries(product.attributes ?? {}).filter(([key]) => !variantKeys.has(key));
  const rows = <ul className="admin-variants">
    {variants.map(v => <li key={v.id}>
      {v.sku} · {Array.from(variantKeys).map(key => name(key) + " " + (v.variant_values?.[key] ?? "chưa rõ")).join(" · ") || "Tiêu chuẩn"}
      {" · "}{v.price_vnd.toLocaleString("vi-VN")}₫ · {v.status === "ACTIVE" ? "Đang bán" : v.status === "STOPPED" ? "Dừng bán" : "Chưa rõ trạng thái"}
    </li>)}
    {!variants.length && <li>Chưa có dữ liệu phân loại.</li>}
  </ul>;
  return <>
    {product.description && (product.description.length <= 240
      ? <p className="whitespace-pre-wrap">{product.description}</p>
      : <details><summary>{product.description.slice(0,120)}… Xem đầy đủ</summary><p className="whitespace-pre-wrap">{product.description}</p></details>)}
    {!!general.length && <dl className="admin-facts">{general.map(([key,value]) => <div key={key}><dt>{name(key)}</dt><dd>{Array.isArray(value) ? value.join(", ") : String(value)}</dd></div>)}</dl>}
    {variants.length > 4 ? <details><summary>Phân loại và giá ({variants.length})</summary>{rows}</details> : <><h3>Phân loại và giá</h3>{rows}</>}
  </>;
}

function ProductDecision({
  product,
  reload,
  onClose,
  onSaved,
  parties,
}: {
  product: Product;
  onClose: () => void;
  onSaved: () => void;
  reload: () => Promise<void>;
  parties: ReturnType<typeof useAdminParties>;
}) {
  const { confirm, dialog } = useConfirm();
  const [reason, setReason] = useState(""),
    [busy, setBusy] = useState(false),
    [blocked, setBlocked] = useState(false),
    [error, setError] = useState<unknown>();
  const visible = product.moderation_status === "VISIBLE",
    missing =
      product.version === undefined ||
      !product.id ||
      !product.store_id ||
      !parties.stores.has(product.store_id) ||
      parties.isFetching;
  useUnsavedChanges(!!reason.trim() || busy || blocked);
  async function closeDecision() {
    if (busy) return;
    if (
      !blocked && reason.trim() &&
      !(await confirm({
        title: "Bỏ lý do chưa gửi?",
        description:
          "Nội dung chưa lưu sẽ bị bỏ. Chưa có quyết định kiểm duyệt nào được gửi.",
        confirmLabel: "Bỏ bản nháp",
      }))
    )
      return;
    onClose();
    // The result was unclear: show the current state before anyone decides again.
    if (blocked) void reload().catch(() => {});
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || blocked || missing || !product.id || !reason.trim()) return;
    setBusy(true);
    setError(undefined);
    const input = {
      path: { id: product.id },
      body: { expected_version: product.version!, reason: reason.trim() },
    };
    try {
      if (visible) await callOperation("hideProduct", input);
      else await callOperation("restoreProduct", input);
      onSaved();
      await reload();
    } catch (e) {
      setError(e);
      if (isUncertainMutation(e) || (e instanceof ApiError && e.status === 409))
        setBlocked(true);
    } finally {
      setBusy(false);
    }
  }
  const action = visible ? "Ẩn sản phẩm" : "Bỏ ẩn sản phẩm";
  return (
    <>
      {dialog}
      <Modal label={"Kiểm duyệt " + product.title} busy={busy} onClose={() => void closeDecision()}>
        <form className="shop-dialog seller-dialog admin-moderation-dialog" onSubmit={submit}>
          <h2>{product.title}</h2>
          <div className="shop-dialog-body">
            <dl className="admin-facts">
              <div><dt>Shop</dt><dd><AdminStoreIdentity id={product.store_id} parties={parties} /></dd></div>
              <div><dt>Bán hàng</dt><dd>{sellingLabel(product)}</dd></div>
              <div><dt>Hiển thị</dt><dd>{visible ? "Được hiển thị" : "Bị ẩn"}</dd></div>
            </dl>
            {!!product.images?.length && (
              <div className="market-moderation-images">
                {product.images.map((image, index) => (
                  <ImagePreview
                    key={image.id}
                    src={image.image_url}
                    name={product.title + " — ảnh " + (index + 1)}
                  />
                ))}
              </div>
            )}
            <ProductFacts product={product} />
            <ProductModerationNotice product={product} />
            <label>
              Lý do {visible ? "ẩn sản phẩm" : "bỏ ẩn"}
              <textarea
                aria-label="Lý do kiểm duyệt sản phẩm"
                required
                rows={3}
                placeholder={visible ? "Shop sẽ đọc lý do này để sửa sản phẩm" : undefined}
                maxLength={200}
                value={reason}
                disabled={busy || blocked || missing}
                onChange={(event) => setReason(event.target.value)}
              />
            </label>
            {!visible && <p>Bỏ ẩn giữ nguyên trạng thái bán của Shop.</p>}
            {error !== undefined && <ErrorView error={error} />}
          </div>
          <footer>
            <button type="button" className="ui-button ui-button-secondary" disabled={busy} onClick={() => void closeDecision()}>Đóng</button>
            {blocked || missing ? (
              <button
                type="button"
                className="ui-button ui-button-primary"
                disabled={busy}
                onClick={() => {
                  setBusy(true);
                  void reload().catch(setError).finally(() => setBusy(false));
                }}
              >
                Tải lại để xử lý tiếp
              </button>
            ) : (
              <button className={"ui-button " + (visible ? "ui-button-danger" : "ui-button-primary")} disabled={busy || !reason.trim()}>
                {busy ? "Đang lưu…" : action}
              </button>
            )}
          </footer>
        </form>
      </Modal>
    </>
  );
}
