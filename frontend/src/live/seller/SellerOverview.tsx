import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Package, ShoppingBag, Boxes, Store, ArrowRight, CheckCircle2, Clock, RotateCcw, AlertTriangle, MessageSquare, Truck, ChevronRight, Sparkles } from "lucide-react";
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
  const orderCount = useQuery({
    queryKey: ["seller-overview", "orders"],
    enabled: access.can("order.store.read_status_cancel"),
    queryFn: () =>
      callOperation("listStoreOrders", { query: { page: 1, size: 1 } }),
  });
  const pendingOrders = useQuery({queryKey:['seller-overview','pending-orders'],enabled:access.can('order.store.read_status_cancel'),queryFn:()=>callOperation('listStoreOrders',{query:{page:1,size:1,status:'PENDING'}})});
  const pendingReturns = useQuery({queryKey:['seller-overview','pending-returns'],enabled:access.can('order.store.read_status_cancel'),queryFn:()=>callOperation('listStoreReturnRequests',{query:{page:1,size:1,status:'REQUESTED'}})});
  const confirmedOrders = useQuery({
    queryKey: ['seller-overview', 'confirmed-orders'],
    enabled: access.can('order.store.read_status_cancel'),
    queryFn: () => callOperation('listStoreOrders', { query: { page: 1, size: 1, status: 'CONFIRMED' } }),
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
  const [onboardingDismissed, setOnboardingDismissed] = useState(false);
  const counts: Record<
    string,
    { data?: { total: number }; error: unknown; isPending: boolean }
  > = {
    "/seller/products": productCount,
    "/seller/inventory": inventoryCount,
    "/seller/orders": orderCount,
  };
  return (
    <section className="seller-overview">
      <div className="seller-overview-header">
        <div>
          <h1>{store.data?.name ?? "Gian hàng của bạn"}</h1>
          <p>Trung tâm điều hành và tổng quan hoạt động gian hàng</p>
        </div>
        <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
          {access.can("product.store.read_write") && (
            <Link
              className="ui-button ui-button-primary"
              to="/seller/products/new"
            >
              + Thêm sản phẩm
            </Link>
          )}
          {access.id && (
            <Link
              className="ui-button ui-button-secondary"
              to={"/stores/" + access.id}
            >
              Xem gian hàng
            </Link>
          )}
        </div>
      </div>
      {store.error && <ErrorView error={store.error} />}
      {store.isPending && <Loading />}
      {store.data && !store.error && (
        <>
          {/* 1. Store Owner Onboarding Checklist Card */}
          {access.owner && (() => {
            const readyAddress = !!store.data.return_address && ['recipient_name','phone','line1','ward','district','city'].every(key=>String(store.data.return_address?.[key as keyof typeof store.data.return_address] ?? '').trim());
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

            if (onboardingDismissed && allCompleted) {
              return (
                <div className="shopee-onboarding-completed-badge mb-6">
                  <div className="flex items-center gap-2 text-emerald-800 text-sm font-medium">
                    <CheckCircle2 size={18} className="text-emerald-600" />
                    <span>Gian hàng đã hoàn tất 4/4 bước thiết lập mở bán.</span>
                  </div>
                  <button 
                    type="button" 
                    onClick={() => setOnboardingDismissed(false)} 
                    className="shopee-link-btn btn-emerald"
                    style={{ background: 'transparent', backgroundColor: 'transparent', border: 'none', boxShadow: 'none', padding: 0, minHeight: 'auto', height: 'auto', color: '#047857', fontWeight: 600, textDecoration: 'underline', cursor: 'pointer', display: 'inline-flex', alignItems: 'center' }}
                  >
                    Xem chi tiết
                  </button>
                </div>
              );
            }

            return (
              <section className="shopee-onboarding-card boot-card mb-6" aria-label="Lộ trình bắt đầu bán hàng">
                <div className="shopee-onboarding-header">
                  <div className="shopee-onboarding-title-area">
                    <span className="shopee-tag-pill">HƯỚNG DẪN BÁN HÀNG</span>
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
                {allCompleted && (
                  <div className="text-right mt-3">
                    <button 
                      type="button" 
                      onClick={() => setOnboardingDismissed(true)} 
                      className="shopee-link-btn"
                      style={{ background: 'transparent', backgroundColor: 'transparent', border: 'none', boxShadow: 'none', padding: 0, minHeight: 'auto', height: 'auto', color: '#64748b', textDecoration: 'underline', cursor: 'pointer', display: 'inline-flex', alignItems: 'center' }}
                    >
                      Thu gọn lộ trình mở bán
                    </button>
                  </div>
                )}
              </section>
            );
          })()}

          {/* 2. Shopee To-Do List Matrix */}
          {(() => {
            const todoListCards = [
              {
                id: "pending",
                label: "Chờ xác nhận",
                count: pendingOrders.error ? "!" : pendingOrders.isPending ? "…" : (pendingOrders.data?.total ?? 0),
                href: "/seller/orders?status=PENDING",
                icon: Clock,
                tone: "urgent",
                hint: "Đơn mới cần duyệt",
                enabled: access.can("order.store.read_status_cancel"),
              },
              {
                id: "confirmed",
                label: "Chờ lấy hàng",
                count: confirmedOrders.error ? "!" : confirmedOrders.isPending ? "…" : (confirmedOrders.data?.total ?? 0),
                href: "/seller/orders?status=CONFIRMED",
                icon: Package,
                tone: "info",
                hint: "Chờ đóng gói & giao bưu tá",
                enabled: access.can("order.store.read_status_cancel"),
              },
              {
                id: "returns",
                label: "Yêu cầu đổi trả",
                count: pendingReturns.error ? "!" : pendingReturns.isPending ? "…" : (pendingReturns.data?.total ?? 0),
                href: "/seller/returns?status=REQUESTED",
                icon: RotateCcw,
                tone: "danger",
                hint: "Phản hồi trong 48h",
                enabled: access.can("order.store.read_status_cancel"),
              },
              {
                id: "out-of-stock",
                label: "Hết tồn kho",
                count: outOfStock.error ? "!" : outOfStock.isPending ? "…" : (outOfStock.data?.total ?? 0),
                href: "/seller/inventory?stock=OUT",
                icon: AlertTriangle,
                tone: "warning",
                hint: "Tồn khả dụng = 0",
                enabled: access.can("inventory.store.read_adjust"),
              },
              {
                id: "messages",
                label: "Tin nhắn khách chờ",
                count: unreadMessages.error ? "!" : unreadMessages.isPending ? "…" : (unreadMessages.data?.unread_total ?? 0),
                href: "/seller/messages",
                icon: MessageSquare,
                tone: "primary",
                hint: "Duy trì phản hồi ≥ 85%",
                enabled: access.can("order.store.read_status_cancel"),
              },
              {
                id: "delivery-returns",
                label: "Giao thất bại / hoàn",
                count: deliveryReturns.error ? "!" : deliveryReturns.isPending ? "…" : (deliveryReturns.data?.total ?? 0),
                href: "/seller/delivery-returns",
                icon: Truck,
                tone: "neutral",
                hint: "Kiện hàng đối soát hoàn",
                enabled: access.can("order.store.read_status_cancel"),
              },
            ].filter(card => card.enabled);

            if (!todoListCards.length) return null;

            return (
              <div className="shopee-todo-section boot-card mb-6 p-4">
                <div className="flex items-center justify-between mb-3">
                  <h2 className="text-sm font-bold tracking-wide text-slate-800 uppercase flex items-center gap-2 m-0">
                    <span className="w-2.5 h-2.5 rounded-full bg-orange-500 animate-pulse inline-block" /> Việc cần xử lý ngay (Danh sách cần làm)
                  </h2>
                  <span className="text-xs text-slate-500 font-medium">Cập nhật thời gian thực</span>
                </div>
                <div className="shopee-todo-matrix">
                  {todoListCards.map((card) => {
                    const CardIcon = card.icon;
                    return (
                      <Link key={card.id} to={card.href} className={`shopee-todo-tile tone-${card.tone}`}>
                        <div className="shopee-todo-tile-top">
                          <span className="shopee-todo-label">{card.label}</span>
                          <div className="shopee-todo-icon-bubble">
                            <CardIcon size={16} />
                          </div>
                        </div>
                        <div className="shopee-todo-count-wrap">
                          <span className="shopee-todo-count">{card.count}</span>
                        </div>
                        <div className="shopee-todo-tile-bottom">
                          <span className="shopee-todo-hint">{card.hint}</span>
                          <span className="shopee-todo-arrow">→</span>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              </div>
            );
          })()}

          {/* 3. Quick links to Store resources */}
          <div className="market-stats">
            {[
              ["/seller/products", "Sản phẩm", ShoppingBag],
              ["/seller/inventory", "Tồn kho", Boxes],
              ["/seller/orders", "Đơn hàng", Package],
            ]
              .filter(([href]) =>
                href === "/seller/inventory"
                  ? access.can("inventory.store.read_adjust")
                  : href === "/seller/orders"
                    ? access.can("order.store.read_status_cancel")
                    : access.can("product.store.read_write"),
              )
              .map(([href, label, Icon]) => {
                const Symbol = Icon as typeof Store;
                return (
                  <Link className="seller-overview-tile" key={String(href)} to={String(href)}>
                    <div className="seller-tile-top">
                      <h3>{String(label)}</h3>
                      <div className="seller-tile-icon"><Symbol size={22} /></div>
                    </div>
                    <p className="overview-count">
                      {counts[String(href)].error
                        ? "Chưa tải được"
                        : counts[String(href)].isPending
                          ? "Đang tải…"
                          : (counts[String(href)].data?.total.toLocaleString(
                              "vi-VN",
                            ) ?? "Chưa có dữ liệu")}
                      {String(href) === "/seller/inventory" && " phân loại"}
                    </p>
                    <span>Mở quản lý <ArrowRight size={13} className="inline" /></span>
                  </Link>
                );
              })}
          </div>
          <div className="seller-operating-info">
            <h2>Thông tin vận hành</h2>
            <p>
              Trạng thái:{" "}
              <span className={'seller-status '+(store.data.status==='ACTIVE'?'is-active':'is-inactive')}>{store.data.status==='ACTIVE'?'Đang hoạt động':store.data.status==='LOCKED'?'Đã khóa':store.data.status}</span>
            </p>
            <p>
              Phí giao hàng:{" "}
              <strong>{store.data.shipping_fee_vnd !== undefined
                ? formatMoney(store.data.shipping_fee_vnd)
                : "Chưa được cung cấp"}</strong>
            </p>
            {access.owner && (
              <Link to="/seller/settings" className="ui-button ui-button-secondary" style={{ padding: '6px 12px', fontSize: '12.5px', textDecoration: 'none' }}>Cập nhật gian hàng</Link>
            )}
          </div>
          <div className="seller-overview-guides"><StoreSetupGuide store={store.data} />
          <details className="seller-guide"><summary>Quyền thao tác</summary><StoreWorkGuide /></details></div>
        </>
      )}
    </section>
  );
}
