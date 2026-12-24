import {orderCode} from "./order-code";
import {orderHistory,reviewedLines,repurchase} from './order-history';
import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useOutletContext } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Search, X } from "lucide-react";
import { callOperation } from "../../api/operations";
import { useAuth } from "../../api/auth-context";
import { Empty, ErrorView, Loading, Pagination } from "../../bootstrap/components";
import {
  paymentStatusLabel, orderPaymentLabel,
  OrderListIdentity,OrderListFilters,
  OrderStoreLabel,
  useOrderListFilters,
  refundStatusLabel,
} from "../../components/OrderListTools";
import {
  orderClosureReason,
  orderStatusLabel,
  orderStatusWithCancellation,
  OrderNextStep,
} from "../../components/OrderPresentation";
import { canCancelOrder, canStartOrderPayment, returnWindowOpen } from "../../components/order-actions";
import { CustomerOrderCard } from "./CustomerOrderCard";
import { useProductBatch } from "./useProductBatch";
import { ContactStoreButton } from "./ContactStoreButton";

/** The card repeats the tab wording, so an order reads the same in both places. */
function customerStatus(order: Parameters<typeof orderStatusWithCancellation>[0]) {
  const label = orderStatusWithCancellation(order);
  if (label !== orderStatusLabel(order.status)) return label;
  return order.status === "SHIPPED" ? "Chờ giao hàng" : order.status === "COMPLETED" ? "Hoàn thành" : label;
}

