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
  // Orders still moving show their number on the tab. Shop confirmation normally goes
  // straight into preparation, so that tab stays reachable only while it holds orders.
  const counts = useQuery({
    queryKey: ["customer-orders", userId, "tab-counts"],
    enabled: !!userId,
    retry: false,
    queryFn: async ({ signal }) => Object.fromEntries(await Promise.all(
      (["AWAITING_PAYMENT", "PENDING", "CONFIRMED", "PROCESSING", "SHIPPED"] as const).map(async status =>
        [status, (await callOperation("listOwnOrders", { query: { page: 1, size: 1, status } }, { signal })).total] as const),
    )),
  });
  const returnsActive = !!useMatch("/customer/returns");

  return (
    <section className="boot-card order-history-page">
      <CustomerSubNav />
      <div className="seller-products-toolbar">
        <h1>Lịch sử đơn hàng</h1>
        <Link className="ui-button ui-button-secondary" to="/">Mua tiếp</Link>
      </div>
      <OrderStatusTabs filters={filters} counts={counts.data} returns returnsActive={returnsActive} />
      <Suspense fallback={<Loading />}>
        <Outlet context={filters} />
      </Suspense>
    </section>
  );
}
