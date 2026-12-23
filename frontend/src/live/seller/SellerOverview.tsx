import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, ChevronRight, Sparkles } from "lucide-react";
import { callOperation } from "../../api/operations";
import { ErrorView, Loading } from "../../bootstrap/components";
import { formatMoney, useStoreAccess } from "../useLiveData";
import { StoreSetupGuide, StoreWorkGuide } from "../../features/seller/StoreWorkGuide";

export function SellerOverview() {
  const access = useStoreAccess();
  const store = useQuery({
    queryKey: ["own-store"],
    queryFn: () => callOperation("getOwnStore"),
  });
  const productCount = useQuery({
    queryKey: ["seller-overview", "products"],
    enabled: access.can("product.store.read_write"),
    queryFn: () =>
      callOperation("listOwnStoreProducts", { query: { page: 1, size: 1 } }),
  });
  const inventoryCount = useQuery({
    queryKey: ["seller-overview", "inventory"],
    enabled: access.can("inventory.store.read_adjust"),
    queryFn: () =>
      callOperation("listStoreInventory", { query: { page: 1, size: 1 } }),
  });
  const pendingOrders = useQuery({queryKey:['seller-overview','pending-orders'],enabled:access.can('order.store.read_status_cancel'),queryFn:()=>callOperation('listStoreOrders',{query:{page:1,size:1,status:'PENDING'}})});
  const pendingReturns = useQuery({queryKey:['seller-overview','pending-returns'],enabled:access.can('order.store.read_status_cancel'),queryFn:()=>callOperation('listStoreReturnRequests',{query:{page:1,size:1,status:'REQUESTED'}})});
  const confirmedOrders = useQuery({
    queryKey: ['seller-overview', 'confirmed-orders'],
    enabled: access.can('order.store.read_status_cancel'),
    // Confirming moves an order straight to preparation (D-41), so preparation is the pickup queue.
    queryFn: () => callOperation('listStoreOrders', { query: { page: 1, size: 1, status: 'PROCESSING' } }),
  });
  const outOfStock = useQuery({
    queryKey: ['seller-overview', 'out-of-stock'],
    enabled: access.can('inventory.store.read_adjust'),
    queryFn: () => callOperation('listStoreInventory', { query: { page: 1, size: 1, stock: 'OUT' } }),
  });
  const unreadMessages = useQuery({
    queryKey: ['seller-overview', 'unread-messages'],
    enabled: access.can('order.store.read_status_cancel'),
    queryFn: () => callOperation('listStoreConversations', { query: { page: 1, size: 1 } }),
  });
  const deliveryReturns = useQuery({
    queryKey: ['seller-overview', 'delivery-returns'],
    enabled: access.can('order.store.read_status_cancel'),
    queryFn: () => callOperation('listStoreOrders', { query: { page: 1, size: 1, status: 'RECOVERING' } }),
  });
  const storeVouchers = useQuery({
    queryKey: ['seller-overview', 'vouchers'],
    enabled: access.owner,
    queryFn: () => callOperation('listStoreVouchers', { query: { page: 1, size: 1 } }),
  });
  const vietnamDate = (offset:number) => new Date(Date.now()+7*3600000+offset*86400000).toISOString().slice(0,10);
  const from = vietnamDate(-6), to = vietnamDate(1);
  const salesFrom = from + "T00:00:00+07:00";
  const sales = useQuery({
    queryKey: ["seller-overview", "sales-7d", salesFrom],
    enabled: access.owner,
    queryFn: () =>
      callOperation("getStoreReport", {
        query: { from: salesFrom, to: to + "T00:00:00+07:00", granularity: "DAY" },
      }),
  });
  const count = (query: { data?: { total: number }; error: unknown; isPending: boolean }) =>
    query.error ? undefined : query.isPending ? null : (query.data?.total ?? 0);
  const todo = [
    { label: "Chờ xác nhận", value: count(pendingOrders), href: "/seller/orders?status=PENDING", enabled: access.can("order.store.read_status_cancel") },
    { label: "Đang chuẩn bị", value: count(confirmedOrders), href: "/seller/orders?status=PROCESSING", enabled: access.can("order.store.read_status_cancel") },
    { label: "Trả hàng chờ duyệt", value: count(pendingReturns), href: "/seller/returns?status=REQUESTED", enabled: access.can("order.store.read_status_cancel") },
    { label: "Giao thất bại", value: count(deliveryReturns), href: "/seller/delivery-returns", enabled: access.can("order.store.read_status_cancel") },
    { label: "Tin chưa đọc", value: unreadMessages.error ? undefined : unreadMessages.isPending ? null : (unreadMessages.data?.unread_total ?? 0), href: "/seller/messages", enabled: access.can("order.store.read_status_cancel") },
    { label: "Phân loại hết hàng", value: count(outOfStock), href: "/seller/inventory?stock=OUT", enabled: access.can("inventory.store.read_adjust") },
  ].filter((cell) => cell.enabled);
  // The report lists only days with orders; show all 7 days so gaps read as zero.
  const series = Array.from({ length: 7 }, (_, index) => {
    const day = new Date(Date.parse(salesFrom)+index*86400000);
    const key = day.toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
    const point = sales.data?.revenue_series?.find(
      (entry) => new Date(entry.bucket_start).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }) === key,
    );
    return { day, value: point?.completed_goods_revenue_vnd ?? 0 };
  });
  const peak = Math.max(0, ...series.map((point) => point.value));
  return (
    <section className="seller-overview">
      <div className="seller-overview-header">
        <div>
          <h1>Tổng quan</h1>
          <p>{store.data?.name ?? "Gian hàng của bạn"}{store.data && store.data.status !== "ACTIVE" && <> · <strong className="seller-status is-inactive">{store.data.status === "LOCKED" ? "Đã khóa" : store.data.status}</strong></>}</p>
        </div>
        <div className="seller-overview-actions">
          {access.id && (
            <Link className="ui-button ui-button-secondary" to={"/stores/" + access.id}>
              Xem gian hàng
            </Link>
          )}
          {access.can("product.store.read_write") && (
            <Link className="ui-button ui-button-primary" to="/seller/products/new">
              Thêm sản phẩm
            </Link>
          )}
        </div>
      </div>
      {store.error && <ErrorView error={store.error} />}
      {store.isPending && <Loading />}
      {store.data && !store.error && (
        <div className="seller-dash">
          <div className="seller-dash-main">
            {todo.length > 0 && (
              <section className="seller-panel" aria-labelledby="seller-todo-title">
                <header className="seller-panel-head">
                  <h2 id="seller-todo-title">Việc cần làm</h2>
                  <span>Những việc cần xử lý</span>
                </header>
                <div className="seller-todo-grid">
                  {todo.map((cell) => (
                    <Link key={cell.label} to={cell.href} className={"seller-todo-cell" + (cell.value ? " has-work" : "")}>
                      <strong>{cell.value === undefined ? "!" : cell.value === null ? "…" : cell.value.toLocaleString("vi-VN")}</strong>
                      <span>{cell.label}</span>
                    </Link>
                  ))}
                </div>
              </section>
            )}
            {access.owner && (
              <section className="seller-panel" aria-labelledby="seller-sales-title">
                <header className="seller-panel-head">
                  <h2 id="seller-sales-title">Phân tích bán hàng</h2>
                  <span>7 ngày gần nhất</span>
                  <Link to={"/seller/reports?from="+from+"&to="+to+"&granularity=DAY"}>Xem báo cáo</Link>
                </header>
                {sales.error ? (
                  <ErrorView error={sales.error} onRetry={() => void sales.refetch()} />
                ) : !sales.data ? (
                  <Loading />
                ) : (
                  <div className="seller-sales">
                    <dl className="seller-sales-kpis">
                      <div><dt>Giá trị đơn</dt><dd>{formatMoney(sales.data.order_value_vnd)}</dd></div>
                      <div><dt>Số đơn</dt><dd>{sales.data.order_count.toLocaleString("vi-VN")}</dd></div>
                      <div><dt>Tiền hàng hoàn&nbsp;tất chưa hoàn&nbsp;tiền</dt><dd>{formatMoney(sales.data.completed_goods_revenue_vnd)}</dd></div>
                      <div><dt>Đã hoàn tiền</dt><dd>{formatMoney(sales.data.refunded_vnd)}</dd></div>
                    </dl>
                    {peak > 0 && (
                      <figure className="seller-sales-chart">
                        <div className="seller-sales-bars" role="img" aria-label="Giá trị hàng đã giao xong theo ngày đặt">
                          {series.map((point) => (
                            <span key={point.day.toISOString()} title={point.day.toLocaleDateString("vi-VN",{timeZone:"Asia/Ho_Chi_Minh"}) + ": " + formatMoney(point.value)}>
                              <i style={{ height: Math.max(2, (point.value / peak) * 100) + "%" }} />
                              <small>{point.day.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", timeZone:"Asia/Ho_Chi_Minh" })}</small>
                            </span>
                          ))}
                        </div>
                        <figcaption>Tiền hàng hoàn tất chưa hoàn tiền, theo ngày đặt</figcaption>
                      </figure>
                    )}
                  </div>
                )}
              </section>
            )}
            {/* Setup checklist, shown only until every step is done */}
            {access.owner && (() => {
              const readyAddress = !!store.data.return_address && ['recipient_name','phone','line1','ward','city'].every(key=>String(store.data.return_address?.[key as keyof typeof store.data.return_address] ?? '').trim());
              const hasProducts = (productCount.data?.total ?? 0) > 0;
              const hasInventory = (inventoryCount.data?.total ?? 0) > 0;
              const hasVouchers = (storeVouchers.data?.total ?? 0) > 0;

              const onboardingSteps = [
                {
                  step: 1,
                  title: "Cài đặt địa chỉ nhận trả hàng & kho",
                  desc: readyAddress ? "Đã cấu hình địa chỉ nhận trả hàng" : "Bắt buộc hoàn tất trước khi mở bán và nhận đơn mới",
                  done: readyAddress,
                  href: "/seller/settings",
                  actionLabel: readyAddress ? "Xem lại" : "Cài đặt ngay",
                  canAct: access.owner,
                  roleTip: !access.owner ? "Chủ gian hàng thiết lập" : undefined,
                },
                {
                  step: 2,
                  title: "Đăng sản phẩm đầu tiên lên kệ",
                  desc: hasProducts ? `Đã đăng bán ${productCount.data?.total} sản phẩm trên gian hàng` : "Thêm hình ảnh tỷ lệ 1:1, phân loại và mô tả chuẩn SEO",
                  done: hasProducts,
                  href: "/seller/products/new",
                  actionLabel: hasProducts ? "Thêm tiếp" : "Đăng sản phẩm",
                  canAct: access.can("product.store.read_write"),
                  roleTip: !access.can("product.store.read_write") ? "Cần quyền sản phẩm" : undefined,
                },
                {
                  step: 3,
                  title: "Kiểm tra và cấu hình tồn kho khả dụng",
                  desc: hasInventory ? `Đã có dữ liệu tồn kho cho ${inventoryCount.data?.total} phân loại` : "Đảm bảo phân loại có số lượng tồn > 0 để người mua đặt được",
                  done: hasInventory,
                  href: "/seller/inventory",
                  actionLabel: hasInventory ? "Xem kho" : "Cập nhật kho",
                  canAct: access.can("inventory.store.read_adjust"),
                  roleTip: !access.can("inventory.store.read_adjust") ? "Cần quyền kho" : undefined,
                },
                {
                  step: 4,
                  title: "Tạo voucher mở bán chào mừng người mua",
                  desc: hasVouchers ? `Đã kích hoạt ${storeVouchers.data?.total} mã ưu đãi của Shop` : "Thu hút khách hàng chốt đơn đầu tiên với Voucher Shop",
                  done: hasVouchers,
                  href: "/seller/vouchers",
                  actionLabel: hasVouchers ? "Quản lý" : "Tạo Voucher",
                  canAct: access.owner,
                  roleTip: !access.owner ? "Chủ gian hàng thiết lập" : undefined,
                },
              ];

              const completedCount = onboardingSteps.filter(s => s.done).length;
              const progressPercent = Math.round((completedCount / onboardingSteps.length) * 100);
              const allCompleted = completedCount === onboardingSteps.length;

              // Wait for the counts, so a finished Shop never flashes its setup steps.
            if (allCompleted || productCount.isPending || inventoryCount.isPending || storeVouchers.isPending) return null;

              return (
                <section className="shopee-onboarding-card boot-card mb-6" aria-label="Lộ trình bắt đầu bán hàng">
                  <div className="shopee-onboarding-header">
                    <div className="shopee-onboarding-title-area">
                      <span className="shopee-tag-pill">Hướng dẫn bán hàng</span>
                      <h2 className="text-base font-bold text-slate-800 flex items-center gap-2 mt-1">
                        <Sparkles size={18} className="text-amber-500" /> Lộ trình Bắt đầu Bán hàng cùng PBL6
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">Hoàn thiện 4 bước cơ bản để gian hàng sẵn sàng đón nhận những đơn đặt hàng đầu tiên.</p>
                    </div>
                    <div className="shopee-onboarding-progress-badge">
                      <span className="text-xs font-bold text-slate-600">Tiến độ mở bán:</span>
                      <strong className="text-sm font-extrabold text-orange-600 ml-1">{completedCount}/{onboardingSteps.length} bước ({progressPercent}%)</strong>
                    </div>
                  </div>

                  <div className="shopee-progress-bar-track mt-3">
                    <div className="shopee-progress-bar-fill" style={{ width: `${progressPercent}%` }} />
                  </div>

                  <div className="shopee-onboarding-steps mt-4">
                    {onboardingSteps.map((step) => (
                      <div key={step.step} className={`shopee-onboarding-step-row ${step.done ? 'is-done' : 'is-pending'}`}>
                        <div className="shopee-step-icon-wrap">
                          {step.done ? (
                            <CheckCircle2 size={20} className="text-emerald-600 flex-shrink-0" />
                          ) : (
                            <div className="shopee-step-number-bubble">{step.step}</div>
                          )}
                        </div>
                        <div className="shopee-step-text-content">
                          <div className="flex items-center gap-2">
                            <h3 className="text-sm font-semibold text-slate-800 m-0">{step.title}</h3>
                            {step.done && <span className="shopee-done-badge">Hoàn thành</span>}
                            {step.roleTip && <span className="text-[11px] text-slate-400 font-normal">({step.roleTip})</span>}
                          </div>
                          <p className="text-xs text-slate-500 m-0 mt-0.5">{step.desc}</p>
                        </div>
                        <div className="shopee-step-action-area">
                          {step.canAct ? (
                            <Link to={step.href} className={`shopee-step-btn ${step.done ? 'btn-secondary' : 'btn-primary'}`}>
                              {step.actionLabel} <ChevronRight size={13} />
                            </Link>
                          ) : (
                            <span className="text-xs text-slate-400 italic">Chờ cấp quyền</span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              );
            })()}

          </div>
          <aside className="seller-dash-side seller-overview-guides">
            <StoreSetupGuide store={store.data} />
            <details className="seller-guide"><summary>Quyền thao tác</summary><StoreWorkGuide /></details>
          </aside>
        </div>
      )}
    </section>
  );
}
