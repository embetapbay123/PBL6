import { useState } from "react";
import { Package } from "lucide-react";
import type { OperationOutputs } from "../../api/operations.generated";
import { callOperation } from "../../api/operations";
import { paymentMethodLabel, paymentStatusLabel } from "../../components/OrderListTools";
import { orderStatusWithCancellation } from "../../components/OrderPresentation";
import { SortHeader } from "../../components/SortHeader";
import { ProductImage } from "../../components/ProductImage";
import { useProductBatch } from "../../features/customer/useProductBatch";

type Order = OperationOutputs["listStoreOrders"]["items"][number];
const money = (amount: number) => amount.toLocaleString("vi-VN") + " ₫";
const shortId = (id: string) => "#" + id.slice(-8).toUpperCase();
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" ? (value as Record<string, unknown>) : {};
const STALE_SHIPPING_DAYS = 5,
  STALE_ORDER_DAYS = 7;

/** A shipment still open long enough to need a look. The list has no timeline, so the order date stands in. */
export function staleShipping(order: Order, now = Date.now()) {
  if (order.status !== "SHIPPED" || order.shipping_delivered_at) return undefined;
  const shipped = [...(order.timeline ?? [])].reverse().find((entry) => entry.status === "SHIPPED");
  const since = Date.parse(shipped?.occurred_at ?? order.created_at ?? "");
  if (!Number.isFinite(since)) return undefined;
  const days = Math.floor((now - since) / 86400000);
  if (shipped) return days >= STALE_SHIPPING_DAYS ? "Đang giao " + days + " ngày" : undefined;
  return days >= STALE_ORDER_DAYS ? "Đặt " + days + " ngày, chưa giao xong" : undefined;
}

/** Confirming also starts preparation (D-41), so the Store goes straight to booking pickup. */
export async function confirmStoreOrder(order: Pick<Order, "id" | "version">) {
  const confirmed = await callOperation("transitionStoreOrder", {
    path: { id: order.id },
    body: { to_status: "CONFIRMED", expected_version: order.version },
  });
  return confirmed.status === "CONFIRMED"
    ? callOperation("transitionStoreOrder", {
        path: { id: order.id },
        body: { to_status: "PROCESSING", expected_version: confirmed.version },
      })
    : confirmed;
}

function Items({ order, images }: { order: Order; images: Map<string, string> }) {
  const items = order.items ?? [];
  if (!items.length) return <span className="store-order-muted">Đơn cũ chưa có dữ liệu món trong bản đọc này.</span>;
  const first = record(items[0].product_snapshot);
  const title = typeof first.title === "string" ? first.title : "Mục đơn cũ chưa lưu tên";
  const variant =
    typeof first.variant_title === "string" && first.variant_title ? first.variant_title : "";
  const image =
    typeof first.image_url === "string" && first.image_url.trim()
      ? first.image_url
      : typeof items[0].product_id === "string"
        ? images.get(items[0].product_id)
        : undefined;
  const units = items.reduce((sum, item) => sum + (typeof item.quantity === "number" ? item.quantity : 1), 0);
  return (
    <div className="store-order-items">
      <span className="store-order-thumb">
        {image ? <ProductImage src={image} name={title} alt="" /> : <Package size={18} aria-hidden="true" />}
      </span>
      <span className="store-order-items-text">
        <span className="store-order-item-title">{title}</span>
        <span className="store-order-muted">
          {variant && variant + " · "}x{typeof items[0].quantity === "number" ? items[0].quantity : 1}
          {items.length > 1 && <> · và {items.length - 1} món khác ({units} sản phẩm)</>}
        </span>
      </span>
    </div>
  );
}

function Status({ order }: { order: Order }) {
  const stale = staleShipping(order);
  return (
    <span className="store-order-status">
      <span className={"market-badge" + (order.status === "PENDING" ? " is-warning" : "")}>
        {order.status === "PENDING" ? "Chờ xác nhận" : orderStatusWithCancellation(order)}
      </span>
      {order.cancel_request?.status === "REQUESTED" && (
        <span className="market-badge is-danger">Khách yêu cầu hủy</span>
      )}
      {stale && (
        <span className="market-badge is-danger" title="Đơn vị giao chưa báo giao xong. Mở đơn để xem hành trình.">
          {stale}
        </span>
      )}
    </span>
  );
}

