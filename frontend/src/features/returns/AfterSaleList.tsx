import { Fragment, useEffect, useLayoutEffect, useRef, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Package, UserRound } from "lucide-react";
import { ApiError } from "../../api/client";
import { callOperation } from "../../api/operations";
import type { OperationOutputs } from "../../api/operations.generated";
import { ErrorView, Loading } from "../../bootstrap/components";
import { orderClosureReason, orderStatusWithCancellation } from "../../components/OrderPresentation";
import { ProductImage } from "../../components/ProductImage";
import { SellerPageHeader, SellerReturnNav } from "../../components/seller/SellerPage";
import { Button } from "../../components/ui/Button";
import { useCurrentOrderImages } from "../../components/useCurrentOrderImages";
import { variantLabel } from "../../components/variant-identity";
import { useCommand, useStoreAccess } from "../../live/useLiveData";
import { saveCsv } from "../seller/orders/exportOrders";
import { ShipPager, SortSelect } from "../seller/orders/ToShipFilters";
import { carrierNames, fullTime, orderCode, recipientName, showDay, useNow, useToShip, type Order, type ToShip } from "../seller/orders/toShip";
import { shipmentStatusLabel } from "../shipping/ShippingPanel";
import { caseLabel } from "./DeliveryReturnsPage";
import { isOpenDispute } from "./dispute";
import { refundAmount, requestLabel } from "./ReturnRequestView";

/*
 * "Trả hàng/Hoàn tiền/Hủy": returns, cancelled orders and failed deliveries in one table with the
 * marketplace's eight columns. Each group reads its own API; "Tất cả" merges them by time.
 */
export type AfterSaleGroup = "all" | "returns" | "cancelled" | "failed";
type ReturnRow = OperationOutputs["listStoreReturnRequests"]["items"][number];
type FailedRow = OperationOutputs["listStoreDeliveryReturns"]["items"][number];
type Line = { key: string; product_id?: string; variant_id?: string; title: string; variant: string; sku: string; image?: string; quantity: number };
type Leg = { text: string; tone: "done" | "wait" | "bad"; lines: string[] };
type Row = {
  key: string;
  kind: "return" | "cancelled" | "failed";
  at: number;
  created: number;
  orderId: string;
  requestId?: string;
  buyer: string;
  lines: Line[];
  money: { label: string; amount: number };
  reason: string;
  solution: string;
  status: string;
  note?: string;
  /** The Shop must answer before this time. */
  due?: number;
  act?: "answer" | "inspect";
  dispute?: boolean;
  out?: Leg;
  back?: Leg;
  open: { to: string; label: string; state?: object };
};

const HOUR = 3600000, SIZE = 20, ANSWER_HOURS = 48; // BR-48
const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" ? (value as Record<string, unknown>) : {});
const text = (value: unknown) => (typeof value === "string" ? value : "");
const plain = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase();
const day = (value: string | number) => new Date(value).toLocaleDateString("en-CA", { timeZone: "Asia/Ho_Chi_Minh" });

function lineOf(item: Record<string, unknown>, index: number): Line {
  const snapshot = record(item.product_snapshot), title = text(snapshot.title) || "Sản phẩm chưa có tên";
  const variant = variantLabel(record(snapshot.variant_values), "", title);
  return {
    key: text(item.order_item_id) || text(item.id) || String(index),
    product_id: text(item.product_id) || undefined,
    variant_id: text(item.variant_id) || undefined,
    title,
    variant: variant === title ? "" : variant,
    sku: text(item.sku_snapshot),
    image: text(snapshot.image_url) || undefined,
    quantity: typeof item.quantity === "number" ? item.quantity : 1,
  };
}

