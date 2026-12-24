import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { CopyButton } from "../../components/CopyButton";
import { Button } from "../../components/ui/Button";
import { Alert } from "../../components/ui/Alert";
import { LoadingState } from "../../components/ui/Skeleton";
import { ContactStoreButton } from "./ContactStoreButton";
import React, { useEffect, useState } from "react";
import { callOperation } from "../../api/operations";
import { ApiError, isUncertainMutation } from "../../api/client";
import type { OperationOutputs } from "../../api/operations.generated";
import { usePaymentStatus } from "./usePaymentStatus";
import { canStartOrderPayment } from "../../components/order-actions";
import { refundLabel } from "../../components/OrderPresentation";
import { useWallet, WALLET_TOPUP_ENABLED } from "./walletService";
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
  ).replace(/\s(?=₫)/u, "");

const formatClock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};

function RemainingPayments({ order }: { order: Order }) {
  const groupId = order.purchase_group_id;
  const group = useQuery({
    queryKey: ["remaining-payments", groupId, order.id],
    queryFn: ({ signal }) => callOperation("getPurchaseGroupOrders", { path: { id: groupId } }, { signal }),
    enabled: !!groupId && order.purchase_group_size !== 1,
    retry: false,
    staleTime: 0,
  });
  if (!groupId || order.purchase_group_size === 1) return null;
  const orders = group.data?.orders;
  if (group.isFetching) return <p role="status">Đang kiểm tra các đơn cùng lần đặt…</p>;
  if (group.isError || group.data?.purchase_group_id !== groupId || !orders?.some(row => row.id === order.id)) {
    return <Link to="/customer/orders">Kiểm tra các đơn đã đặt</Link>;
  }
  const prepaid = orders.filter(row => row.payment_method === "SANDBOX" && row.amounts.payable_vnd > 0
    && !["EXPIRED", "CANCELLED"].includes(row.status));
  if (prepaid.length < 2) return null;
  const paid = prepaid.filter(row => row.id === order.id || row.payment_status === "SUCCEEDED");
  const next = prepaid.find(row => row.id !== order.id && canStartOrderPayment(row)
    && (!row.payment_expires_at || Date.parse(row.payment_expires_at) > Date.now()));
  return (
    <div className="space-y-2 mt-3">
      <p role="status">Đã thanh toán {paid.length}/{prepaid.length} đơn trả trước.</p>
      <div className="checkout-result-actions">
        {next && <Link className="ui-button ui-button-primary" to={`/orders/${next.id}/pay`}>
          Thanh toán tiếp {formatVnd(next.amounts.payable_vnd)}
        </Link>}
        <Link className="ui-button ui-button-secondary" to={`/customer/orders?group=${groupId}`}>Xem các đơn cùng lần đặt</Link>
      </div>
    </div>
  );
}