export function StoreOrderQueue({
  orders,
  onOpen,
  onConfirmed,
  canConfirm,
  sort,
  onSort,
}: {
  orders: Order[];
  onOpen: (id: string) => void;
  onConfirmed: () => void;
  canConfirm: boolean;
  sort?: string;
  onSort?: (value: string) => void;
}) {
  const ids = orders.flatMap((order) =>
    (order.items ?? []).map((item) => item.product_id).filter((id): id is string => typeof id === "string"),
  );
  const products = useProductBatch(ids),
    images = new Map<string, string>();
  if (!products.error)
    for (const product of products.data ?? [])
      if (product.id && product.images?.[0]?.image_url) images.set(product.id, product.images[0].image_url);
  const pending = orders.filter((order) => order.status === "PENDING");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ done: number; failed: string[] }>();
  const chosen = pending.filter((order) => picked.has(order.id));
  const allPicked = pending.length > 0 && chosen.length === pending.length;
  const toggle = (id: string) =>
    setPicked((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  async function confirm(list: Order[]) {
    setBusy(true);
    setResult(undefined);
    const failed: string[] = [];
    let done = 0;
    for (const order of list) {
      try {
        await confirmStoreOrder(order);
        done++;
      } catch {
        failed.push(shortId(order.id));
      }
    }
    setBusy(false);
    setPicked(new Set());
    setResult({ done, failed });
    onConfirmed();
  }
  if (!orders.length) return <p>Không có đơn hàng phù hợp.</p>;
  const picking = canConfirm && pending.length > 0;
  const action = (order: Order) => (
    <span className="store-order-actions">
      {canConfirm && order.status === "PENDING" && (
        <button
          type="button"
          className="ui-button ui-button-primary"
          disabled={busy}
          aria-label={"Xác nhận đơn " + shortId(order.id)}
          onClick={() => void confirm([order])}
        >
          Xác nhận
        </button>
      )}
      <button type="button" className="ui-button ui-button-secondary" onClick={() => onOpen(order.id)}>
        Xem đơn
      </button>
    </span>
  );
  const recipient = (order: Order) => {
    const address = record(order.address_snapshot);
    return typeof address.recipient_name === "string" ? address.recipient_name : "Chưa lưu người nhận";
  };
  const created = (order: Order) =>
    order.created_at && Number.isFinite(Date.parse(order.created_at)) ? (
      <time dateTime={order.created_at}>
        {new Date(order.created_at).toLocaleString("vi-VN", {
          timeZone: "Asia/Ho_Chi_Minh",
          day: "2-digit",
          month: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
        })}
      </time>
    ) : null;
  const payment = (order: Order) =>
    (order.payment_method === "COD" ? "COD" : paymentMethodLabel(order.payment_method)) +
    " · " +
    paymentStatusLabel(order.payment_status, order.amounts.payable_vnd, order.payment_method, order.refunded_vnd);
  return (
    <>
      {canConfirm && pending.length > 0 && (
        <div className="store-order-bulk" role="group" aria-label="Xác nhận nhiều đơn">
          <label>
            <input
              type="checkbox"
              checked={allPicked}
              disabled={busy}
              onChange={() => setPicked(allPicked ? new Set() : new Set(pending.map((order) => order.id)))}
            />
            Chọn tất cả đơn chờ xác nhận ({pending.length})
          </label>
          {chosen.length > 0 && (
            <button type="button" className="ui-button ui-button-primary" disabled={busy} onClick={() => void confirm(chosen)}>
              {busy ? "Đang xác nhận…" : "Xác nhận " + chosen.length + " đơn"}
            </button>
          )}
        </div>
      )}
      {result && (
        <p role="status" className={"store-order-bulk-result" + (result.failed.length ? " has-errors" : "")}>
          {result.done > 0 && "Đã xác nhận " + result.done + " đơn. "}
          {result.failed.length > 0 &&
            "Chưa xác nhận được " + result.failed.join(", ") + ". Mở đơn để xem lý do."}
        </p>
      )}
      <div
        className="market-table-scroll order-queue-table store-order-table"
        role="region"
        aria-label="Danh sách đơn hàng, cuộn ngang để xem đủ cột"
        tabIndex={0}
      >
        <table>
          <thead>
            <tr>
              {picking && <th className="store-order-pick"><span className="sr-only">Chọn</span></th>}
              {onSort ? (
                <SortHeader label="Đơn hàng" value={sort ?? "CREATED_DESC"} ascending="CREATED_ASC" descending="CREATED_DESC" onChange={onSort} />
              ) : (
                <th>Đơn hàng</th>
              )}
              <th>Sản phẩm</th>
              <th>Trạng thái</th>
              {onSort ? (
                <SortHeader label="Phải trả" value={sort} ascending="TOTAL_ASC" descending="TOTAL_DESC" onChange={onSort} />
              ) : (
                <th>Phải trả</th>
              )}
              <th>
                <span className="sr-only">Thao tác</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {orders.map((order) => (
              <tr key={order.id} className={picked.has(order.id) ? "is-picked" : undefined}>
                {picking && (
                  <td className="store-order-pick">
                    {order.status === "PENDING" && (
                      <input
                        type="checkbox"
                        aria-label={"Chọn đơn " + shortId(order.id)}
                        checked={picked.has(order.id)}
                        disabled={busy}
                        onChange={() => toggle(order.id)}
                      />
                    )}
                  </td>
                )}
                <td>
                  <strong className="store-order-code" title={order.id}>
                    Đơn {shortId(order.id)}
                  </strong>
                  <span className="store-order-muted">
                    {recipient(order)} · {created(order)}
                  </span>
                </td>
                <td className="store-order-product-cell">
                  <Items order={order} images={images} />
                </td>
                <td>
                  <Status order={order} />
                </td>
                <td>
                  <strong className="store-order-money">{money(order.amounts.payable_vnd)}</strong>
                  <span className="store-order-muted">{payment(order)}</span>
                </td>
                <td>{action(order)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="order-queue-cards" role="list" aria-label="Các đơn hàng phù hợp">
        {orders.map((order) => (
          <article className="store-order-card" role="listitem" key={order.id}>
            <header>
              {canConfirm && order.status === "PENDING" && (
                <input
                  type="checkbox"
                  aria-label={"Chọn đơn " + shortId(order.id)}
                  checked={picked.has(order.id)}
                  disabled={busy}
                  onChange={() => toggle(order.id)}
                />
              )}
              <h3 title={order.id}>Đơn {shortId(order.id)}</h3>
              <Status order={order} />
            </header>
            <Items order={order} images={images} />
            <p className="store-order-muted">
              {recipient(order)} · {created(order)}
            </p>
            <p>
              <strong className="store-order-money">{money(order.amounts.payable_vnd)}</strong>{" "}
              <span className="store-order-muted">{payment(order)}</span>
            </p>
            {action(order)}
          </article>
        ))}
      </div>
    </>
  );
}
