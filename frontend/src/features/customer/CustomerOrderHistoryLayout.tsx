import { Suspense } from "react";
import { Link, Outlet, useMatch } from "react-router-dom";
import { Loading } from "../../bootstrap/components";
import { OrderStatusTabs, useOrderListFilters } from "../../components/OrderListTools";
import { CustomerSubNav } from "./CustomerSubNav";

export function CustomerOrderHistoryLayout() {
  const filters = useOrderListFilters();
  const returnsActive = !!useMatch("/customer/returns");

  return (
    <section className="boot-card order-history-page">
      <CustomerSubNav />
      <div className="seller-products-toolbar">
        <h1>Lịch sử đơn hàng</h1>
        <Link className="ui-button ui-button-secondary" to="/">Tiếp tục mua sắm</Link>
      </div>
      <OrderStatusTabs filters={filters} returns returnsActive={returnsActive} />
      <Suspense fallback={<Loading />}>
        <Outlet />
      </Suspense>
    </section>
  );
}