export function PaymentPanel({ orderId }: { orderId: string }) {
  const [order, setOrder] = useState<Order | null>(null);
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [setupError, setSetupError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [round, setRound] = useState(0);
  const [readOnly, setReadOnly] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const { balance_vnd, payOrder, error: walletError, hasLoaded: walletLoaded, loading: walletLoading, reload: reloadWallet } = useWallet();
  const [walletPaying, setWalletPaying] = useState(false);
  const [walletPayError, setWalletPayError] = useState("");
  const [walletUncertain, setWalletUncertain] = useState(false);
  const [walletPaid, setWalletPaid] = useState(false);
  const [selectedTab, setPaymentTab] = useState<"WALLET" | "SEPAY" | null>(null);
  const [bankUnavailable, setBankUnavailable] = useState(false);
  const paymentTab = selectedTab ?? (order && walletLoaded && balance_vnd >= order.amounts.payable_vnd ? "WALLET" : "SEPAY");

  const reloadOrder = () => {
    setLoading(true);
    setOrder(null);
    setAttempt(null);
    setSetupError(null);
    setBankUnavailable(false);
    setRound(r => r + 1);
  };

  const handlePayWithWallet = async () => {
    if (walletPaying || walletUncertain) return;
    setWalletPayError("");
    setWalletPaying(true);
    try {
      await payOrder(orderId);
      setWalletPaid(true);
      refresh();
      reloadOrder();
    } catch (err: any) {
      if (isUncertainMutation(err)) {
        setWalletUncertain(true);
        reloadOrder();
        void reloadWallet();
        return;
      }
      setWalletPayError(err?.message || "Không thể thanh toán bằng ví.");
    } finally {
      setWalletPaying(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const o = await callOperation("getOwnOrder", { path: { id: orderId } });
        if (cancelled) return;
        setOrder(o);
        setNow(Date.now());
      } catch (e) {
        if (!cancelled) setSetupError(e);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [orderId, round]);

  useEffect(() => {
    if (loading || !order || !canStartOrderPayment(order) || readOnly || walletPaid || walletUncertain ||
        (!walletLoaded && !walletError && walletLoading) ||
        paymentTab !== "SEPAY" || attempt || bankUnavailable ||
        (order.payment_expires_at && Date.parse(order.payment_expires_at) <= Date.now())) return;
    let active = true;
    callOperation("createPaymentAttempt", {path: {id: order.id}, body: {expected_order_version: order.version}})
      .then(result => { if (active) setAttempt(result); })
      .catch(error => {
        if (!active) return;
        if (error instanceof ApiError && (error.status >= 500 || error.code === "NETWORK_ERROR")) setBankUnavailable(true);
        else setSetupError(error);
      });
    return () => { active = false; };
  }, [order, loading, readOnly, walletPaid, walletUncertain, walletLoaded, walletError, walletLoading, paymentTab, attempt, bankUnavailable]);

  const { phase, lastError, refresh } = usePaymentStatus({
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
    if (!attempt?.expires_at && !order?.payment_expires_at) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [attempt?.expires_at, order?.payment_expires_at]);

  const contact = order?.store_id ? <div>Nhắn Shop để yêu cầu đối soát đơn #{orderId.slice(-8).toUpperCase()}
    <ContactStoreButton storeId={order.store_id} orderId={orderId} />
  </div> : <Link to={"/customer/orders/"+orderId}>Mở đơn để liên hệ Shop</Link>;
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
          {contact}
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
          <Button variant="secondary" onClick={reloadOrder}>
            Làm mới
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
        {!(setupError instanceof ApiError && setupError.status === 409) && <Button variant="secondary" onClick={reloadOrder}>
          Thử lại
        </Button>}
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

  if (
    order?.payment_status === "REFUNDED" ||
    order?.refund_status === "SUCCEEDED"
  )
    return (
      <Alert level="success" data-testid="payment-refunded">
        {refundLabel(order)} vào ví PBL6.
      </Alert>
    );

  if (order && ["CANCELLED", "EXPIRED"].includes(order.status) && order.refund_status)
    return (
      <p data-testid="payment-not-awaiting">
        Đơn hàng không ở trạng thái chờ thanh toán ({order.status}). Yêu cầu hoàn tiền đang được đối soát; chưa xác nhận hoàn tiền.
      </p>
    );

  // Payment receipt and fulfillment status are independent.
  if (
    walletPaid ||
    order?.payment_status === "SUCCEEDED"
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
            Đã nhận thanh toán cho đơn #{orderId.slice(-8).toUpperCase()}. Theo dõi trạng thái xử lý trong chi tiết đơn hàng.
          </p>
        </div>
        {order && <RemainingPayments order={order} />}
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
          {refundLabel(order)} vào ví PBL6.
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
              reloadOrder();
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
          {contact}
          <div className="ui-actions" style={{ marginTop: 12, display: "flex", gap: 8 }}>
            <Button
              variant="secondary"
              onClick={() => {
                setReadOnly(true);
                reloadOrder();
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
              setPaymentTab("SEPAY");
              setReadOnly(false);
              reloadOrder();
            }}
          >
            Tạo mã QR
          </Button>
        </div>
      );
    if (!order || !canStartOrderPayment(order)) return (
      <p data-testid="payment-not-awaiting">
        Đơn hàng không ở trạng thái chờ thanh toán
        {order ? ` (${order.status})` : ""}.
        {order?.refund_status &&
          " Yêu cầu hoàn tiền đang được đối soát; chưa xác nhận hoàn tiền."}
      </p>
    );
  }

  const remaining = attempt?.expires_at
    ? Date.parse(attempt.expires_at) - now
    : null;

  if (walletUncertain) return <Alert level="warning">
    <p>Chưa xác nhận được khoản trừ ví. Không thanh toán thêm trong lúc đối soát.</p>
    <Button onClick={reloadOrder}>Kiểm tra kết quả thanh toán</Button>
  </Alert>;

  switch (phase) {
    case "succeeded":
      return (
        <>
          <Alert level="success" data-testid="payment-succeeded">
            <p className="m-0">Đã nhận thanh toán thành công!</p>
          </Alert>
          {order && <RemainingPayments order={order} />}
        </>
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
          <Button variant="secondary" onClick={reloadOrder}>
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
          {contact}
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
                  ? "border-brand-600 text-brand-700 bg-brand-50/50"
                  : "border-transparent text-slate-500 hover:text-slate-800 bg-transparent"
              }`}
              onClick={() => setPaymentTab("WALLET")}
            >
              <Wallet size={16} />
              <span>Ví Số Dư PBL6</span>
              <span className="text-[11px] px-2 py-0.5 rounded-full bg-brand-100 text-brand-700 font-bold">
                {walletLoaded ? formatVnd(balance_vnd) : "Chưa tải được"}
              </span>
            </button>
            <button
              type="button"
              className={`flex items-center gap-2 py-3 px-4 text-xs sm:text-sm font-semibold border-b-2 transition cursor-pointer ${
                paymentTab === "SEPAY"
                  ? "border-blue-600 text-blue-700 bg-blue-50/50"
                  : "border-transparent text-slate-500 hover:text-slate-800 bg-transparent"
              }`}
              disabled={walletPaying}
              onClick={() => setPaymentTab("SEPAY")}
            >
              <QrCode size={16} />
              <span>Chuyển khoản SePay (VietQR)</span>
            </button>
          </div>

          {/* TAB 1: WALLET PAYMENT */}
          {paymentTab === "WALLET" && order && (
            <div className="p-5 rounded-2xl border border-brand-200 bg-gradient-to-br from-brand-50/60 to-white space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-brand-100">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-lg bg-brand-600 text-white flex items-center justify-center font-bold">
                    <Wallet size={18} />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-brand-700 m-0">Ví Điện Tử PBL6</h3>
                    <p className="text-xs text-brand-700 m-0">Thanh toán từ số dư ví.</p>
                  </div>
                </div>
                <div className="text-right">
                  <span className="text-xs text-slate-500 block">Số dư khả dụng</span>
                  <strong className="text-sm font-bold text-slate-900">{walletLoaded ? formatVnd(balance_vnd) : "Chưa tải được"}</strong>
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
                      : walletLoaded ? "Không đủ" : "Chưa tải được"}
                  </span>
                </div>
              </div>

              {walletPayError && (
                <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700">
                  {walletPayError}
                </div>
              )}

              {(!walletLoaded || walletError) ? (<div role="alert">{walletError || "Đang tải ví."} <Button onClick={() => void reloadWallet()}>Làm mới</Button></div>) : balance_vnd >= order.amounts.payable_vnd ? (
                <div className="pt-2">
                  <Button
                    type="button"
                    disabled={walletPaying}
                    onClick={handlePayWithWallet}
                    className="w-full bg-brand-600 hover:bg-brand-700 text-white text-sm font-bold py-2.5 rounded-xl border-0 cursor-pointer flex items-center justify-center gap-2"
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
                    Số dư ví sẽ giảm theo số tiền đơn hàng.
                  </p>
                </div>
              ) : (
                <div className="pt-2 space-y-3">
                  <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                    ⚠️ Số dư ví của bạn không đủ ({walletLoaded ? formatVnd(balance_vnd) : "Chưa tải được"} / {formatVnd(order.amounts.payable_vnd)}).
                    Còn thiếu <strong>{formatVnd(order.amounts.payable_vnd - balance_vnd)}</strong>.
                  </div>
                  <div className="flex gap-2">
                    {WALLET_TOPUP_ENABLED && <Link
                      to="/customer/wallet"
                      className="flex-1 text-center bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold py-2 px-3 rounded-lg no-underline"
                    >
                      Nạp tiền vào ví qua SePay →
                    </Link>}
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
          {paymentTab === "SEPAY" && !attempt && (bankUnavailable ? (
            <Alert level="warning" title="Chuyển khoản chưa khả dụng" data-testid="payment-disabled">
              <Button variant="secondary" onClick={reloadOrder}>Thử lại</Button>
            </Alert>
          ) : <LoadingState label="Đang tải mã chuyển khoản..." />)}
          {paymentTab === "SEPAY" && attempt && (
            <div className="space-y-4">
              {attempt.provider === "INTEGRATION" ? (
                <p role="status" className="text-xs text-amber-700 font-semibold m-0">
                  Môi trường mô phỏng. Không chuyển tiền thật.
                </p>
              ) : (
                attempt.qr_url && <p className="p-4 rounded-xl border border-blue-200 bg-blue-50/50 text-xs text-blue-900">Quét QR bằng ứng dụng ngân hàng. Kiểm tra người nhận, số tiền và nội dung trước khi chuyển.</p>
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
                    <span className="text-xs text-slate-500 block">{attempt.provider === "INTEGRATION" ? "Mã mô phỏng:" : "Nội dung chuyển khoản (bắt buộc)"}</span>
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
