import { ApiError } from "../../../api/client";
import { callOperation } from "../../../api/operations";
import type { OperationOutputs } from "../../../api/operations.generated";
import type { Order } from "./toShip";

export type Pickup = OperationOutputs["getStoreShipping"]["locations"][number];
export const parcelPresets = {
  small: { label: "Hàng nhỏ", weight: 500, length: 20, width: 15, height: 8 },
  large: { label: "Hàng to", weight: 5000, length: 50, width: 35, height: 30 },
};
/** `date` only when the server offers pickup days. */
export type Parcel = { size: keyof typeof parcelPresets; note: string; date?: string; pickup: Pickup };

/** What is known about one order between two tries; `accepted` once this dialog has accepted it. */
export type Attempt = { order: Order; accepted: boolean; tried?: boolean; operation?: { key: string; id: string } };

/**
 * Accept the order, start preparing it and book the pickup. Every step is saved in `attempt`,
 * so trying again continues from where it stopped and never books twice.
 */
export async function prepareOrder(attempt: Attempt, parcel: Parcel) {
  const id = attempt.order.id;
  // After a failed or unanswered request, the server's copy decides where to continue.
  if (attempt.tried) attempt.order = await callOperation("getStoreOrder", { path: { id } });
  attempt.tried = true;
  for (const [from, to] of [["PENDING", "CONFIRMED"], ["CONFIRMED", "PROCESSING"]] as const)
    if (attempt.order.status === from) {
      attempt.order = await callOperation("transitionStoreOrder", {
        path: { id },
        body: { to_status: to, expected_version: attempt.order.version },
      });
      attempt.accepted = true;
    }
  if (attempt.order.status !== "PROCESSING") throw new ApiError(409, "ORDER_CHANGED", "Đơn đã đổi trạng thái. Mở đơn để kiểm tra.");
  const { label: _label, ...measure } = parcelPresets[parcel.size];
  const body = {
    expected_order_version: attempt.order.version,
    pickup_location_id: parcel.pickup.id,
    expected_pickup_version: parcel.pickup.version,
    ...measure,
    note: parcel.note.trim(),
    ...(parcel.date ? { pickup_date: parcel.date } : {}),
  };
  // The same request keeps its id; a changed one needs a new id.
  const key = JSON.stringify(body);
  if (attempt.operation?.key !== key) attempt.operation = { key, id: crypto.randomUUID() };
  try {
    await callOperation("bookStoreShipment", { path: { id }, body: { operation_id: attempt.operation.id, ...body } });
  } catch (error) {
    // An earlier request went through although its answer was lost.
    if (!(error instanceof ApiError && error.code === "SHIPMENT_ALREADY_EXISTS")) throw error;
  }
}
