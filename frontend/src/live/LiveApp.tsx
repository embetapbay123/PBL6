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
import { ChevronDown, Pencil, Settings2,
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
  PackageCheck,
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
import { useShopSetting } from "../features/seller/orders/shopSetting";
import { useToShip } from "../features/seller/orders/toShip";
import "../bootstrap/bootstrap.css";
import "./commerce.css";
import "../chat/chat-workspace.css";
import "../styles/ui-components.css";
import "../styles/seller-workspace.css";
import "../styles/customer-polish.css";
import "../styles/seller-shell.css";
import "../styles/order-controls.css";
import "../styles/buyer-desktop.css";
import "../styles/seller-center.css";
import "../styles/storefront-scale.css";
import "../styles/seller-scale.css";
import "../styles/voucher.css";
import "../styles/buyer-steps.css";
import "../styles/seller-steps.css";
import "../styles/admin-steps.css";
import "../styles/seller-orders.css";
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
    title: "Quản lý đơn hàng",
    items: [
      ["/seller/orders", "Tất cả", ReceiptText],
      ["/seller/mass-ship", "Giao Hàng Loạt", PackageCheck],
      ["/seller/handover", "Bàn Giao Đơn Hàng", Truck, /^\/seller\/(?:handover|shipping(?!-))/],
      ["/seller/after-sale", "Trả hàng/Hoàn tiền/Hủy", RotateCcw, /^\/seller\/(?:after-sale|(?:delivery-)?returns)/],
      ["/seller/shipping-settings", "Cài Đặt Vận Chuyển", Settings2],
    ],
  },
  {
    title: "Quản lý sản phẩm",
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
    title: "Kênh Marketing",
    items: [["/seller/vouchers", "Mã giảm giá của Shop", Ticket]],
  },
  {
    title: "Tài chính",
    items: [["/seller/reports", "Doanh thu và báo cáo", BarChart3]],
  },
  {
    title: "Quản lý Shop",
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
    title: "",
    items: [["/admin", "Tổng quan", LayoutDashboard]],
  },
  {
    title: "Quản lý đơn hàng",
    items: [
      ["/admin?tab=orders", "Đơn hàng", Package],
      ["/admin?tab=shipping", "Vận chuyển", Truck],
      ["/admin?tab=returns", "Trả hàng/Hoàn tiền", ShoppingBag],
      ["/admin?tab=delivery-returns", "Giao không thành công", Package],
    ],
  },
  {
    title: "Shop và sản phẩm",
    items: [
      ["/admin?tab=stores", "Shop", Store],
      ["/admin/store-applications", "Hồ sơ mở Shop", Store],
      ["/admin?tab=catalog", "Danh mục và kiểm duyệt", Boxes],
      ["/admin?tab=vouchers", "Voucher toàn sàn", Ticket],
    ],
  },
  {
    title: "Tài khoản",
    items: [
      ["/admin?tab=users", "Tài khoản", Users],
      ["/admin?tab=roles", "Phân quyền", Key],
    ],
  },
  {
    title: "Hệ thống",
    items: [
      ["/admin?tab=reports", "Báo cáo", BarChart3],
      ["/admin?tab=ai", "Vận hành AI", MessageSquare],
      ["/admin?tab=audit", "Nhật ký", ShieldCheck],
    ],
  },
] as const;

// The product form fills the page like a marketplace listing form: no side menu, sections in the middle.
const isProductForm = (pathname: string) => /^\/seller\/products\/(?:new|[^/]+\/edit)\/?$/.test(pathname);
/** Page between "Trang chủ" and the open page, for pages opened from a list. */
const sellerRouteParent = (pathname: string): { to: string; label: string } | undefined =>
  isProductForm(pathname) ? { to: "/seller/products", label: "Sản phẩm" }
    : /^\/seller\/orders\/[^/]+/.test(pathname) ? { to: "/seller/orders", label: "Tất cả" }
      : undefined;

