import { useEffect, useState } from "react";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { callOperation } from "../../../api/operations";
import type { OperationOutputs } from "../../../api/operations.generated";

export type Order = OperationOutputs["listStoreOrders"]["items"][number];
export type Shipment = OperationOutputs["storeShippingShipments"]["items"][number];

/** An order the Shop still has to pack or hand over ("Chờ lấy hàng"). */
export type ToShip = {
  order: Order;
  /** The booked outbound parcel, if any. */
  shipment?: Shipment;
  /** Pickup is booked, so the parcel only waits for the carrier. */
  processed: boolean;
  /** The Shop can book the pickup from the list. */
  canPrepare: boolean;
  /** When the system cancels the order; undefined when it could not be read. */
  due?: number;
};

const HOUR = 3600000;
// BR-42 and BR-47: 48 hours to accept a new order, then 72 hours to hand it over.
const CONFIRM_HOURS = 48,
  HANDOVER_HOURS = 72;
export const URGENT_MS = 24 * HOUR;
const STATUSES = ["PENDING", "CONFIRMED", "PROCESSING"] as const;

async function allOrders(status: (typeof STATUSES)[number], signal: AbortSignal) {
  const items: Order[] = [];
  for (let page = 1; ; page++) {
    const batch = await callOperation("listStoreOrders", { query: { status, page, size: 100, sort: "CREATED_ASC" } }, { signal });
    items.push(...batch.items);
    if (!batch.items.length || page * batch.size >= batch.total) return items;
  }
}

/** Outbound parcels of these orders. The list is newest first, so it stops at parcels older than every order. */
async function parcels(orders: Order[], signal: AbortSignal) {
  const found = new Map<string, Shipment>();
  if (!orders.length) return found;
  const ids = new Set(orders.map((order) => order.id));
  const oldest = Math.min(...orders.map((order) => Date.parse(order.created_at ?? "") || 0));
  for (let page = 1; ; page++) {
    const batch = await callOperation("storeShippingShipments", { query: { page, size: 100 } }, { signal });
    for (const item of batch.items)
      if (item.leg === "OUTBOUND" && item.status !== "CANCELLED" && ids.has(item.order_id)) found.set(item.order_id, item);
    const last = batch.items.at(-1);
    if (!last || page * batch.size >= batch.total || Date.parse(last.created_at) < oldest) return found;
  }
}

/** The list has no history, so the start of the current deadline is read once per order and kept. */
async function deadlineStart(cache: QueryClient, order: Order) {
  const status = order.status === "PENDING" ? "PENDING" : "CONFIRMED";
  if (status === "PENDING" && order.payment_method === "COD") return Date.parse(order.created_at ?? "") || undefined;
  try {
    return await cache.fetchQuery({
      queryKey: ["store-order-deadline-start", order.id, status],
      staleTime: Infinity,
      retry: false,
      queryFn: async () => {
        const detail = await callOperation("getStoreOrder", { path: { id: order.id } });
        const at = Date.parse(detail.timeline?.find((entry) => entry.status === status)?.occurred_at ?? "");
        if (!Number.isFinite(at)) throw new Error("NO_TIMELINE");
        return at;
      },
    });
  } catch {
    return undefined;
  }
}

export function toShipOf(order: Order, shipment: Shipment | undefined, start: number | undefined): ToShip {
  const cancel = order.cancel_request?.status;
  const processed = cancel === "CANCELLING" || (!!shipment && shipment.status !== "CREATE_FAILED");
  return {
    order,
    shipment,
    processed,
    canPrepare: !processed && !shipment && cancel !== "REQUESTED" && order.shipping_mode === "PLATFORM",
    due: start === undefined ? undefined : start + (order.status === "PENDING" ? CONFIRM_HOURS : HANDOVER_HOURS) * HOUR,
  };
}

/** Pickup is booked with PBL6 Delivery but the tracking code has not arrived yet. */
export const awaitingCode = ({ shipment }: ToShip) =>
  shipment?.provider === "PLATFORM" && !shipment.tracking_code && shipment.status !== "CREATE_FAILED";

