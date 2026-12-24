import type { ReactNode } from "react";
import type { OperationOutputs } from "../api/operations.generated";
import { beforeHandover, returnDeadlineMs } from "./order-actions";
import { variantLabel } from "./variant-identity";
import { orderNextStep } from "./order-actions";
import { PrintPackingSlip } from "./PrintPackingSlip";
import { useQuery } from "@tanstack/react-query";
import { callOperation } from "../api/operations";
import {useCurrentOrderImages} from './useCurrentOrderImages';
import {ProductImage} from './ProductImage';
import { ProgressSteps } from "./ui/ProgressSteps";
import { ClipboardList, PackageCheck, PackageOpen, Truck } from "lucide-react";
import { Link } from "react-router-dom";
type Order = OperationOutputs["getOwnOrder"];
export function OrderNextStep({
  order,
  store = false,
}: {
  order: Order;
  store?: boolean;
}) {
  const next = orderNextStep(order, store);
  return next ? (
    <section aria-label="Bước tiếp theo">
      <p>{next}</p>
    </section>
  ) : null;
}
const labels: Record<string, string> = {
  PREPARING: "Đang tạo đơn",
  AWAITING_PAYMENT: "Chờ thanh toán",
  PENDING: "Chờ xác nhận",
  CONFIRMED: "Đã xác nhận",
  PROCESSING: "Đang chuẩn bị hàng",
  SHIPPED: "Đang giao hàng",
  COMPLETED: "Hoàn tất",
  CANCELLED: "Đã hủy",
  EXPIRED: "Hết hạn thanh toán",
  RECOVERING: "Đang đối soát",
};
export const orderStatusLabel = (status: string) => labels[status] ?? status;
const cancellationLabels = { CUSTOMER: 'Khách hàng đã hủy', STORE: 'Shop đã hủy', SYSTEM: 'Hệ thống đã hủy' };
const closureReasons: Record<string, string> = {
  CUSTOMER_CANCELLED: 'Chưa ghi nhận lý do cụ thể.',
  STORE_CANCELLED: 'Chưa ghi nhận lý do cụ thể.',
  PAYMENT_EXPIRED: 'Đã quá thời hạn thanh toán.',
  RESERVATION_EXPIRED: 'Thời gian giữ hàng đã hết.',
  DELIVERY_RETURN_CLOSED: 'Đơn giao không thành công và đã xử lý hoàn hàng.',
  HANDOVER_TIMEOUT: 'Shop không bàn giao cho đơn vị giao hàng đúng hạn.',
  CONFIRM_TIMEOUT: 'Shop không xác nhận đơn trong 48 giờ.',
  CHECKOUT_ABORTED: 'Đặt hàng không hoàn tất.',
  DELIVERY_RETURN: 'Đơn giao không thành công và đã xử lý hoàn hàng.',
};
const formatOrderTime = (value: string) =>
  new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });

function closureEvent(order: Order) {
  return order.timeline?.filter(event => event.status === order.status).at(-1);
}

/** "Đã hoàn tiền" only when the whole payable amount went back; otherwise the amount refunded. */
export function refundLabel(order: Pick<Order, "refunded_vnd" | "amounts">) {
  const refunded = order.refunded_vnd;
  return refunded !== undefined && refunded < order.amounts.payable_vnd
    ? `Đã hoàn ${(refunded).toLocaleString("vi-VN")}₫`
    : "Đã hoàn tiền";
}

export function orderStatusWithCancellation(order: Order) {
  if('awaiting_return_inspection' in order&&order.awaiting_return_inspection)return 'Đã về Shop, chờ kiểm hàng';
  const event = order.status === 'CANCELLED' ? closureEvent(order) : undefined;
  if (event) return cancellationLabels[event.actor_kind];
  if (beforeHandover(order) && order.cancel_request?.status === 'REQUESTED') return orderStatusLabel(order.status) + ' · Khách yêu cầu hủy';
  if (beforeHandover(order) && order.cancel_request?.status === 'CANCELLING') return orderStatusLabel(order.status) + ' · Chờ hãng xác nhận hủy';
  // D-95/D-111: one wording for customer, Store and Admin.
  if (order.refund_status === 'SUCCEEDED' && ['SHIPPED', 'COMPLETED'].includes(order.status)) {
    const label = refundLabel(order);
    return label === 'Đã hoàn tiền' ? label : orderStatusLabel(order.status) + ' · ' + label;
  }
  if (order.status === 'SHIPPED' && order.shipping_delivered_at) {
    const deadline = returnDeadlineMs(order);
    const days = deadline === undefined ? undefined : Math.ceil((deadline - Date.now()) / 86400000);
    return days !== undefined && days > 0 ? `Đã giao · còn ${days} ngày đổi trả` : 'Đã giao';
  }
  return orderStatusLabel(order.status);
}

