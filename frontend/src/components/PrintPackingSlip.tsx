import { useEffect, useRef, useState } from "react";
import { Printer } from "lucide-react";
import type { OperationOutputs } from "../api/operations.generated";
import { variantLabel } from "./variant-identity";
import { Button } from "./ui/Button";
import { paymentMethodLabel, paymentStatusLabel } from "./OrderListTools";
import { codToCollect } from "./order-actions";

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const text = (value: unknown) => (typeof value === "string" ? value : "");
const escapeHtml = (value: string) =>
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

function generateBarcodeSvg(seed: string): string {
  const code = (seed.replace(/[^a-zA-Z0-9]/g, "") + "PBL6").toUpperCase().slice(0, 16);
  let x = 8;
  const bars: string[] = [];
  bars.push(`<rect x="${x}" y="0" width="2" height="42" fill="#000"/>`); x += 4;
  bars.push(`<rect x="${x}" y="0" width="1" height="42" fill="#000"/>`); x += 3;
  bars.push(`<rect x="${x}" y="0" width="2" height="42" fill="#000"/>`); x += 5;
  for (let i = 0; i < code.length; i++) {
    const c = code.charCodeAt(i);
    const w1 = (c % 3) + 1;
    const w2 = ((c >> 1) % 2) + 1;
    bars.push(`<rect x="${x}" y="0" width="${w1}" height="38" fill="#000"/>`);
    x += w1 + 2;
    bars.push(`<rect x="${x}" y="0" width="${w2}" height="38" fill="#000"/>`);
    x += w2 + 2;
  }
  bars.push(`<rect x="${x}" y="0" width="2" height="42" fill="#000"/>`); x += 4;
  bars.push(`<rect x="${x}" y="0" width="1" height="42" fill="#000"/>`); x += 3;
  bars.push(`<rect x="${x}" y="0" width="2" height="42" fill="#000"/>`); x += 6;
  return `<svg width="${x + 8}" height="42" viewBox="0 0 ${x + 8} 42" xmlns="http://www.w3.org/2000/svg" style="display:inline-block">${bars.join("")}</svg>`;
}

