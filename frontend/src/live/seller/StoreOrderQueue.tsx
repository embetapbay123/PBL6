import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { MessageCircle, Package } from "lucide-react";
import type { OperationOutputs } from "../../api/operations.generated";
import { callOperation } from "../../api/operations";
import { paymentMethodLabel, orderPaymentLabel } from "../../components/OrderListTools";
import { beforeHandover } from "../../components/order-actions";
import { orderClosureReason, orderStatusWithCancellation } from "../../components/OrderPresentation";
import { variantLabel } from "../../components/variant-identity";
import { SortHeader } from "../../components/SortHeader";
import { ProductImage } from "../../components/ProductImage";
import { useProductBatch } from "../../features/customer/useProductBatch";

type Order = OperationOutputs["listStoreOrders"]["items"][number];
const money = (amount: number) => amount.toLocaleString("vi-VN") + "\u00a0₫";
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
export async function confirmStoreOrder(order: Pick<Order, "id" | "version">, onConfirmed?: () => void) {
  const confirmed = await callOperation("transitionStoreOrder", {
    path: { id: order.id },
    body: { to_status: "CONFIRMED", expected_version: order.version },
  });
  onConfirmed?.();
  return confirmed.status === "CONFIRMED"
    ? callOperation("transitionStoreOrder", {
        path: { id: order.id },
        body: { to_status: "PROCESSING", expected_version: confirmed.version },
      })
    : confirmed;
}

type Item = NonNullable<Order["items"]>[number];
const CONFIRM_HOURS = 48,
  SHOWN_ITEMS = 3;
const timeParts = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh",
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
/** "15/12 13:28" in Vietnam time. */
const shortTime = (value: string | number) => {
  const part = Object.fromEntries(timeParts.formatToParts(new Date(value)).map((p) => [p.type, p.value]));
  return `${part.day}/${part.month} ${part.hour}:${part.minute}`;
};
const shippingLabel: Record<string, string> = {
  PLATFORM: "Giao qua PBL6",
  GHN: "Giao Hàng Nhanh",
  LEGACY_MANUAL: "Shop tự giao",
};

function recipient(order: Order) {
  const address = record(order.address_snapshot);
  return {
    name: typeof address.recipient_name === "string" ? address.recipient_name : "",
    city: typeof address.city === "string" ? address.city : "",
  };
}

function ItemRow({ item, images }: { item: Item; images: Map<string, string> }) {
  const snapshot = record(item.product_snapshot);
  const title = typeof snapshot.title === "string" ? snapshot.title : "Mục đơn cũ chưa lưu tên";
  const values = snapshot.variant_values;
  const variant = (values && typeof values === "object" ? variantLabel(values as Record<string, unknown>, "", title) : "")
    || (typeof snapshot.variant_title === "string" && snapshot.variant_title !== title && snapshot.variant_title !== "Phân loại tiêu chuẩn" ? snapshot.variant_title : "");
  const productId = typeof item.product_id === "string" ? item.product_id : undefined;
  const image =
    typeof snapshot.image_url === "string" && snapshot.image_url.trim()
      ? snapshot.image_url
      : productId
        ? images.get(productId)
        : undefined;
  const quantity = typeof item.quantity === "number" ? item.quantity : 1;
  const sku = typeof item.sku_snapshot === "string" ? item.sku_snapshot : "";
  const price = typeof item.unit_price_vnd === "number" ? item.unit_price_vnd : undefined;
  const thumb = (
    <span className="store-order-thumb">
      {image ? <ProductImage src={image} name={title} alt="" /> : <Package size={18} aria-hidden="true" />}
    </span>
  );
  return (
    <div className="store-order-item">
      {productId ? (
        <Link to={"/products/" + productId} target="_blank" rel="noopener" tabIndex={-1} aria-hidden="true">
          {thumb}
        </Link>
      ) : (
        thumb
      )}
      <span className="store-order-item-text">
        {productId ? (
          <Link className="store-order-item-title" to={"/products/" + productId} target="_blank" rel="noopener" title="Mở trang sản phẩm">
            {title}
          </Link>
        ) : (
          <span className="store-order-item-title">{title}</span>
        )}
        <span className="store-order-muted">
          {variant && "Phân loại: " + variant}
          {sku && <span className="store-order-sku">SKU: {sku}</span>}
        </span>
      </span>
      <span className="store-order-item-qty">
        x{quantity}
        {price !== undefined && <span className="store-order-muted">{money(price)}</span>}
      </span>
    </div>
  );
}

