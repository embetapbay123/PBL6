import {orderCode} from "./order-code";
import {reviewedLines,repurchase} from './order-history';
import { useCurrentOrderImages } from "../../components/useCurrentOrderImages";
import { ContactStoreButton } from "./ContactStoreButton";
import { ChangeOrderAddress } from "./ChangeOrderAddress";
import { OwnDeliveryReturn,useOwnDeliveryReturn,caseLabel } from "../returns/DeliveryReturnsPage";
import { CustomerShippingPanel } from '../shipping/ShippingPanel';
import {
  OrderItemIdentity,
  OrderNextStep,
  OrderTimeline,
  OrderProgressTracker,
  OrderDeliveryAddress,
  ReturnPolicyNotice,
  orderStatusLabel,
  orderStatusWithCancellation,
} from "../../components/OrderPresentation";
import { FormEvent, useEffect, useRef, useState } from "react";
import { Link, useParams, useLocation, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Modal } from "../../components/Modal";
import { StarPicker } from "../../components/StarRating";
import { useAuth } from "../../api/auth-context";
import { ApiError, isUncertainMutation } from "../../api/client";
import { callOperation } from "../../api/operations";
import type { OperationOutputs } from "../../api/operations.generated";
import { ErrorView, Loading } from "../../bootstrap/components";
import { OrderReturnsPanel } from "../returns/OrderReturnsPanel";
import { beforeHandover, canCancelOrder, canRequestOrderCancel, canStartOrderPayment } from "../../components/order-actions";
import {
  OrderStoreLabel,
  paymentMethodLabel,
  orderPaymentLabel,
  refundStatusLabel,
} from "../../components/OrderListTools";
import { ChevronLeft, MapPin, Truck, Store } from "lucide-react";
export function OrderDetailPage() {
  const { id } = useParams<{ id: string }>(),
    { session } = useAuth();
  return (
    <Detail key={(session?.context?.user_id ?? "guest") + ":" + id} id={id} />
  );
}
function Detail({ id }: { id?: string }) {
  const location = useLocation(),
    navigate = useNavigate(),
    cache = useQueryClient(),
    candidate = location.state?.ordersReturnTo;
  const returnTo =
    typeof candidate === "string" &&
    (candidate === "/customer/notifications" || candidate.startsWith('/customer/notifications?') || candidate === "/customer/orders" ||
      candidate.startsWith("/customer/orders?"))
      ? candidate
      : "/customer/orders";
  const [data, setData] = useState<OperationOutputs["getOwnOrder"]>(),
    [error, setError] = useState<unknown>(),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [stale, setStale] = useState(false),
    [reason, setReason] = useState(""),
    [notice, setNotice] = useState(""),
    [reload, setReload] = useState(0);
  const images = useCurrentOrderImages(data?.items ?? []);

  // States for Cancel Modal & Repurchase & In-page Review
  const [repurchasing, setRepurchasing] = useState(false);
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [cancelReasonPreset, setCancelReasonPreset] = useState("");
  const cancelReason = cancelReasonPreset === "Khác" ? reason.trim() : cancelReasonPreset;
  const [reviewingItem, setReviewingItem] = useState<NonNullable<OperationOutputs["getOwnOrder"]["items"]>[number] | null>(null);
  const [reviewRating, setReviewRating] = useState(0);
  const reviewDrafts=useRef(new Map<string,{rating:number;body:string}>());
  const openedReview=useRef('');
  const [reviewsReady,setReviewsReady]=useState(false);
  function openReview(item:NonNullable<OperationOutputs["getOwnOrder"]["items"]>[number]){
    const draft=reviewDrafts.current.get(String(item.id));
    setReviewRating(draft?.rating??0);
    setReviewBody(draft?.body??'');
    setReviewError(null);
    setReviewingItem(item);
  }
  function closeReview(){
    if(reviewBusy||!reviewingItem)return;
    reviewDrafts.current.set(String(reviewingItem.id),{rating:reviewRating,body:reviewBody});
    setReviewingItem(null);
  }
  const [reviewBody, setReviewBody] = useState("");
  const deliveryReturn=useOwnDeliveryReturn(data);
  const returned=data?.status==='SHIPPED'&&deliveryReturn.data?.carrier_returned&&deliveryReturn.data.status!=='CLOSED'?deliveryReturn.data:null;
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [reviewedItemIds, setReviewedItemIds] = useState<Set<string>>(new Set());

  const alive = useRef(true),
    flight = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setData(undefined);
    setError(undefined);
    if (!id) {
      setError(new ApiError(404, "NOT_FOUND", "Không tìm thấy đơn hàng."));
      setLoading(false);
      return;
    }
    // Skip a discarded effect before issuing the initial order read.
    Promise.resolve()
      .then(() => active ? callOperation("getOwnOrder", { path: { id } }) : undefined)
      .then((v) => {
        if (active && v) {
          setData(v);
          setStale(false);
          if (v.purchase_group_id) {
            callOperation("getPurchaseGroupOrders", {
              path: { id: v.purchase_group_id },
            }).catch(() => {});
          }
          callOperation("getOrderRefund", { path: { id } }).catch(() => {});
          if (v.status === "COMPLETED") {
            reviewedLines().then(ids=>{
              if(!active)return;
              setReviewedItemIds(ids);setReviewsReady(true);
            }).catch(()=>{if(active)setNotice('Chưa kiểm tra được các đánh giá đã gửi. Hãy tải lại đơn.');});
          }
        }
      })
      .catch((e) => {
        if (active) setError(e);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id, reload]);
  // The order list's "Hủy đơn" link (#cancel) opens the cancel form once the order has
  // loaded. Like RouteFocus for other anchors, a click or key press while the order is
  // still loading means the customer moved on, so the form then stays closed.
  const cancelVisit = useRef<{ key: string; interrupted: boolean; handled: boolean } | null>(null);
  useEffect(() => {
    if (location.hash !== "#cancel") {
      cancelVisit.current = null;
      return;
    }
    const visit = { key: location.key, interrupted: false, handled: false };
    cancelVisit.current = visit;
    const interrupted = (event: Event) => {
      if (event.isTrusted) visit.interrupted = true;
    };
    document.addEventListener("pointerdown", interrupted, true);
    document.addEventListener("keydown", interrupted, true);
    return () => {
      document.removeEventListener("pointerdown", interrupted, true);
      document.removeEventListener("keydown", interrupted, true);
    };
  }, [location.key, location.hash]);
  useEffect(() => {
    const visit = cancelVisit.current;
    if (!visit || visit.handled || loading || !data) return;
    visit.handled = true;
    if (visit.interrupted || !canCancelOrder(data)) return;
    setError(undefined);
    setShowCancelModal(true);
  }, [location.key, loading, data]);

  useEffect(()=>{
    if(!reviewsReady||data?.status!=='COMPLETED'||openedReview.current===location.key)return;
    const target=new URLSearchParams(location.search).get('review');
    const item=target&&data.items?.find(line=>line.id===target);
    if(!item)return;
    openedReview.current=location.key;
    if(reviewedItemIds.has(target))setNotice('Bạn đã đánh giá sản phẩm này.');
    else openReview(item);
  },[data,location.key,location.search,reviewsReady,reviewedItemIds]);
  const auth = useAuth();
  const handleRepurchase = async () => {
    if (!data?.items?.length) return;
    setRepurchasing(true);
    try {
      const result=await repurchase(data,auth.session?.context?.user_id);
      if(result.open){
        await cache.invalidateQueries({queryKey:['cart-summary']});
        navigate('/cart',{state:{repurchaseMessage:result.message}});
      }else setNotice(result.message);
    } finally {
      setRepurchasing(false);
    }
  };

  async function performCancel(reasonText: string) {
    if (!id || !data || !reasonText || flight.current || stale) return;
    flight.current = true;
    setBusy(true);
    setError(undefined);
    setNotice("");
    try {
      const body = { expected_version: data.version, reason: reasonText };
      const value = requestMode
        ? await callOperation("requestOwnOrderCancellation", { path: { id }, body })
        : await callOperation("cancelOwnOrder", { path: { id }, body });
      if (alive.current) {
        setData(value);
        setShowCancelModal(false);
      }
    } catch (e) {
      if (alive.current) {
        setError(e);
        if (
          isUncertainMutation(e) ||
          (e instanceof ApiError && e.status === 409)
        )
          setStale(true);
      }
    } finally {
      flight.current = false;
      if (alive.current) setBusy(false);
    }
  }

  // D-322: a reopened dialog never carries an earlier reason, and only the confirm button sends.
  function closeCancelModal() {
    setShowCancelModal(false);
    setCancelReasonPreset("");
    setReason("");
  }

  async function cancel(event: FormEvent) {
    event.preventDefault();
    await performCancel(cancelReason);
  }

  const submitItemReview = async (e: FormEvent) => {
    e.preventDefault();
    if (!reviewingItem || !reviewingItem.id || !reviewRating || !reviewBody.trim() || reviewBusy) return;
    setReviewBusy(true);
    setReviewError(null);
    try {
      await callOperation("createReview", {
        body: {
          order_item_id: String(reviewingItem.id),
          rating: reviewRating,
          body: reviewBody.trim(),
        },
      });
      setReviewedItemIds((prev) => new Set([...prev, String(reviewingItem.id)]));
      setReviewingItem(null);
      setReviewBody("");
      reviewDrafts.current.delete(String(reviewingItem.id));
      for(const key of ['own-reviews','own-reviewed-items','own-orders-completed-for-reviews','product-reviews'])void cache.invalidateQueries({queryKey:[key]});
      setReviewRating(0);
      setNotice("Đã gửi đánh giá sản phẩm thành công! Cảm ơn bạn.");
    } catch (err: unknown) {
      setReviewError(err instanceof Error ? err.message : "Không thể gửi đánh giá lúc này.");
    } finally {
      setReviewBusy(false);
    }
  };
  const money = (v: number) => v.toLocaleString("vi-VN") + " ₫";
  const requestMode = !!data && !canCancelOrder(data) && canRequestOrderCancel(data);
  const canCancel = !!data && (canCancelOrder(data) || requestMode);
  const cancelModalOpen = showCancelModal && canCancel;
  return (
    <section className="boot-card order-detail-page">
      <h1 className="sr-only">Chi tiết đơn hàng</h1>

      {/* Shopee-style Top Bar */}
      <div className="order-detail-topbar">
        <Link to={returnTo} className="order-detail-back-link" aria-label={returnTo.startsWith("/customer/notifications")?"Quay lại thông báo":"Quay lại đơn hàng"}>
          <ChevronLeft size={22} aria-hidden="true" />
        </Link>
        <div className="order-detail-topbar-meta">
          <span className="order-detail-id-label">
            MÃ ĐƠN HÀNG: #{id ? orderCode(id) : ""}
          </span>
          {data && (
            <>
              <span className="text-slate-300">|</span>
              <span className={`order-status-tag status-${data.status.toLowerCase()}`}>
                {(returned?caseLabel(returned):orderStatusWithCancellation(data)).toUpperCase()}
              </span>
            </>
          )}
        </div>
      </div>

      {error != null && !cancelModalOpen && (
        <ErrorView error={error} onRetry={() => setReload((n) => n + 1)} />
      )}

      {loading ? (
        <Loading />
      ) : (
        data && (
          <>
            {/* Step Progress Tracker */}
            {returned?<p role="status">{caseLabel(returned)}{!!returned.pending_refund_vnd&&' · Chờ hoàn '+returned.pending_refund_vnd.toLocaleString('vi-VN')+' ₫'}</p>:<OrderProgressTracker order={data} />}

            {(data.payment_status === "UNKNOWN" || ["RECOVERING", "PREPARING"].includes(data.status)) && (
              <OrderNextStep order={data} />
            )}

            {/* Logistics & Address Info Card (2 columns on desktop) */}
            <div className="order-detail-info-grid">
              <div className="order-detail-info-card">
                <div className="order-detail-card-header">
                  <MapPin size={16} className="text-[#ee4d2d]" />
                  <h3>Thông tin giao hàng</h3>
                </div>
                <div className="order-detail-address-body">
                  <OrderDeliveryAddress order={data} />
                  <ChangeOrderAddress order={data} onChanged={(value, notice) => { setData(value); setNotice(notice ?? "Đã đổi địa chỉ giao hàng."); }} />
                </div>
              </div>

              <div className="order-detail-info-card">
                <div className="order-detail-card-header">
                  <Truck size={16} className="text-[#0284c7]" />
                  <h3>Thông tin vận chuyển</h3>
                </div>
                <div className="order-detail-shipping-body">
                  {['GHN','PLATFORM'].includes(data.shipping_mode ?? '') ? (
                    <CustomerShippingPanel orderId={data.id} closed={["CANCELLED", "EXPIRED"].includes(data.status)} />
                  ) : (
                    <p className="text-xs text-slate-500 mb-2">
                      Đơn hàng được vận chuyển theo hình thức tiêu chuẩn của người bán.
                    </p>
                  )}
                  <OrderTimeline order={data} showActor={false} />
                </div>
              </div>
            </div>

            {/* Order Items with Store Header */}
            <div className="order-detail-items-card">
              <div className="order-history-header">
                <div className="order-header-store-section">
                  <OrderStoreLabel id={data.store_id} compact />
                  <ContactStoreButton storeId={data.store_id} orderId={data.id} compact />
                  <Link
                    to={`/stores/${data.store_id}`}
                    className="order-view-store-link"
                  >
                    <Store size={13} />
                    <span>Xem Shop</span>
                  </Link>
                </div>
              </div>

              <div className="order-detail-items-list" id="order-items">
                <h2 className="sr-only">Sản phẩm trong đơn</h2>
                {data.items?.length ? (
                  data.items.map((item, i) => (
                    <article key={typeof item.id === "string" ? item.id : i} className="order-detail-item-row">
                      <div className="order-detail-item-identity-wrap">
                        <OrderItemIdentity item={item} currentImage={images.get(String(item.variant_id ?? item.product_id))} />
                      </div>
                      <div className="order-detail-item-action-wrap">
                        {typeof item.product_id === "string" && (
                          <Link to={"/products/" + item.product_id} className="text-xs text-indigo-600 hover:underline">
                            Xem sản phẩm
                          </Link>
                        )}
                        {data.status === "COMPLETED" && typeof item.id === "string" && (
                          reviewedItemIds.has(String(item.id)) ? (
                            <span className="text-xs text-emerald-600 font-semibold px-2 py-1 bg-emerald-50 rounded">
                              ✓ Đã gửi đánh giá
                            </span>
                          ) : (
                            <button
                              type="button"
                              className="ui-button ui-button-secondary text-xs"
                              disabled={!reviewsReady} onClick={()=>openReview(item)}
                            >
                              Viết đánh giá
                            </button>
                          )
                        )}
                      </div>
                    </article>
                  ))
                ) : (
                  <p className="text-xs text-slate-500 py-4">Chưa tải được danh sách sản phẩm.</p>
                )}
              </div>
            </div>

            {/* Shopee-style Bill Summary Card at Bottom */}
            <div id="payment" tabIndex={-1} className="order-detail-bill-card" style={{scrollMarginTop:96}}>
              <div className="order-detail-bill-content">
                <div className="order-bill-row">
                  <span className="order-bill-label">Tổng tiền hàng:</span>
                  <span className="order-bill-value">{money(data.amounts.goods_vnd)}</span>
                </div>
                {data.amounts.store_discount_vnd > 0 && (
                  <div className="order-bill-row text-emerald-700">
                    <span className="order-bill-label">Giảm giá từ Shop:</span>
                    <span className="order-bill-value">-{money(data.amounts.store_discount_vnd)}</span>
                  </div>
                )}
                {data.amounts.platform_discount_vnd > 0 && (
                  <div className="order-bill-row text-emerald-700">
                    <span className="order-bill-label">Giảm giá từ Sàn:</span>
                    <span className="order-bill-value">-{money(data.amounts.platform_discount_vnd)}</span>
                  </div>
                )}
                <div className="order-bill-row">
                  <span className="order-bill-label">Phí vận chuyển:</span>
                  <span className="order-bill-value">{money(data.amounts.shipping_vnd)}</span>
                </div>
                <div className="order-bill-row order-bill-total-row">
                  <span className="order-bill-label font-medium">{data.carrier_cod_exception_vnd ? "Giá trị đơn ban đầu" : "Tổng thanh toán:"}</span>
                  <span className="order-total-price-highlight">
                    {money(data.amounts.payable_vnd)}
                  </span>
                </div>
                <div className="order-bill-row order-bill-payment-method">
                  <span className="order-bill-label">Phương thức thanh toán:</span>
                  <span className="order-bill-value text-slate-700">
                    {data.carrier_cod_exception_vnd != null ? <>{orderPaymentLabel(data)}
                      {data.collected_vnd != null && <span className="block">Sàn đã hạch toán {money(data.collected_vnd)}</span>}</>
                      : data.payment_method==='COD'&&data.payment_status==='PENDING'
                        ? paymentMethodLabel(data.payment_method)
                        : <>{paymentMethodLabel(data.payment_method, data.paid_via)} ({orderPaymentLabel(data)})</>}
                  </span>
                </div>
              </div>
            </div>

            {/* Shopee-style Bottom Sticky / Direct Action Bar */}
            <div className="order-detail-action-footer">
              <div className="order-footer-microcopy">
                {data.refund_status && (
                  <p className="order-microcopy-refund">
                    Lệnh hoàn tiền: {refundStatusLabel(data.refund_status)}{data.refund_to_wallet?" · vào ví PBL6":""}
                  </p>
                )}
                {data.status !== "COMPLETED" && (
                  <details className="return-policy-details text-xs text-slate-500 mt-1">
                    <summary className="cursor-pointer hover:underline text-slate-600">Xem chính sách đổi trả đã chốt</summary>
                    <div className="p-2 mt-1 bg-slate-50 border border-slate-200 rounded">
                      <ReturnPolicyNotice policy={data.return_policy_snapshot} />
                    </div>
                  </details>
                )}
              </div>

              <div className="order-footer-actions">
                {data.payment_status === "UNKNOWN" && !stale && (
                  <button type="button" className="ui-button ui-button-secondary" onClick={() => setReload(n => n + 1)}>
                    Làm mới
                  </button>
                )}
                {canCancel && (
                  <button
                    type="button"
                    className="ui-button ui-button-secondary text-rose-600 border-rose-300 hover:bg-rose-50"
                    disabled={busy || stale}
                    id="cancel"
                    onClick={() => { setError(undefined); setCancelReasonPreset(""); setReason(""); setShowCancelModal(true); }}
                  >
                    {requestMode ? "Yêu cầu hủy đơn" : "Hủy đơn hàng"}
                  </button>
                )}
                {data.cancel_request && (beforeHandover(data) || !["REQUESTED", "CANCELLING"].includes(data.cancel_request.status)) && (
                  <p className="order-microcopy-refund" role="status">
                    {data.cancel_request.status === "REQUESTED"
                      ? `Đã gửi yêu cầu hủy. Shop trả lời trước ${new Date(data.cancel_request.respond_by).toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" })}. Quá hạn, hệ thống sẽ yêu cầu hủy nếu hãng chưa lấy hàng.`
                      : data.cancel_request.status === "CANCELLING"
                        ? "Đang chờ hãng xác nhận hủy lịch lấy hàng. Khoản đã thanh toán sẽ được hoàn sau khi hủy thành công."
                        : data.cancel_request.status === "REJECTED"
                          ? `Không hủy được: ${data.cancel_request.decision_note ?? "Shop không nêu lý do"}.`
                          : "Yêu cầu hủy đã được chấp nhận."}
                  </p>
                )}
                {canStartOrderPayment(data) && (
                  <Link
                    to={"/orders/" + data.id + "/pay"}
                    className="ui-button ui-button-primary order-btn-highlight"
                  >
                    Thanh toán ngay
                  </Link>
                )}
                {(data.status === "COMPLETED" || data.status === "CANCELLED") && (
                  <button
                    type="button"
                    className="ui-button ui-button-primary order-btn-highlight"
                    disabled={repurchasing}
                    onClick={handleRepurchase}
                  >
                    {repurchasing ? "Đang thêm giỏ..." : "Mua lại"}
                  </button>
                )}
                {data.status === "COMPLETED" && (
                  <Link to="/customer/reviews" className="ui-button ui-button-secondary">
                    Đánh giá của tôi
                  </Link>
                )}
              </div>
            </div>

            <OwnDeliveryReturn order={data} data={deliveryReturn}/>
            {stale && !cancelModalOpen && !error && (
              <div className="text-xs text-amber-700 bg-amber-50 p-3 rounded-lg border border-amber-200 mt-3" role="alert">
                <p>Đơn vừa thay đổi. Hãy tải lại trước khi tiếp tục.</p>
                <button type="button" onClick={() => setReload(value => value + 1)}>Làm mới</button>
              </div>
            )}
            {notice && <p role="status" className="text-xs text-emerald-700 bg-emerald-50 p-3 rounded-lg border border-emerald-200 mt-3">{notice}</p>}
            {data && <OrderReturnsPanel order={data} />}

            {/* Cancel Order Modal */}
            {cancelModalOpen && (
              <Modal label="Hủy đơn hàng" busy={busy} onClose={closeCancelModal}>
                <header className="modal-section-header">
                  <h2>{requestMode ? "Yêu cầu hủy đơn" : "Hủy đơn hàng"} #{orderCode(data.id)}</h2>
                </header>
                <form
                  onSubmit={cancel}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !(event.target instanceof HTMLButtonElement)) event.preventDefault();
                  }}
                  className="space-y-4 my-2"
                >
                  <p className="text-xs text-slate-600">
                    {requestMode
                      ? "Shop có 24 giờ để phản hồi. Nếu hãng đã lấy hàng, đơn sẽ tiếp tục được giao."
                      : "Shop sẽ thấy lý do bạn chọn."}
                  </p>
                  <p className="text-xs text-slate-600">
                    {data.amounts.payable_vnd > 0 && data.payment_status === "SUCCEEDED"
                      ? `Hoàn ${data.amounts.payable_vnd.toLocaleString("vi-VN")} ₫ vào ví PBL6. `
                      : data.payment_status==='UNKNOWN'?'Đang đối soát khoản thu. ':'Chưa thu tiền, không phát sinh hoàn tiền. '}
                    Voucher đã dùng được trả lại khi mọi đơn dùng chung voucher đều hủy. Các đơn khác cùng lần đặt không bị ảnh hưởng.
                  </p>
                  {error != null && <ErrorView error={error} />}
                  {stale && <button type="button" className="ui-button ui-button-secondary" onClick={() => setReload((n) => n + 1)}>Làm mới</button>}
                  <fieldset className="order-cancel-reasons" disabled={busy || stale}>
                    <legend className="text-sm font-medium mb-2">Lý do hủy</legend>
                    {[
                      "Muốn thay đổi sản phẩm / phân loại",
                      "Tìm thấy giá tốt hơn ở nơi khác",
                      "Đổi ý, không muốn mua nữa",
                      "Khác",
                    ].map((reasonOpt) => (
                      <label key={reasonOpt} className="flex items-center gap-2 text-xs cursor-pointer">
                        <input
                          type="radio"
                          name="cancelReason"
                          value={reasonOpt}
                          checked={cancelReasonPreset === reasonOpt}
                          onChange={() => setCancelReasonPreset(reasonOpt)}
                        />
                        <span>{reasonOpt}</span>
                      </label>
                    ))}
                  </fieldset>
                  {cancelReasonPreset === "Khác" && (
                    <div>
                      <label htmlFor="customer-cancel-details" className="block text-xs font-medium text-slate-700 mb-1">Chi tiết lý do</label>
                      <input
                        id="customer-cancel-details"
                        className="w-full text-xs p-2 border border-slate-300 rounded"
                        placeholder="Nhập lý do cụ thể..."
                        maxLength={200}
                        value={reason}
                        disabled={busy || stale}
                        onChange={(e) => setReason(e.target.value)}
                        required
                      />
                    </div>
                  )}
                  <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      className="ui-button ui-button-secondary text-xs"
                      onClick={closeCancelModal}
                      disabled={busy}
                    >
                      Đóng
                    </button>
                    <button
                      type="submit"
                      className="ui-button ui-button-primary bg-rose-600 hover:bg-rose-700 text-xs text-white"
                      disabled={busy || stale || !cancelReason}
                    >
                      {busy ? "Đang gửi..." : requestMode ? "Gửi yêu cầu hủy" : "Xác nhận hủy đơn"}
                    </button>
                  </div>
                </form>
              </Modal>
            )}

            {/* In-page Review Modal */}
            {reviewingItem && (
              <Modal label="Đánh giá sản phẩm" busy={reviewBusy} onClose={closeReview}>
                <header className="modal-section-header">
                  <h2>Đánh giá sản phẩm đã mua</h2>
                </header>
                <form onSubmit={submitItemReview} className="space-y-4 my-2">
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                    <strong className="block text-xs text-slate-800">
                      {String((reviewingItem.product_snapshot as Record<string, unknown> | undefined)?.title ?? (reviewingItem as { title_snapshot?: string }).title_snapshot ?? "Sản phẩm")}
                    </strong>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-2">Chất lượng sản phẩm:</label>
                    <StarPicker
                      value={reviewRating}
                      disabled={reviewBusy}
                      onChange={setReviewRating}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Nội dung đánh giá:</label>
                    <textarea
                      rows={3}
                      className="w-full text-xs p-2 border border-slate-300 rounded"
                      placeholder="Hãy chia sẻ trải nghiệm về sản phẩm để giúp người mua khác..."
                      maxLength={2000}
                      value={reviewBody}
                      disabled={reviewBusy}
                      onChange={(e) => setReviewBody(e.target.value)}
                      required
                    />
                  </div>
                  {reviewError && (
                    <p className="text-xs text-rose-600">{reviewError}</p>
                  )}
                  <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      className="ui-button ui-button-secondary text-xs"
                      onClick={closeReview}
                      disabled={reviewBusy}
                    >
                      Hủy bỏ
                    </button>
                    <button
                      type="submit"
                      className="ui-button ui-button-primary text-xs"
                      disabled={reviewBusy || !reviewRating || !reviewBody.trim()}
                    >
                      {reviewBusy ? "Đang gửi..." : "Gửi đánh giá"}
                    </button>
                  </div>
                </form>
              </Modal>
            )}
          </>
        )
      )}
    </section>
  );
}
export default OrderDetailPage;