export function OrderHistoryPage() {
  const filters = useOutletContext<ReturnType<typeof useOrderListFilters>>(),
    location = useLocation(),
    navigate = useNavigate(),
    cache = useQueryClient();
  const { session } = useAuth();
  const userId = session?.context?.user_id;
  const [repurchasingId, setRepurchasingId] = useState<string | null>(null);
  const [repurchaseNotice, setRepurchaseNotice] = useState<string | null>(null);
  const { search:searchQuery, setSearch:setSearchQuery } = filters;

  const handleRepurchase = async (order: NonNullable<typeof query.data>["items"][number]) => {
    if (!order.items?.length) return;
    setRepurchasingId(order.id);
    setRepurchaseNotice(null);
    try {
      const result=await repurchase(order,userId);
      if(result.open){
        await cache.invalidateQueries({queryKey:['cart-summary']});
        navigate('/cart',{state:{repurchaseMessage:result.message}});
      }else setRepurchaseNotice(result.message);
    } finally {
      setRepurchasingId(null);
    }
  };

  // D-15: hide "Đánh giá" once every line of an order is reviewed.
  const reviewed = useQuery({
    queryKey: ["own-reviewed-items",userId],
    queryFn: ({signal})=>reviewedLines(signal),
  });
  const reviewedIds = reviewed.data??new Set<string>();
  const group=new URLSearchParams(location.search).get('group');
  const query = useQuery({
    queryKey: ["customer-orders",userId,filters.query,group],
    staleTime: 0,
    queryFn: ({ signal }) => orderHistory(filters.query,group,signal),
  });

  useEffect(() => {
    if (
      query.data &&
      !query.isFetching &&
      !query.error &&
      filters.page > Math.max(1, Math.ceil(query.data.total / query.data.size))
    )
      filters.set(
        "page",
        String(Math.max(1, Math.ceil(query.data.total / query.data.size))),
        { replace: true },
      );
  }, [query.data, query.isFetching, query.error, filters.page]);

  const state = { ordersReturnTo: location.pathname + location.search };
  const { q, status, payment_status, refund_status } = filters.query;
  const hasExtraFilters = !!(q || payment_status || refund_status);
  const hasFilters = hasExtraFilters || !!status;
  const emptyMessage = !hasFilters ? "Bạn chưa có đơn hàng."
    : !hasExtraFilters && status === "SHIPPED" ? "Không có đơn đang giao."
    : !hasExtraFilters && status === "COMPLETED" ? "Không có đơn đã hoàn tất."
    : "Không có đơn hàng phù hợp.";
  const products = useProductBatch((query.data?.items ?? []).flatMap(order => order.items ?? []).map(item => item.product_id).filter((id): id is string => typeof id === "string"));
  const images = new Map<string, string>();
  if (!products.error) for (const product of products.data ?? []) {
    if (product.id && product.images?.[0]?.image_url) images.set(product.id, product.images[0].image_url);
  }

  return (
    <>
      <div className="order-search-row">
      {group?<Link className="ui-button ui-button-secondary" to="/customer/orders">Tất cả đơn hàng</Link>:<form
        className="order-inline-search-bar"
        onSubmit={(e) => {
          e.preventDefault();
          filters.set("q", searchQuery.trim().replace(/^#\s*(?=[a-f0-9-]{8,}$)/i,''));
        }}
      >
        <div className="order-search-input-wrap">
          <Search size={17} className="order-search-icon" aria-hidden="true" />
          <input
            type="search"
            aria-label="Tìm đơn hàng"
            maxLength={200}
            placeholder="Bạn có thể tìm kiếm theo tên Shop, mã đơn hàng hoặc tên sản phẩm"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          {searchQuery && (
            <button
              type="button"
              className="order-search-clear-btn"
              onClick={() => {
                setSearchQuery("");
                filters.set("q", "");
              }}
              aria-label="Xóa tìm kiếm"
            >
              <X size={15} />
            </button>
          )}
        </div>
        <button type="submit" className="ui-button ui-button-primary order-search-submit-btn">
          Tìm đơn
        </button>
      </form>}

      {!group&&<details className="order-advanced-filters" open={!!(payment_status||refund_status)}>
        <summary>Bộ lọc</summary>
        <OrderListFilters filters={filters} fieldsOnly/>
      </details>}
      </div>
      {repurchaseNotice && (
        <div role="status" className="bg-amber-50 border border-amber-200 text-amber-800 text-xs px-3 py-2 rounded-lg my-2">
          {repurchaseNotice}
        </div>
      )}

      {hasExtraFilters && (
        <div className="flex items-center gap-2 text-xs text-slate-600 mb-3 bg-slate-50 border border-slate-200 rounded px-3 py-1.5">
          <span>Đang lọc: {q ? `Từ khóa "${q}"` : ""} {payment_status ? `Thanh toán: ${paymentStatusLabel(payment_status)}` : ""} {refund_status ? `Hoàn tiền: ${refundStatusLabel(refund_status)}` : ""}</span>
          <button
            type="button"
            className="text-xs text-brand-600 hover:underline font-medium ml-auto"
            onClick={filters.reset}
          >
            Bỏ lọc
          </button>
        </div>
      )}

      {query.error ? (
        <ErrorView error={query.error} onRetry={() => void query.refetch()} />
      ) : query.isPending ? (
        <Loading />
      ) : (
        query.data && (
          <>
            {!query.data.items.length && (
              <Empty>
                <p>{query.data.total === 0 ? emptyMessage : "Không có đơn hàng ở trang này."}</p>
                {hasFilters && (
                  <Link className="ui-button ui-button-secondary" to="/customer/orders">Xem tất cả đơn</Link>
                )}
              </Empty>
            )}
            {query.data.items.map((order) => {
              return (
                <CustomerOrderCard
                  key={order.id}
                  status={customerStatus(order).toUpperCase()}
                  statusCode={order.status}
                  shipping={["SHIPPED","COMPLETED"].includes(order.status) ? order.shipping_delivered_at ? "Giao hàng thành công" : order.status === "COMPLETED" ? undefined : order.awaiting_return_inspection ? "Đã trả kiện về Shop" : "Đang giao đến bạn" : undefined}
                  amount={order.amounts.payable_vnd}
                  amountLabel={order.carrier_cod_exception_vnd ? "Giá trị đơn ban đầu" : "Thành tiền"}
                  heading={<>
                      <OrderStoreLabel id={order.store_id} compact />
                      <ContactStoreButton storeId={order.store_id} orderId={order.id} compact />
                  </>}
                  note={<>
                      {!group&&(order.purchase_group_size??0)>1&&<Link className="ui-button ui-button-secondary" to={'/customer/orders?group='+order.purchase_group_id}>Cùng lần đặt · {order.purchase_group_size} đơn</Link>}
                      <span className="text-xs text-slate-500">
                        Đơn #{orderCode(order.id)}
                        {order.created_at ? " · " + new Date(order.created_at).toLocaleDateString("vi-VN") : ""}
                      </span>
                      {(order.carrier_cod_exception_vnd != null || (order.payment_method === "SANDBOX" && order.amounts.payable_vnd > 0 && order.status === "AWAITING_PAYMENT")) && (
                        <p className="order-microcopy-hint">
                          Thanh toán: {orderPaymentLabel(order)}
                        </p>
                      )}
                      {order.status === "CANCELLED" ? (
                        <>
                          <p className="order-microcopy-hint break-words">Lý do: {orderClosureReason(order)}</p>
                          {order.refund_status && <p className="order-microcopy-refund">Hoàn tiền: {refundStatusLabel(order.refund_status)}</p>}
                        </>
                      ) : order.refund_status ? (
                        <p className="order-microcopy-refund">
                          Lệnh hoàn tiền: {refundStatusLabel(order.refund_status)}
                        </p>
                      ) : null}
                  </>}
                  actions={<>
                      {order.status === "SHIPPED" && (
                        <>
                          <Link
                            state={state}
                            to={`/customer/orders/${order.id}`}
                            className="ui-button ui-button-primary order-btn-highlight"
                          >
                            Theo dõi
                          </Link>
                          {returnWindowOpen(order) && (
                            <Link state={state} to={`/customer/orders/${order.id}#returns`} className="ui-button ui-button-secondary">
                              Đổi trả
                            </Link>
                          )}
                        </>
                      )}

                      {order.status === "COMPLETED" && (
                        <>
                          <button
                            type="button"
                            className="ui-button ui-button-primary order-btn-highlight"
                            disabled={!!repurchasingId}
                            onClick={() => handleRepurchase(order)}
                          >
                            {repurchasingId === order.id ? "Đang thêm giỏ..." : "Mua lại"}
                          </button>
                          {reviewed.data&&(order.items??[]).some(item=>!!item.id&&!reviewedIds.has(String(item.id))) && (
                          <Link
                            state={state}
                            to={'/customer/orders/'+order.id+'?review='+String(order.items?.find(item=>!!item.id&&!reviewedIds.has(String(item.id)))?.id)}
                            className="ui-button ui-button-secondary"
                          >
                            Đánh giá
                          </Link>
                          )}
                          {returnWindowOpen(order) && (
                            <Link
                              state={state}
                              to={`/customer/orders/${order.id}#returns`}
                              className="ui-button ui-button-secondary"
                            >
                              Đổi trả
                            </Link>
                          )}
                        </>
                      )}

                      {order.status === "CANCELLED" && (
                        <>
                          <button
                            type="button"
                            className="ui-button ui-button-primary order-btn-highlight"
                            disabled={!!repurchasingId}
                            onClick={() => handleRepurchase(order)}
                          >
                            {repurchasingId === order.id ? "Đang thêm giỏ..." : "Mua lại"}
                          </button>
                          <Link
                            state={state}
                            to={`/customer/orders/${order.id}`}
                            className="ui-button ui-button-secondary"
                            aria-label="Xem chi tiết hủy đơn"
                          >
                            Chi tiết
                          </Link>
                        </>
                      )}

                      {canStartOrderPayment(order) && (
                        <>
                          <Link
                            state={state}
                            to={`/orders/${order.id}/pay`}
                            className="ui-button ui-button-primary order-btn-highlight"
                          >
                            Thanh toán
                          </Link>
                        </>
                      )}

                      {canCancelOrder(order) && (
                        <Link
                          state={state}
                          to={`/customer/orders/${order.id}#cancel`}
                          className="ui-button ui-button-secondary"
                        >
                          Hủy đơn
                        </Link>
                      )}

                      {order.status !== "CANCELLED" && <Link
                        className="ui-button ui-button-secondary"
                        state={state}
                        to={"/customer/orders/" + order.id}
                        aria-label="Xem chi tiết"
                      >
                        Chi tiết
                      </Link>}
                  </>}
                >
                  <OrderListIdentity order={order} compact currentImages={images} showPrice showCreated={false} />

                  {["UNKNOWN", "RECOVERING", "PREPARING"].includes(
                    order.payment_status ?? "",
                  ) || ["RECOVERING", "PREPARING"].includes(order.status) ? (
                    <OrderNextStep order={order} />
                  ) : null}
                </CustomerOrderCard>
              );
            })}
            <Pagination
              page={filters.page}
              size={query.data.size}
              total={query.data.total}
              onPage={(page) => filters.set("page", String(page))}
            />
          </>
        )
      )}
    </>
  );
}
export default OrderHistoryPage;