/** Every order waiting for pickup, nearest deadline first. */
export function useToShip(enabled: boolean) {
  const cache = useQueryClient();
  return useQuery<ToShip[]>({
    // Under "store-orders", so every order change refreshes this list too.
    queryKey: ["store-orders", "to-ship"],
    enabled,
    staleTime: 0,
    // The carrier hands out codes a few parcels at a time, so read more often until all have one.
    refetchInterval: (query) => (query.state.data?.some(awaitingCode) ? 5000 : 30000),
    refetchIntervalInBackground: false,
    queryFn: async ({ signal }) => {
      const lists = await Promise.all(STATUSES.map((status) => allOrders(status, signal)));
      // An order may move between two reads; the later status wins.
      const orders = [...new Map(lists.flat().map((order) => [order.id, order])).values()];
      const booked = await parcels(orders.filter((order) => order.status !== "PENDING"), signal);
      const result: ToShip[] = [];
      for (let i = 0; i < orders.length; i += 6)
        result.push(
          ...(await Promise.all(
            orders.slice(i, i + 6).map(async (order) => toShipOf(order, booked.get(order.id), await deadlineStart(cache, order))),
          )),
        );
      return result.sort(byDue);
    },
  });
}

export const byDue = (a: ToShip, b: ToShip) => (a.due ?? Infinity) - (b.due ?? Infinity);

/** The current time, moving on every half minute so countdowns stay right. */
export function useNow() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

const dayKey = (value: number) => new Date(value).toLocaleDateString("en-CA", { timeZone: "Asia/Ho_Chi_Minh" });
export type DueGroup = "overdue" | "today" | "tomorrow";
export function dueGroup(due: number | undefined, now: number): DueGroup | undefined {
  if (due === undefined) return undefined;
  if (due <= now) return "overdue";
  const day = dayKey(due);
  return day === dayKey(now) ? "today" : day === dayKey(now + 24 * HOUR) ? "tomorrow" : undefined;
}

/** "10 giờ 6 phút" */
export function timeLeft(ms: number) {
  const minutes = Math.max(1, Math.floor(ms / 60000));
  const hours = Math.floor(minutes / 60);
  return (hours ? hours + " giờ " : "") + (minutes % 60 || !hours ? (minutes % 60) + " phút" : "").trim();
}

/** "17:16 18/12/2026" in Vietnam time. */
export function fullTime(value: number | string) {
  const at = new Date(value), zone = { timeZone: "Asia/Ho_Chi_Minh" } as const;
  return (
    at.toLocaleTimeString("vi-VN", { ...zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }) +
    " " +
    at.toLocaleDateString("vi-VN", { ...zone, day: "2-digit", month: "2-digit", year: "numeric" })
  );
}

/** "2026-12-24" as "24/12/2026". */
export const showDay = (day: string) => day.split("-").reverse().join("/");

const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" ? (value as Record<string, unknown>) : {});
export const recipientName = (order: Order) => {
  const name = record(order.address_snapshot).recipient_name;
  return typeof name === "string" ? name : "";
};
export const orderCode = (id: string) => id.slice(-8).toUpperCase();

export const carrierNames: Record<string, string> = { PLATFORM: "PBL6 Delivery", GHN: "Giao Hàng Nhanh", LEGACY_MANUAL: "Shop tự giao" };

export const searchFields = [
  ["code", "Mã đơn hàng"],
  ["buyer", "Tên người mua"],
  ["product", "Sản phẩm"],
  ["sku", "SKU"],
  ["tracking", "Mã vận đơn"],
] as const;
export type SearchField = (typeof searchFields)[number][0];

const plain = (value: unknown) =>
  (typeof value === "string" ? value : "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase();

export type ToShipFilter = { state?: string; due?: string; pay?: string; carrier?: string; field?: string; q?: string };
/** Same filters for the order list and the bulk page. `skip` leaves one filter out, to count its choices. */
export function filterToShip(list: ToShip[], filter: ToShipFilter, now: number, skip?: keyof ToShipFilter) {
  const on = (key: keyof ToShipFilter) => (key === skip ? undefined : filter[key] || undefined);
  const term = plain(on("q")?.trim()).replace(/^#\s*/, "");
  return list.filter(({ order, shipment, processed, due }) => {
    if (on("state") && (on("state") === "done") !== processed) return false;
    if (on("due") && dueGroup(due, now) !== on("due")) return false;
    if (on("pay") && (order.payment_method === "COD" ? "COD" : "PREPAID") !== on("pay")) return false;
    if (on("carrier") && order.shipping_mode !== on("carrier")) return false;
    if (!term) return true;
    const items = order.items ?? [];
    const field = filter.field ?? "code";
    if (field === "buyer") return plain(recipientName(order)).includes(term);
    if (field === "product") return items.some((item) => plain(record(item.product_snapshot).title).includes(term));
    if (field === "sku") return items.some((item) => plain(item.sku_snapshot).includes(term));
    if (field === "tracking") return plain(shipment?.tracking_code).includes(term);
    return order.id.includes(term);
  });
}
