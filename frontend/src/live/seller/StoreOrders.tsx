import { StoreShippingPanel } from '../../features/shipping/ShippingPanel';
import { StoreOrderQueue, confirmStoreOrder } from "./StoreOrderQueue";
import { beforeHandover, canCancelOrder, codToCollect } from "../../components/order-actions";
import { OrderListFilters, OrderStatusTabs, useOrderListFilters, useStoreOrderWorkCounts, paymentMethodLabel, orderPaymentLabel, refundStatusLabel } from "../../components/OrderListTools";
import { OrderPackingSheet, OrderClosureDetails, OrderNextStep, OrderProgressTracker, OrderTimeline, orderStatusWithCancellation, refundLabel } from "../../components/OrderPresentation";
import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, MessageCircle, Store } from "lucide-react";
import { callOperation } from "../../api/operations";
import { ApiError } from "../../api/client";
import type { OperationOutputs } from "../../api/operations.generated";
import { ErrorView, Loading, Pagination } from "../../bootstrap/components";
import { formatMoney, useCommand, useStoreAccess } from "../useLiveData";
import { SellerPageHeader, SellerTopPager } from "../../components/seller/SellerPage";

type StoreOrder = OperationOutputs["getStoreOrder"];
export function StoreOrders() {
  const access = useStoreAccess(),
    location = useLocation(),
    filters = useOrderListFilters(true),
    cache = useQueryClient(),
    navigate = useNavigate();
  const [confirming, setConfirming] = useState(false);
  const [result, setResult] = useState<{done:number;failed:string[];partial:string[]}>();
  const linkedOrderId = location.state?.openOrderId as unknown;
  const canReadOrders = access.can("order.store.read_status_cancel");
  const data = useQuery({
    queryKey: ["store-orders", filters.query],
    staleTime: 0,
    queryFn: ({ signal }) =>
      callOperation("listStoreOrders", { query: filters.query }, { signal }),
    enabled: canReadOrders,
  });
  // Work tabs show how many orders wait in each active step.
  const workCounts = useStoreOrderWorkCounts(canReadOrders);
  const refreshCounts = () => {
    void workCounts.refetch();
    void cache.invalidateQueries({ queryKey: ["seller-overview"] });
  };
  useEffect(() => {
    void workCounts.refetch();
  }, [filters.query.status]);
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
  return (
    <section>
      <SellerPageHeader title="Đơn hàng" />
      <div className="seller-panel seller-orders-panel">
      <OrderStatusTabs filters={filters} counts={workCounts.data} />
      <OrderListFilters filters={filters} />
      {result && <p role="status" className={"store-order-bulk-result" + (result.failed.length || result.partial.length ? " has-errors" : "")}>
        {result.done > 0 && "Đã xác nhận " + result.done + " đơn. "}
        {result.partial.length > 0 && "Đã xác nhận " + result.partial.join(", ") + ". Kiểm tra lại bước chuẩn bị hàng. "}
        {result.failed.length > 0 && "Chưa xác nhận được " + result.failed.join(", ") + ". Mở đơn để kiểm tra."}
      </p>}
      {data.error ? (
        <ErrorView error={data.error} onRetry={() => void data.refetch()} />
      ) : !data.data ? (
        <Loading />
      ) : (
        <>
          <div className="seller-result-row">
            <p className="table-result-note">{data.data.total} đơn</p>
            <SellerTopPager page={filters.page} size={data.data.size} total={data.data.total} onPage={(page) => filters.set("page", String(page))} />
          </div>
          <StoreOrderQueue
            key={JSON.stringify(filters.query)}
            orders={data.data.items}
            canConfirm={access.can("order.store.read_status_cancel")}
            sort={filters.query.sort}
            onSort={(value) => filters.set("sort", value)}
            onOpen={(id) => navigate("/seller/orders/" + id, { state: { from: location.search, fromReport:location.state?.fromReport } })}
            busy={confirming}
            onBusy={() => { setConfirming(true); setResult(undefined); }}
            onConfirmed={outcome => {
              setResult(outcome);
              refreshCounts();
              void cache.invalidateQueries({queryKey:["store-orders"]}).finally(() => setConfirming(false));
            }}
          />
          <Pagination
            page={filters.page}
            size={data.data.size}
            total={data.data.total}
            onPage={(page) => filters.set("page", String(page))}
          />
        </>
      )}
      </div>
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
      <Link className="seller-order-back" to={back} onClick={event=>{if(location.state?.fromReport){event.preventDefault();goBack(-1);}}}>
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
  return (
    <div className="seller-order-detail" role="region" aria-label="Xử lý đơn Store">
      <header className="seller-order-page-header">
        <h1 title={order.id}>Đơn #{order.id.slice(-8).toUpperCase()}</h1>
        <span className={"seller-order-page-status" + (order.status === "PENDING" ? " is-warning" : closed ? " is-muted" : "")}>
          {order.status === "PENDING" ? "Chờ xác nhận" : orderStatusWithCancellation(order)}
        </span>
        {order.created_at && (
          <span className="seller-order-page-time">Đặt lúc {new Date(order.created_at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}</span>
        )}
        <button type="button" className="ui-button ui-button-secondary" onClick={reload} disabled={command.busy}>
          Làm mới
        </button>
      </header>
      <div className={"seller-order-layout" + (closed ? " is-closed" : "")}>
        <div className="seller-order-information">
          {closed ? <OrderClosureDetails order={order} /> : <OrderProgressTracker order={order} />}
          <div className="seller-order-payment-summary">
            {codDue > 0 ? (
              <span><strong>COD {formatMoney(codDue)}</strong> · Đơn vị giao thu hộ khi giao hàng</span>
            ) : (
              <span>
                {isCod ? "COD" : paymentMethodLabel(order.payment_method, order.paid_via)}
                {" · "}{order.carrier_cod_exception_vnd ? paymentStatus : total === 0 ? "Không cần thu tiền" : closed && isCod && !order.collected_vnd ? "Đơn đã đóng, không thu tiền" : paymentStatus}
              </span>
            )}
            {recipientName(order) && (
              <Link className="store-order-chat" to={"/seller/messages?q=" + encodeURIComponent(recipientName(order))}>
                <MessageCircle size={14} aria-hidden="true" /> Nhắn {recipientName(order)}
              </Link>
            )}
          </div>
          <OrderPackingSheet order={order} showPayment={false} awb />
          <OrderMoney order={order} />
          {order.payment_status === "UNKNOWN" && (
            <p role="status">Chưa rõ kết quả thanh toán. Chờ đối soát, không xử lý lại.</p>
          )}
          {order.refund_status && (
            <p>
              {order.refund_status === "SUCCEEDED" ? refundLabel(order) : "Chưa xác nhận hoàn tiền"}
              {" · "}{refundStatusLabel(order.refund_status)}
            </p>
          )}
          <OrderTimeline order={order} />
        </div>
        <div className="seller-order-commands">
          <h2>Xử lý đơn</h2>
      {command.error != null && <ErrorView error={command.error} />}{" "}
      {command.notice && <p role="status">{command.notice}</p>}
      {stale && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
          <p style={{ margin: 0 }}>Làm mới đơn trước khi tiếp tục.</p>
          <button type="button" className="ui-button ui-button-secondary" onClick={reload}>Làm mới</button>
        </div>
      )}
      {beforeHandover(order) && order.cancel_request?.status === "REQUESTED" && (
        <div className="seller-order-cancel-box" role="status" style={{ marginBottom: '12px', padding: '12px', border: '1px solid #fecaca', borderRadius: '8px', background: '#fff1f2' }}>
          <p style={{ margin: 0 }}><strong>Khách yêu cầu hủy:</strong> {order.cancel_request.reason}</p>
          <p className="text-xs">
            Trả lời trước {new Date(order.cancel_request.respond_by).toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" })}. Quá hạn, hệ thống sẽ yêu cầu hủy nếu hãng chưa lấy hàng. Chỉ hoàn khoản đã thanh toán sau khi hủy thành công.
          </p>
          <label className="text-xs">
            Lý do từ chối (bắt buộc khi từ chối)
            <input maxLength={200} value={rejectNote} disabled={command.busy || stale} onChange={(e) => setRejectNote(e.target.value)} />
          </label>
          <div style={{ display: 'flex', gap: '8px', marginTop: '8px' }}>
            <button type="button" className="ui-button ui-button-primary" disabled={command.busy || stale} onClick={() => decide(true)}>Đồng ý hủy</button>
            <button type="button" className="ui-button ui-button-secondary" disabled={command.busy || stale || !rejectNote.trim()} onClick={() => decide(false)}>Từ chối</button>
          </div>
        </div>
      )}
      {beforeHandover(order) && order.cancel_request?.status === "CANCELLING" && (
        <p className="seller-order-cancel-box" role="status" style={{ marginBottom: '12px' }}>
          Đang chờ hãng xác nhận hủy lịch lấy hàng. Không bàn giao kiện cho tài xế.
        </p>
      )}
      {/* BR-43: every order ships through the platform; the Store never marks shipped/completed or collects COD. */}
      {['GHN','PLATFORM'].includes(order.shipping_mode??'')?<StoreShippingPanel order={order} onChanged={async()=>{updated(await callOperation('getStoreOrder',{path:{id:order.id}}));}}/>:<OrderNextStep order={order} store />}
      {next[order.status] && ['PENDING','CONFIRMED'].includes(order.status) && (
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
      </div></div>
    </div>
  );
}

function recipientName(order: StoreOrder) {
  const address = order.address_snapshot as Record<string, unknown> | undefined;
  return typeof address?.recipient_name === "string" ? address.recipient_name : "";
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
      <h3>Thông tin thanh toán</h3>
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
