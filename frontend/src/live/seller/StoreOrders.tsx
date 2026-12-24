import { StoreShippingPanel } from '../../features/shipping/ShippingPanel';
import { StoreOrderQueue, confirmStoreOrder } from "./StoreOrderQueue";
import { beforeHandover, canCancelOrder, codToCollect, orderNextStep } from "../../components/order-actions";
import { OrderListFilters, OrderStatusTabs, useOrderListFilters, useShippedOrderCount, paymentMethodLabel, orderPaymentLabel, refundStatusLabel } from "../../components/OrderListTools";
import { OrderDeliveryAddress, OrderItemsTable, OrderNextStep, closureReason, orderClosureReason, orderStatusLabel, orderStatusWithCancellation, refundLabel } from "../../components/OrderPresentation";
import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ClipboardList, FileText, Info, MapPin, MessageCircle, Package, ReceiptText, Truck } from "lucide-react";
import { callOperation } from "../../api/operations";
import { ApiError } from "../../api/client";
import type { OperationOutputs } from "../../api/operations.generated";
import { ErrorView, Loading } from "../../bootstrap/components";
import { formatMoney, useCommand, useStoreAccess } from "../useLiveData";
import { SellerPageHeader } from "../../components/seller/SellerPage";
import { AfterSaleList } from "../../features/returns/AfterSaleList";
import { Button } from "../../components/ui/Button";
import { PrepareDialog } from "../../features/seller/orders/PrepareDialog";
import { ShipPager, SortSelect, ToShipFilterPanel, ToShipSort, useToShipFilters } from "../../features/seller/orders/ToShipFilters";
import { useCurrentOrderImages } from "../../components/useCurrentOrderImages";
import { ProductImage } from "../../components/ProductImage";
import { PrintPackingSlip } from "../../components/PrintPackingSlip";
import { Countdown, slipOf, ToShipActions, ToShipCarrier, toShipNote, ToShipStatus } from "../../features/seller/orders/ToShipCells";
import { OrderNote } from "../../features/seller/orders/OrderNote";
import { exportOrders } from "../../features/seller/orders/exportOrders";
import { fullTime, orderCode, recipientName, toShipOf, URGENT_MS, useNow, useToShip, type Order } from "../../features/seller/orders/toShip";