function Items({ order, images }: { order: Order; images: Map<string, string> }) {
  const [all, setAll] = useState(false);
  const items = order.items ?? [];
  if (!items.length) return <span className="store-order-muted">Đơn cũ chưa có dữ liệu món trong bản đọc này.</span>;
  const shown = all ? items : items.slice(0, SHOWN_ITEMS);
  const units = items.reduce((sum, item) => sum + (typeof item.quantity === "number" ? item.quantity : 1), 0);
  return (
    <div className="store-order-items">
      {shown.map((item, index) => (
        <ItemRow key={typeof item.id === "string" ? item.id : index} item={item} images={images} />
      ))}
      {items.length > 1 && (
        <span className="store-order-items-more">
          {items.length} món · {units} sản phẩm
          {items.length > SHOWN_ITEMS && (
            <button type="button" className="store-order-link" onClick={() => setAll(!all)}>
              {all ? "Thu gọn" : "Xem thêm " + (items.length - SHOWN_ITEMS) + " món"}
            </button>
          )}
        </span>
      )}
    </div>
  );
}

/** What the Store does next, with the deadline when the list can tell it (BR-42: 48 hours to confirm). */
function nextStep(order: Order, now = Date.now()): { text: string; urgent?: boolean } | undefined {
  if (beforeHandover(order) && order.cancel_request?.status === "REQUESTED")
    return { text: "Trả lời yêu cầu hủy trước " + shortTime(order.cancel_request.respond_by), urgent: true };
  if (beforeHandover(order) && order.cancel_request?.status === "CANCELLING") return { text: "Chờ hãng xác nhận hủy · không bàn giao kiện" };
  if (order.status === "PENDING") {
    const placed = Date.parse(order.created_at ?? "");
    if (!Number.isFinite(placed)) return { text: "Cần xác nhận đơn" };
    const due = placed + CONFIRM_HOURS * 3600000;
    const left = due - now;
    return left <= 0
      ? { text: "Đã quá hạn xác nhận", urgent: true }
      : { text: "Xác nhận trước " + shortTime(due), urgent: left < 12 * 3600000 };
  }
  if (order.status === "CONFIRMED" || order.status === "PROCESSING")
    return { text: order.shipping_mode === "LEGACY_MANUAL" ? "Đóng gói và tự giao" : "Đóng gói, chờ đơn vị giao đến lấy" };
  if (order.status === "CANCELLED" || order.status === "EXPIRED") return { text: "Lý do: " + orderClosureReason(order) };
  return undefined;
}

function Status({ order }: { order: Order }) {
  const stale = staleShipping(order);
  const step = nextStep(order);
  const tone =
    order.status === "PENDING" || (beforeHandover(order) && order.cancel_request?.status === "REQUESTED")
      ? " is-warning"
      : order.status === "CANCELLED" || order.status === "EXPIRED"
        ? " is-muted"
        : order.status === "COMPLETED"
          ? " is-success"
          : "";
  return (
    <span className="store-order-status">
      <span className={"store-order-state" + tone}>
        {order.status === "PENDING" ? "Chờ xác nhận" : orderStatusWithCancellation(order)}
      </span>
      {stale && (
        <span className="store-order-alert" title="Đơn vị giao chưa báo giao xong. Mở đơn để xem hành trình.">
          {stale}
        </span>
      )}
      {step && <span className={step.urgent ? "store-order-alert" : "store-order-muted"}>{step.text}</span>}
    </span>
  );
}

function Shipping({ order }: { order: Order }) {
  const { city } = recipient(order);
  return (
    <span className="store-order-shipping">
      <span>{shippingLabel[order.shipping_mode ?? ""] ?? "Chưa rõ cách giao"}</span>
      {city && <span className="store-order-muted">Giao tới {city}</span>}
      {order.shipping_delivered_at && (
        <span className="store-order-muted">Đã giao {shortTime(order.shipping_delivered_at)}</span>
      )}
    </span>
  );
}

function Paid({ order }: { order: Order }) {
  const a = order.amounts;
  const discount = a.store_discount_vnd + a.platform_discount_vnd;
  const breakdown =
    "Tiền hàng " + money(a.goods_vnd) + (discount ? " · Giảm " + money(discount) : "") + " · Phí giao " + money(a.shipping_vnd);
  return (
    <span className="store-order-paid">
      <strong className="store-order-money" title={breakdown}>
        {money(a.payable_vnd)}
      </strong>
      <span className="store-order-muted">{order.payment_method === "COD" ? "COD" : paymentMethodLabel(order.payment_method, order.paid_via)}</span>
      <span className="store-order-muted">
        {orderPaymentLabel(order)}
      </span>
    </span>
  );
}

function OrderConversation({orderId}: {orderId:string}) {
  const navigate = useNavigate();
  const [busy,setBusy] = useState(false), [notice,setNotice] = useState("");
  async function find() {
    if (busy) return;
    setBusy(true);
    setNotice("");
    try {
      for (const archived of [false,true]) {
        for (let page = 1; ; page++) {
          const batch = await callOperation("listStoreConversations", {query:{page,size:100,archived}});
          const thread = batch.items.find(row => row.last_order_id === orderId);
          if (thread) {
            navigate("/seller/messages/"+thread.id+(archived?"?archived=true":""));
            return;
          }
          if (!batch.items.length || page * batch.size >= batch.total) break;
        }
      }
      setNotice("Chưa tìm thấy hội thoại có đơn này là đơn được nhắc gần nhất.");
    } catch {
      setNotice("Chưa đọc được danh sách hội thoại. Thử lại sau.");
    } finally { setBusy(false); }
  }
  return <>
    <button type="button" disabled={busy} className="store-order-chat" onClick={() => void find()}>
      <MessageCircle size={14} aria-hidden="true" /> {busy ? "Đang tìm…" : "Nhắn khách"}
    </button>
    {notice && <small role="status">{notice}</small>}
  </>;
}

