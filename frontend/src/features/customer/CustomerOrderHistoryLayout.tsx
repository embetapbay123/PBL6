import { useQuery } from "@tanstack/react-query";
import { callOperation } from "../../api/operations";
import { useAuth } from "../../api/auth-context";
import { Suspense } from "react";
import { Link, Outlet, useMatch } from "react-router-dom";
import { Loading } from "../../bootstrap/components";
import { OrderStatusTabs, useOrderListFilters } from "../../components/OrderListTools";
import { CustomerSubNav } from "./CustomerSubNav";

export function CustomerOrderHistoryLayout() {
  const filters = useOrderListFilters();
  const { session } = useAuth();
  const userId = session?.context?.user_id;
  // Shop confirmation normally moves directly into preparation. Keep the
  // intermediate filter reachable for orders that still need this step.
  const confirmed = useQuery({
    queryKey: ["customer-orders", userId, "confirmed-count"],
    enabled: !!userId,
    retry: false,
    queryFn: async ({ signal }) => {
      const result = await callOperation("listOwnOrders", { query: { page: 1, size: 1, status: "CONFIRMED" } }, { signal });
      return result.total;
    },
  });
  const returnsActive = !!useMatch("/customer/returns");

  return (
    <section className="boot-card order-history-page">
      <CustomerSubNav />
      <div className="seller-products-toolbar">
        <h1>Lịch sử đơn hàng</h1>
        <Link className="ui-button ui-button-secondary" to="/">Tiếp tục mua sắm</Link>
      </div>
      <OrderStatusTabs filters={filters} counts={confirmed.data === 0 ? {} : undefined} returns returnsActive={returnsActive} />
      <Suspense fallback={<Loading />}>
        <Outlet context={filters} />
      </Suspense>
    </section>
  );
}