type StoreOrder = OperationOutputs["getStoreOrder"];
const listSorts = [
  ["CREATED_DESC", "Ngày đặt (Mới - Cũ nhất)"],
  ["CREATED_ASC", "Ngày đặt (Cũ - Mới nhất)"],
  ["TOTAL_DESC", "Tổng tiền (Cao - Thấp)"],
  ["TOTAL_ASC", "Tổng tiền (Thấp - Cao)"],
] as const;
export function StoreOrders() {
  const access = useStoreAccess(),
    location = useLocation(),
    filters = useOrderListFilters(true),
    cache = useQueryClient(),
    navigate = useNavigate(),
    command = useCommand(),
    now = useNow();
  const [preparing, setPreparing] = useState<Order[]>();
  const [prepared, setPrepared] = useState(0);
  const linkedOrderId = location.state?.openOrderId as unknown;
  const canReadOrders = access.can("order.store.read_status_cancel");
  const toShip = useToShip(canReadOrders);
  const waiting = useToShipFilters(toShip.data ?? [], now, 20);
  // Cancelled and expired orders belong to the after-sale pages, next to returns.
  const cancelled = ["CANCELLED", "EXPIRED"].includes(filters.query.status ?? "");
  const data = useQuery({
    queryKey: ["store-orders", filters.query],
    staleTime: 0,
    queryFn: ({ signal }) =>
      callOperation("listStoreOrders", { query: filters.query }, { signal }),
    enabled: canReadOrders && !filters.toShip && !cancelled,
  });
  const shipped = useShippedOrderCount(canReadOrders);
  // Older links pass the order to open in history state; the order now has its own page.
  useEffect(() => {
    if (canReadOrders && typeof linkedOrderId === "string" && linkedOrderId === filters.query.q)
      navigate("/seller/orders/" + linkedOrderId, { replace: true, state: { from: location.search, fromReport:location.state?.fromReport } });
  }, [linkedOrderId, canReadOrders]);
  useEffect(() => {
    if (
      data.data &&
      !data.isFetching &&
      !data.error &&
      filters.page > Math.max(1, Math.ceil(data.data.total / data.data.size))
    )
      filters.set(
        "page",
        String(Math.max(1, Math.ceil(data.data.total / data.data.size))),
        { replace: true },
      );
  }, [data.data, data.isFetching, data.error, filters.page]);
  if (!canReadOrders)
    return (
      <ErrorView
        error={
          new ApiError(
            403,
            "FORBIDDEN",
            "Bạn chưa có quyền xem và xử lý đơn hàng.",
          )
        }
      />
    );
  const open = (id: string) => navigate("/seller/orders/" + id, { state: { from: location.search, fromReport:location.state?.fromReport } });
  const byId = new Map((toShip.data ?? []).map((item) => [item.order.id, item]));
  const accept = (order: Order) =>
    void command.run(async () => {
      try {
        await confirmStoreOrder(order);
        command.setNotice("Đã xác nhận đơn " + orderCode(order.id) + ".");
      } finally {
        for (const key of ["store-orders", "seller-overview"]) void cache.invalidateQueries({ queryKey: [key] });
      }
    });
  const row = (order: Order) => {
    const item = byId.get(order.id);
    // The other tabs read the order on their own; an order that moved on since then is shown as it is now.
    return item && item.order.status === order.status
      ? {
          status: <ToShipStatus item={item} now={now} />,
          shipping: <ToShipCarrier item={item} />,
          actions: <ToShipActions item={item} onPrepare={setPreparing} onConfirm={accept} onOpen={open} disabled={command.busy} />,
        }
      : undefined;
  };
  const save = () =>
    void command.run(async () => {
      if (filters.toShip) return exportOrders(waiting.matching.map((item) => item.order));
      const orders: Order[] = [];
      for (let page = 1; ; page++) {
        const batch = await callOperation("listStoreOrders", { query: { ...filters.query, page, size: 100 } });
        orders.push(...batch.items);
        if (!batch.items.length || page * batch.size >= batch.total) break;
      }
      exportOrders(orders);
    });
  if (cancelled) return <AfterSaleList group="cancelled" />;
  const list = filters.toShip ? toShip : data;
  const orders = filters.toShip ? waiting.shown.map((item) => item.order) : data.data?.items ?? [];
  const total = filters.toShip ? waiting.matching.length : data.data?.total ?? 0;
  const urgent = (toShip.data ?? []).filter((item) => !item.processed && item.due !== undefined && item.due - now < URGENT_MS).length;
  const page = filters.toShip ? waiting.page : filters.page, size = filters.toShip ? waiting.size : data.data?.size ?? 20;
  const onPage = (next: number) => (filters.toShip ? waiting.set({ page: String(next) }) : filters.set("page", String(next)));
  return (
    <section>
      <SellerPageHeader
        title="Tất cả"
        actions={<Button variant="secondary" className="ship-export" disabled={!total} loading={command.busy} onClick={save}>Xuất</Button>}
      />
      <div className="seller-panel seller-orders-panel">
      {urgent > 0 && (
        <p className="ship-banner" role="status">
          <Info size={16} aria-hidden="true" />
          <span>{urgent} đơn sẽ tự hủy trong 24 giờ tới nếu Shop chưa chuẩn bị hàng.</span>
          {!(filters.toShip && waiting.value.state === "todo") && <Link to="/seller/orders?status=TO_SHIP&state=todo">Kiểm tra ngay</Link>}
        </p>
      )}
      <OrderStatusTabs filters={filters} counts={{ TO_SHIP: toShip.data?.length, SHIPPED: shipped.data }} />
      {filters.toShip ? <ToShipFilterPanel filters={waiting} /> : <OrderListFilters filters={filters} />}
      {command.error != null && <ErrorView error={command.error} />}
      {(command.notice || prepared > 0) && (
        <p role="status" className="store-order-bulk-result">
          {command.notice || <>Đã gọi lấy hàng cho {prepared} đơn. In phiếu giao và dán lên kiện trước khi đơn vị vận chuyển đến. <Link to="/seller/mass-ship?tab=print">In phiếu giao</Link></>}
        </p>
      )}
      {list.error ? (
        <ErrorView error={list.error} onRetry={() => void list.refetch()} />
      ) : !list.data ? (
        <Loading />
      ) : (
        <>
          <div className="seller-result-row">
            <h2 className="table-result-note">{total} {filters.toShip ? "Kiện hàng" : "Đơn hàng"}</h2>
            {filters.toShip
              ? <ToShipSort filters={waiting} />
              : <SortSelect value={filters.query.sort ?? "CREATED_DESC"} options={listSorts} onChange={(value) => filters.set("sort", value === "CREATED_DESC" ? "" : value)} />}
            <Link className="ui-button ui-button-primary" to="/seller/mass-ship"><Package size={16} aria-hidden="true" /> Giao Hàng Loạt</Link>
          </div>
          <StoreOrderQueue orders={orders} row={row} onOpen={open} />
          <ShipPager page={page} size={size} total={total} onPage={onPage} />
        </>
      )}
      </div>
      {preparing && <PrepareDialog orders={preparing} onClose={({ done }) => { setPreparing(undefined); setPrepared(done); command.setNotice(""); }} />}
    </section>
  );
}
/** The Store's order page: details on the left, the next actions on the right. */
export function StoreOrderDetail() {
  const { id = "" } = useParams<{ id: string }>();
  const access = useStoreAccess(),
    location = useLocation(),
    cache = useQueryClient();
  const from = typeof location.state?.from === "string" ? (location.state.from as string) : "";
  const back = "/seller/orders" + from;
  const goBack = useNavigate();
  const canRead = access.can("order.store.read_status_cancel");
  const order = useQuery({
    queryKey: ["store-order", id],
    staleTime: 0,
    queryFn: ({ signal }) => callOperation("getStoreOrder", { path: { id } }, { signal }),
    enabled: canRead && !!id,
  });
  if (!canRead)
    return <ErrorView error={new ApiError(403, "FORBIDDEN", "Bạn chưa có quyền xem và xử lý đơn hàng.")} />;
  return (
    <section className="seller-order-page">
      <Link className={"seller-order-back" + (location.state?.fromReport ? " is-report" : "")} to={back} onClick={event=>{if(location.state?.fromReport){event.preventDefault();goBack(-1);}}}>
        <ChevronLeft size={16} aria-hidden="true" /> {location.state?.fromReport ? "Quay lại báo cáo" : "Danh sách đơn hàng"}
      </Link>
      {order.error ? (
        <ErrorView error={order.error} onRetry={() => void order.refetch()} />
      ) : !order.data ? (
        <Loading />
      ) : (
        <StoreOrderActions
          key={order.data.id}
          order={order.data}
          updated={(next) => {
            cache.setQueryData(["store-order", id], next);
            void cache.invalidateQueries({ queryKey: ["store-orders"] });
            void cache.invalidateQueries({ queryKey: ["store-orders-pending-count"] });
            void cache.invalidateQueries({ queryKey: ["seller-overview"] });
          }}
        />
      )}
    </section>
  );
}