const sellerRouteTitle = (pathname: string): string => {
  if (pathname === "/seller" || pathname === "/seller/") return "Tổng quan";
  if (/^\/seller\/orders\/[^/]+/.test(pathname)) return "Chi tiết đơn hàng";
  if (pathname.startsWith("/seller/orders")) return "Tất cả";
  if (pathname.startsWith("/seller/products/new")) return "Thêm 1 sản phẩm mới";
  if (isProductForm(pathname)) return "Chi tiết sản phẩm";
  if (pathname.startsWith("/seller/products")) return "Sản phẩm";
  if (pathname.startsWith("/seller/inventory")) return "Tồn kho";
  if (/^\/seller\/(?:after-sale|returns)/.test(pathname)) return "Trả hàng/Hoàn tiền/Hủy";
  if (pathname.startsWith("/seller/vouchers")) return "Mã giảm giá của Shop";
  if (pathname.startsWith("/seller/staff")) return "Nhân viên";
  if (pathname.startsWith("/seller/storefront")) return "Trang trí Shop";
  if (pathname.startsWith("/seller/messages")) return "Tin nhắn";
  if (pathname.startsWith("/seller/reports")) return "Doanh thu và báo cáo";
  if (pathname.startsWith("/seller/settings")) return "Hồ sơ Shop";
  if (pathname.startsWith("/seller/mass-ship")) return "Giao Hàng Loạt";
  if (pathname.startsWith("/seller/shipping-settings")) return "Cài Đặt Vận Chuyển";
  if (pathname.startsWith("/seller/shipping")) return "Tất cả vận đơn";
  if (pathname.startsWith("/seller/delivery-returns")) return "Trả hàng/Hoàn tiền/Hủy";
  if (pathname.startsWith("/seller/audit")) return "Nhật ký hoạt động";
  // A page added to the menu but not listed above still gets its menu name, not "Tổng quan".
  const menuItem = merchantSectionGroups
    .flatMap((group) => group.items as readonly (readonly [string, string, unknown])[])
    .filter(([path]) => path !== "/seller" && pathname.startsWith(path))
    .sort((a, b) => b[0].length - a[0].length)[0];
  return menuItem?.[1] ?? "Tổng quan";
};

