import { useId, useState, type ReactNode } from "react";
import { Check, Info, Store, Ticket } from "lucide-react";

export interface TicketVoucher {
  code: string;
  discount_type: "FIXED" | "PERCENT";
  discount_value: number;
  max_discount_vnd?: number | null;
  min_goods_vnd?: number;
  starts_at?: string;
  ends_at: string;
  usage_limit?: number;
  per_customer_limit?: number;
}

/** 50.000 → "50k₫", 1.000.000 → "1tr₫"; amounts that do not round exactly stay in full. */
export function voucherMoney(value: number) {
  const short = value >= 1_000_000 && value % 100_000 === 0
    ? (value / 1_000_000).toLocaleString("vi-VN") + "tr"
    : value >= 1000 && value % 1000 === 0 ? value / 1000 + "k" : value.toLocaleString("vi-VN");
  return short + "₫";
}
export const voucherDate = (value: string) =>
  new Date(value).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", year: "numeric" }).replaceAll("/", ".");
const fullTime = (value: string) =>
  new Date(value).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

export const voucherTitle = (v: Pick<TicketVoucher, "discount_type" | "discount_value" | "max_discount_vnd">) =>
  "Giảm " + (v.discount_type === "PERCENT" ? v.discount_value + "%" : voucherMoney(v.discount_value)) +
  (v.discount_type === "PERCENT" && v.max_discount_vnd != null ? " Giảm tối đa " + voucherMoney(v.max_discount_vnd) : "");

/** Largest offer in a list, for "Voucher giảm đến 10%". Percent offers come first. */
export const bestOffer = (list: Pick<TicketVoucher, "discount_type" | "discount_value">[]) => {
  const top = (type: TicketVoucher["discount_type"]) => Math.max(0, ...list.filter(v => v.discount_type === type).map(v => v.discount_value));
  return top("PERCENT") ? top("PERCENT") + "%" : top("FIXED") ? voucherMoney(top("FIXED")) : "";
};

/** The last day is counted in hours. */
export function voucherExpiry(value: string) {
  const hours = Math.ceil((new Date(value).getTime() - Date.now()) / 3_600_000);
  return hours > 0 && hours <= 24 ? `Sắp hết hạn: Còn ${hours} giờ` : "HSD: " + voucherDate(value);
}

function TicketFace({ voucher, shop, terms }: { voucher: TicketVoucher; shop: boolean; terms?: ReactNode }) {
  return (
    <>
      <span className="voucher-ticket-side">
        <span className="voucher-ticket-mark">{shop ? <Store size={30} strokeWidth={1.5} aria-hidden="true" /> : <Ticket size={34} strokeWidth={1.5} aria-hidden="true" />}</span>
        <span>{shop ? "Shop" : "PBL6"}</span>
      </span>
      <span className="voucher-ticket-main">
        <strong>{voucherTitle(voucher)}</strong>
        <span>Đơn Tối Thiểu {voucherMoney(voucher.min_goods_vnd ?? 0)}</span>
        <small>{voucherExpiry(voucher.ends_at)}{terms}</small>
      </span>
    </>
  );
}

/** Ticket as the buyer sees it, without any action. */
export function VoucherTicketPreview({ voucher, shop }: { voucher: TicketVoucher; shop: boolean }) {
  return <div className="voucher-ticket is-preview"><div className="voucher-ticket-face"><TicketFace voucher={voucher} shop={shop} /></div></div>;
}

export function VoucherTicket({ voucher, shop, selected, best, disabled, reason, onToggle }: {
  voucher: TicketVoucher;
  shop: boolean;
  selected: boolean;
  best?: boolean;
  disabled: boolean;
  reason?: ReactNode;
  onToggle: () => void;
}) {
  const [open, setOpen] = useState(false);
  const terms = useId();
  return (
    <div className={"voucher-ticket" + (selected ? " is-selected" : "") + (reason && !selected ? " is-unavailable" : "")}>
      <div className="voucher-ticket-face">
        {/* The pick button covers the whole ticket; the terms link sits above it. */}
        <button type="button" className="voucher-ticket-pick" aria-label={"Mã " + voucher.code} aria-describedby={terms + "-note"}
          aria-pressed={selected} disabled={disabled} onClick={onToggle} />
        <TicketFace voucher={voucher} shop={shop} terms={
          <button type="button" className="voucher-ticket-terms" aria-label={"Điều kiện mã " + voucher.code} aria-expanded={open} aria-controls={terms}
            onClick={() => setOpen(value => !value)}>Điều Kiện</button>} />
        <span className="voucher-ticket-radio" aria-hidden="true">{selected && <Check size={12} strokeWidth={3} />}</span>
      </div>
      {!!voucher.per_customer_limit && voucher.per_customer_limit > 1 && <span className="voucher-ticket-count">x{voucher.per_customer_limit}</span>}
      {best && <span className="voucher-ticket-best">Lựa chọn tốt nhất</span>}
      <span id={terms + "-note"} className="sr-only">{voucherTitle(voucher)}, đơn tối thiểu {voucherMoney(voucher.min_goods_vnd ?? 0)}</span>
      {reason && <p className="voucher-ticket-reason"><Info size={14} aria-hidden="true" />{reason}</p>}
      <dl id={terms} hidden={!open}>
        <div><dt>Mã</dt><dd>{voucher.code}</dd></div>
        <div><dt>Hạn sử dụng mã</dt><dd>{voucher.starts_at ? fullTime(voucher.starts_at) + " - " : "Đến "}{fullTime(voucher.ends_at)}</dd></div>
        <div><dt>Sản phẩm</dt><dd>{shop ? "Tất cả sản phẩm của Shop" : "Tất cả sản phẩm trên PBL6"}</dd></div>
        {!!voucher.per_customer_limit && <div><dt>Lượt dùng</dt><dd>{voucher.per_customer_limit} lượt mỗi khách</dd></div>}
      </dl>
    </div>
  );
}