function StoreOrderActions({
  order,
  updated,
}: {
  order: StoreOrder;
  updated: (o: StoreOrder) => void;
}) {
  const access = useStoreAccess(),
    command = useCommand(),
    now = useNow(),
    [preparing, setPreparing] = useState(false),
    [stale, setStale] = useState(false),
    [cancelPreset, setCancelPreset] = useState(""),
    [reason, setReason] = useState(""),
    [rejectNote, setRejectNote] = useState("");
  const cancelReason = cancelPreset === "Khác" ? reason.trim() : cancelPreset;
  const next: Record<string, "CONFIRMED" | "PROCESSING"> = {
    PENDING: "CONFIRMED",
    CONFIRMED: "PROCESSING",
  };
  async function confirmCancellation(){
    const fresh=await callOperation('getStoreOrder',{path:{id:order.id}});
    if(fresh.version!==order.version||fresh.status!==order.status){
      updated(fresh);
      command.setNotice('Đơn vừa thay đổi. Kiểm tra lại trước khi hủy.');
      return false;
    }
    const collected = fresh.collected_vnd;
    const destination = fresh.cancellation_refund_destination;
    const effect = collected != null && collected > 0
      ? 'Đã thu '+formatMoney(collected)+'. '+(destination === 'WALLET'
          ? 'Khi hủy thành công, tiền sẽ hoàn vào ví PBL6.'
          : destination === 'PROVIDER' ? 'Khi hủy thành công, yêu cầu hoàn sẽ gửi tới nhà cung cấp thanh toán.'
          : 'Cần kiểm tra nơi nhận hoàn.')
      : fresh.payment_status === 'UNKNOWN' || (collected == null && fresh.payment_status === 'SUCCEEDED')
        ? 'Chưa xác định khoản thu. Cần đối soát thanh toán.'
        : 'Chưa thu tiền, không phát sinh hoàn tiền.';
    return window.confirm('Hủy đơn #'+order.id.slice(-8).toUpperCase()+'? '+effect+' Đơn đã hủy không thể mở lại.');
  }
  const decide = (accept: boolean) =>
    void command.run(async () => {
      if (!accept && !rejectNote.trim()) return;
      try {
        if(accept&&!await confirmCancellation())return;
                updated(await callOperation("decideStoreOrderCancellation", {
          path: { id: order.id },
          body: { expected_version: order.version, accept, ...(accept ? {} : { note: rejectNote.trim() }) },
        }));
        command.setNotice(accept ? "Đã hủy đơn theo yêu cầu của khách." : "Đã từ chối yêu cầu hủy.");
      } catch (e) {
        setStale(true);
        throw e;
      }
    });
  const run = (kind: "next" | "cancel") =>
    void command.run(async () => {
      try {
        let result: StoreOrder | undefined;
        if (kind === "next") {
          result = order.status === "PENDING"
            ? await confirmStoreOrder(order)
            : await callOperation("transitionStoreOrder", {
                path: { id: order.id },
                body: { to_status: next[order.status], expected_version: order.version },
              });
        }
        else if (kind === "cancel") {
          if (!cancelReason || !canCancelOrder(order, true) || stale) return;
          if (!await confirmCancellation())return;
          result = await callOperation("cancelStoreOrder", {
            path: { id: order.id },
            body: { reason: cancelReason, expected_version: order.version },
          });
        }
        if (!result) return;
        updated(result);
        if (kind !== "cancel") command.setNotice("Đã cập nhật đơn hàng.");
      } catch (e) {
        setStale(true);
        throw e;
      }
    });
  const reload = () =>
    void command.run(async () => {
      updated(await callOperation("getStoreOrder", { path: { id: order.id } }));
      setStale(false);
    });
  const total = order.amounts.payable_vnd;
  const codDue = codToCollect(order);
  const isCod = order.payment_method === "COD";
  const closed = ["CANCELLED", "EXPIRED"].includes(order.status);
  const codSettled = isCod && (total === 0 || closed ||
    ["SUCCEEDED", "REFUNDED", "CANCELLED"].includes(order.payment_status ?? ""));
  const paymentStatus = orderPaymentLabel(order);
  // PBL6 Delivery parcels are booked with "Chuẩn bị hàng"; other carriers keep their own steps below.
  const platform = order.shipping_mode === "PLATFORM";
  const shipping = useQuery({
    // Same key as the parcel panel, so both share one request.
    queryKey: ["store-shipping", access.userId, order.store_id, order.id, order.version],
    queryFn: ({ signal }) => callOperation("getStoreShipping", { path: { id: order.id } }, { signal }),
    enabled: ["GHN", "PLATFORM"].includes(order.shipping_mode ?? ""),
    refetchInterval: 15000,
  });
  const parcel = shipping.data?.items.find((item) => item.leg === "OUTBOUND" && item.status !== "CANCELLED");
  const waiting = ["PENDING", "CONFIRMED", "PROCESSING"].includes(order.status);
  const started = Date.parse(order.timeline?.find((entry) => entry.status === (order.status === "PENDING" ? "PENDING" : "CONFIRMED"))?.occurred_at ?? "");
  const work = waiting ? toShipOf(order, parcel, Number.isFinite(started) ? started : undefined) : undefined;
  // Until the parcel is read, the page cannot tell whether a pickup is already booked.
  const canPrepare = platform && !!work?.canPrepare && !!shipping.data;
  const slip = work && slipOf(work) || (parcel?.tracking_code && parcel.provider === "PLATFORM" && order.status === "SHIPPED"
    ? { order, trackingCode: parcel.tracking_code, pickupLabel: parcel.pickup_label } : undefined);
  const images = useCurrentOrderImages(order.items ?? []);
  const showCommands = command.error != null || !!command.notice || stale || canCancelOrder(order, true) || (!platform && !!next[order.status]) ||
    (beforeHandover(order) && !!order.cancel_request) || order.status === "SHIPPED" || !!order.has_delivery_return;
  return (
    <div className="seller-order-detail" role="region" aria-label="Xử lý đơn Store">
      <div className={"seller-order-layout" + (closed ? " is-closed" : "")}>
        <div className="seller-order-information">
          <header className="ship-order-status">
            <ClipboardList size={16} aria-hidden="true" />
            <div>
              <h1 title={order.id}>{waiting ? "Chờ lấy hàng" : orderStatusWithCancellation(order)}</h1>
              {work && <Countdown item={work} now={now} />}
              <p>{work ? toShipNote(work) : closed ? "Lý do: " + orderClosureReason(order) : orderNextStep(order, true) ?? "Đơn đã giao đến Người mua."}</p>
            </div>
            <div className="ship-order-actions">
              <button type="button" className="ui-button ui-button-secondary" onClick={reload} disabled={command.busy}>Làm mới</button>
              {slip && <PrintPackingSlip {...slip} />}
              {canPrepare && <Button disabled={command.busy || stale} onClick={() => setPreparing(true)}><Truck size={16} aria-hidden="true" /> Chuẩn bị hàng</Button>}
            </div>
          </header>
          <div className="ship-order-facts">
            <section aria-label="Mã đơn hàng">
              <ReceiptText size={16} aria-hidden="true" />
              <div>
                <h3>Mã đơn hàng</h3>
                <p title={order.id}>{orderCode(order.id)}</p>
                {order.created_at && <p className="ship-muted">Đặt lúc {fullTime(order.created_at)}</p>}
              </div>
            </section>
            <div className="ship-order-fact">
              <MapPin size={16} aria-hidden="true" />
              <div>
                <OrderDeliveryAddress order={order} scope="STORE" />
                {recipientName(order) && (
                  <Link className="store-order-chat" to={"/seller/messages?q=" + encodeURIComponent(recipientName(order))}>
                    <MessageCircle size={14} aria-hidden="true" /> Nhắn {recipientName(order)}
                  </Link>
                )}
              </div>
            </div>
            <div className="ship-order-fact">
              <Truck size={16} aria-hidden="true" />
              {["GHN", "PLATFORM"].includes(order.shipping_mode ?? "")
                ? <StoreShippingPanel order={order} booking={!platform} summary={<ParcelItems order={order} images={images} />} onChanged={async () => { updated(await callOperation("getStoreOrder", { path: { id: order.id } })); }} />
                : <div><h3>Thông tin vận chuyển</h3><p>Shop tự giao</p><OrderNextStep order={order} store /></div>}
            </div>
          </div>
          <section className="ship-order-payment" aria-label="Thông tin thanh toán">
            <div className="packing-list-heading">
              <h3>Thông tin thanh toán</h3>
              <span>
                {codDue > 0 ? <>COD {formatMoney(codDue)} · Đơn vị giao thu hộ khi giao hàng</> : <>
                  {isCod ? "COD" : paymentMethodLabel(order.payment_method, order.paid_via)}
                  {" · "}{order.carrier_cod_exception_vnd ? paymentStatus : total === 0 ? "Không cần thu tiền" : closed && isCod && !order.collected_vnd ? "Đơn đã đóng, không thu tiền" : paymentStatus}
                </>}
              </span>
            </div>
            {order.items?.length ? <OrderItemsTable items={order.items} images={images} label="Danh sách lấy hàng" /> : <p>Chưa tải được sản phẩm. Làm mới đơn trước khi lấy hàng.</p>}
            <OrderMoney order={order} />
          </section>
          {order.payment_status === "UNKNOWN" && (
            <p role="status">Chưa rõ kết quả thanh toán. Chờ đối soát, không xử lý lại.</p>
          )}
          {order.refund_status && (
            <p>
              {order.refund_status === "SUCCEEDED" ? refundLabel(order) : "Chưa xác nhận hoàn tiền"}
              {" · "}{refundStatusLabel(order.refund_status)}
            </p>
          )}
        </div>
        <div className="ship-order-aside">
        <OrderNote orderId={order.id} />
        {showCommands && <div className="seller-order-commands">
          <h2>Xử lý đơn</h2>
      {command.error != null && <ErrorView error={command.error} />}{" "}
      {command.notice && <p role="status">{command.notice}</p>}
      {stale && (
        <div className="ship-order-stale">
          <p>Làm mới đơn trước khi tiếp tục.</p>
          <button type="button" className="ui-button ui-button-secondary" onClick={reload}>Làm mới</button>
        </div>
      )}
      {beforeHandover(order) && order.cancel_request?.status === "REQUESTED" && (
        <div className="ship-order-request" role="status">
          <p><strong>Khách yêu cầu hủy:</strong> {order.cancel_request.reason}</p>
          <p>
            Trả lời trước {fullTime(order.cancel_request.respond_by)}. Quá hạn, hệ thống sẽ yêu cầu hủy nếu hãng chưa lấy hàng. Chỉ hoàn khoản đã thanh toán sau khi hủy thành công.
          </p>
          <label>
            Lý do từ chối (bắt buộc khi từ chối)
            <input maxLength={200} value={rejectNote} disabled={command.busy || stale} onChange={(e) => setRejectNote(e.target.value)} />
          </label>
          <div className="ship-order-decide">
            <button type="button" className="ui-button ui-button-primary" disabled={command.busy || stale} onClick={() => decide(true)}>Đồng ý hủy</button>
            <button type="button" className="ui-button ui-button-secondary" disabled={command.busy || stale || !rejectNote.trim()} onClick={() => decide(false)}>Từ chối</button>
          </div>
        </div>
      )}
      {beforeHandover(order) && order.cancel_request?.status === "CANCELLING" && (
        <p className="ship-order-request" role="status">
          Đang chờ hãng xác nhận hủy lịch lấy hàng. Không bàn giao kiện cho tài xế.
        </p>
      )}
      {/* BR-43: every order ships through the platform; the Store never marks shipped/completed or collects COD. */}
      {!platform && next[order.status] && (
        <button
          className="ui-button ui-button-primary w-full mb-3"
          disabled={command.busy || stale}
          onClick={() => run("next")}
        >
          {{ CONFIRMED: "Xác nhận đơn", PROCESSING: "Bắt đầu chuẩn bị hàng" }[next[order.status]]}
        </button>
      )}
      {canCancelOrder(order, true) && (
        <div className="seller-order-cancel-box">
          <form
            className="seller-order-cancel"
            onSubmit={(e) => {
              e.preventDefault();
              run("cancel");
            }}
          >
            <label>
              Lý do hủy đơn
              <select
                required
                value={cancelPreset}
                disabled={command.busy || stale}
                onChange={(e) => setCancelPreset(e.target.value)}
              >
                <option value="">Chọn lý do</option>
                {["Sản phẩm hết hàng", "Không thể giao đến địa chỉ nhận hàng", "Sai giá hoặc thông tin sản phẩm", "Khách đề nghị shop hủy", "Khác"].map(option => <option key={option}>{option}</option>)}
              </select>
            </label>
            {cancelPreset === "Khác" && <label>
              Chi tiết lý do
              <input required maxLength={200} value={reason} disabled={command.busy || stale} onChange={(e) => setReason(e.target.value)} />
            </label>}
            <p className="text-xs text-slate-600">
              Khách hàng sẽ thấy lý do bạn chọn.
              {cancelPreset === "Sản phẩm hết hàng" && " Hàng của đơn không được cộng lại vào kho."}
            </p>
            <button
              type="submit"
              className="ui-button ui-button-secondary text-rose-600 border-rose-300 hover:bg-rose-50"
              disabled={command.busy || stale || !cancelReason}
            >
              Xác nhận hủy đơn
            </button>
          </form>
        </div>
      )}
      {(order.status === "SHIPPED"||order.has_delivery_return) && (
        <Link to={"/seller/delivery-returns?order_id=" + order.id}>
          Theo dõi chuyển hoàn
        </Link>
      )}
        </div>}
        <OrderHistory order={order} />
        </div>
      </div>
      {preparing && <PrepareDialog orders={[order]} onClose={({ done }) => {
        setPreparing(false);
        command.setNotice(done ? "Đã gọi lấy hàng. In phiếu giao và dán lên kiện trước khi đơn vị vận chuyển đến." : "");
      }} />}
    </div>
  );
}

