import { Link } from "react-router-dom";
import { CopyButton } from "../../components/CopyButton";
import { Button } from "../../components/ui/Button";
import { Alert } from "../../components/ui/Alert";
import { LoadingState } from "../../components/ui/Skeleton";
import React, { useEffect, useState } from "react";
import { callOperation } from "../../api/operations";
import { ApiError } from "../../api/client";
import type { OperationOutputs } from "../../api/operations.generated";
import { usePaymentStatus } from "./usePaymentStatus";
import { canStartOrderPayment } from "../../components/order-actions";
import { useWallet } from "./walletService";
import { Wallet, QrCode, CheckCircle2, ArrowRight } from "lucide-react";

type Attempt = OperationOutputs["createPaymentAttempt"];
type Order = OperationOutputs["getOwnOrder"];

export function describePaymentError(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.code === "VERSION_CONFLICT")
      return "Thông tin đơn hàng vừa thay đổi. Vui lòng làm mới để cập nhật trạng thái mới nhất.";
    if (e.code === "PAYMENT_EXPIRED")
      return "Phiên thanh toán đã hết hạn. Đơn hàng đã quá hạn thanh toán; không thể tạo mã mới. Vui lòng kiểm tra chi tiết đơn hàng hoặc liên hệ hỗ trợ nếu bạn đã chuyển tiền.";
    if (e.code === "ORDER_CANCELLED")
      return "Đơn hàng này đã bị hủy. Không thể tiếp tục thanh toán.";
    if (e.code === "ALREADY_PAID")
      return "Đơn hàng đã được ghi nhận thanh toán thành công.";
    if (e.status === 503)
      return "Cổng thanh toán hiện chưa được bật. Vui lòng thử lại sau.";
    if (e.status === 409)
      return "Giao dịch cần được đối soát. Nếu bạn đã chuyển khoản, đừng thanh toán lại mà hãy liên hệ hỗ trợ.";
    if (e.status === 422) return "Yêu cầu thanh toán không hợp lệ.";
    if (e.status === 401 || e.status === 403)
      return "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.";
  }
  return "Không thể kiểm tra trạng thái thanh toán. Vui lòng thử lại.";
}

const formatVnd = (v: number) =>
  new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" }).format(
    v,
  );

const formatClock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};