export function closureReason(reason?: string) {
  if (!reason) return 'Chưa ghi nhận lý do.';
  if (Object.hasOwn(closureReasons, reason)) return closureReasons[reason];
  // A system code without a label is never shown raw; written reasons are.
  return /^[A-Z][A-Z0-9_]+$/.test(reason) ? 'Hệ thống đóng đơn.' : reason;
}

export function orderClosureReason(order: Order) {
  return closureReason(closureEvent(order)?.reason);
}

export function OrderClosureDetails({ order }: { order: Order }) {
  if (order.status !== 'CANCELLED' && order.status !== 'EXPIRED') return null;
  const event = closureEvent(order);
  return (
    <section className="order-closure-details bg-rose-50 border border-rose-200 rounded-xl p-4 my-4" aria-label="Chi tiết đóng đơn">
      <h3 className="text-base text-rose-900">{orderStatusWithCancellation(order)}</h3>
      <p className="text-sm mt-1 break-words"><strong>Lý do:</strong> {orderClosureReason(order)}</p>
      {event && <p className="text-xs mt-1"><time dateTime={event.occurred_at}>{formatOrderTime(event.occurred_at)}</time></p>}
    </section>
  );
}
const money = (value: number) => value.toLocaleString("vi-VN") + "₫";
function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}
function text(value: unknown) {
  return typeof value === "string" && value.trim() ? value : undefined;
}
function collectionInstruction(order: Order) {
  if (order.carrier_cod_exception_vnd)
    return `Hãng báo đã thu ${money(order.carrier_cod_exception_vnd)} COD, sàn đang đối soát. Không thu lại.`;
  if (order.amounts.payable_vnd === 0)
    return "Đơn 0đ, không cần thu tiền.";
  if (order.payment_status === "REFUNDED")
    return refundLabel(order) + ". Không thu lại.";
  if (order.payment_status === "CANCELLED")
    return "Đã hủy khoản thu. Không thu tiền.";
  if (order.payment_status === "UNKNOWN")
    return "Chưa rõ kết quả thu tiền. Kiểm tra trước khi thu lại.";
  if (["CANCELLED", "EXPIRED"].includes(order.status))
    return "Đơn đã đóng, không thu thêm tiền.";
  if (order.payment_method === "COD") {
    if (order.payment_status === "SUCCEEDED")
      return "Đã ghi nhận thu đủ COD. Không thu lại.";
    if (order.payment_status === "PENDING")
      return `COD cần thu: ${money(order.amounts.payable_vnd)}.`;
    return "Chưa rõ khoản COD. Kiểm tra trước khi thu.";
  }
  return order.payment_status === "SUCCEEDED"
    ? "Đã thanh toán online. Không thu COD."
    : "Chưa xác nhận thanh toán online. Chưa giao hàng.";
}
export function OrderItemIdentity({
  item,
  snapshotKind = "PURCHASE",
  currentImage,
  scope = "CUSTOMER",
  row = false,
}: {
  /** One line per item: quantity under the variant, price on the right. */
  row?: boolean;
  item: Record<string, unknown>;
  snapshotKind?: "PURCHASE" | "EXCHANGE";
  currentImage?: string;
  scope?: "CUSTOMER" | "STORE" | "ADMIN";
}) {
  const snapshot = record(item.product_snapshot),
    values = record(snapshot.variant_values);
  const title = text(snapshot.title);
  const variant = variantLabel(values, "", title) || text(snapshot.variant_title) || text(values._display_name);
  const image = text(snapshot.image_url) ?? currentImage;
  if (row) return (
    <div className="order-item-identity is-row">
      <div className="order-item-current-image"><ProductImage src={image} name={title ?? "Sản phẩm"} alt="" /></div>
      <div>
        <p className="order-item-title">{title ?? "Sản phẩm chưa có tên"}</p>
        <p className="order-item-variant">{variant && variant !== title && variant !== "Phân loại tiêu chuẩn" ? `Phân loại hàng: ${variant}` : "Phân loại tiêu chuẩn"}</p>
        <p><span className="sr-only">Số lượng: </span>{typeof item.quantity === "number" ? "x" + item.quantity : "Chưa rõ số lượng"}</p>
      </div>
      {typeof item.unit_price_vnd === "number" && <span className="order-item-price"><span className="sr-only">Đơn giá: </span>{money(item.unit_price_vnd)}</span>}
    </div>
  );
  return (
    <div className="order-item-identity">
      {(image || scope === "CUSTOMER") && <div className="order-item-current-image"><ProductImage src={image} name={text(snapshot.title) ?? "Sản phẩm"} alt="" /></div>}
      <div>
      <p>
        <strong>
          {scope === "STORE" && typeof item.product_id === "string" ? (
            <Link to={"/products/" + item.product_id} target="_blank" rel="noopener" title="Mở trang sản phẩm">
              {text(snapshot.title) ?? "Sản phẩm chưa có tên"}
            </Link>
          ) : (
            text(snapshot.title) ?? "Sản phẩm chưa có tên"
          )}
        </strong>
      </p>
      <p>
        {variant && (variant === title || variant === "Phân loại tiêu chuẩn") ? "Phân loại tiêu chuẩn" : variant
          ? `Phân loại: ${variant}`
          : (scope === "STORE" || scope === "ADMIN")
            ? "Thiếu phân loại. Xác nhận với khách trước khi lấy hàng."
            : "Phân loại tiêu chuẩn"}
      </p>
      {scope !== 'CUSTOMER' && text(item.sku_snapshot) && (
        <p>
          {snapshotKind === "EXCHANGE"
            ? "SKU hàng đổi"
            : "SKU"}
          : {String(item.sku_snapshot)}
        </p>
      )}
      <p>
        Số lượng:{" "}
        {typeof item.quantity === "number" ? item.quantity : "Chưa có dữ liệu"}
      </p>
      {typeof item.unit_price_vnd === "number" && (
        <p>
          {snapshotKind === "EXCHANGE"
            ? "Đơn giá hàng đổi"
            : "Đơn giá"}
          : {money(item.unit_price_vnd)}
        </p>
      )}
      {typeof item.line_total_vnd === "number" && (
        <p>Thành tiền: {money(item.line_total_vnd)}</p>
      )}
      </div>
    </div>
  );
}
export function OrderDeliveryAddress({
  order,
  scope = "CUSTOMER",
}: {
  order: Order;
  scope?: "CUSTOMER" | "STORE" | "ADMIN";
}) {
  const address = record(order.address_snapshot),
    name = text(address.recipient_name),
    phone = text(address.phone);
  const parts = ["line1", "ward", "district", "city"]
    .map((key) => text(address[key]))
    .filter(Boolean);
  return (
    <section aria-label="Địa chỉ giao hàng">
      <h3>Địa chỉ nhận hàng</h3>
      {name && phone && parts.length ? (
        <address style={{ fontStyle: "normal", overflowWrap: "anywhere" }}>
          {name}{scope === "STORE" ? ", " : <br />}
          <a href={"tel:" + phone}>{phone}</a>
          <br />
          <span className="delivery-address-lines">{parts.join(", ")}</span>
        </address>
      ) : (
        <p role="status">
          {scope === "STORE" || scope === "ADMIN"
            ? "Đơn cũ thiếu thông tin người nhận hoặc địa chỉ. Xác nhận với khách trước khi giao."
            : "Chưa có đầy đủ thông tin địa chỉ người nhận."}
        </p>
      )}
    </section>
  );
}
/** Item lines as a numbered table: product, unit price, quantity, line total. */
export function OrderItemsTable({ items, images, label, exchange = false }: { items: Record<string, unknown>[]; images: Map<string, string>; label: string; exchange?: boolean }) {
  return (
    <div className="order-items-table" role="region" aria-label={label} tabIndex={0}>
      <table>
        <thead><tr><th>STT</th><th>Sản phẩm</th><th>{exchange ? "Đơn giá hàng đổi" : "Đơn giá"}</th><th>Số lượng</th><th>Thành tiền</th></tr></thead>
        <tbody>
          {items.map((item, index) => {
            const snapshot = record(item.product_snapshot), values = record(snapshot.variant_values);
            const title = text(snapshot.title) ?? "Sản phẩm chưa có tên";
            const variant = variantLabel(values, "", title) || text(snapshot.variant_title) || text(values._display_name);
            const price = typeof item.unit_price_vnd === "number" ? item.unit_price_vnd : undefined;
            const quantity = typeof item.quantity === "number" ? item.quantity : undefined;
            const total = typeof item.line_total_vnd === "number" ? item.line_total_vnd : price !== undefined && quantity !== undefined ? price * quantity : undefined;
            return (
              <tr key={typeof item.id === "string" ? item.id : index}>
                <td>{index + 1}</td>
                <td>
                  <div className="order-items-product">
                    <ProductImage src={text(snapshot.image_url) ?? images.get(String(item.variant_id ?? item.product_id))} name={title} alt="" />
                    <div>
                      {typeof item.product_id === "string"
                        ? <Link to={"/products/" + item.product_id} target="_blank" rel="noopener" title="Mở trang sản phẩm">{title}</Link>
                        : <span>{title}</span>}
                      <small className={variant ? undefined : "is-missing"}>{!variant
                        ? "Thiếu phân loại. Xác nhận với khách trước khi lấy hàng."
                        : variant === title || variant === "Phân loại tiêu chuẩn" ? "Phân loại tiêu chuẩn" : "Phân loại: " + variant}</small>
                      {text(item.sku_snapshot) && <small>SKU: {String(item.sku_snapshot)}</small>}
                    </div>
                  </div>
                </td>
                <td>{price === undefined ? "—" : money(price)}</td>
                <td>{quantity ?? "—"}</td>
                <td>{total === undefined ? "—" : money(total)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
export function OrderPackingSheet({ order, showPayment = true, awb = false, admin = false, children }: { order: Order; showPayment?: boolean; awb?: boolean; admin?: boolean; children?: ReactNode }) {
  const images=useCurrentOrderImages(order.items??[]);
  // D-89: the AWB needs the carrier's code, so it appears only once a parcel is booked.
  const shipping = useQuery({
    queryKey: ['store-shipping-awb', order.id, order.version],
    enabled: awb && ['PROCESSING', 'SHIPPED'].includes(order.status) && ['GHN', 'PLATFORM'].includes(order.shipping_mode ?? ''),
    refetchInterval: 15000,
    queryFn: ({ signal }) => callOperation('getStoreShipping', { path: { id: order.id } }, { signal }),
  });
  const parcel = shipping.data?.items.find(s => s.leg === 'OUTBOUND' && s.status !== 'CANCELLED' && s.tracking_code);
  const trackingCode = parcel?.tracking_code;
  return (
    <section aria-label="Thông tin lấy hàng và giao hàng">
      <OrderDeliveryAddress order={order} scope="STORE" />
      <div className="packing-list-heading">
        <h3>{admin ? "Sản phẩm" : awb ? "Thông tin thanh toán" : "Danh sách lấy hàng"}</h3>
        {awb && trackingCode && ["PROCESSING", "SHIPPED"].includes(order.status) && <PrintPackingSlip order={order} trackingCode={trackingCode} pickupLabel={parcel?.pickup_label} />}
      </div>
      {(awb || admin) && order.items?.length ? (
        <OrderItemsTable items={order.items} images={images} label={admin ? "Sản phẩm trong đơn" : "Danh sách lấy hàng"} />
      ) : order.items?.length ? (
        order.items.map((item, index) => (
          <article
            className="boot-card"
            key={typeof item.id === "string" ? item.id : index}
          >
            <OrderItemIdentity
              item={item}
              currentImage={images.get(String(item.variant_id??item.product_id))}
              scope="STORE"
            />
          </article>
        ))
      ) : (
        <p>Chưa tải được sản phẩm. Làm mới đơn trước khi lấy hàng.</p>
      )}
      {showPayment && <p>{collectionInstruction(order)}</p>}
      {children}
    </section>
  );
}
export function ReturnPolicyNotice({
  policy,
  scope = "CUSTOMER",
}: {
  policy?: Order["return_policy_snapshot"];
  scope?: "CUSTOMER" | "STORE" | "ADMIN";
}) {
  if (!policy?.return_address)
    return (
      <p>
        {scope === "STORE" || scope === "ADMIN"
          ? "Đơn cũ chưa lưu chính sách đổi trả tại thời điểm đặt. Cửa hàng xét từng ca; không áp hồi tố hạn 7 ngày."
          : "Áp dụng theo chính sách đổi trả tiêu chuẩn của sàn và gian hàng."}
      </p>
    );
  const a = policy.return_address;
  return (
    <section aria-label="Chính sách đổi trả đã chốt">
      <p>
        Gửi yêu cầu trong 7×24 giờ từ khi giao thành công. Yêu cầu đúng hạn tiếp tục
        được xử lý sau hạn. Hoàn đủ tiền đã thu, gồm phí giao ban đầu.
      </p>
      <p>
        Cửa hàng chịu phí trả khi giao sai/lỗi; khách chịu phí khi đổi ý hoặc chọn sai.
        Phí trả được xử lý riêng, không trừ vào khoản hoàn. Tranh chấp do Admin xem xét.
      </p>
      <address>
        Địa chỉ nhận trả: {a.recipient_name} · {a.phone}
        <br />
        {[a.line1, a.ward, a.district, a.city].filter(Boolean).join(", ")}
      </address>
      <p>
        Chờ cửa hàng duyệt và hướng dẫn trước khi gửi trả.
      </p>
    </section>
  );
}
export function OrderProgressTracker({ order }: { order: Order }) {
  const steps = ["Đơn đã đặt", "Đã xác nhận", "Đang giao hàng", "Hoàn tất"];
  const isCancelled = order.status === "CANCELLED" || order.status === "EXPIRED";

  let currentStep = 0;
  if (order.status === "COMPLETED") {
    currentStep = 4;
  } else if (order.status === "SHIPPED") {
    currentStep = 2;
  } else if (["CONFIRMED", "PROCESSING"].includes(order.status)) {
    currentStep = 1;
  } else {
    currentStep = 0;
  }

  if (isCancelled) {
    return <OrderClosureDetails order={order} />;
  }

  const reached = (...statuses: string[]) => {
    const at = order.timeline?.find(event => statuses.includes(event.status))?.occurred_at;
    return at && new Date(at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", dateStyle: "short", timeStyle: "short" });
  };
  const notes = [
    order.created_at && new Date(order.created_at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", dateStyle: "short", timeStyle: "short" }),
    reached("CONFIRMED", "PROCESSING"),
    reached("SHIPPED"),
    reached("COMPLETED"),
  ].map((note, index) => index <= currentStep ? note || undefined : undefined);

  return (
    <div className="order-stepper-container bg-white border border-slate-200 rounded-xl p-4 sm:p-6 my-4 shadow-sm">
      <ProgressSteps
        steps={steps}
        current={currentStep}
        label="Tiến trình đơn hàng"
        icons={[ClipboardList, PackageOpen, Truck, PackageCheck]}
        notes={notes}
      />
    </div>
  );
}

export function OrderTimeline({ order, showActor = true }: { order: Order; showActor?: boolean }) {
  return (
    <section className="order-timeline" aria-label="Lịch sử cập nhật trạng thái">
      <details className="order-timeline-details">
        <summary className="cursor-pointer font-medium text-slate-700 hover:text-slate-900">
          Xem lịch sử cập nhật trạng thái <span className="whitespace-nowrap">({order.timeline?.length ?? 0} sự kiện)</span>
        </summary>
      {order.created_at && (
        <p>
          Tạo đơn:{" "}
          <time dateTime={order.created_at}>
            {formatOrderTime(order.created_at)}
          </time>
        </p>
      )}
      {order.timeline?.length ? (
        <ol>
          {order.timeline.map((event, index) => (
            <li key={index}>
              <strong>{orderStatusLabel(event.status)}</strong>
              <span>
                <time dateTime={event.occurred_at}>
                  {formatOrderTime(event.occurred_at)}
                </time>
                {showActor && (" · " + (event.actor_kind === "CUSTOMER"
                  ? "Khách hàng"
                  : event.actor_kind === "SYSTEM"
                    ? "Hệ thống"
                    : "Cửa hàng"))}
              </span>
              {event.reason && <p className="break-words">{closureReason(event.reason)}</p>}
            </li>
          ))}
        </ol>
      ) : (
        <p>Chưa có cập nhật.</p>
      )}
      </details>
    </section>
  );
}