/** The parcel's goods in one line: small pictures and how many. */
function ParcelItems({ order, images }: { order: StoreOrder; images: Map<string, string> }) {
  const items = order.items ?? [];
  const units = items.reduce((sum, item) => sum + (typeof item.quantity === "number" ? item.quantity : 1), 0);
  return (
    <div className="ship-parcel-items">
      {items.slice(0, 5).map((item, index) => {
        const snapshot = (item.product_snapshot ?? {}) as Record<string, unknown>;
        const title = typeof snapshot.title === "string" ? snapshot.title : "Sản phẩm";
        const image = typeof snapshot.image_url === "string" && snapshot.image_url.trim() ? snapshot.image_url : images.get(String(item.variant_id ?? item.product_id));
        return <ProductImage key={index} src={image} name={title} alt={title} />;
      })}
      <span>Tổng {units} sản phẩm</span>
    </div>
  );
}

/** "Lịch sử đơn hàng": what happened, newest first. */
function OrderHistory({ order }: { order: StoreOrder }) {
  const events = [...(order.timeline ?? [])].reverse();
  const who = { CUSTOMER: "Người mua", STORE: "Shop", SYSTEM: "Hệ thống" };
  return (
    <section className="ship-order-history" aria-labelledby="ship-order-history-title">
      <h2 id="ship-order-history-title">Lịch sử đơn hàng</h2>
      {events.length ? (
        <ol>
          {events.map((event, index) => (
            <li key={index}>
              <FileText size={14} aria-hidden="true" />
              <strong>{orderStatusLabel(event.status)}</strong>
              <time dateTime={event.occurred_at}>{fullTime(event.occurred_at)} · {who[event.actor_kind]}</time>
              {event.reason && <p>{closureReason(event.reason)}</p>}
            </li>
          ))}
        </ol>
      ) : <p>Chưa có cập nhật.</p>}
    </section>
  );
}

