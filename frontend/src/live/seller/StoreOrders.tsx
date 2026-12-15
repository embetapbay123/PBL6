import { StoreShippingPanel } from '../../features/shipping/ShippingPanel';
import { OrderQueue } from "../../components/OrderQueue";
import { canCancelOrder, codToCollect } from "../../components/order-actions";
import { OrderListFilters, OrderStatusTabs, useOrderListFilters, paymentMethodLabel, paymentStatusLabel, refundStatusLabel } from "../../components/OrderListTools";
import { OrderPackingSheet, OrderClosureDetails, OrderNextStep, OrderTimeline, orderStatusWithCancellation, refundLabel } from "../../components/OrderPresentation";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Store } from "lucide-react";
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
  const pendingOrders = useQuery({
    queryKey: ["store-orders-pending-count"],
    staleTime: 0,
    queryFn: ({ signal }) =>
      callOperation("listStoreOrders", { query: { status: "PENDING", size: 1 } }, { signal }),
    enabled: canReadOrders,
  });
  const pendingCount = pendingOrders.data?.total ?? 0;
  const detailGeneration = useRef(0);
  useEffect(
    () => () => {
      detailGeneration.current++;
    },
    [],
  );
  useEffect(() => {
    void pendingOrders.refetch();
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
      <h1>Đơn hàng Store</h1>
      <OrderStatusTabs filters={filters} />
      <OrderListFilters filters={filters} />
      {!filters.query.status && !filters.query.q && pendingCount > 0 && (
        <div className="store-orders-work-banner p-3 bg-amber-50 border border-amber-200 rounded-lg mb-3 flex items-center justify-between gap-3" role="status">
          <div className="text-xs text-amber-900">
            <strong>Ưu tiên xử lý:</strong> Có <strong>{pendingCount} đơn hàng</strong> chờ xác nhận cần xử lý trước khi đóng gói & giao hàng.
          </div>
          <button
            type="button"
            className="ui-button ui-button-primary text-xs whitespace-nowrap"
            onClick={() => filters.set("status", "PENDING")}
          >
            Xem {pendingCount} đơn cần xác nhận →
          </button>
        </div>
      )}
      {detailError != null && <ErrorView error={detailError} />}{" "}
      {data.error ? (
        <ErrorView error={data.error} onRetry={() => void data.refetch()} />
      ) : !data.data ? (
        <Loading />
      ) : (
        <>
          <p className="table-result-note">{data.data.total} đơn</p>
          <OrderQueue orders={data.data.items} sort={filters.query.sort} onSort={value=>filters.set('sort',value)} onOpen={(id) => void open(id)} />
          <Pagination
            page={filters.page}
            size={data.data.size}
            total={data.data.total}
            onPage={(page) => filters.set("page", String(page))}
          />
        </>
      )}
      {selected && (
        <StoreOrderActions
          key={selected.id}
          order={selected}
          close={() => {
            detailGeneration.current++;
            setSelected(undefined);
            void pendingOrders.refetch();
            void cache.invalidateQueries({ queryKey: ["store-orders-pending-count"] });
          }}
          updated={(o) => {
            setSelected(o);
            void data.refetch();
            void pendingOrders.refetch();
            void cache.invalidateQueries({ queryKey: ["store-orders-pending-count"] });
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
          result = await callOperation("transitionStoreOrder", {
            path: { id: order.id },
            body: {
              to_status: next[order.status],
              expected_version: order.version,
            },
          });
          // D-41: confirming also starts preparation, so the Store goes straight to booking pickup.
          if (result.status === "CONFIRMED")
            result = await callOperation("transitionStoreOrder", {
              path: { id: order.id },
              body: { to_status: "PROCESSING", expected_version: result.version },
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
      {(codDue === 0 || codDue !== total) && <p>
        Tổng thanh toán:{" "}
        <strong>{formatMoney(total)}</strong>
      </p>}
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
        <button onClick={reload} disabled={command.busy}>
          Làm mới
        </button>
      </div>
    </Modal>
  );
}
