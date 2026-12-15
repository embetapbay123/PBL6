import { StoreShippingPanel } from '../../features/shipping/ShippingPanel';
import { StoreOrderQueue, confirmStoreOrder } from "./StoreOrderQueue";
import { canCancelOrder, codToCollect } from "../../components/order-actions";
import { OrderListFilters, OrderStatusTabs, useOrderListFilters, paymentMethodLabel, paymentStatusLabel, refundStatusLabel } from "../../components/OrderListTools";
import { OrderPackingSheet, OrderClosureDetails, OrderNextStep, OrderTimeline, orderStatusWithCancellation, refundLabel } from "../../components/OrderPresentation";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { MessageCircle, Store } from "lucide-react";
import { callOperation } from "../../api/operations";
import { ApiError } from "../../api/client";
import type { OperationOutputs } from "../../api/operations.generated";
import { ErrorView, Loading, Pagination } from "../../bootstrap/components";
import { formatMoney, useCommand, useStoreAccess } from "../useLiveData";
import { Modal } from "../../components/Modal";

type StoreOrder = OperationOutputs["getStoreOrder"];
export function StoreOrders() {
  const access = useStoreAccess(),
    location = useLocation(),
    filters = useOrderListFilters(true),
    cache = useQueryClient(),
    [selected, setSelected] = useState<StoreOrder>(),
    [detailError, setDetailError] = useState<unknown>();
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
  const workCounts = useQuery({
    queryKey: ["store-orders-pending-count"],
    staleTime: 0,
    refetchInterval: 30000,
    refetchIntervalInBackground: false,
    queryFn: async ({ signal }) => {
      const statuses = ["PENDING", "CONFIRMED", "PROCESSING", "SHIPPED"] as const;
      const pages = await Promise.all(
        statuses.map((status) =>
          callOperation("listStoreOrders", { query: { status, size: 1 } }, { signal }),
        ),
      );
      return Object.fromEntries(statuses.map((status, index) => [status, pages[index].total]));
    },
    enabled: canReadOrders,
  });
  const refreshCounts = () => {
    void workCounts.refetch();
    void cache.invalidateQueries({ queryKey: ["seller-overview"] });
  };
  const detailGeneration = useRef(0);
  useEffect(
    () => () => {
      detailGeneration.current++;
    },
    [],
  );
  useEffect(() => {
    void workCounts.refetch();
  }, [filters.query.status]);
  useEffect(() => {
    detailGeneration.current++;
    setSelected(undefined);
    if (canReadOrders && typeof linkedOrderId === "string" && linkedOrderId === filters.query.q)
      void open(linkedOrderId);
  }, [JSON.stringify(filters.query), linkedOrderId, canReadOrders]);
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
  async function open(id: string) {
    const ticket = ++detailGeneration.current;
    setDetailError(undefined);
    try {
      const result = await callOperation("getStoreOrder", { path: { id } });
      if (ticket === detailGeneration.current) setSelected(result);
    } catch (e) {
      if (ticket === detailGeneration.current) setDetailError(e);
    }
  }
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
      <h1>Đơn hàng</h1>
      <div className="seller-panel seller-orders-panel">
      <OrderStatusTabs filters={filters} counts={workCounts.data} />
      <OrderListFilters filters={filters} />
      {detailError != null && <ErrorView error={detailError} />}{" "}
      {data.error ? (
        <ErrorView error={data.error} onRetry={() => void data.refetch()} />
      ) : !data.data ? (
        <Loading />
      ) : (
        <>
          <p className="table-result-note">{data.data.total} đơn</p>
          <StoreOrderQueue
            key={JSON.stringify(filters.query)}
            orders={data.data.items}
            canConfirm={access.can("order.store.read_status_cancel")}
            sort={filters.query.sort}
            onSort={(value) => filters.set("sort", value)}
            onOpen={(id) => void open(id)}
            onConfirmed={() => {
              void data.refetch();
              refreshCounts();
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
      {selected && (
        <StoreOrderActions
          key={selected.id}
          order={selected}
          close={() => {
            detailGeneration.current++;
            setSelected(undefined);
            refreshCounts();
          }}
          updated={(o) => {
            setSelected(o);
            void data.refetch();
            refreshCounts();
          }}
        />
      )}
    </section>
  );
}
function StoreOrderActions({
  order,
  close,
  updated,
}: {
  order: StoreOrder;
  close: () => void;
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
  const decide = (accept: boolean) =>
    void command.run(async () => {
      if (!accept && !rejectNote.trim()) return;
      const paid = ["SUCCEEDED", "UNKNOWN"].includes(order.payment_status ?? "");
      if (accept && !window.confirm(paid
        ? "Đồng ý hủy đơn? Khách được hoàn tiền vào ví và đơn không thể mở lại."
        : "Đồng ý hủy đơn? Đơn không thể mở lại.")) return;
      try {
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
          if (!window.confirm("Hủy đơn #" + order.id.slice(-8).toUpperCase() + "? Khách được hoàn tiền và đơn không thể mở lại.")) return;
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
  const paymentStatus = paymentStatusLabel(order.payment_status, total);
  return (
    <Modal label="Xử lý đơn Store" onClose={close} busy={command.busy}>
      <header className="seller-order-dialog-header">
        <h2>Xử lý đơn hàng</h2>
        <button type="button" className="ui-button ui-button-secondary" onClick={close} disabled={command.busy}>
          Đóng
        </button>
      </header>
      <div className="seller-order-payment-summary">
        <span>Mã đơn <strong title={order.id}>#{order.id.slice(-8).toUpperCase()}</strong></span>
        {recipientName(order) && (
          <Link className="store-order-chat" to={"/seller/messages?q=" + encodeURIComponent(recipientName(order))}>
            <MessageCircle size={14} aria-hidden="true" /> Nhắn {recipientName(order)}
          </Link>
        )}
        {codDue > 0 ? (
          <span><strong>COD {formatMoney(codDue)}</strong> · Đơn vị giao thu hộ khi giao hàng</span>
        ) : (
          <span>
            {isCod ? "COD" : paymentMethodLabel(order.payment_method)}
            {" · "}{total === 0 ? "Không cần thu tiền" : closed && isCod ? "Đơn đã đóng, không thu tiền" : paymentStatus}
          </span>
        )}
      </div>
      {closed ? <OrderClosureDetails order={order} /> : <p>Trạng thái: <strong>{orderStatusWithCancellation(order)}</strong></p>}
      <OrderMoney order={order} />
      {order.payment_status === "UNKNOWN" && (
        <p role="status">Chưa rõ kết quả thanh toán. Chờ đối soát, không xử lý lại.</p>
      )}
      {order.refund_status && (
        <p>
          {order.refund_status === "SUCCEEDED"
            ? refundLabel(order)
            : "Chưa xác nhận hoàn tiền"}{" "}
          · {refundStatusLabel(order.refund_status)}
        </p>
      )}
      <div className="seller-order-layout"><div className="seller-order-information"><OrderPackingSheet order={order} showPayment={false} awb /><OrderTimeline order={order} /></div><div className="seller-order-commands">
      {command.error != null && <ErrorView error={command.error} />}{" "}
      {command.notice && <p role="status">{command.notice}</p>}
      {stale && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
          <p style={{ margin: 0 }}>Làm mới đơn trước khi tiếp tục.</p>
          <button type="button" className="ui-button ui-button-secondary" onClick={reload}>Làm mới</button>
        </div>
      )}
      {/* BR-43: every order ships through the platform; the Store never marks shipped/completed or collects COD. */}
      {['GHN','PLATFORM'].includes(order.shipping_mode??'')?<StoreShippingPanel order={order} onChanged={async()=>{updated(await callOperation('getStoreOrder',{path:{id:order.id}}));}}/>:<OrderNextStep order={order} store />}
      {next[order.status] && ['PENDING','CONFIRMED'].includes(order.status) && (
        <button
          className="ui-button ui-button-primary w-full"
          style={{ width: '100%', marginBottom: '12px', padding: '10px 16px', fontWeight: 600 }}
          disabled={command.busy || stale}
          onClick={() => run("next")}
        >
          {{ CONFIRMED: "Xác nhận đơn", PROCESSING: "Bắt đầu chuẩn bị hàng" }[next[order.status]]}
        </button>
      )}
      {order.cancel_request?.status === "REQUESTED" && (
        <div className="seller-order-cancel-box" role="status" style={{ marginBottom: '12px', padding: '12px', border: '1px solid #fecaca', borderRadius: '8px', background: '#fff1f2' }}>
          <p style={{ margin: 0 }}><strong>Khách yêu cầu hủy:</strong> {order.cancel_request.reason}</p>
          <p className="text-xs">
            Trả lời trước {new Date(order.cancel_request.respond_by).toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" })}. Quá hạn, đơn tự hủy và khách được hoàn tiền.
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
      {canCancelOrder(order, true) && (
        <div className="seller-order-cancel-box" style={{ marginTop: '16px', borderTop: '1px solid #e2e8f0', paddingTop: '12px' }}>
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
      {order.status === "SHIPPED" && (
        <Link to={"/seller/delivery-returns?order_id=" + order.id}>
          Theo dõi chuyển hoàn
        </Link>
      )}
      </div></div>
      <div className="ui-actions">
        <button type="button" className="ui-button ui-button-secondary" onClick={reload} disabled={command.busy}>
          Làm mới
        </button>
      </div>
    </Modal>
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
          <dt>Khách trả</dt>
          <dd>{formatMoney(a.payable_vnd)}</dd>
        </div>
        {!!order.refunded_vnd && (
          <div className="is-refund">
            <dt>Đã hoàn cho khách</dt>
            <dd>−{formatMoney(order.refunded_vnd)}</dd>
          </div>
        )}
      </dl>
    </section>
  );
}
