import { useState } from "react";
import { Truck } from "lucide-react";
import { printPackingSlips } from "../../../components/PrintPackingSlip";
import { carrierNames, fullTime, orderCode, showDay, timeLeft, URGENT_MS, type Order, type ToShip } from "./toShip";

const shippedStates: Record<string, string> = {
  CREATING: "Đang tạo vận đơn",
  CREATE_UNKNOWN: "Đang xác minh vận đơn với hãng",
};

/** What the Shop does next for this order, and by when. */
export function toShipNote({ order, shipment, processed, due }: ToShip) {
  const cancel = order.cancel_request?.status;
  if (cancel === "REQUESTED") return "Người mua muốn hủy đơn. Trả lời trước khi chuẩn bị hàng.";
  if (cancel === "CANCELLING") return "Đang chờ đơn vị vận chuyển xác nhận hủy. Không giao kiện này.";
  if (shipment?.status === "CREATE_FAILED") return "Chưa tạo được vận đơn. Mở đơn để hủy yêu cầu lỗi rồi gọi lại.";
  if (shipment && shippedStates[shipment.status]) return shippedStates[shipment.status] + ".";
  if (shipment?.pickup_date) return "Lấy hàng vào ngày " + showDay(shipment.pickup_date);
  if (due === undefined) return processed ? "Đã gọi đơn vị vận chuyển đến lấy." : "Chưa đọc được hạn giao hàng. Chuẩn bị hàng sớm.";
  return "Để tránh bị hủy đơn, vui lòng " + (processed || order.status !== "PENDING" ? "giao hàng" : "chuẩn bị hàng") + " trước " + fullTime(due);
}

/** "Chờ lấy hàng" with the countdown and the date to act before. */
export function ToShipStatus({ item, now }: { item: ToShip; now: number }) {
  return (
    <span className="ship-status">
      <Countdown item={item} now={now} />
      <span>Chờ lấy hàng</span>
      <small>{toShipNote(item)}</small>
    </span>
  );
}
/** Time left before the system cancels the order, or answers the buyer's cancel request for the Shop. */
export function Countdown({ item: { order, due }, now }: { item: ToShip; now: number }) {
  const cancel = order.cancel_request;
  if (cancel?.status === "CANCELLING") return null;
  if (cancel?.status === "REQUESTED") {
    const left = Date.parse(cancel.respond_by) - now;
    return <span className="ship-count is-warning">{left > 0 ? "Trả lời yêu cầu hủy trong " + timeLeft(left) : "Quá hạn trả lời yêu cầu hủy"}</span>;
  }
  if (due === undefined || due - now >= URGENT_MS) return null;
  return <span className="ship-count">{due > now ? "Hủy đơn trong " + timeLeft(due - now) : "Quá hạn giao hàng"}</span>;
}

export function ToShipCarrier({ item }: { item: ToShip }) {
  const { order, shipment } = item;
  return (
    <span className="ship-carrier">
      <span>Tiêu chuẩn</span>
      <small>{carrierNames[order.shipping_mode ?? ""] ?? "Chưa rõ đơn vị"}</small>
      {shipment?.tracking_code && (
        <>
          <span className="ship-method">Đến lấy hàng</span>
          <small className="ship-tracking">{shipment.tracking_code}</small>
        </>
      )}
    </span>
  );
}

/** The slip is ours to print for PBL6 Delivery; other carriers give their own label on the order page. */
export const slipOf = ({ order, shipment }: ToShip) =>
  shipment?.tracking_code && shipment.provider === "PLATFORM" && order.cancel_request?.status !== "CANCELLING"
    ? { order, trackingCode: shipment.tracking_code, pickupLabel: shipment.pickup_label }
    : undefined;

export function ToShipActions({ item, onPrepare, onConfirm, onOpen, disabled }: {
  item: ToShip;
  onPrepare: (orders: Order[]) => void;
  /** Orders the Shop delivers itself, or that another carrier takes, are still accepted first. */
  onConfirm: (order: Order) => void;
  onOpen: (id: string) => void;
  disabled?: boolean;
}) {
  const [error, setError] = useState<string>();
  const { order } = item, code = orderCode(order.id), slip = slipOf(item);
  return (
    <span className="ship-actions">
      {item.canPrepare ? (
        <button type="button" disabled={disabled} aria-label={"Chuẩn bị hàng cho đơn " + code} onClick={() => onPrepare([order])}>
          <Truck size={16} aria-hidden="true" /> Chuẩn bị hàng
        </button>
      ) : (
        order.status === "PENDING" && !item.shipment && order.shipping_mode !== "PLATFORM" && (
          <button type="button" disabled={disabled} aria-label={"Xác nhận đơn " + code} onClick={() => onConfirm(order)}>
            <Truck size={16} aria-hidden="true" /> Xác nhận đơn
          </button>
        )
      )}
      {slip && (
        <button type="button" aria-label={"In phiếu giao cho đơn " + code} onClick={() => setError(printPackingSlips([slip]))}>
          In phiếu giao
        </button>
      )}
      <button type="button" aria-label={"Xem chi tiết đơn " + code} onClick={() => onOpen(order.id)}>
        Xem chi tiết
      </button>
      {error && <small role="alert">{error}</small>}
    </span>
  );
}
