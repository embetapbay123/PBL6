import { useState } from "react";
import { Printer } from "lucide-react";
import type { OperationOutputs } from "../api/operations.generated";
import { variantLabel } from "./variant-identity";
import { Button } from "./ui/Button";
import { code128Svg } from "./code128";
import { qrSvg } from "./qr";
import { codToCollect } from "./order-actions";

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const text = (value: unknown) => (typeof value === "string" ? value : "");
export const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

function maskPhone(val: string) {
  const p = val.trim();
  if (p.length < 7) return p;
  return p.slice(0, 3) + "*****" + p.slice(-3);
}

/** One parcel to print. Only offered once the carrier has given a tracking code. */
export type PackingSlip = {
  order: OperationOutputs["getOwnOrder"];
  trackingCode: string;
  /** "Name, phone, address" of the pickup location, as booked. */
  pickupLabel?: string;
};

function slipHtml({ order, trackingCode, pickupLabel = "" }: PackingSlip) {
  const [senderName, ...sender] = pickupLabel.split(", ");
  const cod = codToCollect(order);
  const address = record(order.address_snapshot);
  const parts = ["line1", "ward", "district", "city"]
    .map((key) => text(address[key]))
    .filter(Boolean);
  const recipientPhone = text(address.phone) ? maskPhone(text(address.phone)) : "";
  const recipientName = text(address.recipient_name) || "Khách hàng";
  const recipientAddress = parts.join(", ") || "Địa chỉ mặc định theo đơn hàng";

  const items = order.items ?? [];
  const units = items.reduce((sum, item) => sum + (typeof item.quantity === "number" ? item.quantity : 1), 0);
  const itemsHtml = items.map((item) => {
    const snapshot = record(item.product_snapshot);
    const variant = variantLabel(record(snapshot.variant_values), text(snapshot.variant_title));
    return `<li>${escapeHtml([text(snapshot.title) || "Sản phẩm", variant].filter(Boolean).join(" - "))}, SL: ${item.quantity ?? 1}</li>`;
  }).join("");

  const isClosedOrder = order.status === "CANCELLED" || order.status === "EXPIRED";
  const isPrepaidConfirmed =
    order.payment_status === "SUCCEEDED" || order.amounts.payable_vnd <= 0;
  // What the driver collects, and why it is not the order total when it differs.
  const [amount, amountNote] =
    cod > 0 ? [cod.toLocaleString("vi-VN") + " VND", "Thu hộ (COD)"]
      : isClosedOrder ? ["KHÔNG GIAO", "Đơn đã hủy / hết hạn"]
        : order.payment_status === "REFUNDED" ? ["0 VND", "Đơn đã hoàn tiền, dừng giao"]
          : isPrepaidConfirmed ? ["0 VND", "Đã thanh toán trước, không thu tiền"]
            : ["KIỂM TRA", "Chưa hoàn tất thanh toán, kiểm tra trước khi giao"];
  const placed = order.created_at ? new Date(order.created_at) : undefined;
  const zone = { timeZone: "Asia/Ho_Chi_Minh" } as const;
  return `  <div class="awb-container">
    <div class="awb-top">
      <div class="awb-brand"><strong>PBL6 Market</strong><span>PBL6 Delivery · Tiêu chuẩn</span></div>
      <dl>
        <div><dt>Mã vận đơn:</dt><dd class="awb-tracking-code">${escapeHtml(trackingCode)}</dd></div>
        <div><dt>Mã đơn hàng:</dt><dd>${escapeHtml(order.id.slice(-8).toUpperCase())}</dd></div>
      </dl>
    </div>
    <div class="awb-route">
      <div><strong>Từ:</strong><p>${escapeHtml(senderName || "Shop trên PBL6 Market")}</p><p>${escapeHtml(sender.join(", ") || "Theo địa chỉ lấy hàng của Shop")}</p></div>
      <div><strong>Đến:</strong><p>${escapeHtml(recipientName)}</p><p>${escapeHtml(recipientAddress)}</p>${recipientPhone ? `<p>SĐT: ${escapeHtml(recipientPhone)}</p>` : ""}</div>
    </div>
    <div class="awb-barcode">${code128Svg(trackingCode)}</div>
    <div class="awb-goods">
      <div>
        <strong>Nội dung hàng (Tổng SL sản phẩm: ${units})</strong>
        <ol>${itemsHtml || "<li>Chưa có dữ liệu món</li>"}</ol>
        <em>Kiểm tra tên sản phẩm và đối chiếu Mã vận đơn/Mã đơn hàng trước khi nhận hàng.</em>
      </div>
      <div>
        <div class="awb-qr">${qrSvg(trackingCode)}</div>
        <div class="awb-date"><span>Ngày đặt hàng:</span>${placed ? `<strong>${placed.toLocaleDateString("vi-VN", { ...zone, day: "2-digit", month: "2-digit", year: "numeric" }).replace(/\//g, "-")}<br />${placed.toLocaleTimeString("vi-VN", { ...zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}</strong>` : ""}</div>
      </div>
    </div>
    <div class="awb-money">
      <div><span>Tiền thu Người nhận:</span><strong>${escapeHtml(amount)}</strong><span>${escapeHtml(amountNote)}</span></div>
      <div class="awb-sign"><strong>Chữ ký người nhận</strong><span>Xác nhận hàng nguyên vẹn, không móp/méo, bể/vỡ</span></div>
    </div>
    <p class="awb-guide"><strong>Chỉ dẫn giao hàng:</strong> Cho xem hàng, không cho thử.</p>
  </div>`;
}

const slipCss = `
    @page { size: A5 portrait; margin: 6mm; }
    * { box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; font-size: 11px; line-height: 1.35; color: #111; margin: 0; padding: 10px; }
    .awb-container { display: flex; flex-direction: column; max-width: 514px; min-height: 730px; margin: 0 auto; border: 2px solid #000; background: #fff; }
    .awb-container + .awb-container { break-before: page; margin-top: 10px; }
    .awb-container p, .awb-container dl, .awb-container dd { margin: 0; }
    .awb-container > * + * { border-top: 1px dashed #000; }
    .awb-top { display: grid; grid-template-columns: auto 1fr; gap: 16px; align-items: center; min-height: 76px; padding: 8px 10px; }
    .awb-brand strong { display: block; font-size: 18px; line-height: 24px; }
    .awb-brand span { font-size: 11px; }
    .awb-top dl > div { display: flex; gap: 6px; line-height: 18px; }
    .awb-top dt { flex: none; width: 70px; }
    .awb-top dd { overflow-wrap: anywhere; font-weight: 700; }
    .awb-top dd.awb-tracking-code { font-size: 10.5px; }
    .awb-route { display: grid; grid-template-columns: 1fr 1fr; min-height: 116px; font-size: 12px; }
    .awb-route > div { padding: 6px 10px; }
    .awb-route > div + div { border-left: 1px dashed #000; }
    .awb-barcode { padding: 10px 0; text-align: center; }
    .awb-barcode svg { display: block; margin: 0 auto; }
    .awb-goods { display: grid; flex: 1; grid-template-columns: 1fr 142px; min-height: 230px; }
    .awb-goods > div { display: flex; flex-direction: column; padding: 6px 10px; }
    .awb-goods > div + div { padding: 0; border-left: 1px dashed #000; }
    .awb-goods ol { flex: 1; margin: 4px 0; padding-left: 16px; }
    .awb-goods em { font-size: 9px; }
    .awb-qr svg { display: block; width: 141px; height: 141px; }
    .awb-date { flex: 1; padding: 6px 8px; border-top: 1px dashed #000; text-align: center; }
    .awb-date span { display: block; margin-bottom: 4px; text-align: left; }
    .awb-date strong { font-size: 16px; line-height: 20px; }
    .awb-money { display: grid; grid-template-columns: 1fr 1fr; align-items: stretch; min-height: 104px; }
    .awb-money > div { display: grid; align-content: space-between; padding: 6px 10px; }
    .awb-money > div:first-child > strong { font-size: 24px; line-height: 32px; text-align: center; }
    .awb-money > div:first-child > span:last-child { font-size: 10px; text-align: center; }
    .awb-money > .awb-sign { align-content: start; margin: 6px 10px 6px 0; padding: 4px 8px; border: 1px solid #777; text-align: center; }
    .awb-sign span { font-size: 10px; }
    .awb-container > .awb-guide { padding: 0 10px 8px; border-top: 0; }
`;

/** Prints one A5 page per parcel from a hidden frame. Returns what went wrong, if anything. */
export function printPackingSlips(slips: PackingSlip[]): string | undefined {
  return printPage(
    "Phiếu gửi hàng AWB · " + (slips.length === 1 ? slips[0].trackingCode : slips.length + " kiện"),
    slipCss,
    slips.map(slipHtml).join("\n"),
  );
}

/** Prints a page of our own from a hidden frame. `body` must already be escaped. Returns what went wrong. */
export function printPage(title: string, css: string, body: string): string | undefined {
  document.querySelector("iframe[data-packing-slips]")?.remove();
  const frame = document.createElement("iframe");
  frame.dataset.packingSlips = "";
  frame.title = title;
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;left:-10000px;top:0;width:800px;height:1000px;border:0";
  document.body.append(frame);
  const view = frame.contentWindow,
    doc = frame.contentDocument;
  if (!view || !doc) {
    frame.remove();
    return "Không mở được bản in. Hãy thử lại hoặc dùng danh sách lấy hàng.";
  }
  doc.open();
  doc.write(`<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
${css}
  </style>
</head>
<body>
${body}
</body>
</html>`);
  doc.close();
  view.addEventListener("afterprint", () => frame.remove(), { once: true });
  try {
    view.focus();
    view.print();
  } catch {
    frame.remove();
    return "Trình duyệt chưa mở được hộp in. Hãy thử lại.";
  }
}

export function PrintPackingSlip(slip: PackingSlip) {
  const [error, setError] = useState<string>();
  return (
    <div className="packing-print-action">
      <Button variant="secondary" onClick={() => setError(printPackingSlips([slip]))}>
        <Printer size={16} aria-hidden="true" />
        In phiếu giao
      </Button>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
