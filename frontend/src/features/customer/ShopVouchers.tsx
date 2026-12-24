import { useId, useState } from "react";
import { bestOffer, voucherDate, voucherMoney, VoucherTicketPreview, type TicketVoucher } from "../../components/VoucherTicket";

type Offer = TicketVoucher & { id?: string };
const short = (v: Offer) => "Giảm " + bestOffer([v]);

/** Chips beside "Mã Giảm Giá Của Shop"; pointing, focusing or pressing shows the full tickets. */
export function ShopVoucherChips({ vouchers }: { vouchers: Offer[] }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="shop-voucher-chips" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}
      onKeyDown={event => { if (event.key === "Escape") setOpen(false); }}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
      <button type="button" aria-expanded={open} aria-controls={id} aria-label="Xem mã giảm giá của Shop"
        onFocus={() => setOpen(true)} onClick={() => setOpen(true)}>
        {vouchers.slice(0, 4).map(v => <span key={v.id ?? v.code}>{short(v)}</span>)}
      </button>
      <div id={id} className="shop-voucher-popover" hidden={!open}>
        <strong>Mã giảm giá của Shop</strong>
        <p>Chọn mã trong giỏ hàng hoặc khi thanh toán.</p>
        <div>{vouchers.map(v => <VoucherTicketPreview key={v.id ?? v.code} voucher={v} shop />)}</div>
      </div>
    </div>
  );
}

/** Tall coupons above the Shop's other products. */
export function ShopVoucherColumn({ vouchers }: { vouchers: Offer[] }) {
  const [all, setAll] = useState(false);
  if (!vouchers.length) return null;
  return (
    <section className="shop-voucher-column" aria-label="Mã giảm giá của Shop">
      <h3>Mã giảm giá của Shop</h3>
      <ul>
        {(all ? vouchers : vouchers.slice(0, 3)).map(v => <li key={v.id ?? v.code}>
          <strong>{short(v)}</strong>
          <span>Đơn Tối Thiểu {voucherMoney(v.min_goods_vnd ?? 0)}{v.discount_type === "PERCENT" && v.max_discount_vnd != null && " · Giảm tối đa " + voucherMoney(v.max_discount_vnd)}</span>
          <code>{v.code}</code>
          <small>HSD: {voucherDate(v.ends_at)}</small>
        </li>)}
      </ul>
      {!all && vouchers.length > 3 && <button type="button" onClick={() => setAll(true)}>Xem tất cả</button>}
    </section>
  );
}