function returnRow(r: ReturnRow): Row {
  const dispute = isOpenDispute(r), waiting = r.status === "REQUESTED" && !dispute;
  const due = waiting ? Date.parse(r.created_at) + ANSWER_HOURS * HOUR : undefined;
  const parcel = r.return_shipment_status, arrived = parcel === "DELIVERED";
  const inspect = r.status === "APPROVED" && !dispute && arrived;
  return {
    key: r.id,
    kind: "return",
    at: Date.parse(r.updated_at),
    created: Date.parse(r.created_at),
    orderId: r.order_id,
    requestId: r.id,
    buyer: r.recipient_name ?? "",
    lines: (r.items ?? []).map(lineOf),
    money: {
      label: r.type === "EXCHANGE" ? "Giá trị hàng" : r.refund_status === "SUCCEEDED" ? "Đã hoàn" : r.status === "REJECTED" ? "Giá trị yêu cầu" : "Dự kiến hoàn tiền",
      amount: r.status === "REJECTED" ? r.amount_vnd : refundAmount(r),
    },
    reason: r.reason,
    solution: r.type === "EXCHANGE" ? "Đổi hàng" : "Trả hàng & Hoàn tiền",
    status: requestLabel(r),
    note: due ? `Phản hồi trước ${fullTime(due)}. Sau thời gian này yêu cầu được tự động chấp thuận.` : inspect ? "Hàng đã về Shop, chờ kiểm hàng." : undefined,
    due,
    act: waiting ? "answer" : inspect ? "inspect" : undefined,
    dispute,
    out: { text: "Đã giao", tone: "done", lines: [r.delivered_at ? "Đã giao hàng ngày " + showDay(day(r.delivered_at)) : "", carrierNames[r.shipping_mode ?? ""] ?? ""] },
    back: parcel ? { text: shipmentStatusLabel("CUSTOMER_RETURN", parcel), tone: arrived ? "done" : "wait", lines: [] } : undefined,
    open: { to: `/seller/returns?${new URLSearchParams({ return_id: r.id, order_id: r.order_id })}`, label: waiting ? "Phản hồi" : inspect ? "Kiểm hàng" : "Xem chi tiết" },
  };
}

function cancelledRow(order: Order, waiting?: ToShip): Row {
  const request = order.cancel_request, prepaid = order.payment_method !== "COD" && order.status !== "EXPIRED";
  const refunded = order.refund_status === "SUCCEEDED";
  const due = waiting && request ? Date.parse(request.respond_by) : undefined;
  return {
    key: order.id,
    kind: "cancelled",
    at: Date.parse(order.created_at ?? "") || 0,
    created: Date.parse((waiting && request?.requested_at) || order.created_at || "") || 0,
    orderId: order.id,
    buyer: recipientName(order),
    lines: (order.items ?? []).map(lineOf),
    money: { label: refunded ? "Đã hoàn" : waiting ? "Doanh thu dự kiến" : "Giá trị đơn", amount: refunded ? order.refunded_vnd ?? order.amounts.payable_vnd : order.amounts.payable_vnd },
    reason: waiting && request ? request.reason : orderClosureReason(order),
    solution: prepaid ? "Hủy đơn & Hoàn tiền" : "Hủy đơn",
    status: waiting ? "Chờ Shop phản hồi yêu cầu hủy" : orderStatusWithCancellation(order),
    note: due ? `Phản hồi trước ${fullTime(due)}. Sau thời gian này yêu cầu hủy được tự động chấp thuận.` : undefined,
    due,
    act: waiting ? "answer" : undefined,
    out: order.has_delivery_return
      ? { text: "Không thành công", tone: "bad", lines: [carrierNames[order.shipping_mode ?? ""] ?? ""] }
      : waiting ? { text: "Đang chuẩn bị", tone: "wait", lines: [carrierNames[order.shipping_mode ?? ""] ?? ""] } : undefined,
    open: { to: "/seller/orders/" + order.id, label: waiting ? "Phản hồi" : "Xem chi tiết", state: { from: "?status=CANCELLED" } },
  };
}

function failedRow(item: FailedRow): Row {
  const inspect = item.status === "OPEN" && !!item.carrier_returned;
  return {
    key: item.id,
    kind: "failed",
    at: Date.parse(item.updated_at),
    created: Date.parse(item.created_at),
    orderId: item.order_id,
    buyer: item.recipient_name ?? "",
    lines: item.items.map(lineOf),
    money: item.pending_refund_vnd ? { label: "Dự kiến hoàn tiền", amount: item.pending_refund_vnd } : { label: "Giá trị đơn", amount: item.amount_vnd },
    reason: item.reason,
    solution: "Hoàn hàng về Shop",
    status: caseLabel(item),
    act: inspect ? "inspect" : undefined,
    out: { text: "Không thành công", tone: "bad", lines: [] },
    back: { text: item.carrier_returned || item.status !== "OPEN" ? "Đã giao" : "Đang hoàn về Shop", tone: item.carrier_returned || item.status !== "OPEN" ? "done" : "wait", lines: [item.tracking_code ?? ""] },
    open: { to: "/seller/delivery-returns?order_id=" + item.order_id, label: inspect ? "Kiểm hàng" : "Xem chi tiết" },
  };
}