/** Payment details as the Seller Center shows them: goods, discounts, shipping, what the customer pays. */
function OrderMoney({ order }: { order: StoreOrder }) {
  const a = order.amounts;
  const rows: Array<[string, number, string?]> = [
    ["Tiền hàng", a.goods_vnd],
    ...(a.store_discount_vnd ? [["Voucher của Shop", -a.store_discount_vnd, "Shop chịu"] as [string, number, string]] : []),
    ...(a.platform_discount_vnd ? [["Voucher của sàn", -a.platform_discount_vnd, "Sàn chịu"] as [string, number, string]] : []),
    ["Phí giao hàng", a.shipping_vnd],
  ];
  return (
    <section className="seller-order-money" aria-label="Thông tin thanh toán">
      <dl>
        {rows.map(([label, value, note]) => (
          <div key={label}>
            <dt>
              {label}
              {note && <small> · {note}</small>}
            </dt>
            <dd>{value < 0 ? "−" + formatMoney(-value) : formatMoney(value)}</dd>
          </div>
        ))}
        <div className="is-total">
          <dt>{["CANCELLED","EXPIRED"].includes(order.status)?"Giá trị ban đầu":"Khách trả"}</dt>
          <dd>{formatMoney(a.payable_vnd)}</dd>
        </div>
        {["CANCELLED","EXPIRED"].includes(order.status)&&<>
          <div><dt>{order.carrier_cod_exception_vnd ? "Sàn đã hạch toán" : "Đã thu"}</dt><dd>{order.collected_vnd != null ? formatMoney(order.collected_vnd) : ["SUCCEEDED","REFUNDED"].includes(order.payment_status??"")?formatMoney(a.payable_vnd):order.payment_status==="UNKNOWN"?"Đang đối soát":formatMoney(0)}</dd></div>
          <div><dt>Còn phải thu</dt><dd>{formatMoney(0)}</dd></div>
        </>}
        {!!order.refunded_vnd && (
          <div className="is-refund">
            <dt>Đã hoàn cho khách{order.refund_to_wallet?" vào ví PBL6":""}</dt>
            <dd>−{formatMoney(order.refunded_vnd)}</dd>
          </div>
        )}
      </dl>
    </section>
  );
}
