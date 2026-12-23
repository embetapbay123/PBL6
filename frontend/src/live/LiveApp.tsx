import {Button as UiButton} from '../components/ui/Button';
import { RouteFocus } from "../components/RouteFocus";
import { UnsavedChangesBoundary } from "../components/UnsavedChangesBoundary";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import {
  createBrowserRouter,
  RouterProvider,
  Link,
  NavLink,
  useLocation,
  useRoutes,
} from "react-router-dom";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import {
  ShoppingBag,
  ShoppingCart,
  Package,
  Store,
  ShieldCheck,
  User,
  Search,
  Menu,
  X,
  Settings,
  LayoutDashboard,
  Boxes,
  Ticket,
  Users,
  BarChart3,
  MapPin,
  Mail,
  MessageSquare,
  Key,
  Wallet,
  Truck,
  RotateCcw,
  PackagePlus,
  PackageX,
  ScrollText,
  Paintbrush,
  PanelLeftClose,
  PanelLeftOpen,
  ReceiptText,
} from "lucide-react";
import { AuthProvider, useAuth } from "../api/auth-context";
import { api, sessionScope } from "../api/client";
import { dataMode, callOperation } from "../api/operations";
import { customerRoutes } from "../features/customer/routes";
import { sellerRoutes } from "../features/seller/routes";
import { adminRoutes } from "../features/admin/routes";
import { AuthPage } from "../features/customer/auth/AuthPage";
import { ToastProvider } from "../components/ToastProvider";
import { ChatProvider } from "../chat/ChatProvider";
import { ChatCenter } from "../chat/ChatCenter";
import { SellerChatLauncher } from "../chat/SellerChatLauncher";
import { ErrorView, Loading } from "../bootstrap/components";
import "../bootstrap/bootstrap.css";
import "./commerce.css";
import "../chat/chat-workspace.css";
import "../styles/ui-components.css";
import "../styles/seller-workspace.css";
import "../styles/customer-polish.css";
import "../styles/seller-shell.css";
import "../styles/order-controls.css";
import { StoreContextNotice } from "../components/StoreContextNotice";
import { MarketplaceHeader } from "./MarketplaceHeader";
import { listenFavoritesChange } from "../features/customer/favorite-state";