/** One paged list, newest first. `load` also reports rows that another list already shows. */
type Source = (page: number, size: number, signal?: AbortSignal) => Promise<{ rows: Row[]; count: number; size: number; total: number; repeated?: number }>;
type Filters = { status?: ReturnRow["status"] };
const returnsSource = ({ status }: Filters = {}): Source => async (page, size, signal) => {
  const found = await callOperation("listStoreReturnRequests", { query: { page, size, ...(status ? { status } : {}) } }, { signal });
  return { rows: found.items.map(returnRow), count: found.items.length, size: found.size, total: found.total };
};
const ordersSource = (status: "CANCELLED" | "EXPIRED", query: { q?: string; refunded?: boolean }, merged: boolean): Source => async (page, size, signal) => {
  const found = await callOperation("listStoreOrders", {
    query: { page, size, status, ...(query.q ? { q: query.q } : {}), ...(query.refunded ? { refund_status: "SUCCEEDED" as const } : {}) },
  }, { signal });
  // A closed failed delivery also cancels its order; "Tất cả" shows it once, as the failed delivery.
  return { rows: found.items.filter((order) => !(merged && order.has_delivery_return)).map((order) => cancelledRow(order)), count: found.items.length, size: found.size, total: found.total };
};
const failedSource: Source = async (page, size, signal) => {
  const found = await callOperation("listStoreDeliveryReturns", { query: { page, size } }, { signal });
  return { rows: found.items.map(failedRow), count: found.items.length, size: found.size, total: found.total, repeated: found.summary ? found.total - found.summary.open : 0 };
};

/** Merges the lists by time and reads only as many pages as the result needs. */
async function collect(sources: Source[], count: number, signal?: AbortSignal) {
  const lists = sources.map((load) => ({ load, page: 0, done: false, rows: [] as Row[], total: 0, repeated: 0 }));
  const size = Number.isFinite(count) ? SIZE : 100, out: Row[] = [];
  while (out.length < count) {
    await Promise.all(lists.map(async (list) => {
      while (!list.rows.length && !list.done) {
        const next = await list.load(++list.page, size, signal);
        list.rows = next.rows;
        list.total = next.total;
        list.repeated = next.repeated ?? 0;
        list.done = !next.count || list.page * next.size >= next.total;
      }
    }));
    const next = lists.filter((list) => list.rows.length).sort((a, b) => b.rows[0].at - a.rows[0].at)[0];
    if (!next) break;
    out.push(next.rows.shift()!);
  }
  const total = lists.reduce((sum, list) => sum + list.total, 0);
  return { rows: out, total: lists.length > 1 ? total - lists.reduce((sum, list) => sum + list.repeated, 0) : total };
}

const tabs: Record<AfterSaleGroup, ReadonlyArray<readonly [string, string]>> = {
  all: [["", "Tất cả"], ["TODO", "Cần Shop xử lý"], ["DISPUTE", "Đã khiếu nại đến PBL6"]],
  returns: [
    ["", "Tất cả"],
    ["REQUESTED", "Chờ Shop phản hồi"],
    ["APPROVED", "Đang trả hàng cho Shop"],
    ["RECEIVED", "Đã nhận hàng trả"],
    ["EXCHANGE_SENT", "Đã gửi hàng đổi"],
    ["COMPLETED", "Đã hoàn tất"],
    ["DISPUTE", "Đã khiếu nại đến PBL6"],
    ["REJECTED", "Yêu cầu bị từ chối"],
  ],
  cancelled: [["", "Tất cả"], ["REFUNDED", "Đã hoàn tiền cho Người mua"], ["EXPIRED", "Hết hạn thanh toán"]],
  failed: [["", "Tất cả"], ["TODO", "Chờ kiểm hàng"]],
};
const returnStatuses = ["REQUESTED", "APPROVED", "RECEIVED", "EXCHANGE_SENT", "COMPLETED", "REJECTED"] as const;
const sorts = [["", "Mới nhất"], ["OLD", "Cũ nhất"]] as const;
const kindOf = { returns: "return", cancelled: "cancelled", failed: "failed" } as const;
const filterKeys = ["q", "type", "from", "to", "due", "act", "sort"] as const;

/** Where the list was when a row was opened, to return to the same row. */
let left: { key: string; row: string; x: number; y: number } | undefined;

