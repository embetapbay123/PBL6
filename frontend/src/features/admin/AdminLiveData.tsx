import {Button as UiButton} from '../../components/ui/Button';
import {OrderQueue} from '../../components/OrderQueue';
import { useCallback, useEffect, useState } from 'react';
import {Link,useLocation,useNavigate} from 'react-router-dom';
import {useQuery} from '@tanstack/react-query';
import type {OperationOutputs} from '../../api/operations.generated';
import {OrderListFilters,OrderStoreLabel,useOrderListFilters,refundStatusLabel,paymentMethodLabel,orderPaymentLabel} from '../../components/OrderListTools';
import {OrderClosureDetails,OrderPackingSheet,orderStatusLabel,ReturnPolicyNotice,OrderTimeline} from '../../components/OrderPresentation';
import {RefreshCw} from 'lucide-react';
import {Modal} from '../../components/Modal';
import { callOperation } from '../../api/operations';
import { isOpenDispute } from '../returns/dispute';
import { ErrorView, Loading, Pagination } from '../../bootstrap/components';

type AdminOrder=OperationOutputs['listAllOrders']['items'][number];
const money = (value: number) => new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(value);

/** D-181: show the refunded amount next to the payable amount; never hide a partial refund behind a status. */
function refundSummary(order:AdminOrder){
  const status=order.refund_status?refundStatusLabel(order.refund_status):undefined;
  if(order.refunded_vnd)return `Đã hoàn ${money(order.refunded_vnd)} / ${money(order.amounts.payable_vnd)}`+(status?' · '+status:'');
  if(order.refund_status==='SUCCEEDED'||order.payment_status==='REFUNDED')return 'Đã có lệnh hoàn · xem số tiền trong yêu cầu đổi trả';
  return status??'Chưa có kết quả hoàn';
}
function OrderDialog({order,close,stale}:{order:AdminOrder;close:()=>void;stale:boolean}){
  const code='#'+order.id.slice(-8).toUpperCase();
  const [copied,setCopied]=useState('');
  const closed=['CANCELLED','EXPIRED'].includes(order.status);
  const noCharge=!order.carrier_cod_exception_vnd&&closed&&['CANCELLED','FAILED','PENDING'].includes(order.payment_status??'');
  const numbers=[['Mã đơn',order.id],['Mã nhóm mua',order.purchase_group_id],['Mã Shop',order.store_id]];
  const rows=[
    ['Phương thức',paymentMethodLabel(order.payment_method,order.paid_via)],
    ['Thanh toán',orderPaymentLabel(order)],
    ['Hoàn tiền',order.refund_to_wallet?refundSummary(order)+' · vào ví PBL6':noCharge?'Không phát sinh':refundSummary(order)],
    ['Tiền hàng',money(order.amounts.goods_vnd)],
    ['Giảm giá',money(order.amounts.store_discount_vnd+order.amounts.platform_discount_vnd)],
    ['Phí giao hàng',money(order.amounts.shipping_vnd)],
    [closed?'Giá trị ban đầu':'Phải trả',money(order.amounts.payable_vnd)],
    ...(order.collected_vnd!=null||noCharge?[[order.carrier_cod_exception_vnd?'Sàn đã hạch toán':'Đã thu',money(order.collected_vnd??0)]]:[]),
  ];
  return <Modal label={'Chi tiết đơn '+order.id} onClose={close}>
    <header className="admin-order-sticky">
      <h2 tabIndex={-1} autoFocus>Đơn {code}</h2>
      <UiButton variant="secondary" type="button" onClick={close}>Đóng</UiButton>
    </header>
    {stale && <p role="alert">Chưa cập nhật được đơn này. Tải lại trước khi tư vấn thanh toán.</p>}
    <OrderStoreLabel id={order.store_id} compact/> · {order.awaiting_return_inspection?'Đã về Shop, chờ kiểm hàng':orderStatusLabel(order.status)}
    <OrderClosureDetails order={order}/>
    <dl className="admin-order-details">{rows.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    <div className="ui-actions">
      <Link className="ui-button ui-button-secondary" to={"/admin?tab=audit&source=commerce&target_type=Order&target_id="+order.id}>Nhật ký đơn</Link>
      {order.has_delivery_return&&<Link className="ui-button ui-button-primary" to={'/admin?tab=delivery-returns&order_id='+order.id}>Xem biên bản chuyển hoàn</Link>}
      {(order.has_return_request||order.has_return_request==null&&!closed)&&<Link className="ui-button ui-button-secondary" to={'/admin?tab=returns&order_id='+order.id}>Xem yêu cầu đổi trả</Link>}
    </div>
    <details className="admin-order-codes"><summary>Đối soát mã</summary>{numbers.map(([label,value])=><p key={label}>{label} <code style={{overflowWrap:'anywhere'}}>{value}</code>{' '}
      <UiButton variant="secondary" onClick={async()=>{try{await navigator.clipboard.writeText(value);setCopied(label);}catch{setCopied('');}}}>{copied===label?'Đã sao chép':'Sao chép '+label.toLowerCase()}</UiButton>
    </p>)}</details>
    <OrderPackingSheet order={order}/>
    <details><summary>Chính sách đổi trả khi đặt đơn</summary><ReturnPolicyNotice policy={order.return_policy_snapshot}/></details>
    <OrderTimeline order={order}/>
  </Modal>;
}
export function AdminOrders() {
  const filters=useOrderListFilters(),[selected,setSelected]=useState<AdminOrder>();
  const location = useLocation(), navigate = useNavigate();
  const linkedOrderId: unknown = location.state?.openOrderId;
  const query=useQuery({queryKey:['admin-orders',filters.query],staleTime:0,queryFn:({signal})=>callOperation('listAllOrders',{query:filters.query},{signal})});
  const current = query.data?.items.find(row => row.id === selected?.id);
  const linkedOrder = typeof linkedOrderId === 'string' && linkedOrderId === filters.query.q
    ? query.data?.items.find(order => order.id === linkedOrderId)
    : undefined;
  useEffect(()=>setSelected(undefined),[JSON.stringify(filters.query)]);
  useEffect(()=>{if (linkedOrder) setSelected(linkedOrder);},[linkedOrder?.id]);
  useEffect(()=>{if(query.data&&!query.isFetching&&!query.error&&filters.page>Math.max(1,Math.ceil(query.data.total/query.data.size)))filters.set('page',String(Math.max(1,Math.ceil(query.data.total/query.data.size))),{replace:true});},[query.data,query.isFetching,query.error,filters.page]);
  return <section className="boot-card"><div className="seller-products-toolbar"><h1>Đơn hàng toàn sàn</h1><UiButton variant="secondary" type="submit" disabled={query.isFetching} onClick={()=>void query.refetch()}><RefreshCw size={15}/>Tải lại</UiButton></div>
    <OrderListFilters filters={filters} admin/>
    {query.error?<ErrorView error={query.error} onRetry={()=>void query.refetch()}/>:query.isPending?<Loading/>:query.data&&<>
      <p role="status">{query.data.total.toLocaleString('vi-VN')} đơn phù hợp · trang {filters.page}.</p>
      <OrderQueue admin orders={query.data.items} onOpen={id=>setSelected(query.data.items.find(order=>order.id===id))}/><Pagination page={filters.page} size={query.data.size} total={query.data.total} onPage={page=>filters.set('page',String(page))}/>
    </>}
    {selected&&<OrderDialog key={selected.id} order={current ?? selected} stale={!!query.error || !current} close={()=>location.state?.fromReport && selected.id===linkedOrderId ? navigate(-1) : setSelected(undefined)}/>}
  </section>;
}

/** Work waiting on an Administrator, counted from the existing list endpoints (one row each). */
const adminTodos = [
  { key: 'applications', label: 'Đơn mở gian hàng chờ duyệt', to: '/admin/store-applications',
    count: (signal: AbortSignal) => callOperation('listStoreApplications', { query: { page: 1, size: 1, status: 'PENDING' } }, { signal }) },
  { key: 'refund-failed', label: 'Hoàn tiền thất bại', to: '/admin?tab=orders&refund_status=FAILED',
    count: (signal: AbortSignal) => callOperation('listAllOrders', { query: { page: 1, size: 1, refund_status: 'FAILED' } }, { signal }) },
  { key: 'refund-unknown', label: 'Hoàn tiền chưa rõ kết quả', to: '/admin?tab=orders&refund_status=UNKNOWN',
    count: (signal: AbortSignal) => callOperation('listAllOrders', { query: { page: 1, size: 1, refund_status: 'UNKNOWN' } }, { signal }) },
  { key: 'payment-unknown', label: 'Thanh toán chưa rõ kết quả', to: '/admin?tab=orders&payment_status=UNKNOWN',
    count: (signal: AbortSignal) => callOperation('listAllOrders', { query: { page: 1, size: 1, payment_status: 'UNKNOWN' } }, { signal }) },
  { key: 'recovering', label: 'Đơn đang đối soát', to: '/admin?tab=orders&status=RECOVERING',
    count: (signal: AbortSignal) => callOperation('listAllOrders', { query: { page: 1, size: 1, status: 'RECOVERING' } }, { signal }) },
  // D-249: customers waiting on an Admin ruling, counted with the same rule as the dispute tab.
  { key: 'disputes', label: 'Tranh chấp đổi trả chờ phán quyết', to: '/admin?tab=returns&dispute=1',
    count: async (signal: AbortSignal) => {
      let total = 0;
      for (let page = 1; ; page++) {
        const result = await callOperation('listAdminReturnRequests', { query: { page, size: 50 } }, { signal });
        total += result.items.filter(isOpenDispute).length;
        if (!result.items.length || page * result.size >= result.total) return { total };
      }
    } },
] as const;

function AdminTodoList() {
  const query = useQuery({
    queryKey: ['admin-todos'],
    staleTime: 30_000,
    queryFn: ({ signal }) => Promise.all(adminTodos.map(async todo => {
      try { return { ...todo, total: (await todo.count(signal)).total }; }
      catch { return { ...todo, total: undefined }; }
    })),
  });
  const open = query.data?.filter(todo => todo.total !== 0) ?? [];
  return <section className="boot-card admin-todo" aria-labelledby="admin-todo-title">
    <h3 id="admin-todo-title">Việc cần xử lý</h3>
    {query.isPending ? <Loading /> : open.length === 0 ? <p role="status">Không có việc tồn đọng.</p> :
      <ul className="admin-todo-list">{open.map(todo => <li key={todo.key}>
        <Link to={todo.to}><span>{todo.label}</span><strong>{todo.total === undefined ? 'Không tải được' : todo.total.toLocaleString('vi-VN')}</strong></Link>
      </li>)}</ul>}
  </section>;
}

export function AdminDashboardSummary() {
  const [data, setData] = useState<Record<string, number | null>>(); const [error, setError] = useState<unknown>(); const [loading, setLoading] = useState(true);
  const load = useCallback(async () => { setLoading(true); setError(undefined); try { setData(await callOperation('getPlatformDashboard', {}) as Record<string, number | null>); } catch (cause) { setError(cause); } finally { setLoading(false); } }, []);
  useEffect(() => { void load(); }, [load]);
  const metricLabels: Record<string, string> = {
    order_value_vnd: "Tổng giá trị đơn đặt",
    completed_goods_revenue_vnd: "Doanh thu hàng đã hoàn tất",
    collected_vnd: "Thực thu (COD & thanh toán)",
    refunded_vnd: "Đã hoàn trả",
    store_count: "Gian hàng",
    user_count: "Người dùng",
  };
  return <><AdminTodoList /><section className="boot-card"><h3>Tổng quan nền tảng</h3>{error !== undefined && <ErrorView error={error} />}{loading ? <Loading /> : data && <>
    <dl className="admin-metric-grid">{Object.entries(data).map(([key, value]) => <div key={key}><dt>{metricLabels[key] ?? key}</dt><dd>{value == null ? 'Chưa có dữ liệu' : key.endsWith('_vnd') ? money(value) : value.toLocaleString('vi-VN')}</dd></div>)}</dl>
    <div className="ui-actions"><UiButton variant="secondary" type="submit" onClick={() => void load()}>Tải lại</UiButton><Link className="ui-button ui-button-primary" to="/admin?tab=orders">Quản lý đơn hàng</Link></div>
  </>}</section></>;
}

type MetricsResponse = {
  index_status?: string; model_version?: string | null; dataset_version?: string | null; last_training_at?: string | null;
  evaluation_status?: 'NOT_RUN' | 'RUNNING' | 'COMPLETED' | 'FAILED' | string; mode?: 'mock' | 'real' | string;
  metrics?: Record<string, unknown> | null;
};
const AI_FIELD_LABELS: Record<string, string> = {
  requests: 'Tổng lượt yêu cầu',
  latency_ms: 'Độ trễ trung bình (ms)',
  latency_p95_ms: 'Độ trễ P95 (ms)',
  fallback_rate: 'Tỷ lệ dùng dự phòng',
  actual_tokens: 'Số token thực tế',
  cost_usd: 'Chi phí ước tính (USD)',
  token_samples: 'Số mẫu thống kê token',
  cost_samples: 'Số mẫu thống kê chi phí',
  sample_window: 'Phạm vi mẫu thống kê',
  sample_limitations: 'Ghi chú phạm vi',
  versions: 'Phiên bản mô hình',
};

const AI_ENUM_LABELS: Record<string, string> = {
  real: 'Chạy thực tế',
  mock: 'Dữ liệu giả lập',
  LIVE_LEXICAL_BASELINE: 'Tìm kiếm từ khóa cơ bản',
  NOT_RUN: 'Chưa chạy',
  RUNNING: 'Đang chạy',
  COMPLETED: 'Hoàn tất',
  FAILED: 'Thất bại',
  ALL_RETAINED_TRACES: 'Toàn bộ lịch sử được lưu giữ',
  'Seed/test traffic may be present; unknown costs/tokens are not zero. Owner excludes mixed-Store traces.':
    'Có thể bao gồm lưu lượng kiểm thử; chi phí/token chưa xác định không đồng nghĩa bằng 0.',
};

const formatAiDate = (text: string) => {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(text)) return null;
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : date.toLocaleString('vi-VN');
};

