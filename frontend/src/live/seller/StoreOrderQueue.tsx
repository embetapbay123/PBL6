import { useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { CircleHelp, Package, UserRound } from "lucide-react";
import type { OperationOutputs } from "../../api/operations.generated";
import { callOperation } from "../../api/operations";
import { OrderStoreLabel, paymentMethodLabel, orderPaymentLabel, refundStatusLabel } from "../../components/OrderListTools";
import { beforeHandover } from "../../components/order-actions";
import { orderClosureReason, orderStatusWithCancellation } from "../../components/OrderPresentation";
import { variantLabel } from "../../components/variant-identity";
import { ProductImage } from "../../components/ProductImage";
import { useProductBatch } from "../../features/customer/useProductBatch";
import { carrierNames } from "../../features/seller/orders/toShip";

type Order = OperationOutputs["listStoreOrders"]["items"][number];
const money = (amount: number) => amount.toLocaleString("vi-VN") + "₫";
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

function staleForAdmin(order: Order, now = Date.now()) {
  if (order.status !== "SHIPPED") return undefined;
  const shipped = [...(order.timeline ?? [])].reverse().find((entry) => entry.status === "SHIPPED");
  const days = Math.floor((now - Date.parse(shipped?.occurred_at ?? "")) / 86400000);
  return days >= STALE_ORDER_DAYS ? "Gửi hàng " + days + " ngày, chưa hoàn tất" : undefined;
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

function ItemRow({ item, images, admin }: { item: Item; images: Map<string, string>; admin?: boolean }) {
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
        {admin && price !== undefined && <span className="store-order-muted">{money(price)}</span>}
      </span>
    </div>
  );
}

function Items({ order, images, admin }: { order: Order; images: Map<string, string>; admin?: boolean }) {
  const [all, setAll] = useState(false);
  const items = order.items ?? [];
  if (!items.length) return <span className="store-order-muted">Đơn cũ chưa có dữ liệu món trong bản đọc này.</span>;
  const shown = all ? items : items.slice(0, SHOWN_ITEMS);
  const units = items.reduce((sum, item) => sum + (typeof item.quantity === "number" ? item.quantity : 1), 0);
  return (
    <div className="store-order-items">
      {shown.map((item, index) => (
        <ItemRow key={typeof item.id === "string" ? item.id : index} item={item} images={images} admin={admin} />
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
    if (!Number.isFinite(placed)) return { text: "Cần chuẩn bị hàng" };
    const due = placed + CONFIRM_HOURS * 3600000;
    const left = due - now;
    return left <= 0
      ? { text: "Đã quá hạn chuẩn bị hàng", urgent: true }
      : { text: "Chuẩn bị hàng trước " + shortTime(due), urgent: left < 12 * 3600000 };
  }
  if (order.status === "CONFIRMED" || order.status === "PROCESSING")
    return { text: order.shipping_mode === "LEGACY_MANUAL" ? "Đóng gói và tự giao" : "Đóng gói, chờ đơn vị giao đến lấy" };
  if (order.status === "CANCELLED" || order.status === "EXPIRED") return { text: "Lý do: " + orderClosureReason(order) };
  return undefined;
}

function Status({ order, admin }: { order: Order; admin?: boolean }) {
  // The admin list has no delivery time, so it only says how long ago the parcel left.
  const stale = admin ? staleForAdmin(order) : staleShipping(order);
  // The next step is the Shop's work; the platform only needs to know why an order closed.
  const step = admin && !["CANCELLED", "EXPIRED"].includes(order.status) ? undefined : nextStep(order);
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
        {!admin && ["PENDING", "CONFIRMED", "PROCESSING"].includes(order.status) ? "Chờ lấy hàng" : order.status === "PENDING" ? "Chờ xác nhận" : orderStatusWithCancellation(order)}
      </span>
      {stale && (
        <span className="store-order-alert" title={admin ? undefined : "Đơn vị giao chưa báo giao xong. Mở đơn để xem hành trình."}>
          {stale}
        </span>
      )}
      {step && <span className={step.urgent ? "store-order-alert" : "store-order-muted"}>{step.text}</span>}
    </span>
  );
}

function Shipping({ order, admin }: { order: Order; admin?: boolean }) {
  const { city } = recipient(order);
  if (!admin)
    return (
      <span className="ship-carrier">
        <span>Tiêu chuẩn</span>
        <small>{carrierNames[order.shipping_mode ?? ""] ?? "Chưa rõ đơn vị"}</small>
        {order.shipping_delivered_at && <small>Đã giao {shortTime(order.shipping_delivered_at)}</small>}
      </span>
    );
  return (
    <span className="store-order-shipping">
      {admin && !order.shipping_mode ? <span>Giao tới {city || "địa chỉ chưa lưu"}</span> : <span>{shippingLabel[order.shipping_mode ?? ""] ?? "Chưa rõ cách giao"}</span>}
      {city && !(admin && !order.shipping_mode) && <span className="store-order-muted">Giao tới {city}</span>}
      {order.shipping_delivered_at && (
        <span className="store-order-muted">Đã giao {shortTime(order.shipping_delivered_at)}</span>
      )}
    </span>
  );
}

function Paid({ order, admin }: { order: Order; admin?: boolean }) {
  const a = order.amounts;
  const discount = a.store_discount_vnd + a.platform_discount_vnd;
  const breakdown =
    "Tiền hàng " + money(a.goods_vnd) + (discount ? " · Giảm " + money(discount) : "") + " · Phí giao " + money(a.shipping_vnd);
  return (
    <span className="store-order-paid">
      <strong className="store-order-money" title={breakdown}>
        {money(a.payable_vnd)}
      </strong>
      {admin
        ? <span className="store-order-muted">{order.payment_method === "COD" ? "COD" : paymentMethodLabel(order.payment_method, order.paid_via)}</span>
        : <span className="store-order-muted" title={orderPaymentLabel(order)}>{order.payment_method === "COD" ? "Thanh toán khi nhận hàng" : "Thanh toán trực tuyến"}</span>}
      {/* The method alone would hide money that is not where the Shop expects it. */}
      {!admin && ["UNKNOWN", "FAILED", "REFUNDED"].includes(order.payment_status ?? "") && <span className="store-order-muted">{orderPaymentLabel(order)}</span>}
      {admin && <span className="store-order-muted">
        {orderPaymentLabel(order)}
      </span>}
      {admin && order.refund_status && <span className="store-order-muted">Hoàn tiền: {refundStatusLabel(order.refund_status)}</span>}
    </span>
  );
}

function OrderConversation({orderId,name}: {orderId:string;name:string}) {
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
    <button type="button" disabled={busy} className="ship-chat" title="Nhắn người mua" aria-label={"Nhắn " + (name || "người mua") + ", đơn " + orderId.slice(-8).toUpperCase()} aria-busy={busy || undefined} onClick={() => void find()}>
      <svg width="16" height="14" viewBox="0 0 16 14" aria-hidden="true"><path fill="currentColor" d="M1.5 0h13A1.5 1.5 0 0 1 16 1.5v11.8l-3-2.3H1.5A1.5 1.5 0 0 1 0 9.5v-8A1.5 1.5 0 0 1 1.5 0Z" /><path fill="none" stroke="#fff" strokeLinecap="round" d="M4.5 4v.6M11.5 4v.6M5 7.3c1.8 1.5 4.2 1.5 6 0" /></svg>
    </button>
    {notice && <small role="status">{notice}</small>}
  </>;
}

function OrderHead({ order, admin }: { order: Order; admin?: boolean }) {
  const { name } = recipient(order);
  const placed = order.created_at && Number.isFinite(Date.parse(order.created_at)) && (
    <span className="store-order-muted">
      Đặt <time dateTime={order.created_at}>{shortTime(order.created_at)}</time>
    </span>
  );
  if (!admin)
    return (
      <div className="store-order-head">
        <span className="ship-avatar" aria-hidden="true"><UserRound size={14} /></span>
        <span className="ship-buyer">{name || "Chưa lưu tên người mua"}</span>
        <OrderConversation orderId={order.id} name={name} />
        <span className="ship-head-code">
          <span title={order.id + (order.created_at ? " · Đặt " + shortTime(order.created_at) : "")}>Mã đơn hàng {order.id.slice(-8).toUpperCase()}</span>
        </span>
      </div>
    );
  return (
    <div className="store-order-head">
      <strong className="store-order-code" title={order.id}>
        Đơn {shortId(order.id)}
      </strong>
      {placed}
      <span className="store-order-buyer">
        Người nhận: <strong>{name || "Chưa lưu"}</strong>
      </span>
      <span className="store-order-shop">Shop: <OrderStoreLabel id={order.store_id} compact /></span>
    </div>
  );
}

/** Product images of the open page, by product id. */
export function useOrderImages(orders: Order[]) {
  const products = useProductBatch(
      orders.flatMap((order) => (order.items ?? []).map((item) => item.product_id).filter((id): id is string => typeof id === "string")),
    ),
    images = new Map<string, string>();
  if (!products.error)
    for (const product of products.data ?? [])
      if (product.id && product.images?.[0]?.image_url) images.set(product.id, product.images[0].image_url);
  return images;
}

/** One frame per order. The admin list shows the Shop and has no Shop actions. */
export function StoreOrderQueue({
  orders,
  onOpen,
  admin = false,
  row,
}: {
  orders: Order[];
  onOpen: (id: string) => void;
  admin?: boolean;
  /** The Shop's cells for an order still waiting for pickup. */
  row?: (order: Order) => { status: ReactNode; shipping: ReactNode; actions: ReactNode } | undefined;
}) {
  const images = useOrderImages(orders);
  if (!orders.length) return <p className="ship-empty">Không có đơn hàng phù hợp.</p>;
  const cells = (order: Order) =>
    row?.(order) ?? {
      status: <Status order={order} admin={admin} />,
      shipping: <Shipping order={order} admin={admin} />,
      actions: admin ? (
        <span className="store-order-actions">
          <button type="button" className="ui-button ui-button-secondary" aria-label={"Chi tiết đơn " + order.id} onClick={() => onOpen(order.id)}>
            Xem chi tiết
          </button>
        </span>
      ) : (
        <span className="ship-actions">
          <button type="button" aria-label={"Xem chi tiết đơn " + order.id.slice(-8).toUpperCase()} onClick={() => onOpen(order.id)}>
            Xem chi tiết
          </button>
        </span>
      ),
    };
  return (
    <>
      <div
        className="market-table-scroll order-queue-table store-order-table"
        role="region"
        aria-label="Danh sách đơn hàng, cuộn ngang để xem đủ cột"
        tabIndex={0}
      >
        <table>
          <thead>
            <tr>
              <th>{admin ? "Đơn hàng" : "Sản phẩm"}</th>
              <th>{admin ? "Tổng cộng" : <>Tổng số tiền Người mua{" "}<br />thanh toán</>}</th>
              <th>{admin ? "Trạng thái" : <>Trạng thái <span className="ship-head-split">Đếm ngược</span> <span className="ship-head-help" role="img" aria-label="Thời gian còn lại trước khi hệ thống tự hủy đơn" title="Thời gian còn lại trước khi hệ thống tự hủy đơn"><CircleHelp size={14} aria-hidden="true" /></span></>}</th>
              <th>{admin ? "Vận chuyển" : "Đơn vị vận chuyển"}</th>
              <th>Thao tác</th>
            </tr>
          </thead>
          {orders.map((order) => {
            const { status, shipping, actions } = cells(order);
            return (
              <tbody key={order.id} className="store-order-group">
                <tr className="store-order-head-row">
                  <td colSpan={5}>
                    <OrderHead order={order} admin={admin} />
                  </td>
                </tr>
                <tr>
                  <td className="store-order-product-cell">
                    <Items order={order} images={images} admin={admin} />
                  </td>
                  <td>
                    <Paid order={order} admin={admin} />
                  </td>
                  <td>{status}</td>
                  <td>{shipping}</td>
                  <td>{actions}</td>
                </tr>
              </tbody>
            );
          })}
        </table>
      </div>
      <div className="order-queue-cards" role="list" aria-label="Các đơn hàng phù hợp">
        {orders.map((order) => {
          const { status, shipping, actions } = cells(order);
          return (
            <article className="store-order-card" role="listitem" key={order.id}>
              <OrderHead order={order} admin={admin} />
              {status}
              <Items order={order} images={images} admin={admin} />
              <div className="store-order-card-foot">
                <Paid order={order} admin={admin} />
                {shipping}
              </div>
              {actions}
            </article>
          );
        })}
      </div>
    </>
  );
}
