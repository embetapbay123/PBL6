import type { ReactNode, Ref } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { RefreshCw } from "lucide-react";

/*
 * One page frame for every Shop page (see docs/reviews/2026-12-15-ban-do-luong-va-doi-chieu-san.md, section 5):
 * title row with at most one main action, underlined tabs with counts, a one-row toolbar,
 * and a save bar that stays at the bottom of long forms.
 */

export function SellerPageHeader({
  title,
  description,
  back,
  actions,
  headingRef,
}: {
  title: ReactNode;
  description?: ReactNode;
  back?: { to: string; label: string };
  actions?: ReactNode;
  headingRef?: Ref<HTMLHeadingElement>;
}) {
  return (
    <header className="seller-page-header">
      {back && (
        <Link className="seller-page-back" to={back.to}>
          ← {back.label}
        </Link>
      )}
      <div className="seller-page-title-row">
        <div className="seller-page-title">
          <h1 ref={headingRef} tabIndex={headingRef ? -1 : undefined}>{title}</h1>
          {description && <p>{description}</p>}
        </div>
        {actions && <div className="seller-page-actions">{actions}</div>}
      </div>
    </header>
  );
}

/** A quiet refresh control for pages whose data does not update by itself. */
export function SellerRefreshButton({
  onClick,
  busy,
  label = "Làm mới",
}: {
  onClick: () => void;
  busy?: boolean;
  label?: string;
}) {
  return (
    <button type="button" className="seller-refresh-button ui-button ui-button-secondary" onClick={onClick} disabled={busy} aria-busy={busy || undefined}>
      <RefreshCw size={15} aria-hidden="true" className={busy ? "is-spinning" : undefined} />
      <span>{label}</span>
    </button>
  );
}

/** Returns, cancelled orders and failed deliveries sit side by side, as one group of after-sale work. */
export function SellerReturnNav() {
  const { pathname } = useLocation();
  const cancelled = pathname === "/seller/orders";
  return (
    <nav className="seller-return-nav" aria-label="Trả hàng, hủy đơn và giao không thành công">
      <NavLink to="/seller/after-sale">Tất cả</NavLink>
      <NavLink to="/seller/returns">Đơn Trả hàng Hoàn tiền</NavLink>
      <Link to="/seller/orders?status=CANCELLED" className={cancelled ? "active" : undefined} aria-current={cancelled ? "page" : undefined}>Đơn Hủy</Link>
      <NavLink to="/seller/delivery-returns">Đơn Giao hàng không thành công</NavLink>
    </nav>
  );
}

/** The same after-sale group for the whole platform. */
export function AdminReturnNav() {
  const tab = new URLSearchParams(useLocation().search).get("tab");
  return (
    <nav className="seller-return-nav" aria-label="Trả hàng, hủy đơn và giao không thành công">
      {[
        ["returns", "Đơn trả hàng/hoàn tiền"],
        ["orders&status=CANCELLED", "Đơn hủy"],
        ["delivery-returns", "Đơn giao hàng không thành công"],
      ].map(([value, label]) => (
        <Link key={value} to={"/admin?tab=" + value} className={tab === value ? "active" : undefined} aria-current={tab === value ? "page" : undefined}>
          {label}
        </Link>
      ))}
    </nav>
  );
}

export type SellerTab<T extends string> = { value: T; label: string; count?: number };

/** Underlined status tabs. The count is shown in brackets and read as part of the tab name. */
export function SellerTabs<T extends string>({
  label,
  items,
  value,
  onChange,
  variant = "tabs",
}: {
  label: string;
  items: ReadonlyArray<SellerTab<T>>;
  value: T;
  onChange: (value: T) => void;
  /** "chips" for a second, smaller filter row under the main tabs. */
  variant?: "tabs" | "chips";
}) {
  return (
    <nav className={variant === "chips" ? "seller-tabs seller-tabs-chips" : "seller-tabs"} aria-label={label}>
      {items.map((item) => (
        <button
          key={item.value}
          type="button"
          aria-pressed={item.value === value}
          onClick={() => onChange(item.value)}
        >
          {item.label}
          {item.count !== undefined && <span className="seller-tab-count"> ({item.count})</span>}
        </button>
      ))}
    </nav>
  );
}

/** Filters and search in one row; wraps only when the page is narrow. */
export function SellerToolbar({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <div className="seller-toolbar" role={label ? "group" : undefined} aria-label={label}>
      {children}
    </div>
  );
}

/** The single save area of a long form; stays visible at the bottom of the window. */
export function SellerSaveBar({ children, note }: { children: ReactNode; note?: ReactNode }) {
  return (
    <div className="seller-save-bar">
      <div className="seller-save-bar-note">{note}</div>
      <div className="seller-save-bar-actions">{children}</div>
    </div>
  );
}

/**
 * Short page switcher for the top of a long table ("2/5 ‹ ›"); the full pager stays at the bottom.
 * Renders nothing when everything fits on one page.
 */
export function SellerTopPager({
  page,
  size,
  total,
  onPage,
  disabled,
}: {
  page: number;
  size: number;
  total: number;
  onPage: (page: number) => void;
  disabled?: boolean;
}) {
  const pages = Math.ceil(total / size);
  if (pages <= 1) return null;
  return (
    <div className="seller-top-pager" role="group" aria-label="Chuyển trang ở đầu bảng">
      <span>
        <strong>{page}</strong>/{pages}
      </span>
      <button type="button" aria-label="Lùi trang" disabled={disabled || page <= 1} onClick={() => onPage(page - 1)}>
        ‹
      </button>
      <button type="button" aria-label="Tới trang kế" disabled={disabled || page >= pages} onClick={() => onPage(page + 1)}>
        ›
      </button>
    </div>
  );
}