/** Numbers read by their meaning: milliseconds, rates, money, then plain counts. */
const formatMetricNumber = (value: number, key?: string): string => {
  if (!Number.isFinite(value)) return 'Không hợp lệ';
  if (key?.endsWith('_ms')) return Math.round(value).toLocaleString('vi-VN') + ' ms';
  if (key?.endsWith('_rate')) return (value * 100).toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + '%';
  if (key?.endsWith('_usd')) return '$' + value.toLocaleString('en-US', { maximumFractionDigits: 4 });
  return value.toLocaleString('vi-VN', { maximumFractionDigits: 2 });
};

const metricValue = (value: unknown, key?: string): string => {
  if (value === null || value === undefined || value === '') return 'Chưa có dữ liệu';
  if (typeof value === 'number') return formatMetricNumber(value, key);
  if (typeof value === 'boolean') return value ? 'Có' : 'Không';
  if (Array.isArray(value)) return value.length ? value.map(v => metricValue(v)).join(', ') : 'Chưa có';
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>);
    if (!entries.length) return 'Chưa có';
    return entries.map(([k, v]) => `${AI_FIELD_LABELS[k] ?? k}: ${metricValue(v, k)}`).join(' · ');
  }
  const text = String(value);
  return formatAiDate(text) ?? AI_ENUM_LABELS[text] ?? text;
};

