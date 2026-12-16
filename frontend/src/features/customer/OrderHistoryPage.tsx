import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Search, X, Store } from "lucide-react";
import { callOperation } from "../../api/operations";
import { useAuth } from "../../api/auth-context";
import { Empty, ErrorView, Loading, Pagination } from "../../bootstrap/components";
import {
  paymentStatusLabel,
  OrderListIdentity,
  OrderStoreLabel,
  useOrderListFilters,
  refundStatusLabel,
} from "../../components/OrderListTools";
import {
  orderClosureReason,
  orderStatusWithCancellation,
  OrderNextStep,
} from "../../components/OrderPresentation";
import { canCancelOrder, canStartOrderPayment, returnWindowOpen } from "../../components/order-actions";
import { CustomerOrderCard } from "./CustomerOrderCard";
import { useProductBatch } from "./useProductBatch";
import { ContactStoreButton } from "./ContactStoreButton";

export function OrderHistoryPage() {
  const filters = useOrderListFilters(),
    location = useLocation(),
    navigate = useNavigate(),
    cache = useQueryClient();
  const { session } = useAuth();
  const userId = session?.context?.user_id;
  const [repurchasingId, setRepurchasingId] = useState<string | null>(null);
  const [repurchaseNotice, setRepurchaseNotice] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState(filters.query.q ?? "");

  useEffect(() => {
    setSearchQuery(filters.query.q ?? "");
  }, [filters.query.q]);

  const handleRepurchase = async (order: NonNullable<typeof query.data>["items"][number]) => {
    if (!order.items?.length) return;
    setRepurchasingId(order.id);
    setRepurchaseNotice(null);
    let addedCount = 0;
    const addedIds: string[] = [];
    // D-07: checkout from this re-buy selects only the lines just added, not everything already in the cart.
    const selectOnlyAdded = () => {
      if (!userId || !addedIds.length) return;
      try {
        sessionStorage.setItem("pbl6_checkout_selection_" + userId, JSON.stringify(addedIds));
        sessionStorage.removeItem("pbl6_cart_seen_" + userId);
      } catch {
        /* The cart still opens; the buyer can choose lines by hand. */
      }
    };
    try {
      for (const item of order.items) {
        if (item.product_id && item.variant_id) {
          const line = await callOperation("addCartItem", {
            body: {
              product_id: String(item.product_id),
              variant_id: String(item.variant_id),
              quantity: typeof item.quantity === "number" && item.quantity > 0 ? item.quantity : 1,
            },
          });
          addedCount++;
          if (line?.id) addedIds.push(String(line.id));
        }
      }
      selectOnlyAdded();
      await cache.invalidateQueries({ queryKey: ["cart-summary"] });
      navigate("/cart");
    } catch {
      if (addedCount > 0) {
        selectOnlyAdded();
        await cache.invalidateQueries({ queryKey: ["cart-summary"] });
        navigate("/cart");
      } else {
        setRepurchaseNotice("Một số sản phẩm trong đơn đã hết hàng hoặc ngừng kinh doanh.");
      }
    } finally {
      setRepurchasingId(null);
    }
  };

  // D-15: hide "Đánh giá" once every line of an order is reviewed.
  const reviewed = useQuery({
    queryKey: ["own-reviewed-items"],
    queryFn: ({ signal }) => callOperation("listOwnReviews", { query: { size: 100 } }, { signal }),
    staleTime: 60000,
  });
  const reviewedIds = new Set((reviewed.data?.items ?? []).map((row) => String(row.order_item_id)));
  const query = useQuery({
    queryKey: ["customer-orders", filters.query],
    staleTime: 0,
    queryFn: ({ signal }) =>
      callOperation("listOwnOrders", { query: filters.query }, { signal }),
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
      {/* Shopee-style Inline Search Bar */}
      <form
        className="order-inline-search-bar"
        onSubmit={(e) => {
          e.preventDefault();
          filters.set("q", searchQuery.trim());
        }}
      >
        <div className="order-search-input-wrap">
          <Search size={17} className="order-search-icon" aria-hidden="true" />
          <input
            type="search"
            aria-label="Tìm đơn hàng"
            maxLength={200}
            placeholder="Tìm theo tên Shop, mã đơn hoặc tên sản phẩm"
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
          Tìm đơn hàng
        </button>
      </form>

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
            className="text-xs text-indigo-600 hover:underline font-medium ml-auto"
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
              const quantities = (order.items ?? []).map(item => item.quantity);
              const totalQuantity = quantities.length && quantities.every(quantity => typeof quantity === 'number' && Number.isSafeInteger(quantity) && quantity > 0)
                ? quantities.reduce<number>((total, quantity) => total + (quantity as number), 0) : undefined;
              return (
                <CustomerOrderCard
                  key={order.id}
                  status={orderStatusWithCancellation(order).toUpperCase()}
                  statusCode={order.status}
                  amount={order.amounts.payable_vnd}
                  amountLabel={totalQuantity === undefined ? "Tổng thanh toán" : `Tổng thanh toán (${totalQuantity} sản phẩm)`}
                  heading={<>
                      <OrderStoreLabel id={order.store_id} compact />
                      <ContactStoreButton storeId={order.store_id} orderId={order.id} compact />
                      <Link
                        to={`/stores/${order.store_id}`}
                        className="order-view-store-link"
                      >
                        <Store size={13} />
                        <span>Xem Shop</span>
                      </Link>
                  </>}
                  note={<>
                      <span className="text-xs text-slate-500">
                        Đơn #{order.id.slice(-8).toUpperCase()}
                        {order.created_at ? " · " + new Date(order.created_at).toLocaleDateString("vi-VN") : ""}
                      </span>
                      {order.payment_method === "SANDBOX" && order.amounts.payable_vnd > 0 && order.status === "AWAITING_PAYMENT" && (
                        <p className="order-microcopy-hint">
                          Thanh toán: {paymentStatusLabel(order.payment_status, order.amounts.payable_vnd, order.payment_method, order.refunded_vnd)}
                        </p>
                      )}
                      {order.status === "SHIPPED" ? (
                        <p className="order-microcopy-hint">
                          Đơn đang được giao đến bạn.
                        </p>
                      ) : order.status === "CANCELLED" ? (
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
                            Theo dõi đơn
                          </Link>
                          {returnWindowOpen(order) && (
                            <Link state={state} to={`/customer/orders/${order.id}#returns`} className="ui-button ui-button-secondary">
                              Yêu cầu đổi trả
                            </Link>
                          )}
                        </>
                      )}

                      {order.status === "COMPLETED" && (
                        <>
                          <button
                            type="button"
                            className="ui-button ui-button-primary order-btn-highlight"
                            disabled={repurchasingId === order.id}
                            onClick={() => handleRepurchase(order)}
                          >
                            {repurchasingId === order.id ? "Đang thêm giỏ..." : "Mua lại"}
                          </button>
                          {!(order.items ?? []).every((item) => reviewedIds.has(String(item.id))) && (
                          <Link
                            state={state}
                            to={`/customer/orders/${order.id}#order-items`}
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
                              Yêu cầu đổi trả
                            </Link>
                          )}
                        </>
                      )}

                      {order.status === "CANCELLED" && (
                        <>
                          <button
                            type="button"
                            className="ui-button ui-button-primary order-btn-highlight"
                            disabled={repurchasingId === order.id}
                            onClick={() => handleRepurchase(order)}
                          >
                            {repurchasingId === order.id ? "Đang thêm giỏ..." : "Mua lại"}
                          </button>
                          <Link
                            state={state}
                            to={`/customer/orders/${order.id}`}
                            className="ui-button ui-button-secondary"
                          >
                            Xem chi tiết hủy đơn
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
                            Thanh toán ngay →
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
                      >
                        Xem chi tiết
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
