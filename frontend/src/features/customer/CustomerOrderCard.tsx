import type { ReactNode } from "react";
import { Truck } from "lucide-react";

export function CustomerOrderCard({
  heading,
  status,
  statusCode,
  amount,
  amountLabel,
  children,
  note,
  actions,
  shipping,
}: {
  heading: ReactNode;
  status: string;
  statusCode: string;
  amount: number;
  amountLabel: string;
  children?: ReactNode;
  note?: ReactNode;
  actions: ReactNode;
  /** Where the parcel is, shown next to the status. */
  shipping?: string;
}) {
  return (
    <article className="boot-card order-history-card">
      <div className="order-history-header">
        <div className="order-header-store-section">{heading}</div>
        <div className="order-header-status-section">
          {shipping && <span className="order-shipping-line"><Truck size={16} aria-hidden="true" />{shipping}</span>}
          <span className={`order-status-tag status-${statusCode.toLowerCase()}`}>{status}</span>
        </div>
      </div>
      {children}
      <div className="order-history-summary">
      <div className="order-history-total-row">
        <span className="order-total-label">{amountLabel}:</span>
        <span className="order-total-price-highlight">
          {amount.toLocaleString("vi-VN")}<span className="order-currency">₫</span>
        </span>
      </div>
      <div className="order-history-footer">
        <div className="order-footer-microcopy">{note}</div>
        <div className="order-footer-actions">{actions}</div>
      </div>
      </div>
    </article>
  );
}