function OrderHead({ order, pick }: { order: Order; pick?: React.ReactNode }) {
  const { name } = recipient(order);
  return (
    <div className="store-order-head">
      {pick}
      <strong className="store-order-code" title={order.id}>
        Đơn {shortId(order.id)}
      </strong>
      {order.created_at && Number.isFinite(Date.parse(order.created_at)) && (
        <span className="store-order-muted">
          Đặt <time dateTime={order.created_at}>{shortTime(order.created_at)}</time>
        </span>
      )}
      <span className="store-order-buyer">
        Người nhận: <strong>{name || "Chưa lưu"}</strong>
      </span>
      <OrderConversation orderId={order.id} />
    </div>
  );
}

export function StoreOrderQueue({
  orders,
  onOpen,
  busy, onBusy, onConfirmed,
  canConfirm,
  sort,
  onSort,
}: {
  orders: Order[];
  onOpen: (id: string) => void;
  busy: boolean;
  onBusy: () => void;
  onConfirmed: (result: {done:number;failed:string[];partial:string[]}) => void;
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
    if (busy) return;
    onBusy();
    const failed: string[] = [], partial: string[] = [];
    let done = 0;
    for (const order of list) {
      let confirmed = false;
      try {
        await confirmStoreOrder(order, () => { confirmed = true; });
        done++;
      } catch {
        (confirmed ? partial : failed).push(shortId(order.id));
      }
    }
    setPicked(new Set());
    onConfirmed({ done, failed, partial });
  }
  if (!orders.length) return <p>Không có đơn hàng phù hợp.</p>;
  const action = (order: Order) => (
    <span className="store-order-actions">
      {canConfirm && !chosen.length && order.status === "PENDING" && (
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
        Xem chi tiết
      </button>
    </span>
  );
  const pick = (order: Order) =>
    canConfirm && order.status === "PENDING" ? (
      <input
        type="checkbox"
        aria-label={"Chọn đơn " + shortId(order.id)}
        checked={picked.has(order.id)}
        disabled={busy}
        onChange={() => toggle(order.id)}
      />
    ) : undefined;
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
          {!!chosen.length&&<button type="button" disabled={busy} onClick={()=>setPicked(new Set())}>Bỏ chọn</button>}
          {chosen.length > 0 && (
            <button type="button" className="ui-button ui-button-primary" disabled={busy} onClick={() => void confirm(chosen)}>
              {busy ? "Đang xác nhận…" : "Xác nhận " + chosen.length + " đơn"}
            </button>
          )}
        </div>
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
              {onSort ? (
                <SortHeader label="Đơn hàng" value={sort ?? "CREATED_DESC"} ascending="CREATED_ASC" descending="CREATED_DESC" onChange={onSort} />
              ) : (
                <th>Đơn hàng</th>
              )}
              {onSort ? (
                <SortHeader label="Khách trả" value={sort} ascending="TOTAL_ASC" descending="TOTAL_DESC" onChange={onSort} />
              ) : (
                <th>Khách trả</th>
              )}
              <th>Trạng thái</th>
              <th>Vận chuyển</th>
              <th>Thao tác</th>
            </tr>
          </thead>
          {orders.map((order) => (
            <tbody key={order.id} className={"store-order-group" + (picked.has(order.id) ? " is-picked" : "")}>
              <tr className="store-order-head-row">
                <td colSpan={5}>
                  <OrderHead order={order} pick={pick(order)} />
                </td>
              </tr>
              <tr>
                <td className="store-order-product-cell">
                  <Items order={order} images={images} />
                </td>
                <td>
                  <Paid order={order} />
                </td>
                <td>
                  <Status order={order} />
                </td>
                <td>
                  <Shipping order={order} />
                </td>
                <td>{action(order)}</td>
              </tr>
            </tbody>
          ))}
        </table>
      </div>
      <div className="order-queue-cards" role="list" aria-label="Các đơn hàng phù hợp">
        {orders.map((order) => (
          <article className="store-order-card" role="listitem" key={order.id}>
            <OrderHead order={order} pick={pick(order)} />
            <Status order={order} />
            <Items order={order} images={images} />
            <div className="store-order-card-foot">
              <Paid order={order} />
              <Shipping order={order} />
            </div>
            {action(order)}
          </article>
        ))}
      </div>
    </>
  );
}
