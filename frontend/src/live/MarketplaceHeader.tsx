import { CanDiscardChangesContext } from "../components/UnsavedChangesBoundary";
import { useQueryClient } from "@tanstack/react-query";
import { useChat } from "../chat/ChatProvider";
import { useContext, useEffect, useRef, useState, type FormEvent } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight,
  Bell,
  ChevronDown,
  Heart,
  Menu,
  Package,
  Search,
  ShieldCheck,
  ShoppingCart,
  Store,
  User,
  X,
  House,
  MessageSquare,
  LogOut,
} from "lucide-react";
import { useAuth } from "../api/auth-context";
import { callOperation } from "../api/operations";
const logoutNoticeKey = "pbl6_logout_unconfirmed";
const logoutNoticeEvent = "pbl6:logout-notice";
const logoutWarning =
  "Đã thoát trên trình duyệt này. Chưa xác nhận được việc thu hồi phiên trên máy chủ; hãy thử đăng nhập lại khi có mạng.";
function readLogoutNotice() {
  try {
    return sessionStorage.getItem(logoutNoticeKey) === "1";
  } catch {
    return false;
  }
}
function publishLogoutNotice(failed: boolean) {
  try {
    failed
      ? sessionStorage.setItem(logoutNoticeKey, "1")
      : sessionStorage.removeItem(logoutNoticeKey);
  } catch {
    /* The live event still provides feedback without storage. */
  }
  window.dispatchEvent(new CustomEvent(logoutNoticeEvent, { detail: failed }));
}
// Real catalogue terms, shown under the desktop search box.
const searchTerms = ["Áo thun", "Áo khoác", "Áo hoodie", "Đầm", "Balo", "Giày boot", "Ấm trà", "Tai nghe"];
export function MarketplaceHeader({children, crumb, crumbParent}: {children?: React.ReactNode; crumbParent?: {to: string; label: string}; /** Name of the open Shop page, shown after "Trang chủ" beside the logo. */ crumb?: string}) {
  const chat = useChat();
  const { session, logout, restoring } = useAuth(),
    location = useLocation(),
    navigate = useNavigate(),
    [menu, setMenu] = useState(false),
    [search, setSearch] = useState(""),
    [mobile, setMobile] = useState(false),
    root = useRef<HTMLDivElement>(null),
    headerRef = useRef<HTMLElement>(null),
    trigger = useRef<HTMLButtonElement>(null),
    composing = useRef(false);
  // A list page hands over its filters, so going back up lands on the same rows.
  const returnTo = (location.state as { returnTo?: unknown } | null)?.returnTo;
  const parentTo = !crumbParent ? ""
    : typeof returnTo === "string" && returnTo.split("?")[0] === crumbParent.to ? returnTo
    : crumbParent.to;
  const cache = useQueryClient(),
    canDiscard = useContext(CanDiscardChangesContext),
    leaving = useRef(false);
  const [signingOut, setSigningOut] = useState(false),
    [signOutError, setSignOutError] = useState(() =>
      readLogoutNotice() ? logoutWarning : "",
    );
  useEffect(() => {
    const show = (failed: boolean) => {
      setSignOutError(failed ? logoutWarning : "");
      if (failed) setMenu(true);
    };
    const listen = (event: Event) =>
      show((event as CustomEvent<boolean>).detail);
    show(readLogoutNotice());
    window.addEventListener(logoutNoticeEvent, listen);
    return () => window.removeEventListener(logoutNoticeEvent, listen);
  }, []);
  useEffect(() => {
    if (session) publishLogoutNotice(false);
  }, [session?.context?.user_id]);
  async function signOut() {
    if (leaving.current || !canDiscard()) return;
    leaving.current = true;
    setSigningOut(true);
    publishLogoutNotice(false);
    try {
      await logout();
      setMenu(false);
      navigate("/", { replace: true });
    } catch {
      publishLogoutNotice(true);
    } finally {
      cache.clear();
      leaving.current = false;
      setSigningOut(false);
    }
  }
  const roles = session?.context?.roles ?? [],
    customer = roles.includes("CUSTOMER"),
    merchant = roles.some((role) => ["STORE_OWNER", "SELLER"].includes(role)),
    admin = roles.includes("ADMIN"),
    portal = /^\/(seller|admin)(\/|$)/.test(location.pathname),
    // Cart and checkout use the short white header with the step name beside the logo.
    step = location.pathname === "/cart" ? "Giỏ hàng" : /^\/checkout(\/|$)/.test(location.pathname) ? "Thanh toán" : "",
    sellerPortal = merchant && /^\/seller(\/|$)/.test(location.pathname),
    adminPortal = admin && /^\/admin(\/|$)/.test(location.pathname),
    // Shop and admin pages share one white header: logo, page trail, account.
    workspace = sellerPortal || adminPortal,
    home = adminPortal ? "/admin" : "/seller";
  const ownStore = useQuery({
    queryKey: ["own-store"],
    enabled: sellerPortal,
    staleTime: 60000,
    queryFn: () => callOperation("getOwnStore"),
  });
  // D-67: Store replies the customer has not opened yet; shares the chat center's cache entry.
  const storeChats = useQuery({
    queryKey: ["conversations", "CUSTOMER", 1, "", false],
    enabled: customer,
    refetchInterval: 30000,
    queryFn: () => callOperation("listOwnConversations", { query: { page: 1, size: 20 } }),
  });
  const chatUnread = storeChats.data?.unread_total ?? 0;
  const cart = useQuery({
    queryKey: ["cart-summary"],
    enabled: customer,
    queryFn: () =>
      callOperation("listCartItems", { query: { page: 1, size: 1 } }),
    staleTime: 30000,
  });
  const notifications = useQuery({
    queryKey: ["notifications", "header"],
    enabled: customer,
    staleTime: 15000,
    refetchInterval: 30000,
    queryFn: () =>
      callOperation("listNotifications", { query: { page: 1, size: 1 } }),
  });
  useEffect(() => {
    setMenu(false);
    setMobile(false);
    setSearch(location.pathname === "/" ? new URLSearchParams(location.search).get("q") ?? "" : "");
  }, [location.pathname, location.search]);
  useEffect(() => {
    if (!menu) return;
    const down = (event: PointerEvent) => {
        if (!root.current?.contains(event.target as Node)) setMenu(false);
      },
      key = (event: KeyboardEvent) => {
        if (event.key === "Escape") {
          setMenu(false);
          trigger.current?.focus();
        }
      };
    document.addEventListener("pointerdown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("keydown", key);
    };
  }, [menu]);
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!composing.current)
      navigate("/?q=" + encodeURIComponent(search.trim()));
  }
  // The header stays on screen while scrolling. Publish its height so anything scrolled
  // into view (links to #reviews, focused buttons) stops below it instead of under it.
  useEffect(() => {
    const header = headerRef.current;
    if (!header || typeof ResizeObserver === "undefined") return;
    const root = document.documentElement;
    const publish = () => root.style.setProperty("--sticky-header-height", header.offsetHeight + "px");
    publish();
    const observer = new ResizeObserver(publish);
    observer.observe(header);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--sticky-header-height");
    };
  }, []);
  return (
    <>
      <a className="skip-link" href="#main-content">
        Đến nội dung chính
      </a>
      <header
        ref={headerRef}
        className={
          "commerce-header" + (portal ? " commerce-workspace-header" : "") + (step ? " commerce-step-header" : "") + (workspace ? " seller-header" : "")
        }
      >
        {!workspace && <div className="commerce-utility">
          <div className="market-width">
            <span>
              {import.meta.env.VITE_DEMO_LOGIN_ENABLED === "1"
                ? "PBL6 Market · Bản trải nghiệm với dữ liệu mẫu"
                : "PBL6 · Marketplace"}
            </span>
            <div>
              {merchant ? (
                <Link to="/seller">Kênh người bán</Link>
              ) : (!session || customer) && (
                <Link to="/customer/store-applications">
                  Bán hàng cùng PBL6
                </Link>
              )}
              {admin && <Link to="/admin">Quản trị hệ thống</Link>}
              {(!session || customer) && <Link to="/customer/orders">Theo dõi đơn hàng</Link>}
            </div>
          </div>
        </div>}
        <div className="market-width commerce-header-main">
          <Link to="/" className="commerce-brand" aria-label="Trang chủ PBL6">
            <span className="commerce-brand-mark">P6</span>
            <strong>
              PBL6<span> Market</span>
            </strong>
          </Link>
          {step && <span className="commerce-step-name" aria-hidden="true">{step}</span>}
          {sellerPortal && (
            <div className="seller-header-context">
              <span>Kênh người bán</span>
              <strong>{ownStore.data?.name ?? "Gian hàng của bạn"}</strong>
            </div>
          )}
          {workspace && crumb && (
            <nav className="seller-header-crumbs" aria-label="Vị trí trang">
              {(adminPortal ? crumb === "Tổng quan" : /^\/seller\/?$/.test(location.pathname)) ? <span aria-current="page">Trang chủ</span> : <>
              <Link to={home}>Trang chủ</Link>
              <ChevronRight size={14} aria-hidden="true" />
              {crumbParent && <><Link to={parentTo}>{crumbParent.label}</Link><ChevronRight size={14} aria-hidden="true" /></>}
              <span aria-current="page">{crumb}</span></>}
            </nav>
          )}
          {!portal && (
            <form
              className="commerce-global-search"
              role="search"
              onSubmit={submit}
            >
              <Search size={20} />
              <input
                aria-label="Tìm kiếm toàn sàn"
                type="search"
                placeholder="Tìm kiếm sản phẩm trên toàn sàn…"
                maxLength={200}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                onCompositionStart={() => {
                  composing.current = true;
                }}
                onCompositionEnd={() => {
                  composing.current = false;
                }}
              />
              <button aria-label="Tìm toàn sàn" type="submit">
                <Search size={18} aria-hidden="true" />
              </button>
            </form>
          )}
          {!portal && !step && (
            <nav className="commerce-search-terms" aria-label="Gợi ý tìm kiếm">
              {searchTerms.map((term) => (
                <Link key={term} to={"/?q=" + encodeURIComponent(term)}>{term}</Link>
              ))}
            </nav>
          )}
          <div className="commerce-header-actions">
            {workspace && (
              <Link className="seller-header-link" to="/">
                Về trang mua sắm
              </Link>
            )}
            {!portal && (!session || customer) && (
              <>
                <Link
                  className="header-icon"
                  to="/customer/notifications"
                  aria-label={
                    notifications.data?.unread
                      ? "Thông báo, " + notifications.data.unread + " chưa đọc"
                      : "Thông báo"
                  }
                >
                  <Bell size={22} />
                  <span className="header-icon-label" aria-hidden="true">Thông báo</span>
                  {!!notifications.data?.unread && (
                    <b className="header-notification-badge" aria-hidden="true">
                      {notifications.data.unread > 99
                        ? "99+"
                        : notifications.data.unread}
                    </b>
                  )}
                </Link>
                <Link
                  className="header-icon header-cart"
                  to="/cart"
                  aria-label="Giỏ hàng"
                >
                  <ShoppingCart size={23} />
                  {!!cart.data?.total && (
                    <b>{cart.data.total > 99 ? "99+" : cart.data.total}</b>
                  )}
                </Link>
                {!/^\/customer\/messages(\/|$)/.test(location.pathname) && (
                  <button
                    className="header-icon market-header-chat"
                    data-chat-opener
                    disabled={restoring}
                    type="button"
                    aria-label={
                      chat.ui.status === "minimized"
                        ? "Khôi phục chat"
                        : "Mở chat"
                    }
                    title={
                      restoring ? "Đang khôi phục phiên đăng nhập…" : "Chat"
                    }
                    aria-controls="chat-center-dialog"
                    aria-expanded={chat.ui.status === "open"}
                    onClick={() => chat.openChat()}
                  >
                    <MessageSquare size={22} />
                    <span className="header-icon-label" aria-hidden="true">Tin nhắn</span>
                    {chatUnread > 0 && <b aria-label={chatUnread + " tin nhắn chưa đọc"}>{chatUnread > 99 ? "99+" : chatUnread}</b>}
                  </button>
                )}
              </>
            )}
            {children}
            {sellerPortal && <span className="seller-header-shop"><Store size={16} aria-hidden="true" />{ownStore.data?.name ?? "Gian hàng của bạn"}</span>}
            {adminPortal && <span className="seller-header-shop"><ShieldCheck size={16} aria-hidden="true" />Quản trị sàn</span>}
            <div ref={root} className="account-menu">
              <button
                ref={trigger}
                className="account-trigger"
                aria-label="Menu tài khoản"
                aria-expanded={menu}
                aria-controls="account-dropdown"
                onClick={() => setMenu(!menu)}
              >
                <User size={22} />
                <span>{session ? "Tài khoản" : "Đăng nhập"}</span>
                <ChevronDown size={14} />
              </button>
              {menu && (
                <nav
                  id="account-dropdown"
                  className="account-dropdown"
                  aria-label="Menu tài khoản"
                >
                  {!session && <strong>Chào mừng đến PBL6</strong>}
                  {!session ? (
                    <>
                      <Link to="/login" data-testid="account-link">
                        Đăng nhập
                      </Link>
                      <Link to="/register">Đăng ký</Link>
                    </>
                  ) : (
                    <>
                      <Link to="/profile">Tài khoản của tôi</Link>
                      {customer && (
                        <>
                          <Link to="/customer/orders">Đơn hàng</Link>
                          <Link to="/customer/wallet">Ví số dư</Link>
                          <Link to="/customer/favorites">Yêu thích</Link>
                          <Link to="/customer/addresses">Sổ địa chỉ</Link>
                        </>
                      )}
                    </>
                  )}
                  {merchant && <Link to="/seller">Kênh người bán</Link>}
                  {admin && <Link to="/admin">Admin Portal</Link>}
                  {session && (
                    <div className="account-menu-footer">
                      <button
                        type="button"
                        className="account-signout"
                        disabled={signingOut}
                        onClick={() => void signOut()}
                      >
                        <LogOut size={16} aria-hidden="true" />
                        {signingOut ? "Đang đăng xuất…" : "Đăng xuất"}
                      </button>
                    </div>
                  )}
                  {signOutError && (
                    <p className="account-menu-error" role="alert">
                      {signOutError}
                    </p>
                  )}
                </nav>
              )}
            </div>
            {!portal && <button
              className="market-menu-toggle"
              aria-label={mobile ? "Đóng menu" : "Mở menu"}
              aria-expanded={mobile}
              onClick={() => setMobile(!mobile)}
            >
              {mobile ? <X /> : <Menu />}
            </button>}
          </div>
        </div>
        {!portal && (location.pathname === "/" || location.state?.marketNavigation || mobile) && (
          <nav
            className={
              "market-width market-navigation" + (mobile ? " mobile-open" : "")
            }
            aria-label="Điều hướng chính"
          >
            <NavLink to="/" end>
              Sản phẩm
            </NavLink>
            <Link to="/#danh-muc">Danh mục ngành hàng</Link>
            <NavLink to="/customer/favorites" state={{ marketNavigation: true }}>Sản phẩm đã lưu</NavLink>
            <div className="market-portal-links">
              {admin && (
                <Link to="/admin">
                  <ShieldCheck size={16} />
                  Quản trị
                </Link>
              )}
              {merchant && (
                <Link
                  state={{ marketNavigation: true }}
                  className="navigation-sell"
                  to="/seller"
                >
                  <Store size={17} />
                  Kênh người bán
                </Link>
              )}
            </div>
          </nav>
        )}
        {portal && !workspace && (
          <div className="market-width commerce-back">
            <Link to="/">← Về trang mua sắm</Link>
            <span>
              {location.pathname.startsWith("/admin")
                ? "KHÔNG GIAN QUẢN TRỊ"
                : "KÊNH NGƯỜI BÁN"}
            </span>
          </div>
        )}
      </header>
      {!portal && (
        <nav
          className="market-mobile-dock"
          aria-label="Điều hướng nhanh trên điện thoại"
        >
          <NavLink to="/" end>
            <House />
            Khám phá
          </NavLink>
          <NavLink to="/customer/favorites" aria-label="Danh sách yêu thích">
            <Heart />
            Đã lưu
          </NavLink>
          <NavLink to="/cart" aria-label="Mở giỏ hàng">
            <ShoppingCart />
            Giỏ hàng
          </NavLink>
          {(!session || customer) &&
          !location.pathname.startsWith("/customer/messages") ? (
            <button
              type="button"
              data-chat-opener
              disabled={restoring}
              aria-label={
                chat.ui.status === "minimized" ? "Khôi phục chat" : "Mở chat"
              }
              aria-controls="chat-center-dialog"
              aria-expanded={chat.ui.status === "open"}
              onClick={() => chat.openChat()}
            >
              <MessageSquare />
              Chat
              {chat.ui.status === "minimized" && (
                <span className="sr-only">Có hội thoại đang thu nhỏ</span>
              )}
            </button>
          ) : (
            <NavLink to="/customer/messages">
              <MessageSquare />
              Tin nhắn
            </NavLink>
          )}
          <NavLink to="/customer/profile" aria-label="Hồ sơ của tôi">
            <User />
            Cá nhân
          </NavLink>
        </nav>
      )}
    </>
  );
}
