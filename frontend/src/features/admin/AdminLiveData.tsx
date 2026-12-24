import {Button as UiButton} from '../../components/ui/Button';
import {StoreOrderQueue} from '../../live/seller/StoreOrderQueue';
import {SellerPageHeader,SellerRefreshButton,SellerTopPager} from '../../components/seller/SellerPage';
import { useCallback, useEffect, useState } from 'react';
import {Link,useLocation,useNavigate} from 'react-router-dom';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import type {OperationOutputs} from '../../api/operations.generated';
import {OrderListFilters,OrderStatusTabs,OrderStoreLabel,useOrderListFilters,refundStatusLabel,paymentMethodLabel,orderPaymentLabel} from '../../components/OrderListTools';
import {OrderClosureDetails,OrderPackingSheet,orderStatusLabel,ReturnPolicyNotice,OrderTimeline} from '../../components/OrderPresentation';
import {Modal} from '../../components/Modal';
import { callOperation } from '../../api/operations';
import { isOpenDispute } from '../returns/dispute';
import { ErrorView, Loading, Pagination } from '../../bootstrap/components';

type AdminOrder=OperationOutputs['listAllOrders']['items'][number];
const money = (value: number) => new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(value).replace(/\s(?=₫)/u, '');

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
    <div className="admin-order-dialog">
    <header className="admin-order-sticky">
      <h2 tabIndex={-1} autoFocus>Đơn {code}</h2>
      <UiButton variant="secondary" type="button" onClick={close}>Đóng</UiButton>
    </header>
    {stale && <p role="alert">Chưa cập nhật được đơn này. Tải lại trước khi tư vấn thanh toán.</p>}
    <p className="admin-order-state">Shop: <OrderStoreLabel id={order.store_id} compact/> · {order.awaiting_return_inspection?'Đã về Shop, chờ kiểm hàng':orderStatusLabel(order.status)}</p>
    <OrderClosureDetails order={order}/>
    <dl className="admin-facts admin-order-details">{rows.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    <div className="ui-actions">
      <Link className="ui-button ui-button-secondary" to={"/admin?tab=audit&source=commerce&target_type=Order&target_id="+order.id}>Nhật ký đơn</Link>
      {order.has_delivery_return&&<Link className="ui-button ui-button-primary" to={'/admin?tab=delivery-returns&order_id='+order.id}>Xem biên bản chuyển hoàn</Link>}
      {(order.has_return_request||order.has_return_request==null&&!closed)&&<Link className="ui-button ui-button-secondary" to={'/admin?tab=returns&order_id='+order.id}>Xem yêu cầu đổi trả</Link>}
    </div>
    <details className="admin-order-codes"><summary>Mã kỹ thuật</summary>{numbers.map(([label,value])=><p key={label}>{label} <code style={{overflowWrap:'anywhere'}}>{value}</code>{' '}
      <UiButton variant="secondary" onClick={async()=>{try{await navigator.clipboard.writeText(value);setCopied(label);}catch{setCopied('');}}}>{copied===label?'Đã sao chép':'Sao chép '+label.toLowerCase()}</UiButton>
    </p>)}</details>
    <OrderPackingSheet order={order} admin showPayment={!closed}/>
    <details><summary>Chính sách đổi trả khi đặt đơn</summary><ReturnPolicyNotice policy={order.return_policy_snapshot}/></details>
    <OrderTimeline order={order}/>
    </div>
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
  return <section>
    <SellerPageHeader title="Đơn hàng" actions={<SellerRefreshButton busy={query.isFetching} onClick={()=>void query.refetch()}/>}/>
    <div className="seller-panel seller-orders-panel">
      <OrderStatusTabs filters={filters} admin/>
      <OrderListFilters filters={filters} admin/>
      {query.error?<ErrorView error={query.error} onRetry={()=>void query.refetch()}/>:query.isPending?<Loading/>:query.data&&<>
        <div className="seller-result-row">
          <p className="table-result-note" role="status">{query.data.total.toLocaleString('vi-VN')} đơn hàng</p>
          <SellerTopPager page={filters.page} size={query.data.size} total={query.data.total} onPage={page=>filters.set('page',String(page))}/>
        </div>
        <StoreOrderQueue admin orders={query.data.items} onOpen={id=>setSelected(query.data.items.find(order=>order.id===id))}/>
        <Pagination page={filters.page} size={query.data.size} total={query.data.total} showTotal={false} onPage={page=>filters.set('page',String(page))}/>
      </>}
    </div>
    {selected&&<OrderDialog key={selected.id} order={current ?? selected} stale={!!query.error || !current} close={()=>location.state?.fromReport && selected.id===linkedOrderId ? navigate(-1) : setSelected(undefined)}/>}
  </section>;
}

