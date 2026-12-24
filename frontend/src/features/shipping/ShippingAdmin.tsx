import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {Link,useSearchParams} from 'react-router-dom';
import {callOperation} from '../../api/operations';
import {ApiError} from '../../api/client';
import type {OperationInputs,OperationOutputs} from '../../api/operations.generated';
import {ErrorView,Loading,Pagination} from '../../bootstrap/components';
import {useAuth} from '../../api/auth-context';
import {Button} from '../../components/ui/Button';
import {useConfirm} from '../../components/ConfirmDialog';
import {type Shipment,ShipmentControls,shipmentStatusLabel} from './ShippingPanel';
import {PlatformPickupEditor} from './PlatformPickupEditor';
import {StorePicker} from './StorePicker';
import {usePickupRevision} from './PickupRevision';
import {useUnsavedChanges} from '../../components/useUnsavedChanges';
import {AdminStoreIdentity,useAdminParties} from '../admin/AdminParties';
import './shipping.css';
import {SellerPageHeader,SellerRefreshButton,SellerTabs} from '../../components/seller/SellerPage';

type Pickup=OperationOutputs['listShippingLocations']['items'][number];
function PickupEditor({location,environment,configured,done,cancel}:{cancel:()=>void;location?:Pickup;environment:'staging'|'production';configured:boolean;done:()=>Promise<unknown>}){
  const [store,setStore]=useState(location?.store_id??''),[name,setName]=useState(location?.name??''),[shop,setShop]=useState(String(location?.shop_id??'')),[enabled,setEnabled]=useState(location?.enabled??false);
  const [address,setAddress]=useState(location?.address??{recipient_name:'',phone:'',line1:'',ward:'',district:'',city:'',new_address:false});
  const [busy,setBusy]=useState(false),[id]=useState(()=>location?.id??crypto.randomUUID());
  const {confirm,dialog}=useConfirm();
  const snapshot=JSON.stringify([store,name,address,enabled,shop]);
  const [original]=useState(snapshot);
  const revision=usePickupRevision(location,done);
  useUnsavedChanges(snapshot!==original||busy);
  const blocked=busy||revision.blocked||!store||revision.verified!==store;
  const fields=[['recipient_name','Người bàn giao'],['phone','Số điện thoại'],['line1','Địa chỉ lấy và nhận hoàn'],['city','Tỉnh / thành phố'],['ward','Phường / xã'],['district','Quận / huyện (địa chỉ cũ)']] as const;
  return <form onSubmit={async e=>{e.preventDefault();if(blocked)return;setBusy(true);revision.clearError();
    const body:OperationInputs['saveShippingLocation']['body']={id,store_id:store,name,shop_id:Number(shop),environment:location?.environment??environment,address:address.new_address?{...address,district:undefined}:address,enabled,expected_version:revision.version};
    try{
    await callOperation('saveShippingLocation',{body});await done();
  }catch(cause){await revision.recover(cause,body);}finally{setBusy(false);}}}>
    <StorePicker value={store} disabled={busy||revision.existing||revision.blocked} onChange={setStore} onVerified={revision.setVerified}/>
    <div className="shipping-fields">
    <label>Tên kho<input required maxLength={200} value={name} disabled={busy||revision.blocked} onChange={e=>setName(e.target.value)}/></label>
    <label>ShopId trên GHN<input required type="number" min={1} max={2147483647} value={shop} disabled={busy||revision.blocked||revision.existing} onChange={e=>setShop(e.target.value)}/></label>
    <p>{(location?.environment??environment)==='staging'?'Môi trường thử nghiệm':'Môi trường thật'}</p>
    <label><span><input type="checkbox" checked={address.new_address??false} disabled={busy||revision.blocked} onChange={e=>setAddress({...address,new_address:e.target.checked})}/> Địa chỉ mới có tỉnh/thành và phường/xã</span></label>
    {fields.filter(([key])=>key!=='district'||!address.new_address).map(([key,label])=><label key={key}>{label}<input required={key!=='district'} maxLength={key==='line1'?500:key==='phone'?20:200} value={address[key]??''} disabled={busy||revision.blocked} onChange={e=>setAddress({...address,[key]:e.target.value})}/></label>)}</div>
    <label><span><input type="checkbox" checked={enabled} disabled={busy||revision.blocked||!configured&&!enabled} onChange={e=>setEnabled(e.target.checked)}/> Áp dụng GHN cho đơn mới của Shop</span></label>
    {!configured&&<p>Có thể lưu kho trước. Bật nhận đơn GHN sau khi cấu hình kết nối trên server.</p>}
    {location?.enabled&&!enabled&&<p role="alert">Tắt kho sẽ ngừng nhận đơn mới cho đến khi bật kho khác.</p>}
    {revision.error!=null&&<ErrorView error={revision.error}/>}
    {revision.comparison}
    <div className="pickup-actions">
    <Button variant="secondary" disabled={busy||revision.reading} onClick={async()=>{
      if(snapshot===original||await confirm({title:'Bỏ thay đổi kho?',description:'Nội dung vừa nhập sẽ không được lưu.',danger:true,confirmLabel:'Bỏ thay đổi'}))cancel();
    }}>Hủy</Button>
    <Button type="submit" disabled={blocked}>{busy?'Đang lưu…':revision.existing?'Lưu thay đổi':'Tạo kho'}</Button>
    </div>
    {dialog}
  </form>;
}
const shipmentGroups = [
  { key: 'stale', label: 'Lâu chưa cập nhật', statuses: [] as string[] },
  { key: 'cod', label: 'COD chờ nộp', statuses: [] as string[] },
  { key: 'pickup', label: 'Chuẩn bị lấy hàng', statuses: ['CREATING', 'CREATE_UNKNOWN', 'READY_FOR_PICKUP'] },
  { key: 'transit', label: 'Đang vận chuyển', statuses: ['PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'MANUAL_IN_TRANSIT'] },
  { key: 'attention', label: 'Cần xử lý', statuses: ['CREATE_FAILED', 'DELIVERY_ATTEMPT_FAILED', 'RETURN_PENDING', 'RETURN_ATTEMPT_FAILED', 'EXCEPTION'] },
  { key: 'returned', label: 'Hoàn về Shop', statuses: ['RETURNING', 'RETURNED'] },
  { key: 'delivered', label: 'Đã giao / đã nhận', statuses: ['DELIVERED', 'MANUAL_RECEIVED'] },
  { key: 'cancelled', label: 'Đã hủy', statuses: ['CANCELLED'] },
];
// D-282: a parcel with an open sync or reconciliation error needs a person even when its status looks normal.
function updated(shipment:Shipment) {
  return Math.max(...[shipment.created_at,shipment.picked_up_at,shipment.delivered_at,...shipment.events.map(e=>e.occurred_at)]
    .map(value=>Date.parse(value??'')).filter(Number.isFinite));
}
function inGroup(group:(typeof shipmentGroups)[number], shipment:Shipment, days:number) {
  if(group.key==='cod') return shipment.cod_vnd>0 && !!shipment.cod_collected_at && !shipment.cod_remitted_at;
  if(group.key==='stale') return !['DELIVERED','RETURNED','CANCELLED','MANUAL_RECEIVED'].includes(shipment.status)
    && Number.isFinite(updated(shipment)) && updated(shipment)<=Date.now()-days*86400000;
  return group.statuses.includes(shipment.status) || (group.key === 'attention' && !!shipment.last_error);
}
function CodStatus({shipment:s}:{shipment:Shipment}) {
  if(!s.cod_vnd)return null;
  const status=s.cod_remitted_at?'Đã nộp':s.cod_collected_at?'Đã thu chờ nộp':
    ['RETURNED','CANCELLED'].includes(s.status)?'Không thu':'Chờ thu';
  return <div><span className="shipping-cod-amount whitespace-nowrap">COD {s.cod_vnd.toLocaleString('vi-VN')}₫</span> <span className="whitespace-nowrap">{status}</span>
    {s.cod_collected_at&&(!s.cod_remitted_at||Date.parse(s.cod_collected_at)<=Date.parse(s.cod_remitted_at))&&<div><small>Thu {new Date(s.cod_collected_at).toLocaleString('vi-VN')}</small></div>}
    {s.cod_remitted_at&&<div><small>Nộp {new Date(s.cod_remitted_at).toLocaleString('vi-VN')}</small></div>}
  </div>;
}
const shipmentPageSize = 20;
const orderUuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const shipmentLegLabel = { OUTBOUND: 'Giao hàng', EXCHANGE_OUTBOUND: 'Gửi hàng đổi', CUSTOMER_RETURN: 'Gửi trả hàng' };

export function ShippingQueue({admin = false}: {admin?: boolean}) {
  const {session} = useAuth();
  const [params, setParams] = useSearchParams();
  const latestParams = useRef(params);
  useLayoutEffect(() => { latestParams.current = params; }, [params]);
  const code = (params.get('shipment_q') ?? '').trim().slice(0, 100);
  const group = shipmentGroups.find(item => item.key === params.get('shipment_status'));
  const requestedPage = Number(params.get('shipment_page'));
  const page = Number.isInteger(requestedPage) && requestedPage > 0 && requestedPage <= 50000000 ? requestedPage : 1;
  const [draft, setDraft] = useState(code);
  useEffect(() => setDraft(code), [code]);
  const term = code.replace(/^#\s*/, '').toUpperCase();
  const orderId = orderUuid.test(term) ? term.toLowerCase() : undefined;
  const status = group?.statuses.length === 1 ? group.statuses[0] : undefined;
  const days = [3,7,14,30].find(n=>String(n)===params.get('shipment_days'))??7;
  const needsScan = (!!term && !orderId) || (!!group && !status);
  const operation = admin ? 'adminShippingShipments' : 'storeShippingShipments';
  const query = useQuery({
    queryKey: ['shipping-queue', admin, session?.context?.user_id, session?.context?.store_membership?.store_id, needsScan ? null : page, term, group?.key, days],
    queryFn: async ({signal}) => {
      const read = (page: number, size: number) => callOperation(operation, {
        query: {page, size, ...(status ? {status} : {}), ...(orderId ? {order_id: orderId} : {})},
      }, {signal});
      if (!needsScan) return read(page, shipmentPageSize);

      // The list API accepts one status or an exact order UUID. Read every page for the other filters.
      const matches: OperationOutputs['storeShippingShipments']['items'] = [];
      const seen = new Set<string>();
      const changed = () => new ApiError(409, 'SHIPMENT_LIST_CHANGED', 'Danh sách vận đơn vừa thay đổi. Hãy thử lại.');
      let total = 0;
      for (let readPage = 1; readPage === 1 || seen.size < total; readPage++) {
        const batch = await read(readPage, 100);
        if (readPage === 1) total = batch.total;
        if (batch.page !== readPage || batch.total !== total || (!batch.items.length && seen.size < total)) {
          throw changed();
        }
        for (const shipment of batch.items) {
          if (seen.has(shipment.id)) throw changed();
          seen.add(shipment.id);
          if (group && !inGroup(group, shipment, days)) continue;
          if (!term || orderId || shipment.order_id.toUpperCase().endsWith(term) || shipment.tracking_code?.toUpperCase().includes(term)) {
            matches.push(shipment);
          }
        }
      }
      return {items: matches, total: matches.length, page: 1, size: shipmentPageSize};
    },
    refetchInterval: ({state}) => !needsScan || state.data?.items.some(item => item.pending_command) ? 20000 : false,
    refetchOnWindowFocus: !needsScan,
    retry: needsScan ? false : undefined,
  });
  function update(changes: Record<string, string>) {
    // Keep the latest filter when a search is submitted before a select navigation renders.
    const next = new URLSearchParams(latestParams.current);
    next.delete('shipment_page');
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    latestParams.current = next;
    setParams(next);
  }
  useEffect(() => {
    if (query.isFetching || query.error || !query.data) return;
    const last = Math.max(1, Math.ceil(query.data.total / shipmentPageSize));
    if (page > last) {
      const next = new URLSearchParams(params);
      if (last === 1) next.delete('shipment_page');
      else next.set('shipment_page', String(last));
      setParams(next, { replace: true });
    }
  }, [page, query.data, query.isFetching, query.error, params, setParams]);
  const rows = needsScan ? query.data?.items.slice((page - 1) * shipmentPageSize, page * shipmentPageSize) : query.data?.items;
  return (<>
    {admin ? <SellerPageHeader title="Vận chuyển" actions={<>
      <a className="ui-button ui-button-secondary" href="/delivery/ops" target="_blank" rel="noopener noreferrer">Trang giao hàng ↗</a>
      <SellerRefreshButton onClick={() => void query.refetch()} busy={query.isFetching} />
    </>} /> : <SellerPageHeader title="Tất cả vận đơn" back={{to:"/seller/handover",label:"Bàn Giao Đơn Hàng"}} actions={<SellerRefreshButton onClick={() => void query.refetch()} busy={query.isFetching} />} />}
    <section className="shipping-panel shipping-queue seller-panel" aria-label="Danh sách vận đơn">
        <SellerTabs
          label="Nhóm trạng thái vận đơn"
          value={group?.key ?? ''}
          onChange={value => update({shipment_status: value})}
          items={[{value: '', label: 'Tất cả'}, ...shipmentGroups.map(item => ({value: item.key, label: item.label}))]}
        />
      <form className="shipping-queue-filters" onSubmit={event => {
        event.preventDefault();
        const value = draft.trim().replace(/^#\s*/, '');
        setDraft(value);
        if (value === code && page === 1 && latestParams.current === params) void query.refetch();
        else update({shipment_q: value});
      }}>
        <label className="inset-field"><span>Mã đơn hoặc mã vận đơn</span>
          <input type="search" placeholder="Nhập mã đơn hàng hoặc mã vận đơn" value={draft} maxLength={100} onChange={event => setDraft(event.target.value)} />
        </label>
        <Button type="submit" variant="secondary">Tìm kiếm</Button>
        <Button type="button" variant="secondary" disabled={!code && !draft} onClick={() => { setDraft(""); update({shipment_q: ""}); }}>Đặt lại</Button>
        {group?.key==='stale'&&<label>Thời gian chưa cập nhật
          <select value={days} onChange={event=>update({shipment_days:event.target.value})}>
            {[3,7,14,30].map(n=><option key={n} value={n}>Từ {n} ngày</option>)}
          </select>
        </label>}
      </form>
      {query.error ? <ErrorView error={query.error} onRetry={() => void query.refetch()} retryBusy={query.isFetching} /> : !query.data ? <Loading /> : <>
        {!!query.data.total && <p className="shipping-count" role="status">{query.data.total.toLocaleString('vi-VN')} vận đơn</p>}
        {!rows?.length ? (
          <p>{code || group ? 'Không tìm thấy vận đơn phù hợp.' : 'Chưa có vận đơn.'}</p>
        ) : (
          <div className="shipping-table-scroll" tabIndex={0} role="region" aria-label="Bảng vận đơn">
            <table className="shipping-table">
              <thead><tr><th>Đơn / vận đơn</th><th className="shipping-queue-leg">Chặng</th><th>Trạng thái</th><th>Xử lý</th></tr></thead>
              <tbody>{rows.map(shipment => (
                <tr key={shipment.id}>
                  <td>
                    <Link className="shipping-order-link" to={admin ? `/admin?tab=orders&q=${encodeURIComponent(shipment.order_id)}` : `/seller/orders/${shipment.order_id}`} state={admin ? {openOrderId: shipment.order_id} : undefined}>
                      #{shipment.order_id.slice(-8).toUpperCase()}
                    </Link><br />
                    <span className="shipping-tracking-code">{shipment.tracking_code ?? 'Đang cấp mã'}</span><br />
                    <small>Cập nhật {new Date(updated(shipment)).toLocaleString('vi-VN')}</small>
                    <small className="shipping-queue-mobile-leg">{shipmentLegLabel[shipment.leg]}</small>
                  </td>
                  <td className="shipping-queue-leg">{shipmentLegLabel[shipment.leg]}</td>
                  <td>{shipmentStatusLabel(shipment.leg, shipment.status)}<CodStatus shipment={shipment}/>{admin && shipment.environment === 'staging' && <><br /><small>Thử nghiệm</small></>}</td>
                  <td><ShipmentControls shipment={shipment} admin={admin} refresh={() => query.refetch()} /></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
        <Pagination page={page} size={shipmentPageSize} total={query.data.total} showTotal={false} onPage={next => update({shipment_page: next > 1 ? String(next) : ''})} />
      </>}
    </section>
  </>);
}
function PickupRows({rows,hasGhn,edit}:{rows:Pickup[];hasGhn:boolean;edit:(location:Pickup)=>void}){
  const parties=useAdminParties(rows.map(row=>row.store_id));
  return <>
    {parties.error&&<tr><td colSpan={5}><ErrorView error={parties.error} onRetry={()=>void parties.refetch()}/></td></tr>}
    {rows.map(location=>{
      const {line1,ward,city}=location.address;
      const platform=location.provider==='PLATFORM';
      return <tr key={location.id}>
        <td>{location.name}<small className="admin-muted">{[line1,ward,city].filter(Boolean).join(', ')}</small></td>
        <td><AdminStoreIdentity compact id={location.store_id} parties={parties}/></td>
        <td>{platform?'PBL6':'GHN'}{!platform&&<small className="admin-muted">ShopId {location.shop_id}</small>}</td>
        <td><span className={'market-badge '+(location.enabled?'is-success':'is-warning')}>{location.enabled?'Đang hoạt động':'Đã tắt'}</span></td>
        <td><Button variant="secondary" size="sm" disabled={!platform&&!hasGhn} aria-label={'Chỉnh sửa kho '+location.name} onClick={()=>edit(location)}>Chỉnh sửa</Button></td>
      </tr>;
    })}
  </>;
}
export function ShippingAdmin(){
  const connection=useQuery({queryKey:['shipping-connection'],queryFn:({signal})=>callOperation('getShippingConnection',{}, {signal})});
  const locations=useQuery({queryKey:['shipping-locations'],queryFn:({signal})=>callOperation('listShippingLocations',{}, {signal})});
  const [editor,setEditor]=useState<{platform:boolean;location?:Pickup}>();
  const [expanded,setExpanded]=useState(false);
  const close=()=>setEditor(undefined);
  const done=async()=>{await locations.refetch();close();};
  const ghn=connection.data;
  return <div className="shipping-admin">
    <ShippingQueue admin/>
    <details className="seller-panel admin-panel admin-pickups" onToggle={event=>setExpanded(event.currentTarget.open)}>
      <summary>Kho lấy hàng{locations.data?` (${locations.data.items.length})`:''}</summary>
      {connection.error?<ErrorView error={connection.error} onRetry={()=>void connection.refetch()}/>:!ghn?<Loading/>:
        <p>Giao Hàng Nhanh: {ghn.environment==='staging'?'môi trường thử nghiệm':'môi trường thật'}, {ghn.booking_enabled?'đã bật đặt lịch':'chưa bật đặt lịch'}.</p>}
      {editor?<div className="admin-panel-body">
        <h3>{editor.location?'Chỉnh sửa kho '+editor.location.name:'Thêm kho'} · {editor.platform?'PBL6':'GHN'}</h3>
        {editor.platform?<PlatformPickupEditor location={editor.location} done={done} cancel={close}/>:
          ghn&&<PickupEditor location={editor.location} environment={ghn.environment} configured={ghn.booking_enabled} done={done} cancel={close}/>}
      </div>:<>
        <div className="admin-filters">
          <Button onClick={()=>setEditor({platform:true})}>Thêm kho PBL6</Button>
          <Button variant="secondary" disabled={!ghn} onClick={()=>setEditor({platform:false})}>Thêm kho GHN</Button>
        </div>
        {locations.error?<ErrorView error={locations.error} onRetry={()=>void locations.refetch()}/>:expanded&&locations.data&&(locations.data.items.length?
          <div className="market-table-scroll" role="region" aria-label="Danh sách kho lấy hàng" tabIndex={0}><table>
            <thead><tr><th>Kho</th><th>Shop</th><th>Đơn vị giao</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
            <tbody>{Array.from({length:Math.ceil(locations.data.items.length/100)},(_,index)=>
              <PickupRows key={index} rows={locations.data.items.slice(index*100,index*100+100)} hasGhn={!!ghn}
                edit={location=>setEditor({location,platform:location.provider==='PLATFORM'})}/>)}</tbody>
          </table></div>:<p>Chưa có kho lấy hàng.</p>)}
      </>}
    </details>
  </div>;
}
