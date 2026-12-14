import { StoreShippingPanel } from '../../features/shipping/ShippingPanel';
import { OrderQueue } from "../../components/OrderQueue";
import { canCancelOrder, codToCollect } from "../../components/order-actions";
import { OrderListFilters, OrderStatusTabs, useOrderListFilters, paymentMethodLabel, paymentStatusLabel, refundStatusLabel } from "../../components/OrderListTools";
import { OrderPackingSheet, OrderClosureDetails, OrderNextStep, OrderTimeline, orderStatusLabel } from "../../components/OrderPresentation";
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
    [cash, setCash] = useState(false);
  const cancelReason = cancelPreset === "Khác" ? reason.trim() : cancelPreset;
  const next: Record<
    string,
    "CONFIRMED" | "PROCESSING" | "SHIPPED" | "COMPLETED"
  > = {
    PENDING: "CONFIRMED",
    CONFIRMED: "PROCESSING",
    PROCESSING: "SHIPPED",
    SHIPPED: "COMPLETED",
  };
  const run = (kind: "next" | "cancel" | "cod") =>
    void command.run(async () => {
      try {
        let result: StoreOrder;
        if (kind === "next")
          result = await callOperation("transitionStoreOrder", {
            path: { id: order.id },
            body: {
              to_status: next[order.status],
              expected_version: order.version,
            },
          });
        else if (kind === "cancel") {
          if (!cancelReason || !canCancelOrder(order, true) || stale) return;
          result = await callOperation("cancelStoreOrder", {
            path: { id: order.id },
            body: { reason: cancelReason, expected_version: order.version },
          });
        }
        else
          result = await callOperation("collectCod", {
            path: { id: order.id },
            body: {
              expected_version: order.version,
              amount_collected_vnd: order.amounts.payable_vnd,
            },
          });
        setCash(false);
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
      setCash(false);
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
          <span><strong>COD cần thu {formatMoney(codDue)}</strong> · Chưa thu</span>
        ) : (
          <span>
            {codSettled && total > 0
              ? <strong>COD còn phải thu {formatMoney(0)}</strong>
              : isCod ? "COD" : paymentMethodLabel(order.payment_method)}
            {" · "}{total === 0 ? "Không cần thu tiền" : closed && isCod ? "Đơn đã đóng, không thu tiền" : paymentStatus}
          </span>
        )}
      </div>
      {closed ? <OrderClosureDetails order={order} /> : <p>Trạng thái: <strong>{orderStatusLabel(order.status)}</strong></p>}
      {(codDue === 0 || codDue !== total) && <p>
        Tổng thanh toán:{" "}
        <strong>{formatMoney(total)}</strong>
      </p>}
      {order.payment_status === "UNKNOWN" && (
        <p role="status">Chưa rõ kết quả thu tiền. Kiểm tra trước khi thu lại.</p>
      )}
      {order.refund_status && (
        <p>
          {order.refund_status === "SUCCEEDED"
            ? "Đã hoàn tiền"
            : "Chưa xác nhận hoàn tiền"}{" "}
          · {refundStatusLabel(order.refund_status)}
        </p>
      )}
      <div className="seller-order-layout"><div className="seller-order-information"><OrderPackingSheet order={order} showPayment={false} /><OrderTimeline order={order} /></div><div className="seller-order-commands">
      {command.error != null && <ErrorView error={command.error} />}{" "}
      {command.notice && <p role="status">{command.notice}</p>}
      {stale && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
          <p style={{ margin: 0 }}>Làm mới đơn trước khi tiếp tục.</p>
          <button type="button" className="ui-button ui-button-secondary" onClick={reload}>Làm mới</button>
        </div>
      )}
      {['GHN','PLATFORM'].includes(order.shipping_mode??'')?<StoreShippingPanel order={order} onChanged={async()=>{updated(await callOperation('getStoreOrder',{path:{id:order.id}}));}}/>:<OrderNextStep order={order} store />}
      {!['GHN','PLATFORM'].includes(order.shipping_mode??'') && order.status === "SHIPPED" && order.payment_status !== "SUCCEEDED" && (
        <p role="status">
          Chưa thể hoàn tất vì chưa xác nhận đủ tiền.
          {order.payment_method === "COD" && !access.can("cod.store.collect")
            ? " Bạn thiếu quyền ghi nhận COD. Cần Owner hoặc nhân viên được cấp quyền thu tiền xác nhận."
            : " Hãy ghi nhận khoản đã thu hoặc đối soát thanh toán trước."}
        </p>
      )}
      {next[order.status] && !(['GHN','PLATFORM'].includes(order.shipping_mode??'')&&['PROCESSING','SHIPPED'].includes(order.status)) && (
        <button
          className="ui-button ui-button-primary w-full"
          style={{ width: '100%', marginBottom: '12px', padding: '10px 16px', fontWeight: 600 }}
          disabled={
            command.busy ||
            stale ||
            (order.status === "SHIPPED" && order.payment_status !== "SUCCEEDED")
          }
          onClick={() => run("next")}
        >
          {
            {
              CONFIRMED: "Xác nhận đơn",
              PROCESSING: "Chuẩn bị hàng",
              SHIPPED: "Bàn giao",
              COMPLETED: "Hoàn tất đơn",
            }[next[order.status]]
          }
        </button>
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
            <p className="text-xs text-slate-600">Khách hàng sẽ thấy lý do bạn chọn.</p>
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
      {!['GHN','PLATFORM'].includes(order.shipping_mode??'') && order.status === "SHIPPED" &&
        order.payment_method === "COD" &&
        order.payment_status === "PENDING" &&
        access.can("cod.store.collect") && (
          <section className="boot-card">
            <h3>Ghi nhận thu COD</h3>
            <label>
              <input
                type="checkbox"
                checked={cash}
                disabled={command.busy || stale}
                onChange={(e) => setCash(e.target.checked)}
              />
              Tôi đã nhận đủ {formatMoney(order.amounts.payable_vnd)} bằng tiền
              mặt.
            </label>
            <button
              disabled={!cash || command.busy || stale}
              onClick={() => run("cod")}
            >
              Xác nhận COD
            </button>
          </section>
        )}
      {order.status === "SHIPPED" && (
        <Link to={"/seller/delivery-returns?order_id=" + order.id}>
          {order.shipping_mode === "LEGACY_MANUAL" ? "Ghi nhận giao thất bại / theo dõi hoàn về" : "Theo dõi chuyển hoàn"}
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