function ScopedQueries() {
  const { session } = useAuth();
  const scope = sessionScope(session);
  const client = useMemo(
    () =>
      new QueryClient({
        defaultOptions: { queries: { retry: false, staleTime: 10000 } },
      }),
    [scope],
  );
  const mountedClient = useRef<QueryClient | null>(null);
  useEffect(() => {
    mountedClient.current = client;
    return () => {
      mountedClient.current = null;
      // StrictMode remounts the same client immediately. Clearing it there
      // discards in-flight reads and can hide an error behind a duplicate GET.
      queueMicrotask(() => {
        if (mountedClient.current === client) return;
        void client.cancelQueries();
        client.clear();
      });
    };
  }, [client]);
  useEffect(() => listenFavoritesChange(client), [client]);
  return (
    <QueryClientProvider client={client} key={scope}>
      <UnsavedChangesBoundary>
        <ToastProvider key={scope}>
          <ChatProvider>
            <Market />
          </ChatProvider>
        </ToastProvider>
      </UnsavedChangesBoundary>
    </QueryClientProvider>
  );
}
function Profile() {
  const { session } = useAuth();
  const { data, error, isLoading } = useQuery({
    queryKey: ["profile", session?.context?.user_id],
    queryFn: api.profile,
    enabled: !!session,
  });
  const roles = session?.context?.roles ?? [];
  const isMerchant = roles.includes("STORE_OWNER") || roles.includes("SELLER");
  const isAdmin = roles.includes("ADMIN");

  const personalLinks = [
    [
      "/customer/profile",
      "Thông tin cá nhân",
      "Chỉnh sửa tên và thông tin liên hệ",
      User,
    ],
    [
      "/customer/orders",
      "Đơn hàng của tôi",
      "Theo dõi, thanh toán và xử lý đơn mua",
      Package,
    ],
    [
      "/customer/wallet",
      "Ví số dư",
      "Số dư hoàn tiền và lịch sử giao dịch",
      Wallet,
    ],
    [
      "/customer/favorites",
      "Sản phẩm yêu thích",
      "Những sản phẩm bạn đã lưu",
      ShoppingBag,
    ],
    ["/customer/addresses", "Sổ địa chỉ", "Quản lý địa chỉ nhận hàng", MapPin],
    [
      "/customer/invitations",
      "Lời mời Store",
      "Xem lời mời tham gia gian hàng",
      Users,
    ],
    [
      "/customer/store-applications",
      "Đăng ký mở gian hàng",
      "Bắt đầu bán hàng trên PBL6 Market",
      Store,
    ],
    [
      "/customer/settings",
      "Cài đặt & Quyền riêng tư",
      "Quản lý quyền cá nhân hóa",
      Settings,
    ],
    ["/change-password", "Đổi mật khẩu", "Cập nhật mật khẩu đăng nhập", Key],
  ] as const;
  return (
    <section className="account-hub">
      <div className="seller-products-toolbar">
        <div>
          <h1>Trung tâm tài khoản</h1>
          <p>
            Quản lý thông tin, hoạt động mua sắm và các quyền truy cập của bạn.
          </p>
        </div>
        {session && (
          <Link className="ui-button ui-button-secondary" to="/login">
            Quản lý đăng nhập
          </Link>
        )}
      </div>
      {!session ? (
        <div className="boot-card">
          <h2>Chào mừng bạn đến PBL6 Market</h2>
          <p>
            Bạn chưa đăng nhập. Vui lòng đăng nhập để xem thông tin và lịch sử
            tài khoản.
          </p>
          <div className="ui-actions">
            <Link className="ui-button ui-button-primary" to="/login">
              Đăng nhập ngay
            </Link>
            <Link className="ui-button ui-button-secondary" to="/register">
              Đăng ký tài khoản
            </Link>
          </div>
        </div>
      ) : isLoading ? (
        <Loading />
      ) : error ? (
        <ErrorView error={error} />
      ) : (
        <>
          <div className="account-summary">
            <span className="account-avatar">
              <User size={28} />
            </span>
            <div>
              <h2>{data?.display_name || "Tài khoản"}</h2>
              <p>{data?.email}</p>
              {data?.phone && <p>{data.phone}</p>}
            </div>
            <span className="market-badge">
              {isAdmin
                ? "Quản trị viên"
                : isMerchant
                  ? "Đối tác bán hàng"
                  : "Khách hàng"}
            </span>
          </div>
          <div className="account-shortcut-grid">
            {personalLinks
              .filter(
                ([path]) =>
                  !session ||
                  roles.includes("CUSTOMER") ||
                  path === "/change-password",
              )
              .map(([path, label, description, Icon]) => (
                <Link to={path} key={path}>
                  <span>
                    <Icon size={22} />
                  </span>
                  <div>
                    <strong>{label}</strong>
                    <small>{description}</small>
                  </div>
                  <span className="account-shortcut-arrow">→</span>
                </Link>
              ))}
          </div>
          {(isMerchant || isAdmin) && (
            <div className="account-portals">
              {isMerchant && (
                <Link className="ui-button ui-button-primary" to="/seller">
                  <Store size={18} />
                  Mở kênh người bán
                </Link>
              )}
              {isAdmin && (
                <Link className="ui-button ui-button-primary" to="/admin">
                  <ShieldCheck size={18} />
                  Mở trang quản trị
                </Link>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
function ApplicationRoutes() {
  return useRoutes([
    ...[
      "/login",
      "/auth",
      "/register",
      "/verify-email",
      "/forgot-password",
      "/reset-password",
      "/change-password",
    ].map((path) => ({ path, element: <AuthPage /> })),
    { path: "/profile", element: <Profile /> },
    ...customerRoutes,
    ...sellerRoutes,
    ...adminRoutes,
    {
      path: "*",
      element: (
        <section className="boot-card">
          <h1>Không tìm thấy trang</h1>
          <Link to="/">Tiếp tục khám phá sản phẩm</Link>
        </section>
      ),
    },
  ]);
}
// Grouped by area of work, like a marketplace seller centre.
// Each item: path, label, icon, and optionally the pattern that marks it active.
type MerchantItem = readonly [string, string, typeof LayoutDashboard, RegExp?];
const merchantSectionGroups: ReadonlyArray<{ title: string; items: ReadonlyArray<MerchantItem> }> = [
  { title: "", items: [["/seller", "Tổng quan", LayoutDashboard, /^\/seller\/?$/]] },
  {
    title: "Đơn hàng",
    items: [
      ["/seller/orders", "Tất cả đơn hàng", ReceiptText],
      ["/seller/shipping", "Vận chuyển", Truck],
      ["/seller/returns", "Trả hàng / Hoàn tiền", RotateCcw],
      ["/seller/delivery-returns", "Giao không thành công", PackageX],
    ],
  },
  {
    title: "Sản phẩm",
    items: [
      ["/seller/products", "Tất cả sản phẩm", ShoppingBag, /^\/seller\/products(?!\/new)/],
      ["/seller/products/new", "Thêm sản phẩm", PackagePlus],
      ["/seller/inventory", "Tồn kho", Boxes],
    ],
  },
  {
    title: "Chăm sóc khách hàng",
    items: [["/seller/messages", "Tin nhắn", MessageSquare]],
  },
  {
    title: "Marketing",
    items: [["/seller/vouchers", "Voucher của Shop", Ticket]],
  },
  {
    title: "Tài chính và số liệu",
    items: [["/seller/reports", "Doanh thu và báo cáo", BarChart3]],
  },
  {
    title: "Shop",
    items: [
      ["/seller/settings", "Hồ sơ Shop", Settings],
      ["/seller/storefront", "Trang trí Shop", Paintbrush],
      ["/seller/staff", "Nhân viên", Users],
      ["/seller/audit", "Nhật ký hoạt động", ScrollText],
    ],
  },
];

const adminSectionGroups = [
  {
    title: "Tổng quan",
    items: [["dashboard", "Tổng quan", LayoutDashboard]],
  },
  {
    title: "Bán hàng & Vận hành",
    items: [
      ["orders", "Đơn hàng toàn sàn", Package],
      ["shipping", "Giao nhận hàng", Package],
      ["returns", "Yêu cầu đổi trả", ShoppingBag],
      ["delivery-returns", "Hồ sơ giao thất bại", Package],
    ],
  },
  {
    title: "Hàng hóa & Gian hàng",
    items: [
      ["catalog", "Danh mục & kiểm duyệt", Boxes],
      ["stores", "Gian hàng", Store],
      ["vouchers", "Ưu đãi toàn sàn", Ticket],
    ],
  },
  {
    title: "Tài khoản & Phân quyền",
    items: [
      ["users", "Tài khoản", Users],
      ["roles", "Phân quyền", Key],
    ],
  },
  {
    title: "Hệ thống",
    items: [
      ["reports", "Báo cáo thu / hoàn", BarChart3],
      ["ai", "Vận hành AI", MessageSquare],
      ["audit", "Nhật ký quản trị", ShieldCheck],
    ],
  },
] as const;

const sellerRouteTitle = (pathname: string): string => {
  if (pathname === "/seller" || pathname === "/seller/") return "Tổng quan";
  if (pathname.startsWith("/seller/orders")) return "Đơn hàng";
  if (pathname.startsWith("/seller/products/new")) return "Thêm sản phẩm";
  if (pathname.startsWith("/seller/products")) return "Sản phẩm";
  if (pathname.startsWith("/seller/inventory")) return "Tồn kho";
  if (pathname.startsWith("/seller/returns")) return "Trả hàng / Hoàn tiền";
  if (pathname.startsWith("/seller/vouchers")) return "Voucher của Shop";
  if (pathname.startsWith("/seller/staff")) return "Nhân viên";
  if (pathname.startsWith("/seller/storefront")) return "Trang trí Shop";
  if (pathname.startsWith("/seller/messages")) return "Tin nhắn";
  if (pathname.startsWith("/seller/reports")) return "Doanh thu và báo cáo";
  if (pathname.startsWith("/seller/settings")) return "Hồ sơ Shop";
  if (pathname.startsWith("/seller/shipping")) return "Vận chuyển";
  if (pathname.startsWith("/seller/delivery-returns")) return "Giao không thành công";
  if (pathname.startsWith("/seller/audit")) return "Nhật ký hoạt động";
  // A page added to the menu but not listed above still gets its menu name, not "Tổng quan".
  const menuItem = merchantSectionGroups
    .flatMap((group) => group.items as readonly (readonly [string, string, unknown])[])
    .filter(([path]) => path !== "/seller" && pathname.startsWith(path))
    .sort((a, b) => b[0].length - a[0].length)[0];
  return menuItem?.[1] ?? "Tổng quan";
};

const adminTabTitles: Record<string, string> = {
  dashboard: "Tổng quan",
  users: "Tài khoản",
  stores: "Gian hàng",
  roles: "Phân quyền",
  catalog: "Danh mục & kiểm duyệt",
  orders: "Đơn hàng toàn sàn",
  shipping: "Giao nhận hàng",
  reports: "Báo cáo thu / hoàn",
  returns: "Yêu cầu đổi trả",
  "delivery-returns": "Hồ sơ giao thất bại",
  vouchers: "Ưu đãi toàn sàn",
  ai: "Vận hành AI",
  audit: "Nhật ký quản trị",
};
function Market() {
  const { session } = useAuth(),
    location = useLocation();
  const [mobileNav,setMobileNav] = useState(false);
  const adminSidebar = useRef<HTMLElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  useEffect(() => setMobileNav(false),[location.key]);
  useEffect(() => {
    if (!mobileNav) return;
    const aside = adminSidebar.current;
    (aside?.querySelector<HTMLElement>('[aria-current="page"]') ?? aside?.querySelector("a"))?.focus();
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMobileNav(false);
        menuButton.current?.focus();
      }
    }
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  },[mobileNav]);
  const [collapsed, setCollapsed] = useState(false);
  const roles = session?.context?.roles ?? [],
    membership = session?.context?.store_membership;
  const admin = roles.includes("ADMIN"),
    merchant = roles.some((r) => r === "STORE_OWNER" || r === "SELLER"),
    owner = membership?.role === "OWNER";
  const portal = location.pathname.startsWith("/seller")
    ? "seller"
    : location.pathname.startsWith("/admin")
      ? "admin"
      : undefined;
  const hasSidebar = (portal === "seller" && merchant) || (portal === "admin" && admin);
  const account =
    (location.pathname.startsWith("/customer/") &&
      !location.pathname.startsWith("/customer/messages")) ||
    location.pathname === "/profile" || location.pathname === "/change-password";
  const can = (code: string) =>
    owner || !!membership?.permissions?.includes(code);
  const storeWork=portal==='seller'&&membership?.status==='ACTIVE'&&!!membership.store_id&&can('order.store.read_status_cancel');
  const pendingOrders=useQuery({queryKey:['seller-overview','pending-orders'],enabled:storeWork,queryFn:()=>callOperation('listStoreOrders',{query:{page:1,size:1,status:'PENDING'}}),refetchInterval:30000,refetchIntervalInBackground:false,retry:false});
  const pendingReturns=useQuery({queryKey:['seller-overview','pending-returns'],enabled:storeWork,queryFn:()=>callOperation('listStoreReturnRequests',{query:{page:1,size:1,status:'REQUESTED'}}),refetchInterval:30000,refetchIntervalInBackground:false,retry:false});
  const unreadMessages=useQuery({queryKey:['store-unread',session?.context?.user_id,membership?.store_id],enabled:portal==='seller'&&membership?.status==='ACTIVE'&&!!membership.store_id&&can('order.store.read_status_cancel'),queryFn:()=>callOperation('listStoreConversations',{query:{page:1,size:1}}),refetchInterval:15000,refetchIntervalInBackground:false,retry:false});
  return (
    <div
      className={
        "live-market " +
        (portal ? "workspace-shell " : "storefront-shell ") + (portal==='seller'?'seller-workspace ':'') +
        (collapsed ? "sidebar-collapsed" : "")
      }
    >
      <MarketplaceHeader>
      {portal === 'seller' && membership?.status === 'ACTIVE' && membership.store_id && can('order.store.read_status_cancel') && !/^\/seller\/(?:messages|orders)(?:\/|$)/i.test(location.pathname) && <SellerChatLauncher key={`${session?.context?.user_id}:${membership.store_id}`} unread={unreadMessages.data?.unread_total}/>}
      </MarketplaceHeader>
      {portal === "admin" && (
        <div className="workspace-topbar market-width">
          {hasSidebar && <>
            <button ref={menuButton} type="button" className="admin-narrow-toggle ui-button ui-button-secondary"
              aria-expanded={mobileNav} aria-controls="admin-sidebar" onClick={() => setMobileNav(!mobileNav)}>
              <Menu size={18}/>{mobileNav ? "Đóng menu" : "Mở menu"}
            </button>
            <UiButton className="admin-wide-toggle"
              variant="secondary" type="button"
              aria-expanded={!collapsed} aria-controls="admin-sidebar"
              aria-label={collapsed ? "Mở rộng menu" : "Thu gọn menu"}
              onClick={() => setCollapsed((value) => !value)}
            >
              <Menu size={18} />
              <span>{collapsed ? "Mở rộng menu" : "Thu gọn menu"}</span>
            </UiButton>
          </>}
          <nav aria-label="Breadcrumb">
            <Link to="/">PBL6 Market</Link>
            <span>/</span>
            <span>Quản trị</span>
            {portal === "admin" && (
              <>
                <span>/</span>
                <span className="font-semibold text-slate-800">
                  {location.pathname.startsWith("/admin/store-applications")
                    ? "Hồ sơ mở gian hàng"
                    : (adminTabTitles[new URLSearchParams(location.search).get("tab") ?? "dashboard"] ?? "Tổng quan")}
                </span>
              </>
            )}
          </nav>
        </div>
      )}
      <div
        className={
          "market-width market-body " +
          (hasSidebar ? "market-portal" : account ? "account-layout" : "")
        }
      >
        {portal === "seller" && merchant && (
          <aside className="market-sidebar" aria-label="Menu Shop">
            {merchantSectionGroups.map((group) => {
              const visibleItems = group.items.filter(([path]) =>
                path.includes("audit") ||
                path.includes("staff") ||
                path.includes("settings") ||
                path.includes("storefront") ||
                path.includes("reports") ||
                path.includes("vouchers")
                  ? owner
                  : path.includes("inventory")
                    ? can("inventory.store.read_adjust")
                    : path.includes("products")
                      ? can("product.store.read_write")
                      : path.includes("orders") ||
                          path.includes("messages") ||
                          path.includes("returns") ||
                          path.includes("shipping")
                        ? can("order.store.read_status_cancel")
                        : true,
              );
              if (!visibleItems.length) return null;
              return (
                <div key={group.title || "work"} className="market-sidebar-group">
                  {group.title && <div className="market-sidebar-group-title">{group.title}</div>}
                  {visibleItems.map(([to, label, Icon, match]) => {
                    const active = (match ?? new RegExp("^" + to.replace(/\//g, "\\/") + "(?:\\/|$)")).test(location.pathname);
                    const waiting =
                      to === "/seller/orders" ? pendingOrders.data?.total
                        : to === "/seller/returns" ? pendingReturns.data?.total
                          : to === "/seller/messages" ? unreadMessages.data?.unread_total
                            : undefined;
                    const waitingText =
                      to === "/seller/orders" ? "đơn chờ xác nhận"
                        : to === "/seller/returns" ? "yêu cầu chờ duyệt"
                          : "tin chưa đọc";
                    return (
                      <Link
                        key={to}
                        title={collapsed ? label : undefined}
                        aria-label={waiting ? `${label} · ${waiting} ${waitingText}` : undefined}
                        to={to}
                        className={active ? "active" : ""}
                        aria-current={active ? "page" : undefined}
                      >
                        <Icon size={18} aria-hidden="true" />
                        <span>{label}</span>
                        {!!waiting && (
                          <span className="seller-nav-badge" aria-hidden="true">
                            {waiting > 99 ? "99+" : waiting}
                          </span>
                        )}
                      </Link>
                    );
                  })}
                </div>
              );
            })}
            <button
              type="button"
              className="seller-sidebar-collapse"
              aria-expanded={!collapsed} aria-controls="admin-sidebar"
              aria-label={collapsed ? "Mở rộng menu" : "Thu gọn menu"}
              onClick={() => setCollapsed((value) => !value)}
            >
              {collapsed ? <PanelLeftOpen size={18} aria-hidden="true" /> : <PanelLeftClose size={18} aria-hidden="true" />}
              <span>{collapsed ? "Mở rộng menu" : "Thu gọn menu"}</span>
            </button>
          </aside>
        )}
        {portal === "admin" && admin && (
          <aside ref={adminSidebar} id="admin-sidebar" className={"market-sidebar" + (mobileNav ? " is-open" : "")} aria-label="Menu quản trị">
            <p className="text-xs font-bold tracking-widest text-slate-400 mb-2">
              QUẢN TRỊ NỀN TẢNG
            </p>
            {adminSectionGroups.map((group) => (
              <div key={group.title} className="market-sidebar-group">
                <div className="market-sidebar-group-title">{group.title}</div>
                {group.items.map(([tab, label, Icon]) => {
                  const selected =
                    (new URLSearchParams(location.search).get("tab") ??
                      "dashboard") === tab && location.pathname === "/admin";
                  return (
                    <Link
                      key={tab}
                      aria-label={label}
                      title={label}
                      to={"/admin?tab=" + tab}
                      className={selected ? "active" : undefined}
                      aria-current={selected ? "page" : undefined}
                    >
                      <Icon size={16} />
                      <span>{label}</span>
                    </Link>
                  );
                })}
                {group.title === "Hàng hóa & Gian hàng" && (
                  <NavLink
                    aria-label="Hồ sơ mở gian hàng"
                    title="Hồ sơ mở gian hàng"
                    to="/admin/store-applications"
                  >
                    <Store size={16} />
                    <span>Hồ sơ mở gian hàng</span>
                  </NavLink>
                )}
              </div>
            ))}
          </aside>
        )}
        {account && (
          <aside className="account-sidebar" aria-label="Điều hướng tài khoản">
            <h2>Tài khoản của tôi</h2>
            {[
              ["/customer/profile", "Thông tin cá nhân"],
              ["/customer/orders", "Đơn hàng"],
              ["/customer/wallet", "Ví số dư"],
              ["/customer/favorites", "Yêu thích"],
              ["/customer/addresses", "Sổ địa chỉ"],
              ["/customer/invitations", "Lời mời Store"],
              ["/customer/store-applications", "Mở gian hàng"],
              ["/customer/settings", "Cài đặt"],
              ["/change-password", "Đổi mật khẩu"],
            ]
              .filter(
                ([path]) =>
                  !session ||
                  roles.includes("CUSTOMER") ||
                  path === "/customer/profile" ||
                  path === "/change-password",
              )
              .map(([path, label]) => (
                <NavLink to={path} key={path} end={path !== "/customer/orders"}
                  className={path === "/customer/orders" && location.pathname === "/customer/returns" ? "active" : undefined}>
                  {label}
                </NavLink>
              ))}
          </aside>
        )}
        <main id="main-content" className="live-content min-w-0" tabIndex={-1}>
          <RouteFocus />
          <StoreContextNotice />
          {dataMode === "fixture" && (
            <p role="alert" className="boot-error">
              Dữ liệu fixture · không thực hiện giao dịch.
            </p>
          )}
          <Suspense fallback={<Loading />}>
            <ApplicationRoutes />
          </Suspense>
        </main>
      </div>
      <ChatCenter />
      <footer className="border-t border-slate-200 bg-white mt-16">
        <div className="market-width py-8 flex flex-wrap justify-between gap-4">
          <div>
            <strong>
              PBL6<span className="text-emerald-600">Market</span>
            </strong>
            <p className="text-xs text-slate-400 mt-2">
              Khám phá nhiều gian hàng. Theo dõi từng đơn hàng.
            </p>
          </div>
          {(!session || roles.includes("CUSTOMER")) && (
          <div className="flex flex-wrap gap-5 text-sm text-slate-500">
            <Link to="/customer/orders">Theo dõi đơn hàng</Link>
            <Link to="/customer/addresses">Sổ địa chỉ</Link>
            <Link to="/customer/store-applications">Mở gian hàng</Link>
            <Link to="/customer/settings">Quyền riêng tư</Link>
          </div>
          )}
        </div>
      </footer>
    </div>
  );
}
const liveRouter = createBrowserRouter([
  { path: "*", element: <ScopedQueries /> },
]);
if (import.meta.hot) import.meta.hot.dispose(() => liveRouter.dispose());
export function LiveApp() {
  return (
    <AuthProvider>
      <RouterProvider router={liveRouter} />
    </AuthProvider>
  );
}
