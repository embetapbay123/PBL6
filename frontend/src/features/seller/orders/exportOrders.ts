import { orderPaymentLabel } from "../../../components/OrderListTools";
import { orderStatusWithCancellation } from "../../../components/OrderPresentation";
import { variantLabel } from "../../../components/variant-identity";
import { carrierNames, fullTime, orderCode, recipientName, type Order } from "./toShip";

// Quoted, and never read as a formula by a spreadsheet.
const cell = (value: string | number) =>
  typeof value === "number" ? String(value) : '"' + value.replace(/^(?=[=+\-@\t\r])/, "'").replace(/"/g, '""') + '"';
const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" ? (value as Record<string, unknown>) : {});

/** Saves the orders as a CSV file that opens in Excel. */
export function exportOrders(orders: Order[]) {
  const rows: Array<Array<string | number>> = [
    ["Mã đơn hàng", "Đặt lúc", "Trạng thái", "Người nhận", "Sản phẩm", "SKU", "Đơn vị vận chuyển", "Thanh toán", "Tiền hàng", "Voucher của Shop", "Voucher của sàn", "Phí giao hàng", "Người mua trả"],
    ...orders.map((order) => {
      const items = order.items ?? [], a = order.amounts;
      return [
        orderCode(order.id),
        order.created_at ? fullTime(order.created_at) : "",
        orderStatusWithCancellation(order),
        recipientName(order),
        items.map((item) => {
          const snapshot = record(item.product_snapshot), title = String(snapshot.title ?? "Sản phẩm");
          const variant = variantLabel(record(snapshot.variant_values), "", title);
          return title + (variant ? " (" + variant + ")" : "") + " x" + String(item.quantity ?? 1);
        }).join("; "),
        items.map((item) => String(item.sku_snapshot ?? "")).join("; "),
        carrierNames[order.shipping_mode ?? ""] ?? "",
        (order.payment_method === "COD" ? "COD" : "Trả trước") + " · " + orderPaymentLabel(order),
        a.goods_vnd, a.store_discount_vnd, a.platform_discount_vnd, a.shipping_vnd, a.payable_vnd,
      ];
    }),
  ];
  saveCsv("don-hang", rows);
}

/** Saves rows as a CSV file named with today's date; it opens in Excel. */
export function saveCsv(name: string, rows: Array<Array<string | number>>) {
  const url = URL.createObjectURL(new Blob(["\ufeff" + rows.map((row) => row.map(cell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name + "-" + new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }) + ".csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