export function PrintPackingSlip({
  order,
  trackingCode,
}: {
  order: OperationOutputs["getOwnOrder"];
  /** The carrier's tracking code; the AWB is only offered once a parcel is booked. */
  trackingCode: string;
}) {
  const frame = useRef<HTMLIFrameElement | null>(null),
    [error, setError] = useState("");
  useEffect(
    () => () => {
      frame.current?.remove();
    },
    [],
  );
  function print() {
    setError("");
    frame.current?.remove();
    const element = document.createElement("iframe");
    element.title = "Phiếu gửi hàng AWB";
    element.setAttribute("aria-hidden", "true");
    element.style.cssText =
      "position:fixed;left:-10000px;top:0;width:800px;height:1000px;border:0";
    document.body.append(element);
    frame.current = element;
    const view = element.contentWindow,
      doc = element.contentDocument;
    if (!view || !doc) {
      setError(
        "Không mở được bản in. Hãy thử lại hoặc dùng danh sách lấy hàng.",
      );
      element.remove();
      return;
    }

    const cod = codToCollect(order);
    const address = record(order.address_snapshot);
    const parts = ["line1", "ward", "district", "city"]
      .map((key) => text(address[key]))
      .filter(Boolean);
    const recipientPhone = text(address.phone) ? maskPhone(text(address.phone)) : "";
    const recipientName = text(address.recipient_name) || "Khách hàng";
    const recipientAddress = parts.join(", ") || "Địa chỉ mặc định theo đơn hàng";

    const rowsHtml = (order.items ?? []).map((item, idx) => {
      const snapshot = record(item.product_snapshot);
      const title = (text(snapshot.title) || "Sản phẩm") + " · " + variantLabel(
        record(snapshot.variant_values),
        text(snapshot.variant_title) || "Phân loại tiêu chuẩn",
      );
      const sku = text(item.sku_snapshot) || "N/A";
      const qty = item.quantity ?? 1;
      return `<tr>
        <td style="text-align:center;width:28px">${idx + 1}</td>
        <td><strong>${escapeHtml(title)}</strong></td>
        <td style="font-family:monospace;font-size:10px">${escapeHtml(sku)}</td>
        <td style="text-align:center;font-weight:700;width:40px">${qty}</td>
      </tr>`;
    }).join("");

    const barcodeSvg = generateBarcodeSvg(trackingCode);

    const isClosedOrder = order.status === "CANCELLED" || order.status === "EXPIRED";
    const isPrepaidConfirmed =
      !isClosedOrder &&
      order.payment_status !== "REFUNDED" &&
      (order.payment_status === "SUCCEEDED" || order.amounts.payable_vnd <= 0);
    const amountBox =
      cod > 0
        ? {
            bg: "#fef2f2",
            border: "#dc2626",
            titleColor: "#991b1b",
            amountColor: "#dc2626",
            title: "Tiền thu người nhận (COD)",
            amount: `${cod.toLocaleString("vi-VN")} ₫`,
          }
        : isClosedOrder
          ? {
              bg: "#f8fafc",
              border: "#64748b",
              titleColor: "#334155",
              amountColor: "#334155",
              title: "Đơn đã hủy / hết hạn",
              amount: "Không giao hàng",
            }
          : order.payment_status === "REFUNDED"
            ? {
                bg: "#fef2f2",
                border: "#b91c1c",
                titleColor: "#991b1b",
                amountColor: "#b91c1c",
                title: "Đơn đã hoàn tiền",
                amount: "0 ₫ (Dừng thu tiền)",
              }
            : isPrepaidConfirmed
              ? {
                  bg: "#f0fdf4",
                  border: "#16a34a",
                  titleColor: "#166534",
                  amountColor: "#166534",
                  title: "Đã thanh toán trước",
                  amount: "0 ₫ (KHÔNG THU TIỀN)",
                }
              : {
                  bg: "#fffbeb",
                  border: "#d97706",
                  titleColor: "#92400e",
                  amountColor: "#b45309",
                  title: "Chưa hoàn tất thanh toán trước",
                  amount: "Kiểm tra thanh toán trước khi giao",
                };

    const htmlContent = `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <title>Phiếu gửi hàng AWB · ${escapeHtml(trackingCode)}</title>
  <style>
    @page { size: A5 portrait; margin: 6mm; }
    * { box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; font-size: 11px; line-height: 1.35; color: #111; margin: 0; padding: 10px; }
    .awb-container { border: 2px solid #000; padding: 10px; max-width: 540px; margin: 0 auto; background: #fff; }
    .awb-header { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #000; padding-bottom: 6px; margin-bottom: 6px; }
    .awb-brand { font-size: 16px; font-weight: 900; text-transform: uppercase; letter-spacing: 0.5px; }
    .awb-carrier { font-size: 11px; font-weight: 800; background: #000; color: #fff; padding: 3px 8px; border-radius: 3px; letter-spacing: 0.5px; }
    .awb-barcode-zone { text-align: center; border-bottom: 1.5px solid #000; padding: 6px 0 8px; }
    .awb-tracking-code { font-family: monospace; font-size: 13px; font-weight: 800; letter-spacing: 1.5px; margin-top: 3px; }
    .awb-routing-grid { display: grid; grid-template-columns: 1fr 1fr; border-bottom: 1.5px solid #000; margin-bottom: 6px; }
    .awb-route-box { padding: 6px 8px; }
    .awb-route-box:first-child { border-right: 1.5px solid #000; }
    .awb-section-title { font-size: 9.5px; font-weight: 800; text-transform: uppercase; color: #555; margin-bottom: 3px; }
    .awb-name { font-size: 12px; font-weight: 700; margin-bottom: 2px; }
    .awb-meta { font-size: 10.5px; color: #222; }
    .awb-cod-box { border: 2px solid #000; margin: 6px 0; padding: 8px 12px; text-align: center; }
    .awb-cod-title { font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px; }
    .awb-cod-amount { font-size: 18px; font-weight: 900; margin-top: 2px; }
    .awb-items-table { width: 100%; border-collapse: collapse; margin-top: 6px; }
    .awb-items-table th, .awb-items-table td { border: 1px solid #777; padding: 5px 6px; font-size: 10px; text-align: left; }
    .awb-items-table th { background: #f1f5f9; font-weight: 700; }
    .awb-footer { display: flex; justify-content: space-between; align-items: flex-end; margin-top: 8px; padding-top: 6px; border-top: 1px dashed #777; font-size: 9.5px; color: #444; }
    .awb-sign { text-align: center; min-width: 120px; }
    .awb-sign-space { height: 35px; }
  </style>
</head>
<body>
  <div class="awb-container">
    <div class="awb-header">
      <div>
        <div class="awb-brand">PBL6 Market · Tiêu chuẩn</div>
        <div style="font-size: 10px; color: #475569;">PHIẾU GỬI HÀNG (AIR WAYBILL)</div>
      </div>
      <div style="text-align: right;">
        <span class="awb-carrier">GIAO HÀNG TIÊU CHUẨN</span>
        <div style="font-size: 9px; margin-top: 2px; font-weight: 600;">Mã vận đơn nội bộ</div>
      </div>
    </div>

    <div class="awb-barcode-zone">
      ${barcodeSvg}
      <div class="awb-tracking-code">${escapeHtml(trackingCode)}</div>
      <div style="font-size: 9px; color: #64748b; margin-top: 2px;">Mã đơn: ${escapeHtml(order.id)}</div>
    </div>

    <div class="awb-routing-grid">
      <div class="awb-route-box">
        <div class="awb-section-title">Từ (Người gửi)</div>
        <div class="awb-name">Gian hàng đối tác PBL6</div>
        <div class="awb-meta">Liên hệ: Theo thông tin gian hàng</div>
        <div class="awb-meta">Kho lấy hàng: Theo địa chỉ gian hàng</div>
      </div>
      <div class="awb-route-box">
        <div class="awb-section-title">Đến (Người nhận)</div>
        <div class="awb-name">${escapeHtml(recipientName)}</div>
        <div class="awb-meta">SĐT: ${escapeHtml(recipientPhone || "Bảo mật sàn")}</div>
        <div class="awb-meta" style="margin-top: 2px;">${escapeHtml(recipientAddress)}</div>
      </div>
    </div>

    <div class="awb-cod-box" style="background: ${amountBox.bg}; border-color: ${amountBox.border};">
      <div class="awb-cod-title" style="color: ${amountBox.titleColor};">
        ${escapeHtml(amountBox.title)}
      </div>
      <div class="awb-cod-amount" style="color: ${amountBox.amountColor};">
        ${escapeHtml(amountBox.amount)}
      </div>
      <div style="font-size: 9px; color: #64748b; margin-top: 2px;">
        ${escapeHtml(paymentMethodLabel(order.payment_method, order.paid_via))} · ${escapeHtml(paymentStatusLabel(order.payment_status, order.amounts.payable_vnd, order.payment_method, order.refunded_vnd))}
      </div>
    </div>

    <div>
      <div class="awb-section-title" style="margin-top: 6px;">Nội dung hàng hóa (Tổng ${order.items?.length ?? 0} món)</div>
      <table class="awb-items-table">
        <thead>
          <tr>
            <th style="width:28px">STT</th>
            <th>Tên sản phẩm & Phân loại</th>
            <th style="width:110px">Mã SKU</th>
            <th style="width:40px;text-align:center">SL</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml || '<tr><td colspan="4" style="text-align:center">Chưa có dữ liệu món</td></tr>'}
        </tbody>
      </table>
    </div>

    <div class="awb-footer">
      <div>
        <strong>Chỉ dẫn giao hàng:</strong> Cho xem hàng, không cho thử.<br />
        <em>Hạn phát tối đa: 03 lần phát. Chính sách đổi trả áp dụng theo thông tin đơn hàng trên PBL6 Market.</em>
      </div>
      <div class="awb-sign">
        <strong>Chữ ký người nhận</strong>
        <div class="awb-sign-space"></div>
        <div style="font-size: 8.5px; color: #888;">(Xác nhận nguyên vẹn)</div>
      </div>
    </div>
  </div>
</body>
</html>`;

    doc.open();
    doc.write(htmlContent);
    doc.close();

    view.addEventListener(
      "afterprint",
      () => {
        element.remove();
        if (frame.current === element) frame.current = null;
      },
      { once: true },
    );
    try {
      view.focus();
      view.print();
    } catch {
      setError("Trình duyệt chưa mở được hộp in. Hãy thử lại.");
      element.remove();
    }
  }
  return (
    <div className="packing-print-action">
      <Button variant="secondary" onClick={print}>
        <Printer size={16} aria-hidden="true" />
        In phiếu gửi hàng (AWB)
      </Button>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