/** Work waiting on an Administrator, counted from the existing list endpoints (one row each). */
const adminTodos = [
  { key: 'applications', label: 'Hồ sơ mở Shop chờ duyệt', to: '/admin/store-applications',
    count: (signal: AbortSignal) => callOperation('listStoreApplications', { query: { page: 1, size: 1, status: 'PENDING' } }, { signal }) },
  { key: 'refund-failed', label: 'Hoàn tiền thất bại', to: '/admin?tab=orders&refund_status=FAILED',
    count: (signal: AbortSignal) => callOperation('listAllOrders', { query: { page: 1, size: 1, refund_status: 'FAILED' } }, { signal }) },
  { key: 'refund-unknown', label: 'Hoàn tiền chưa rõ', to: '/admin?tab=orders&refund_status=UNKNOWN',
    count: (signal: AbortSignal) => callOperation('listAllOrders', { query: { page: 1, size: 1, refund_status: 'UNKNOWN' } }, { signal }) },
  { key: 'payment-unknown', label: 'Thanh toán chưa rõ', to: '/admin?tab=orders&payment_status=UNKNOWN',
    count: (signal: AbortSignal) => callOperation('listAllOrders', { query: { page: 1, size: 1, payment_status: 'UNKNOWN' } }, { signal }) },
  { key: 'recovering', label: 'Đơn đang khôi phục', to: '/admin?tab=orders&status=RECOVERING',
    count: (signal: AbortSignal) => callOperation('listAllOrders', { query: { page: 1, size: 1, status: 'RECOVERING' } }, { signal }) },
  // D-249: customers waiting on an Admin ruling, counted with the same rule as the dispute tab.
  { key: 'disputes', label: 'Tranh chấp chờ phán quyết', to: '/admin?tab=returns&dispute=1',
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
  const cells = query.data ?? adminTodos.map(todo => ({ ...todo, total: null }));
  return <section className="seller-panel" aria-labelledby="admin-todo-title">
    <header className="seller-panel-head"><h2 id="admin-todo-title">Danh sách cần làm</h2><span>Những việc đang chờ quản trị viên</span></header>
    <div className="seller-todo-grid">{cells.map(todo => <Link key={todo.key} to={todo.to} className={'seller-todo-cell' + (todo.total ? ' has-work' : '')}>
      <strong>{todo.total === undefined ? '!' : todo.total === null ? '…' : todo.total.toLocaleString('vi-VN')}</strong>
      <span>{todo.label}{todo.total === undefined && ' (không tải được)'}</span>
    </Link>)}</div>
  </section>;
}

export function AdminDashboardSummary() {
  const cache = useQueryClient();
  const [data, setData] = useState<Record<string, number | null>>(); const [error, setError] = useState<unknown>(); const [loading, setLoading] = useState(true);
  const load = useCallback(async () => { setLoading(true); setError(undefined); try { setData(await callOperation('getPlatformDashboard', {}) as Record<string, number | null>); } catch (cause) { setError(cause); } finally { setLoading(false); } }, []);
  useEffect(() => { void load(); }, [load]);
  const metricLabels: Record<string, string> = {
    order_value_vnd: "Giá trị đơn đặt",
    completed_goods_revenue_vnd: "Tiền hàng hoàn tất",
    collected_vnd: "Đã thu (COD và online)",
    refunded_vnd: "Đã hoàn tiền",
    store_count: "Shop",
    user_count: "Tài khoản",
  };
  return <section className="seller-overview">
    <SellerPageHeader title="Tổng quan" actions={<SellerRefreshButton busy={loading} onClick={() => { void load(); void cache.invalidateQueries({ queryKey: ['admin-todos'] }); }} />} />
    <div className="admin-stack">
      <AdminTodoList />
      <section className="seller-panel" aria-labelledby="admin-figures-title">
        <header className="seller-panel-head"><h2 id="admin-figures-title">Số liệu toàn sàn</h2><span>Từ khi mở sàn</span><Link to="/admin?tab=reports">Xem thêm ›</Link></header>
        {error !== undefined && <ErrorView error={error} onRetry={() => void load()} />}
        {loading && !data ? <Loading /> : data && <dl className="seller-sales-kpis admin-kpis">{Object.entries(data).map(([key, value]) =>
          <div key={key}><dt>{metricLabels[key] ?? key}</dt><dd>{value == null ? 'Chưa có dữ liệu' : key.endsWith('_vnd') ? money(value) : value.toLocaleString('vi-VN')}</dd></div>)}</dl>}
      </section>
    </div>
  </section>;
}

type MetricsResponse = {
  index_status?: string; model_version?: string | null; dataset_version?: string | null; last_training_at?: string | null;
  evaluation_status?: 'NOT_RUN' | 'RUNNING' | 'COMPLETED' | 'FAILED' | string; mode?: 'mock' | 'real' | string;
  metrics?: Record<string, unknown> | null;
};
const AI_FIELD_LABELS: Record<string, string> = {
  requests: 'Tổng lượt yêu cầu',
  latency_ms: 'Độ trễ trung bình',
  latency_p95_ms: 'Độ trễ P95',
  fallback_rate: 'Tỷ lệ dùng dự phòng',
  actual_tokens: 'Số token thực tế',
  cost_usd: 'Chi phí ước tính',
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
  const facts = (rows: [string, unknown, string?][]) => <dl className="admin-facts">{rows.map(([label, value, key]) =>
    <div key={label}><dt>{label}</dt><dd>{metricValue(value, key)}</dd></div>)}</dl>;
  // Raw settings and version maps are for engineers; the rest reads as figures.
  const entries = Object.entries(metrics ?? {});
  const raw = entries.filter(([key, value]) => ['versions', 'token_samples', 'cost_samples', 'sample_window', 'sample_limitations'].includes(key) || (typeof value === 'object' && value !== null));
  const figures = entries.filter(entry => !raw.includes(entry));
  return <section>
    <SellerPageHeader title="Vận hành AI" actions={<SellerRefreshButton busy={loading} onClick={() => void load()} />} />
    {error !== undefined && <ErrorView error={error} onRetry={()=>void load()} retryBusy={loading}/>}
    {loading && !data ? <Loading /> : data && <div className="admin-stack">
      <section className="seller-panel" aria-labelledby="ai-figures-title">
        <header className="seller-panel-head"><h2 id="ai-figures-title">Chỉ số</h2><span>{data.evaluation_status === 'COMPLETED' ? 'Kết quả đánh giá gần nhất' : 'Thống kê từ các lượt chat đã lưu'}</span></header>
        {data.mode === 'mock' && <p role="note">Chế độ giả lập: đây không phải số liệu vận hành thật.</p>}
        {figures.length ? <dl className="seller-sales-kpis admin-kpis">{figures.map(([key, value]) =>
          <div key={key}><dt>{AI_FIELD_LABELS[key] ?? key}</dt><dd>{metricValue(value, key)}</dd></div>)}</dl> : <p>Chưa có dữ liệu thống kê.</p>}
        {!!raw.length && <details className="technical-id"><summary>Phạm vi mẫu và phiên bản</summary>{facts(raw.map(([key, value]) => [AI_FIELD_LABELS[key] ?? key, value, key]))}</details>}
      </section>
      <section className="seller-panel" aria-labelledby="ai-config-title">
        <header className="seller-panel-head"><h2 id="ai-config-title">Cấu hình</h2></header>
        {facts([['Chế độ vận hành', data.mode], ['Trạng thái chỉ mục', data.index_status], ['Đánh giá mô hình', data.evaluation_status], ['Lần huấn luyện cuối', data.last_training_at]])}
        {data.evaluation_status === 'FAILED' && <p role="alert">Lượt đánh giá gần nhất thất bại.</p>}
        <details className="technical-id"><summary>Phiên bản kỹ thuật</summary>{facts([['Mô hình', data.model_version], ['Bộ dữ liệu', data.dataset_version]])}</details>
      </section>
    </div>}
  </section>;
}