/** Menu link of the open admin page; an unknown tab falls back to the overview, as the page does. */
const adminMenuPath = (pathname: string, search: string) => {
  const paths = adminSectionGroups.flatMap((group) => group.items.map(([path]) => path as string));
  const path = pathname.startsWith("/admin/store-applications") ? "/admin/store-applications" : "/admin?tab=" + (new URLSearchParams(search).get("tab") ?? "dashboard");
  return paths.includes(path) ? path : "/admin";
};
const adminRouteTitle = (pathname: string, search: string) =>
  adminSectionGroups.flatMap((group) => group.items.map(([path, label]) => [path as string, label as string])).find(([path]) => path === adminMenuPath(pathname, search))?.[1] ?? "Tổng quan";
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
  // Menu groups the seller closed; remembered on this computer.
  const [closedGroups, setClosedGroups] = useState<string[]>(() => {
    try { const saved: unknown = JSON.parse(localStorage.getItem("pbl6.seller-menu-closed") ?? "[]"); return Array.isArray(saved) ? saved.filter((v): v is string => typeof v === "string") : []; } catch { return []; }
  });
  const toggleGroup = (title: string) => {
    const next = closedGroups.includes(title) ? closedGroups.filter((value) => value !== title) : [...closedGroups, title];
    setClosedGroups(next);
    try { localStorage.setItem("pbl6.seller-menu-closed", JSON.stringify(next)); } catch { /* The menu still works without storage. */ }
  };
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
  const ownProfile = useQuery({ queryKey: ["profile", session?.context?.user_id], queryFn: api.profile, enabled: account && !!session, retry: false });
  const can = (code: string) =>
    owner || !!membership?.permissions?.includes(code);
  const storeWork=portal==='seller'&&membership?.status==='ACTIVE'&&!!membership.store_id&&can('order.store.read_status_cancel');
  const toShip=useToShip(storeWork);
  const pendingReturns=useQuery({queryKey:['seller-overview','pending-returns'],enabled:storeWork,queryFn:()=>callOperation('listStoreReturnRequests',{query:{page:1,size:1,status:'REQUESTED'}}),refetchInterval:30000,refetchIntervalInBackground:false,retry:false});
  const shopSetting=useShopSetting(storeWork&&owner);
  // Cancelled orders are listed at the orders address but belong to the after-sale menu item.
  const sellerPath=location.pathname==="/seller/orders"&&/^(?:CANCELLED|EXPIRED)$/.test(new URLSearchParams(location.search).get("status")??"")?"/seller/after-sale":location.pathname;
  const orderPage=portal==="seller"&&/^\/seller\/orders\/[^/]+/.test(location.pathname);
  const unreadMessages=useQuery({queryKey:['store-unread',session?.context?.user_id,membership?.store_id],enabled:portal==='seller'&&membership?.status==='ACTIVE'&&!!membership.store_id&&can('order.store.read_status_cancel'),queryFn:()=>callOperation('listStoreConversations',{query:{page:1,size:1}}),refetchInterval:15000,refetchIntervalInBackground:false,retry:false});
  const collapseButton = (
    <button
      type="button"
      className="seller-sidebar-collapse"
      aria-expanded={!collapsed} aria-controls={portal === "admin" ? "admin-sidebar" : undefined}
      aria-label={collapsed ? "Mở rộng menu" : "Thu gọn menu"}
      onClick={() => setCollapsed((value) => !value)}
    >
      {collapsed ? <PanelLeftOpen size={18} aria-hidden="true" /> : <PanelLeftClose size={18} aria-hidden="true" />}
      <span>{collapsed ? "Mở rộng menu" : "Thu gọn menu"}</span>
    </button>
  );
  return (
    <div
      className={
        "live-market " +
        (portal ? "workspace-shell " : "storefront-shell ") + (portal ? "seller-workspace " : "") + (portal === "admin" ? "admin-shell " : "") +
        (collapsed ? "sidebar-collapsed " : "") +
        (portal === "seller" && isProductForm(location.pathname) ? "seller-form-page" : orderPage ? "seller-order-full" : "")
      }
    >
      <MarketplaceHeader crumb={portal === "seller" ? sellerRouteTitle(sellerPath) : portal === "admin" ? adminRouteTitle(location.pathname, location.search) : undefined} crumbParent={portal !== "seller" ? undefined : orderPage ? { to: "/seller/orders" + (typeof location.state?.from === "string" ? location.state.from : ""), label: "Tất cả" } : sellerRouteParent(location.pathname)}>
      {portal === 'seller' && membership?.status === 'ACTIVE' && membership.store_id && can('order.store.read_status_cancel') && !/^\/seller\/(?:messages|orders)(?:\/|$)/i.test(location.pathname) && <SellerChatLauncher key={`${session?.context?.user_id}:${membership.store_id}`} unread={unreadMessages.data?.unread_total}/>}
      </MarketplaceHeader>
      {portal === "admin" && hasSidebar && (
        <div className="workspace-topbar market-width">
          <button ref={menuButton} type="button" className="admin-narrow-toggle ui-button ui-button-secondary"
            aria-expanded={mobileNav} aria-controls="admin-sidebar" onClick={() => setMobileNav(!mobileNav)}>
            <Menu size={18}/>{mobileNav ? "Đóng menu" : "Mở menu"}
          </button>
          <span>{adminRouteTitle(location.pathname, location.search)}</span>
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
                (path !== "/seller/shipping-settings" || shopSetting.supported) && (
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
                          path.includes("handover") ||
                          path.includes("ship")
                        ? can("order.store.read_status_cancel")
                        : true),
              );
              if (!visibleItems.length) return null;
              return (
                <div key={group.title || "work"} className={"market-sidebar-group" + (closedGroups.includes(group.title) ? " is-closed" : "")}>
                  {group.title && <button type="button" className="market-sidebar-group-title" aria-expanded={!closedGroups.includes(group.title)} onClick={() => toggleGroup(group.title)}>
                    {group.title}<ChevronDown size={14} aria-hidden="true" />
                  </button>}
                  {visibleItems.map(([to, label, Icon, match]) => {
                    const active = (match ?? new RegExp("^" + to.replace(/\//g, "\\/") + "(?:\\/|$)")).test(sellerPath);
                    const waiting =
                      to === "/seller/orders" ? toShip.data?.filter((item) => !item.processed).length
                        : to === "/seller/after-sale" ? pendingReturns.data?.total
                          : to === "/seller/messages" ? unreadMessages.data?.unread_total
                            : undefined;
                    const waitingText =
                      to === "/seller/orders" ? "đơn chưa xử lý"
                        : to === "/seller/after-sale" ? "yêu cầu chờ duyệt"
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
            {collapseButton}
          </aside>
        )}
        {portal === "admin" && admin && (
          <aside ref={adminSidebar} id="admin-sidebar" className={"market-sidebar" + (mobileNav ? " is-open" : "")} aria-label="Menu quản trị">
            {adminSectionGroups.map((group) => (
              <div key={group.title || "home"} className={"market-sidebar-group" + (closedGroups.includes(group.title) ? " is-closed" : "")}>
                {group.title && <button type="button" className="market-sidebar-group-title" aria-expanded={!closedGroups.includes(group.title)} onClick={() => toggleGroup(group.title)}>
                  {group.title}<ChevronDown size={14} aria-hidden="true" />
                </button>}
                {group.items.map(([to, label, Icon]) => {
                  const active = adminMenuPath(location.pathname, location.search) === to;
                  return (
                    <Link key={to} to={to} title={collapsed ? label : undefined} className={active ? "active" : ""} aria-current={active ? "page" : undefined}>
                      <Icon size={18} aria-hidden="true" />
                      <span>{label}</span>
                    </Link>
                  );
                })}
              </div>
            ))}
            {collapseButton}
          </aside>
        )}
        {account && (
          <aside className="account-sidebar" aria-label="Điều hướng tài khoản">
            <div className="account-sidebar-head">
              <span className="account-sidebar-avatar"><User size={22} aria-hidden="true" /></span>
              <div>
                <h2>{ownProfile.data?.display_name || "Tài khoản của tôi"}</h2>
                {session && <Link to="/customer/profile"><Pencil size={12} aria-hidden="true" />Sửa hồ sơ</Link>}
              </div>
            </div>
            {([
              ["/customer/profile", "Hồ sơ của tôi", User],
              ["/customer/orders", "Đơn mua", Package],
              ["/customer/wallet", "Ví số dư", Wallet],
              ["/customer/favorites", "Yêu thích", ShoppingBag],
              ["/customer/addresses", "Sổ địa chỉ", MapPin],
              ["/customer/invitations", "Lời mời Store", Mail],
              ["/customer/store-applications", "Mở gian hàng", Store],
              ["/customer/settings", "Cài đặt", Settings],
              ["/change-password", "Đổi mật khẩu", Key],
            ] as const)
              .filter(
                ([path]) =>
                  !session ||
                  roles.includes("CUSTOMER") ||
                  path === "/customer/profile" ||
                  path === "/change-password",
              )
              .map(([path, label, Icon]) => (
                <NavLink to={path} key={path} end={path !== "/customer/orders"}
                  className={path === "/customer/orders" && location.pathname === "/customer/returns" ? "active" : undefined}>
                  <Icon size={18} aria-hidden="true" />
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
      <footer className="market-footer border-t border-slate-200 bg-white mt-16">
        <div className="market-width py-8 flex flex-wrap justify-between gap-4">
          <div>
            <strong>
              PBL6<span className="text-emerald-600">Market</span>
            </strong>
            <p className="text-xs text-slate-400 mt-2">
              Khám phá nhiều gian hàng. Theo dõi từng đơn hàng.
            </p>
          </div>
          {(!session || roles.includes("CUSTOMER")) && ([
            ["Đơn mua", [["/customer/orders", "Theo dõi đơn hàng"], ["/customer/returns", "Trả hàng, hoàn tiền"], ["/customer/wallet", "Ví số dư"]]],
            ["Tài khoản", [["/customer/addresses", "Sổ địa chỉ"], ["/customer/favorites", "Yêu thích"], ["/customer/settings", "Quyền riêng tư"]]],
            ["Bán hàng", [["/customer/store-applications", "Mở gian hàng"]]],
          ] as const).map(([title, links]) => (
            <div key={title} className="market-footer-column">
              <strong>{title}</strong>
              {links.map(([to, label]) => <Link key={to} to={to}>{label}</Link>)}
            </div>
          ))}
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
