import {useRef,useState,type ReactNode} from 'react';
import {useQuery} from '@tanstack/react-query';
import {useConfirm} from '../../components/ConfirmDialog';
import {ApiError} from '../../api/client';
import {COD_LIMIT_VND} from './policy';
import {callOperation} from '../../api/operations';
import type {OperationOutputs} from '../../api/operations.generated';
import {ExchangeReceiptForm} from './ExchangeReceiptForm';
import {useAuth} from '../../api/auth-context';
import {ErrorView,Loading} from '../../bootstrap/components';
import './shipping.css';

export type Shipment=OperationOutputs['getStoreShipping']['items'][number];
export const shippingLabels:Record<string,string>={CREATING:'Đang tạo vận đơn',CREATE_UNKNOWN:'Đang xác minh vận đơn',CREATE_FAILED:'Chưa tạo được vận đơn',READY_FOR_PICKUP:'Chờ lấy hàng',PICKED_UP:'Đã lấy hàng',IN_TRANSIT:'Đang vận chuyển',OUT_FOR_DELIVERY:'Đang giao',DELIVERY_ATTEMPT_FAILED:'Giao chưa thành công',DELIVERED:'Đã giao',RETURN_PENDING:'Chờ quyết định giao lại',RETURNING:'Đang chuyển hoàn',RETURN_ATTEMPT_FAILED:'Chưa giao được hàng hoàn',RETURNED:'Đã giao trả về kho',CANCELLED:'Đã hủy vận đơn',EXCEPTION:'Cần hỗ trợ',MANUAL_IN_TRANSIT:'Khách đã gửi trả',MANUAL_RECEIVED:'Đã nhận hàng trả'};
const legLabels:Record<string,string>={OUTBOUND:'Giao hàng',EXCHANGE_OUTBOUND:'Gửi hàng đổi',CUSTOMER_RETURN:'Gửi trả hàng'};
export function shipmentStatusLabel(leg:string,status:string){
  if(leg==='CUSTOMER_RETURN'){
    if(status==='RETURNED')return 'Đã trả lại khách';
    if(status==='RETURNING')return 'Đang trả lại khách';
    if(status==='RETURN_ATTEMPT_FAILED')return 'Chưa trả lại được cho khách';
  }
  return shippingLabels[status]??'Đang cập nhật';
}
/** Assigning a courier repeats the current status, so a step that says the same as the one before is left out. */
const journeySteps=<T extends {status:string}>(events:T[])=>events.filter((e,i)=>e.status!==events[i-1]?.status);
const date=(value:string)=>new Date(value).toLocaleString('vi-VN');
/** The label URL comes from the carrier's API: only follow a web address. */
const webUrl=(value:string)=>{try{return ['http:','https:'].includes(new URL(value,window.location.origin).protocol)?value:'';}catch{return '';}};
const money=(value:number)=>new Intl.NumberFormat('vi-VN',{style:'currency',currency:'VND'}).format(value).replace(/\s(?=₫)/u,'');
export function ShippingTimeline({shipment}:{shipment:OperationOutputs['getOwnShipping']['items'][number]}){
  const steps=journeySteps(shipment.events);
  return <article id={"parcel-"+shipment.id} className="shipping-card">
    <div className="shipping-title"><strong>{legLabels[shipment.leg]}</strong><span className="shipping-status">{shipmentStatusLabel(shipment.leg,shipment.status)}</span></div>
    <p>{shipment.provider==='PLATFORM'?'PBL6 Delivery':shipment.provider==='GHN'?'GHN':'Hãng do khách tự gửi'}{shipment.tracking_code&&<> <strong className="shipping-tracking-code">{shipment.tracking_code}</strong></>}</p>
    {shipment.expected_delivery_at&&!['DELIVERED','RETURNED','CANCELLED'].includes(shipment.status)&&<p>Dự kiến giao {date(shipment.expected_delivery_at)}</p>}
    {steps.length>0&&<details open={!['DELIVERED','RETURNED','CANCELLED'].includes(shipment.status)}><summary>Xem hành trình ({steps.length})</summary><ol className="shipping-timeline">{steps.map((e,i)=><li key={i}><span>{shipmentStatusLabel(shipment.leg,e.status)}</span><time dateTime={e.occurred_at}>{date(e.occurred_at)}</time></li>)}</ol></details>}
  </article>;
}
/** The parcel as the Seller Center's order page shows it: one line of facts, the goods, then the journey, newest first. */
function ParcelJourney({shipment,number,summary}:{shipment:Shipment;number:number;summary?:ReactNode}){
  const [open,setOpen]=useState(true);
  const events=journeySteps(shipment.events).reverse();
  return <article id={"parcel-"+shipment.id} className="ship-parcel">
    <p><strong>Kiện hàng {number}:</strong> Tiêu chuẩn | {shipment.provider==='PLATFORM'?'PBL6 Delivery':'GHN'} {shipment.tracking_code&&<span className="ship-parcel-code"># {shipment.tracking_code}</span>}</p>
    {summary}
    {shipment.expected_delivery_at&&!['DELIVERED','RETURNED','CANCELLED'].includes(shipment.status)&&<p>Dự kiến giao {date(shipment.expected_delivery_at)}</p>}
    {shipment.courier_name&&<p>Người giao: {shipment.courier_name}</p>}
    {events.length>0&&<div className="ship-journey">
      <button type="button" className="ship-journey-toggle" aria-expanded={open} aria-label={(open?'Đóng':'Mở')+' hành trình kiện '+number} onClick={()=>setOpen(!open)}>{open?'Đóng':'Mở'}</button>
      <ol>{(open?events:events.slice(0,1)).map((e,i)=><li key={i}><strong>{shipmentStatusLabel(shipment.leg,e.status)}</strong>{i===0&&shipment.status==='DELIVERY_ATTEMPT_FAILED'&&shipment.delivery_note&&<span>Lý do: {shipment.delivery_note}</span>}<time dateTime={e.occurred_at}>{date(e.occurred_at)}</time></li>)}</ol>
    </div>}
  </article>;
}
export function ShipmentControls({shipment,admin=false,refresh}:{shipment:Shipment;admin?:boolean;refresh:()=>Promise<unknown>}){
  const [busy,setBusy]=useState(false),[error,setError]=useState<unknown>(),[label,setLabel]=useState(''),[reference,setReference]=useState('');
  const inFlight=useRef(false);
  async function run(action:()=>Promise<unknown>){if(inFlight.current)return;inFlight.current=true;setBusy(true);setError(undefined);try{await action();await refresh();}catch(e){setError(e);await refresh().catch(()=>{});}finally{inFlight.current=false;setBusy(false);}}
  const command=(kind:'CANCEL'|'REDELIVER'|'RETURN')=>run(()=>callOperation(admin?'adminShippingCommand':'storeShippingCommand',{path:{id:shipment.id},body:{operation_id:crypto.randomUUID(),expected_version:shipment.version,kind}}));
  const {confirm,dialog}=useConfirm();
  const pending=!!shipment.pending_command;
  const managed=['GHN','PLATFORM'].includes(shipment.provider);
  const canRedeliver=shipment.provider==='PLATFORM'?shipment.status==='DELIVERY_ATTEMPT_FAILED':shipment.provider==='GHN'&&['storing','waiting_to_return'].includes(shipment.provider_status??'');
  const canReturn=shipment.provider==='PLATFORM'?shipment.status==='DELIVERY_ATTEMPT_FAILED':shipment.provider==='GHN'&&['delivery_fail','storing','waiting_to_return'].includes(shipment.provider_status??'');
  return <div className="shipping-controls">
    {shipment.provider==='PLATFORM'&&admin&&<p><a href={'/delivery/ops'+(shipment.tracking_code?'?tracking='+encodeURIComponent(shipment.tracking_code):'')} target="_blank" rel="noopener noreferrer" className="ui-button ui-button-secondary ui-button-size-sm" aria-label="Mở cổng điều phối Delivery">Điều phối ↗</a></p>}
    {shipment.last_error&&<p role="status">{shipment.status==='CREATE_FAILED'?'Chưa tạo được kiện. Hủy yêu cầu lỗi để sửa và đặt lại.'
      :shipment.last_error==='EXCHANGE_RETURN_RECONCILIATION_REQUIRED'?'Cần kiểm tra kiện đổi đã hoàn về.'
      :shipment.last_error==='COD_ON_CLOSED_ORDER'?`Hãng đã thu ${money(shipment.cod_vnd)} cho đơn đã đóng. Cần đối soát với hãng trước khi hoàn hoặc ghi thu.`
      :<>Đang kiểm tra vận đơn với hãng.{shipment.cod_vnd>0 && <> <span className="shipping-cod">Thu hộ {money(shipment.cod_vnd)}.</span></>}</>}</p>}
    {pending&&<p role="status">{shipment.pending_command_status==='UNKNOWN'?'Đang xác minh kết quả với hãng.':'Đang gửi yêu cầu tới hãng.'}</p>}
    {shipment.status==='DELIVERED'&&shipment.cod_vnd>0&&!shipment.cod_collected_at&&<p role="status">Đã giao · Chờ nền tảng xác nhận thu hộ {money(shipment.cod_vnd)}</p>}
    {canRedeliver&&canReturn&&!pending&&<p>Giao chưa thành công. Chọn giao lại cho khách hoặc chuyển hoàn về Shop.</p>}
    <div className="ui-actions">
      {shipment.label_available&&<button disabled={busy} onClick={()=>void run(async()=>{const result=await callOperation(admin?'adminShippingLabel':'storeShippingLabel',{path:{id:shipment.id}});const url=webUrl(result.url);if(!url)throw new ApiError(502,'INVALID_LABEL_URL','Hãng trả về liên kết nhãn không hợp lệ. Hãy thử lấy lại.');setLabel(url);})}>Lấy nhãn</button>}
      {label&&<a href={label} target="_blank" rel="noopener noreferrer">In nhãn</a>}
      {managed&&shipment.status==='CREATE_FAILED'&&<button disabled={busy||pending} onClick={()=>void command('CANCEL')}>Hủy yêu cầu</button>}
      {managed&&shipment.status==='READY_FOR_PICKUP'&&<details><summary>Thao tác khác</summary>
        <button disabled={busy||pending} onClick={async()=>{
          if(await confirm({title:'Hủy lịch lấy hàng?',description:'#'+shipment.order_id.slice(-8).toUpperCase()+' · '+legLabels[shipment.leg]+' · '+(shipment.tracking_code??'Đang cấp mã')+'. Nếu hãng chấp nhận, lịch lấy kiện này sẽ bị hủy. Muốn gửi tiếp cần đặt lịch mới.',confirmLabel:'Xác nhận hủy lịch',danger:true}))void command('CANCEL');
        }}>Hủy lịch</button></details>}
      {dialog}
      {canRedeliver&&<button disabled={busy||pending} onClick={()=>void command('REDELIVER')}>Giao lại</button>}
      {canReturn&&<button className="ui-button ui-button-secondary" disabled={busy||pending} onClick={async()=>{
        if(await confirm({title:'Chuyển hoàn kiện này?',description:'#'+shipment.order_id.slice(-8).toUpperCase()+' · '+(shipment.tracking_code??'Đang cấp mã')+'. Kiện được trả về kho của Shop và không giao lại cho khách.',confirmLabel:'Xác nhận chuyển hoàn',danger:true}))void command('RETURN');
      }}>Chuyển hoàn</button>}
    </div>
    {admin&&shipment.provider==='GHN'&&shipment.status==='DELIVERED'&&shipment.cod_vnd>0&&!shipment.cod_collected_at&&<details><summary>Đối soát thu hộ</summary><form onSubmit={e=>{e.preventDefault();void run(()=>callOperation('confirmShippingCod',{path:{id:shipment.id},body:{operation_id:crypto.randomUUID(),expected_version:shipment.version,amount_vnd:shipment.cod_vnd,reference}}));}}><label>Tham chiếu biên nhận thu đủ {money(shipment.cod_vnd)}<input required maxLength={200} value={reference} onChange={e=>setReference(e.target.value)} /></label><button disabled={busy||!reference.trim()}>Xác nhận COD</button></form></details>}
    {shipment.leg==='EXCHANGE_OUTBOUND'&&shipment.status==='RETURNED'&&(shipment.exchange_receipt_status?<p>{shipment.exchange_receipt_status==='APPLIED'?'Đã đối soát kiện đổi.':'Đang đối chiếu tồn của kiện đổi.'}</p>:<ExchangeReceiptForm shipment={shipment} admin={admin} refresh={refresh}/>)}
    {error!=null&&<ErrorView error={error}/>}
  </div>;
}
const parcelPresets = {
  small: {label:'Hàng nhỏ',weight:500,length:20,width:15,height:8},
  large: {label:'Hàng to',weight:5000,length:50,width:35,height:30},
};

type Shipping=OperationOutputs['getStoreShipping'];
type Pickup=Shipping['locations'][number];
function PickupLabel({location:{name,address:a}}:{location:Pickup}){
  const groups = [
    [name],
    [a.line1],
    [a.ward,a.district,a.city],
    [a.recipient_name === name ? undefined : a.recipient_name,a.phone],
  ].map(group => group.filter(Boolean)).filter(group => group.length);
  return groups.map((group, i) => <span key={i}>
    {i > 0 && <span className="pickup-separator"> · </span>}
    {group.map((part, j) => <span key={j} className="pickup-part">{part}{j < group.length - 1 && ' · '}</span>)}
  </span>);
}
function BookingForm({order,shipping,reload,returnRequestId,onBooked}:{order:OperationOutputs['getStoreOrder'];shipping:Shipping;reload:()=>Promise<Shipping>;returnRequestId?:string;onBooked:()=>Promise<unknown>}){
  const {locations}=shipping;
  const [pickup,setPickup]=useState(locations[0]),[weight,setWeight]=useState(''),[length,setLength]=useState(''),[width,setWidth]=useState(''),[height,setHeight]=useState(''),[note,setNote]=useState('');
  const [size,setSize]=useState<keyof typeof parcelPresets>();
  const [fragile,setFragile]=useState(false);
  const [busy,setBusy]=useState(false),[error,setError]=useState<unknown>();
  const operation=useRef<string|undefined>(undefined),inFlight=useRef(false);
  const delivery=order.shipping_mode==='PLATFORM';
  const current=locations.find(location=>location.id===pickup.id)??locations[0];
  const matches=(location:Pickup)=>location.id===pickup.id&&location.version===pickup.version;
  const changed=!matches(current);
  const code=error instanceof ApiError?error.code:'';
  const overLimit=code==='COD_LIMIT_EXCEEDED'||(!returnRequestId&&order.payment_method==='COD'&&order.amounts.payable_vnd>COD_LIMIT_VND);
  const pickupError=code==='PICKUP_CHANGED'||code==='PICKUP_NOT_AVAILABLE';
  const conflict=error instanceof ApiError && error.status===409&&!pickupError;
  const choose=(location:Pickup)=>{setPickup(location);operation.current=undefined;if(pickupError)setError(undefined);};
  async function refreshBooking(){
    if(busy)return;
    setBusy(true);
    try{await onBooked();operation.current=undefined;setError(undefined);}
    finally{setBusy(false);}
  }
  async function book(){
    if(busy||overLimit||conflict||pickupError||inFlight.current||changed||(delivery&&!size))return;
    const parcel=size?parcelPresets[size]:{weight:Number(weight),length:Number(length),width:Number(width),height:Number(height)};
    inFlight.current=true;
    setBusy(true);
    setError(undefined);
    operation.current??=crypto.randomUUID();
    try{
      // During a rolling upgrade, older servers reject unknown request fields.
      const latest=shipping.pickup_version_required?shipping:await reload();
      if(!latest.booking_enabled||!latest.locations.some(matches))return;
      await callOperation('bookStoreShipment',{path:{id:order.id},body:{
        operation_id:operation.current,expected_order_version:order.version,pickup_location_id:pickup.id,
        ...(latest.pickup_version_required?{expected_pickup_version:pickup.version}:{}),
        weight:parcel.weight,length:parcel.length,width:parcel.width,height:parcel.height,
        note:delivery?(fragile?'Hàng dễ vỡ':''):note,
        ...(returnRequestId?{return_request_id:returnRequestId}:{}),
      }});
      await onBooked();
    }catch(cause){
      setError(cause);
      if(cause instanceof ApiError&&['PICKUP_CHANGED','PICKUP_NOT_AVAILABLE'].includes(cause.code)){
        await reload().catch(setError);
      }
    }finally{setBusy(false);inFlight.current=false;}
  }
  if(overLimit)return <p role="alert">Không thể đặt lịch vì tiền thu hộ vượt {money(COD_LIMIT_VND)}. Liên hệ quản trị để xử lý đơn trước khi bàn giao.</p>;
  return <form className="shipping-booking" onSubmit={e=>{e.preventDefault();void book();}}>
    <h3>{returnRequestId?'Kiện hàng đổi':'Thông tin kiện hàng'}</h3>
    {locations.length>1&&<label>Kho lấy hàng<select required value={current.id} disabled={busy} onChange={e=>choose(locations[e.target.selectedIndex])}>{locations.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></label>}
    {changed&&<p role="alert">Kho lấy hàng đã thay đổi. Trước đó là <PickupLabel location={pickup}/>.</p>}
    <div className="shipping-pickup-summary">Lấy tại <strong><PickupLabel location={current}/></strong></div>
    {changed&&<button type="button" disabled={busy} onClick={()=>choose(current)}>Xác nhận kho mới</button>}
    {delivery?<fieldset className="shipping-parcel-options" disabled={busy}>
      <legend>Cỡ kiện</legend>
      <div className="shipping-parcel-sizes">
        {(Object.keys(parcelPresets) as Array<keyof typeof parcelPresets>).map(value=>{
          const {label,weight,length,width,height}=parcelPresets[value];
          return <label key={value}>
            <input type="radio" name="parcel-size" required checked={size===value} aria-label={label} aria-describedby={`parcel-specs-${order.id}-${value}`} onChange={()=>{setSize(value);operation.current=undefined;}}/>
            <span>{label}<br/><small id={`parcel-specs-${order.id}-${value}`}>{weight.toLocaleString('vi-VN')} g · {length} × {width} × {height} cm</small></span>
          </label>;
        })}
      </div>
      <label className="shipping-fragile">
        <input type="checkbox" checked={fragile} onChange={e=>{setFragile(e.target.checked);operation.current=undefined;}}/>
        Dễ vỡ
      </label>
    </fieldset>:<>
      <div className="shipping-dimensions">{[['Khối lượng (g)',weight,setWeight,19999],['Dài (cm)',length,setLength,200],['Rộng (cm)',width,setWidth,200],['Cao (cm)',height,setHeight,200]].map(([label,value,set,max])=><label key={String(label)}>{String(label)}<input type="number" inputMode="numeric" required min={1} max={Number(max)} step={1} value={String(value)} disabled={busy} onChange={e=>{(set as (v:string)=>void)(e.target.value);operation.current=undefined;}}/></label>)}</div>
      <details><summary>Ghi chú lấy hàng</summary><label>Lời nhắn cho tài xế<input maxLength={500} value={note} disabled={busy} onChange={e=>{setNote(e.target.value);operation.current=undefined;}}/></label></details>
      <small className="shipping-muted">Một kiện dưới 20 kg.</small>
    </>}
    {error!=null&&!(changed&&pickupError)&&<ErrorView error={error}/>}
    {pickupError&&!changed?<button type="button" disabled={busy} onClick={()=>void reload().catch(setError)}>Đọc lại kho</button>:
      conflict?<button type="button" disabled={busy} onClick={()=>void refreshBooking()}>Đọc lại vận đơn</button>:
      <button type="submit" className="ui-button ui-button-primary" disabled={busy||changed||(delivery&&!size)}>{busy?'Đang đặt lịch…':delivery?'Gọi Delivery':'Đặt lịch'}</button>}
  </form>;
}
/** `booking={false}` when the page books pickups through "Chuẩn bị hàng" and only follows the parcel here. */
export function StoreShippingPanel({order,onChanged,returnRequestId,exchangeReady=false,booking=true,summary}:{order:OperationOutputs['getStoreOrder'];onChanged:()=>Promise<unknown>;returnRequestId?:string;exchangeReady?:boolean;booking?:boolean;summary?:ReactNode}){
  const {session}=useAuth();
  const query=useQuery({queryKey:['store-shipping',session?.context?.user_id,order.store_id,order.id,order.version],queryFn:({signal})=>callOperation('getStoreShipping',{path:{id:order.id}},{signal}),enabled:['GHN','PLATFORM'].includes(order.shipping_mode??''),refetchInterval:15000});
  if(!['GHN','PLATFORM'].includes(order.shipping_mode??''))return null;
  if(query.error)return <ErrorView error={query.error} onRetry={()=>void query.refetch()}/>;
  if(!query.data)return <Loading/>;
  const relevant=query.data.items.filter(s=>returnRequestId?s.return_request_id===returnRequestId:s.leg==='OUTBOUND');
  if(booking&&!relevant.length&&['CANCELLED','EXPIRED'].includes(order.status))return null;
  const closed=['CANCELLED','EXPIRED'].includes(order.status);
  const cancelling=!returnRequestId && ['REQUESTED','CANCELLING'].includes(order.cancel_request?.status??'');
  const active=relevant.some(s=>s.status!=='CANCELLED'&&s.leg===(returnRequestId?'EXCHANGE_OUTBOUND':'OUTBOUND'));
  const refresh=async()=>{await query.refetch();await onChanged();};
  return <section className="shipping-panel" aria-label="Thông tin vận chuyển">
    <h3>Thông tin vận chuyển</h3>
    {!booking&&!active&&<p className="shipping-muted">{closed?'Đơn đã đóng, không giao hàng.':'Chưa gọi đơn vị vận chuyển.'}</p>}
    {booking&&!cancelling&&!returnRequestId&&order.shipping_mode==='PLATFORM'&&<>
      {['PENDING','CONFIRMED'].includes(order.status)&&<p className="shipping-muted">Xác nhận đơn, đóng gói rồi gọi Delivery lấy kiện.</p>}
      {relevant.some(s=>s.status==='READY_FOR_PICKUP')&&<p role="status">Chờ Delivery lấy hàng.</p>}
    </>}
    {relevant.map((s,i)=><div key={s.id}>{booking?<ShippingTimeline shipment={s}/>:<ParcelJourney shipment={s} number={i+1} summary={summary}/>}<ShipmentControls shipment={s} refresh={refresh}/></div>)}
    {booking&&!cancelling&&!active&&(returnRequestId?exchangeReady:order.status==='PROCESSING')&&(query.data.booking_enabled&&query.data.locations.length>0?<BookingForm key={order.version} order={order} shipping={query.data} reload={async()=>(await query.refetch({throwOnError:true})).data!} returnRequestId={returnRequestId} onBooked={refresh}/>:<p role="status">Chưa thể đặt lịch. Nhờ quản trị bật kho và kết nối vận chuyển.</p>)}
  </section>;
}
export function CustomerShippingPanel({orderId,closed=false}:{orderId:string;closed?:boolean}){
  const {session}=useAuth();
  const query=useQuery({queryKey:['own-shipping',session?.context?.user_id,orderId],queryFn:({signal})=>callOperation('getOwnShipping',{path:{id:orderId}},{signal}),refetchInterval:30000});
  if(query.error)return <ErrorView error={query.error} onRetry={()=>void query.refetch()}/>;
  if(!query.data)return <Loading/>;
  if(!query.data.items.length)return query.data.mode!=='LEGACY_MANUAL'?<p>{closed?'Đơn đã đóng, không giao hàng.':'Chờ cửa hàng đặt lịch giao hàng.'}</p>:null;
  return <section className="shipping-panel" aria-label="Hành trình giao hàng"><h2>Hành trình giao hàng</h2>{query.data.items.map(s=><ShippingTimeline key={s.id} shipment={s}/>)}</section>;
}