export function AdminAiMetrics() {
  const [data, setData] = useState<MetricsResponse>(); const [error, setError] = useState<unknown>(); const [loading, setLoading] = useState(true);
  const load = useCallback(async () => { setLoading(true); setError(undefined); try { setData(await callOperation('getAiMetrics', {}) as MetricsResponse); } catch (cause) { setError(cause); } finally { setLoading(false); } }, []);
  useEffect(() => { void load(); }, [load]);
  const metrics = data?.metrics ?? undefined;
  return <section className="boot-card"><h3>Chỉ số & trạng thái vận hành AI</h3>{error !== undefined && <><p>Chưa tải được chỉ số AI.</p><ErrorView error={error} onRetry={()=>void load()} retryBusy={loading}/></>}{loading ? <Loading /> : data && <>
    <dl>{[['Chế độ vận hành', data.mode], ['Trạng thái chỉ mục', data.index_status], ['Phiên bản mô hình', data.model_version], ['Phiên bản bộ dữ liệu', data.dataset_version], ['Đánh giá mô hình', data.evaluation_status], ['Lần huấn luyện cuối', data.last_training_at]].map(([key, value]) =>
      <div key={String(key)} style={{ display: 'flex', gap: '1rem', padding: '6px 0', borderBottom: '1px solid #f1f5f9' }}><dt style={{ minWidth: '210px', color: '#64748b' }}>{key}</dt><dd style={{ margin: 0 }}>{metricValue(value, String(key))}</dd></div>)}</dl>
    {data.mode === 'mock' && <p role="note">Chế độ giả lập: đây không phải số liệu vận hành thật.</p>}
    {data.evaluation_status === 'NOT_RUN' && <p role="status">Chưa có lượt đánh giá. Không có kết quả để báo cáo.</p>}
    {data.evaluation_status === 'RUNNING' && <p role="status">Lượt đánh giá đang chạy.</p>}
    {data.evaluation_status === 'FAILED' && <p role="alert">Lượt đánh giá gần nhất thất bại.</p>}
    {data && <><h4>{data.evaluation_status === 'COMPLETED' ? 'Chỉ số đánh giá' : 'Thống kê vận hành'}</h4>{metrics && Object.keys(metrics).length ? <dl>{Object.entries(metrics).map(([key, value]) => <div key={key} style={{ display: 'flex', gap: '1rem', padding: '6px 0', borderBottom: '1px solid #f1f5f9' }}><dt style={{ minWidth: '210px', color: '#64748b' }}>{AI_FIELD_LABELS[key] ?? key}</dt><dd style={{ margin: 0 }}>{metricValue(value, String(key))}</dd></div>)}</dl> : <p>Chưa có dữ liệu thống kê.</p>}</>}
    <button onClick={() => void load()}>Tải lại</button>
  </>}</section>;
}