export function PaymentPanel({ orderId }: { orderId: string }) {
  const [order, setOrder] = useState<Order | null>(null);
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [setupError, setSetupError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [round, setRound] = useState(0);
  const [readOnly, setReadOnly] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const { balance_vnd, payOrder } = useWallet();
  const [walletPaying, setWalletPaying] = useState(false);
  const [walletPayError, setWalletPayError] = useState("");
  const [walletPaid, setWalletPaid] = useState(false);
  const [paymentTab, setPaymentTab] = useState<"WALLET" | "SEPAY">("WALLET");

  const handlePayWithWallet = async () => {
    setWalletPayError("");
    setWalletPaying(true);
    try {
      await payOrder(orderId);
      setWalletPaid(true);
      refresh();
    } catch (err: any) {
      setWalletPayError(err?.message || "Không thể thanh toán bằng ví.");
    } finally {
      setWalletPaying(false);
    }
  };

  // Đọc Order mới nhất rồi tạo attempt (server dùng lại attempt/QR cũ nếu gọi lặp lại)
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setSetupError(null);
    setAttempt(null);
    (async () => {
      try {
        const o = await callOperation("getOwnOrder", { path: { id: orderId } });
        if (cancelled) return;
        setOrder(o);
        // Tự động chọn tab Ví nếu ví đủ tiền, nếu không chọn SePay
        if (balance_vnd < o.amounts.payable_vnd) {
          setPaymentTab("SEPAY");
        } else {
          setPaymentTab("WALLET");
        }
        const isOrderExpired = !!o.payment_expires_at && new Date(o.payment_expires_at).getTime() <= Date.now();
        if (!canStartOrderPayment(o) || readOnly || isOrderExpired) return;
        const a = await callOperation("createPaymentAttempt", {
          path: { id: orderId },
          body: { expected_order_version: o.version },
        });
        if (!cancelled) {
          setNow(Date.now());
          setAttempt(a);
        }
      } catch (e) {
        if (!cancelled) setSetupError(e);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [orderId, round, readOnly]);

  const { phase, rawStatus, lastError, refresh } = usePaymentStatus({
    enabled: !!attempt,
    expiresAt: attempt?.expires_at,
    fetchStatus: (signal) =>
      callOperation(
        "getPayment",
        { path: { id: attempt!.payment_id } },
        { signal },
      ),
  });

  useEffect(() => {
    if (!attempt?.expires_at) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [attempt?.expires_at]);

  if (loading) return <LoadingState label="Đang tải cổng thanh toán..." />;

  if (setupError) {
    if (setupError instanceof ApiError && setupError.code === "ORDER_CANCELLED")
      return (
        <Alert
          level="error"
          title="Đơn hàng đã bị hủy"
          data-testid="payment-cancelled"
        >
          <p>Đơn hàng này đã bị hủy. Không thể tiếp tục thanh toán.</p>
        </Alert>
      );
    if (setupError instanceof ApiError && setupError.code === "PAYMENT_EXPIRED")
      return (
        <Alert
          level="warning"
          title="Phiên thanh toán đã hết hạn"
          data-testid="payment-setup-expired"
        >
          <p>
            Đơn hàng đã quá thời hạn thanh toán; không thể tạo mã thanh toán mới.
          </p>
          <p>
            Nếu bạn đã chuyển tiền trước khi hết hạn, đừng thanh toán lại mà hãy
            liên hệ hỗ trợ để được đối soát.
          </p>
        </Alert>
      );
    if (setupError instanceof ApiError && setupError.code === "VERSION_CONFLICT")
      return (
        <Alert
          level="warning"
          title="Đơn hàng vừa được cập nhật"
          data-testid="payment-version-conflict"
        >
          <p>
            Trạng thái đơn vừa thay đổi. Hãy làm mới để lấy thông tin thanh toán
            mới nhất.
          </p>
          <Button variant="secondary" onClick={() => setRound((r) => r + 1)}>
            Làm mới
          </Button>
        </Alert>
      );
    if (setupError instanceof ApiError && setupError.status === 503)
      return (
        <Alert
          level="warning"
          title="Cổng thanh toán chưa khả dụng"
          data-testid="payment-disabled"
        >
          <p>
            Tính năng thanh toán chuyển khoản hiện đang được bảo trì hoặc chưa
            bật.
          </p>
          <Button variant="secondary" onClick={() => setRound((r) => r + 1)}>
            Thử lại
          </Button>
        </Alert>
      );
    if (
      setupError instanceof ApiError &&
      (setupError.status === 401 || setupError.status === 403)
    )
      return (
        <Alert
          level="error"
          title="Phiên đăng nhập đã hết hạn"
          data-testid="payment-auth-error"
        >
          <p>Vui lòng đăng nhập lại để xem thông tin thanh toán.</p>
        </Alert>
      );
    return (
      <Alert
        level="error"
        title="Không thể khởi tạo thanh toán"
        data-testid="payment-setup-error"
      >
        <p>{describePaymentError(setupError)}</p>
        <Button variant="secondary" onClick={() => setRound((r) => r + 1)}>
          Thử lại
        </Button>
      </Alert>
    );
  }

  if (order?.amounts.payable_vnd === 0)
    return (
      <p data-testid="payment-not-required">
        Đơn 0đ không cần chuyển tiền. Theo dõi xử lý hàng trong chi tiết đơn;
        không có giao dịch thu hoặc hoàn tiền.
      </p>
    );

  // Success view if wallet was paid or order is already preparing/succeeded
  if (
    walletPaid ||
    order?.payment_status === "SUCCEEDED" ||
    order?.status === "PREPARING" ||
    order?.status === "CONFIRMED"
  ) {
    return (
      <div
        className="p-6 rounded-2xl border border-emerald-200 bg-emerald-50 text-center space-y-4"
        data-testid="payment-succeeded"
      >
        <CheckCircle2 size={56} className="text-emerald-600 mx-auto" />
        <div>
          <h2 className="text-xl font-bold text-emerald-950">Thanh toán thành công!</h2>
          <p className="text-sm text-emerald-800 mt-1">
            Đơn hàng #{orderId.slice(-8).toUpperCase()} đã nhận thanh toán thành công và đang được chuẩn bị hàng.
          </p>
        </div>
        <div className="flex justify-center gap-3 pt-2">
          <Link to={`/customer/orders/${orderId}`} className="ui-button ui-button-primary">
            Xem chi tiết đơn hàng
          </Link>
          <Link to="/customer/orders" className="ui-button ui-button-secondary">
            Danh sách đơn hàng
          </Link>
        </div>
      </div>
    );
  }

  if (!attempt) {
    if (
      order?.payment_status === "REFUNDED" ||
      order?.refund_status === "SUCCEEDED"
    )
      return (
        <Alert level="success" data-testid="payment-refunded">
          Đã hoàn tiền.
        </Alert>
      );
    if (order?.payment_status === "UNKNOWN")
      return (
        <Alert
          level="warning"
          title="Chưa rõ kết quả thanh toán"
          data-testid="payment-unknown"
        >
          <p>
            Chưa xác nhận được kết quả thanh toán. Đừng thanh toán lại; giao
            dịch đang được đối soát.
          </p>
          <Button
            variant="secondary"
            onClick={() => {
              setReadOnly(true);
              setRound((r) => r + 1);
            }}
          >
            Kiểm tra
          </Button>
        </Alert>
      );

    const isOrderExpired = !!order?.payment_expires_at && new Date(order.payment_expires_at).getTime() <= now;
    if (isOrderExpired || order?.status === "EXPIRED")
      return (
        <Alert
          level="warning"
          title="Phiên thanh toán đã hết hạn"
          data-testid="payment-order-expired"
        >
          <p>
            Đơn hàng đã hết hạn thanh toán{order?.payment_expires_at ? ` (hạn chót: ${new Date(order.payment_expires_at).toLocaleString("vi-VN")})` : ""}.
            Hệ thống không thể tạo mã thanh toán mới cho đơn này.
          </p>
          <p>
            Nếu bạn đã chuyển tiền trước khi hết hạn, đừng thanh toán lại mà hãy liên hệ hỗ trợ để đối soát.
          </p>
          <div className="ui-actions" style={{ marginTop: 12, display: "flex", gap: 8 }}>
            <Button
              variant="secondary"
              onClick={() => {
                setReadOnly(true);
                setRound((r) => r + 1);
              }}
            >
              Kiểm tra trạng thái đơn
            </Button>
            <Link className="ui-button ui-button-secondary" to={`/customer/orders/${orderId}`}>
              Xem chi tiết đơn
            </Link>
          </div>
        </Alert>
      );

    if (order && readOnly && canStartOrderPayment(order))
      return (
        <div>
          <p>
            Đơn hiện cho phép thanh toán. Nếu đã chuyển tiền nhưng chưa được ghi
            nhận, liên hệ hỗ trợ trước khi trả thêm.
          </p>
          <Button
            onClick={() => {
              setReadOnly(false);
              setRound((r) => r + 1);
            }}
          >
            Tạo mã QR
          </Button>
        </div>
      );
    return (
      <p data-testid="payment-not-awaiting">
        Đơn hàng không ở trạng thái chờ thanh toán
        {order ? ` (${order.status})` : ""}.
        {order?.refund_status &&
          " Yêu cầu hoàn tiền đang được đối soát; chưa xác nhận hoàn tiền."}
      </p>
    );
  }

  const remaining = attempt.expires_at
    ? Date.parse(attempt.expires_at) - now
    : null;

  switch (phase) {
    case "succeeded":
      return (
        <Alert level="success" data-testid="payment-succeeded">
          Đã nhận thanh toán thành công!
        </Alert>
      );
    case "refunded":
      return (
        <Alert level="success" data-testid="payment-refunded">
          Đã hoàn tiền.
        </Alert>
      );
    case "failed":
      return (
        <Alert
          level="error"
          title="Thanh toán thất bại"
          data-testid="payment-failed"
        >
          <p>Thanh toán không thành công.</p>
          <Button variant="secondary" onClick={() => setRound((r) => r + 1)}>
            Tạo mã mới
          </Button>
        </Alert>
      );
    case "unknown":
      return (
        <Alert
          level="warning"
          title="Chưa rõ kết quả thanh toán"
          data-testid="payment-unknown"
        >
          <p>
            Chưa xác nhận được kết quả thanh toán. Đừng thanh toán lại; giao
            dịch đang được đối soát.
          </p>
          <Button variant="secondary" onClick={refresh}>
            Đối soát lại trạng thái
          </Button>
        </Alert>
      );
    case "expired":
      return (
        <Alert
          level="warning"
          title="Mã QR không còn hiệu lực"
          data-testid="payment-expired"
        >
          <p>Mã thanh toán đã hết hạn.</p>
          <p>Không thanh toán bằng mã đã hết hạn. Hãy kiểm tra lại đơn hàng.</p>
          <Button variant="secondary" onClick={refresh}>
            Đọc lại trạng thái thanh toán
          </Button>
        </Alert>
      );
    case "error":
      return (
        <Alert
          level="error"
          title="Chưa đọc được trạng thái thanh toán"
          data-testid="payment-poll-error"
        >
          <p>{describePaymentError(lastError)}</p>
          <Button variant="secondary" onClick={refresh}>
            Thử đọc lại trạng thái
          </Button>
        </Alert>
      );
    default:
      return (
        <div data-testid="payment-waiting" className="space-y-6">
          {/* Method Selection Tabs */}
          <div className="flex border-b border-slate-200">
            <button
              type="button"
              className={`flex items-center gap-2 py-3 px-4 text-xs sm:text-sm font-semibold border-b-2 transition cursor-pointer ${
                paymentTab === "WALLET"
                  ? "border-purple-600 text-purple-700 bg-purple-50/50"
                  : "border-transparent text-slate-500 hover:text-slate-800 bg-transparent"
              }`}
              onClick={() => setPaymentTab("WALLET")}
            >
              <Wallet size={16} />
              <span>Ví Số Dư PBL6</span>
              <span className="text-[11px] px-2 py-0.5 rounded-full bg-purple-100 text-purple-800 font-bold">
                {formatVnd(balance_vnd)}
              </span>
            </button>
            <button
              type="button"
              className={`flex items-center gap-2 py-3 px-4 text-xs sm:text-sm font-semibold border-b-2 transition cursor-pointer ${
                paymentTab === "SEPAY"
                  ? "border-blue-600 text-blue-700 bg-blue-50/50"
                  : "border-transparent text-slate-500 hover:text-slate-800 bg-transparent"
              }`}
              onClick={() => setPaymentTab("SEPAY")}
            >
              <QrCode size={16} />
              <span>Chuyển khoản SePay (VietQR)</span>
            </button>
          </div>

          {/* TAB 1: WALLET PAYMENT */}
          {paymentTab === "WALLET" && order && (
            <div className="p-5 rounded-2xl border border-purple-200 bg-gradient-to-br from-purple-50/60 to-white space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-purple-100">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-lg bg-purple-600 text-white flex items-center justify-center font-bold">
                    <Wallet size={18} />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-purple-950 m-0">Ví Điện Tử PBL6</h3>
                    <p className="text-xs text-purple-700 m-0">Thanh toán an toàn, xác nhận đơn lập tức</p>
                  </div>
                </div>
                <div className="text-right">
                  <span className="text-xs text-slate-500 block">Số dư khả dụng</span>
                  <strong className="text-sm font-bold text-slate-900">{formatVnd(balance_vnd)}</strong>
                </div>
              </div>

              <div className="space-y-2 text-xs text-slate-700">
                <div className="flex justify-between">
                  <span>Số tiền đơn hàng:</span>
                  <span className="font-semibold text-slate-900">{formatVnd(order.amounts.payable_vnd)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Số dư còn lại sau khi thanh toán:</span>
                  <span
                    className={`font-semibold ${
                      balance_vnd >= order.amounts.payable_vnd ? "text-emerald-700" : "text-rose-600"
                    }`}
                  >
                    {balance_vnd >= order.amounts.payable_vnd
                      ? formatVnd(balance_vnd - order.amounts.payable_vnd)
                      : "Không đủ"}
                  </span>
                </div>
              </div>

              {walletPayError && (
                <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700">
                  {walletPayError}
                </div>
              )}

              {balance_vnd >= order.amounts.payable_vnd ? (
                <div className="pt-2">
                  <Button
                    type="button"
                    disabled={walletPaying}
                    onClick={handlePayWithWallet}
                    className="w-full bg-purple-600 hover:bg-purple-700 text-white text-sm font-bold py-2.5 rounded-xl border-0 cursor-pointer flex items-center justify-center gap-2"
                  >
                    {walletPaying ? (
                      "Đang trừ tiền ví & xác nhận đơn..."
                    ) : (
                      <>
                        <span>Xác nhận thanh toán {formatVnd(order.amounts.payable_vnd)} bằng Ví</span>
                        <ArrowRight size={16} />
                      </>
                    )}
                  </Button>
                  <p className="text-[11px] text-slate-500 text-center mt-2 m-0">
                    Hệ thống sẽ trừ trực tiếp vào số dư ví của bạn và xác nhận đơn ngay lập tức.
                  </p>
                </div>
              ) : (
                <div className="pt-2 space-y-3">
                  <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                    ⚠️ Số dư ví của bạn không đủ ({formatVnd(balance_vnd)} / {formatVnd(order.amounts.payable_vnd)}).
                    Còn thiếu <strong>{formatVnd(order.amounts.payable_vnd - balance_vnd)}</strong>.
                  </div>
                  <div className="flex gap-2">
                    <Link
                      to="/customer/wallet"
                      className="flex-1 text-center bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold py-2 px-3 rounded-lg no-underline"
                    >
                      Nạp tiền vào ví qua SePay →
                    </Link>
                    <button
                      type="button"
                      onClick={() => setPaymentTab("SEPAY")}
                      className="flex-1 text-center bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold py-2 px-3 rounded-lg cursor-pointer"
                    >
                      Quét mã QR SePay ngay
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: SEPAY VIETQR PAYMENT */}
          {paymentTab === "SEPAY" && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl border border-blue-200 bg-blue-50/50 text-xs text-blue-900">
                <strong>Hướng dẫn:</strong> Mở app ngân hàng bất kỳ (VCB, MB, Techcombank, VPBank, Momo...) quét mã
                VietQR bên dưới. Webhook SePay sẽ tự động đối soát và xác nhận đơn trong vài giây!
              </div>

              {attempt.provider === "INTEGRATION" && (
                <p role="status" className="text-xs text-amber-700 font-semibold m-0">
                  Môi trường mô phỏng kiểm thử. Không chuyển tiền thật; kết quả được cấp bởi adapter kiểm thử riêng.
                </p>
              )}

              {attempt.qr_url && (
                <div className="flex justify-center p-4 bg-white rounded-xl border border-slate-200">
                  <img
                    src={attempt.qr_url}
                    alt="Mã QR thanh toán"
                    width={320}
                    height={320}
                    className="w-full max-w-[280px] sm:max-w-[320px] h-auto rounded-lg shadow-sm"
                  />
                </div>
              )}

              {attempt.payment_code && (
                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 flex items-center justify-between">
                  <div>
                    <span className="text-xs text-slate-500 block">Nội dung chuyển khoản (bắt buộc):</span>
                    <strong className="text-sm text-slate-900">{attempt.payment_code}</strong>
                  </div>
                  <CopyButton value={attempt.payment_code} />
                </div>
              )}

              {order && (
                <div className="flex justify-between text-xs text-slate-700 px-1">
                  <span>Số tiền chuyển khoản chính xác:</span>
                  <strong className="text-sm text-slate-900">{formatVnd(order.amounts.payable_vnd)}</strong>
                </div>
              )}

              {remaining !== null && (
                <p
                  className={`text-xs text-center ${
                    remaining < 120000 ? "text-red-700 font-semibold" : "text-slate-500"
                  }`}
                >
                  Mã QR hết hạn sau:{" "}
                  <span data-testid="payment-countdown">{formatClock(remaining)}</span>
                </p>
              )}

              <LoadingState label="Đang chờ xác nhận thanh toán tự động qua SePay..." />
            </div>
          )}
        </div>
      );
  }
}