export function AfterSaleList({ group }: { group: AfterSaleGroup }) {
  const access = useStoreAccess(), allowed = access.can("order.store.read_status_cancel");
  const [params, setParams] = useSearchParams();
  const location = useLocation(), navigate = useNavigate(), cache = useQueryClient(), command = useCommand(), now = useNow();
  const form = useRef<HTMLFormElement>(null), heading = useRef<HTMLHeadingElement>(null);
  const read = (key: string) => params.get(key) ?? "";
  // Cancelled orders keep the order list's "status"; its default is the whole group.
  const tab = tabs[group].find(([value]) => value && value === (read("tab") || read("status")))?.[0] ?? "";
  const [q, type, from, to, due, act, sort] = filterKeys.map((key) => read(key).trim());
  const page = Math.max(1, Math.trunc(Number(read("page"))) || 1);
  const wide = read("more") === "1" || !!type || !!from || !!to;

  const set = (next: Record<string, string>) =>
    setParams((current) => {
      const params = new URLSearchParams(current);
      for (const [key, value] of Object.entries({ page: "", ...next })) value ? params.set(key, value) : params.delete(key);
      return params;
    });
  const choose = (value: string) => {
    if (group === "cancelled") return set({ status: value === "EXPIRED" ? value : "CANCELLED", tab: value === "REFUNDED" ? value : "", due: "", act: "" });
    set(group === "returns" ? { status: value, tab: "", due: "", act: "" } : { tab: value, due: "", act: "" });
  };

  const toShip = useToShip(allowed && (group === "all" || group === "cancelled"));
  const requests = (toShip.data ?? []).filter(({ order }) => order.cancel_request?.status === "REQUESTED").map((item) => cancelledRow(item.order, item));
  // Everything that waits for the Shop, for the counts and the quick filters.
  const work = useQuery({
    queryKey: ["return-requests", "STORE", "after-sale-work", group],
    enabled: allowed && group !== "cancelled",
    staleTime: 0,
    queryFn: async ({ signal }) => {
      const sources = [
        ...(group === "failed" ? [] : [returnsSource({ status: "REQUESTED" }), returnsSource({ status: "APPROVED" })]),
        ...(group === "returns" ? [] : [failedSource]),
      ];
      return (await collect(sources, Infinity, signal)).rows;
    },
  });
  const open = [...requests, ...(work.data ?? [])];
  const todo = open.filter((row) => row.act);
  const quick = !!due || !!act || tab === "TODO";
  const filtered = !!(q || type || from || to || sort);

  const list = useQuery({
    queryKey: ["return-requests", "STORE", "after-sale", group, tab, q, filtered ? "all" : page],
    enabled: allowed && !quick && !(group === "all" && tab === "DISPUTE"),
    staleTime: 0,
    refetchOnWindowFocus: false,
    queryFn: ({ signal }) => {
      const status = returnStatuses.find((value) => value === tab), merged = group === "all";
      const orders = (value: "CANCELLED" | "EXPIRED") => ordersSource(value, { q: q || undefined, refunded: tab === "REFUNDED" }, merged);
      const sources = {
        all: () => [returnsSource(), failedSource, orders("CANCELLED"), orders("EXPIRED")],
        returns: () => (tab === "DISPUTE" ? [returnsSource({ status: "REQUESTED" }), returnsSource({ status: "APPROVED" })] : [returnsSource({ status })]),
        cancelled: () => (tab === "EXPIRED" ? [orders("EXPIRED")] : tab === "REFUNDED" ? [orders("CANCELLED")] : [orders("CANCELLED"), orders("EXPIRED")]),
        failed: () => [failedSource],
      }[group]();
      return collect(sources, filtered || tab === "DISPUTE" ? Infinity : page * SIZE, signal);
    },
  });

  const term = plain(q).replace(/^#\s*/, "");
  const matches = (row: Row) =>
    (!term || (row.kind === "cancelled" && !row.act) ||
      plain([row.requestId, row.orderId, row.buyer, row.reason, ...row.lines.flatMap((line) => [line.title, line.sku]), ...(row.back?.lines ?? [])].join(" ")).includes(term)) &&
    (!type || row.solution === type) &&
    (!from || day(row.created) >= from) &&
    (!to || day(row.created) <= to) &&
    (tab !== "DISPUTE" || !!row.dispute);
  const mine = (row: Row) => group === "all" || row.kind === kindOf[group];
  const within = (row: Row, hours: string) => row.due !== undefined && row.due - now <= Number(hours) * HOUR;

  const fromWork = quick || (group === "all" && tab === "DISPUTE");
  const source = fromWork ? (group === "cancelled" ? toShip : work) : list;
  let rows: Row[] | undefined, total = 0;
  if (fromWork) {
    if (source.data)
      rows = (tab === "DISPUTE" ? open : todo).filter((row) => mine(row) && matches(row) && (!act || row.act === act) && (!due || within(row, due)));
  } else if (list.data) {
    const first = tab ? [] : requests;
    if (filtered || tab === "DISPUTE") rows = [...first, ...list.data.rows].filter(matches);
    else {
      rows = page === 1 ? [...first, ...list.data.rows] : list.data.rows.slice((page - 1) * SIZE);
      total = list.data.total + first.length;
    }
  }
  if (rows && (fromWork || filtered || tab === "DISPUTE")) {
    rows = [...rows].sort((a, b) => (due ? (a.due ?? 0) - (b.due ?? 0) : sort === "OLD" ? a.at - b.at : b.at - a.at));
    total = rows.length;
    rows = rows.slice((page - 1) * SIZE, page * SIZE);
  }
  const images = useCurrentOrderImages((rows ?? []).flatMap((row) => row.lines));
  const ready = !!rows;

  useEffect(() => {
    if (ready && page > 1 && page > Math.max(1, Math.ceil(total / SIZE)))
      setParams((current) => { const next = new URLSearchParams(current); next.delete("page"); return next; }, { replace: true });
  }, [ready, page, total]);
  useLayoutEffect(() => {
    if (!ready || left?.key !== location.key) return;
    const saved = left;
    const frame = requestAnimationFrame(() => {
      left = undefined;
      window.scrollTo({ top: saved.y, behavior: "instant" });
      // The action column can sit off screen on small screens.
      document.querySelector(".after-sale-table")?.scrollTo({ left: saved.x, behavior: "instant" });
      (document.getElementById("open-" + saved.row) ?? heading.current)?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [ready, location.key]);

  if (!allowed) return <ErrorView error={new ApiError(403, "FORBIDDEN", "Bạn chưa có quyền xử lý đổi trả.")} />;

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    set(Object.fromEntries(["q", "type", "from", "to"].map((key) => [key, String(data.get(key) ?? "").trim()])));
  };
  const reset = () => {
    form.current?.reset();
    for (const name of ["q", "from", "to"]) { const input = form.current?.elements.namedItem(name); if (input instanceof HTMLInputElement) input.value = ""; }
    set(Object.fromEntries(filterKeys.map((key) => [key, ""])));
  };
  const refresh = () => {
    void cache.invalidateQueries({ queryKey: ["return-requests"] });
    void cache.invalidateQueries({ queryKey: ["store-orders", "to-ship"] });
  };
  const save = () => void command.run(async () => {
    let all = rows ?? [];
    if (fromWork) all = (tab === "DISPUTE" ? open : todo).filter((row) => mine(row) && matches(row) && (!act || row.act === act) && (!due || within(row, due)));
    else if (total > SIZE) {
      const orders = (value: "CANCELLED" | "EXPIRED") => ordersSource(value, { q: q || undefined, refunded: tab === "REFUNDED" }, group === "all");
      const status = returnStatuses.find((value) => value === tab);
      const sources = group === "returns" ? [returnsSource({ status })]
        : group === "failed" ? [failedSource]
          : [...(group === "all" ? [returnsSource(), failedSource] : []), ...(tab === "EXPIRED" ? [] : [orders("CANCELLED")]), ...(tab === "REFUNDED" ? [] : [orders("EXPIRED")])];
      all = [...(tab ? [] : requests), ...(await collect(sources, Infinity)).rows].filter(matches);
    }
    saveCsv("tra-hang-hoan-tien-huy", [
      ["Mã đơn hàng", "Mã yêu cầu trả hàng", "Thời gian", "Người mua", "Sản phẩm", "SKU", "Loại tiền", "Số tiền", "Lý do", "Phương án cho Người mua", "Trạng thái", "Vận chuyển đến Người mua", "Vận chuyển hàng hoàn"],
      ...all.map((row) => [
        orderCode(row.orderId), row.requestId ? orderCode(row.requestId) : "", fullTime(row.created), row.buyer,
        row.lines.map((line) => line.title + (line.variant ? " (" + line.variant + ")" : "") + " x" + line.quantity).join("; "),
        row.lines.map((line) => line.sku).join("; "), row.money.label, row.money.amount, row.reason, row.solution, row.status, row.out?.text ?? "", row.back?.text ?? "",
      ]),
    ]);
  });

  const count = (test: (row: Row) => boolean) => todo.filter((row) => mine(row) && test(row)).length;
  const pill = (key: "due" | "act", value: string, label: string, n?: number) => (
    <button key={value} type="button" aria-pressed={(key === "due" ? due : act) === value} onClick={() => set({ [key]: value && (key === "act" && act === value) ? "" : value })}>
      {label}{n ? ` (${n})` : ""}
    </button>
  );
  const solutions = { all: ["Trả hàng & Hoàn tiền", "Đổi hàng", "Hủy đơn", "Hủy đơn & Hoàn tiền", "Hoàn hàng về Shop"], returns: ["Trả hàng & Hoàn tiền", "Đổi hàng"], cancelled: ["Hủy đơn", "Hủy đơn & Hoàn tiền"], failed: [] as string[] }[group];
  const partial = fromWork ? undefined : work.error ?? toShip.error;

  return (
    <section className="after-sale">
      <SellerPageHeader title="Trả hàng/Hoàn tiền/Hủy" headingRef={heading} />
      <div className="after-sale-groups">
        <SellerReturnNav />
        <button type="button" className="ship-link" disabled={source.isFetching} onClick={refresh}>{source.isFetching ? "Đang tải…" : "Làm mới"}</button>
      </div>
      <div className="seller-panel seller-orders-panel after-sale-panel">
        <nav className="order-status-tabs" aria-label="Trạng thái">
          {tabs[group].map(([value, label]) => <button key={value} type="button" aria-pressed={tab === value} onClick={() => choose(value)}>{label}</button>)}
        </nav>
        <div className="ship-filters">
          {group !== "failed" && <div className="ship-pills" role="group" aria-label="Ưu tiên">
            <span>Ưu tiên</span>
            {pill("due", "", "Tất cả")}
            {pill("due", "24", "Hết hạn sau 1 ngày", count((row) => within(row, "24")))}
            {pill("due", "48", "Hết hạn sau 2 ngày", count((row) => within(row, "48")))}
          </div>}
          <div className="ship-pills" role="group" aria-label="Hành động quan trọng">
            <span>HÀNH ĐỘNG QUAN TRỌNG</span>
            {group !== "failed" && pill("act", "answer", "Phản hồi Người mua", count((row) => row.act === "answer"))}
            {group !== "cancelled" && pill("act", "inspect", "Kiểm tra hàng hoàn", count((row) => row.act === "inspect"))}
          </div>
          <form ref={form} className="after-sale-search" onSubmit={submit} key={[q, type, from, to].join("|")}>
            <label className="after-sale-field"><span>Tìm yêu cầu</span><input name="q" type="search" defaultValue={q} placeholder={group === "returns" ? "Mã yêu cầu trả hàng/ Mã đơn hàng/ Sản phẩm/ SKU" : "Mã đơn hàng/ Sản phẩm/ SKU"} /></label>
            {solutions.length > 0 && <label className="after-sale-field"><span>Phương án cho Người mua</span><select className="ship-select" name="type" defaultValue={type}>
              <option value="">Tất cả</option>
              {solutions.map((value) => <option key={value}>{value}</option>)}
            </select></label>}
            {wide && <div className="after-sale-field"><span>Ngày yêu cầu</span>
              <input name="from" type="date" aria-label="Từ ngày" defaultValue={from} /><span aria-hidden="true">-</span><input name="to" type="date" aria-label="Đến ngày" defaultValue={to} />
            </div>}
            <div className="after-sale-search-actions">
              <button type="submit" className="ui-button ui-button-secondary ship-apply">Tìm kiếm</button>
              <button type="button" className="ui-button ui-button-secondary" onClick={reset}>Đặt lại</button>
              <button type="button" className="ship-link" aria-expanded={wide} onClick={() => set(wide ? { more: "", type: "", from: "", to: "" } : { more: "1" })}>{wide ? "Thu nhỏ" : "Mở rộng"}</button>
            </div>
          </form>
        </div>
        {command.error != null && <ErrorView error={command.error} />}
        {partial != null && <ErrorView error={partial} onRetry={refresh} />}
        {source.error ? <ErrorView error={source.error} onRetry={() => void source.refetch()} /> : !rows ? <Loading /> : (
          <>
            <div className="seller-result-row">
              <h2 className="table-result-note">{total.toLocaleString("vi-VN")} Yêu cầu</h2>
              {!due && <SortSelect value={sort === "OLD" ? "OLD" : ""} options={sorts} onChange={(value) => set({ sort: value })} />}
              <Button variant="secondary" className="ship-export" disabled={!total} loading={command.busy} onClick={save}>Xuất</Button>
            </div>
            <div className="after-sale-table" role="region" aria-label="Danh sách yêu cầu" tabIndex={0}>
              <table>
                <thead><tr>
                  {["Sản phẩm", "Số tiền", "Lý do", "Phương án cho Người mua", "Trạng thái", "Vận chuyển đến Người mua", "Vận chuyển hàng hoàn", "Thao tác"].map((label) => <th key={label} scope="col">{label}</th>)}
                </tr></thead>
                {rows.map((row) => (
                  <tbody key={row.kind + row.key}>
                    <tr className="after-sale-head"><td colSpan={8}><div>
                      {row.buyer && <><span className="ship-avatar"><UserRound size={14} aria-hidden="true" /></span><span className="after-sale-buyer">{row.buyer}</span></>}
                      <span>Mã đơn hàng <Link to={"/seller/orders/" + row.orderId} title={row.orderId}>{orderCode(row.orderId)}</Link></span>
                      {row.requestId && <span title={row.requestId}>Mã yêu cầu trả hàng <span className="after-sale-code">{orderCode(row.requestId)}</span></span>}
                      {row.created > 0 && <time dateTime={new Date(row.created).toISOString()}>{fullTime(row.created)}</time>}
                    </div></td></tr>
                    <tr>
                      <td>
                        {row.lines.length ? row.lines.slice(0, 3).map((line) => {
                          const image = line.image ?? images.get(String(line.variant_id ?? line.product_id));
                          return (
                            <div className="after-sale-item" key={line.key}>
                              <span className="after-sale-thumb">{image ? <ProductImage src={image} name={line.title} alt="" /> : <Package size={24} aria-hidden="true" />}</span>
                              <span><span className="after-sale-title">{line.title}</span>{line.variant && <small>Phân loại: {line.variant}</small>}{line.sku && <small>[{line.sku}]</small>}</span>
                              <span>x{line.quantity}</span>
                            </div>
                          );
                        }) : "Chưa có dữ liệu sản phẩm"}
                        {row.lines.length > 3 && <small>và {row.lines.length - 3} sản phẩm khác</small>}
                      </td>
                      <td><small>{row.money.label}</small><span className="after-sale-money">{row.money.amount.toLocaleString("vi-VN")}₫</span></td>
                      <td>{row.reason}</td>
                      <td>{row.solution}</td>
                      <td>{row.status}{row.note && <small>{row.note}</small>}</td>
                      {[row.out, row.back].map((leg, index) => (
                        <td key={index}>{leg ? <><span className={"after-sale-leg is-" + leg.tone}>{leg.text}</span>{leg.lines.map((line, i) => <Fragment key={i}>{line && <small>{line}</small>}</Fragment>)}</> : "-"}</td>
                      ))}
                      <td><Link
                        id={"open-" + row.key}
                        className="after-sale-open"
                        to={row.open.to}
                        onClick={(event) => {
                          if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                          event.preventDefault();
                          left = { key: location.key, row: row.key, x: event.currentTarget.closest(".after-sale-table")?.scrollLeft ?? 0, y: window.scrollY };
                          navigate(row.open.to, { state: { ...row.open.state, ...(row.kind === "return" ? { returnList: { search: location.search, keyboard: event.detail === 0 } } : {}) } });
                        }}
                      >{row.open.label}</Link></td>
                    </tr>
                  </tbody>
                ))}
              </table>
              {!rows.length && <p className="ship-empty">{tab || filtered || quick ? "Không có yêu cầu phù hợp." : "Chưa có yêu cầu nào."}</p>}
            </div>
            <ShipPager page={page} size={SIZE} total={total} onPage={(next) => set({ page: next > 1 ? String(next) : "" })} />
          </>
        )}
      </div>
    </section>
  );
}
