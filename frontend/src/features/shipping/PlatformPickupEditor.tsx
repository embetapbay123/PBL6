import {useState} from 'react';
import {callOperation} from '../../api/operations';
import type {OperationOutputs} from '../../api/operations.generated';
import {ErrorView} from '../../bootstrap/components';
import {useConfirm} from '../../components/ConfirmDialog';
import {StorePicker} from './StorePicker';
import {usePickupRevision} from './PickupRevision';
import {useUnsavedChanges} from '../../components/useUnsavedChanges';

type Pickup=OperationOutputs['listShippingLocations']['items'][number];
export function PlatformPickupEditor({location,done,cancel}:{cancel:()=>void;location?:Pickup;done:()=>Promise<unknown>}){
  const [id]=useState(()=>location?.id??crypto.randomUUID());
  const [store,setStore]=useState(location?.store_id??'');
  const [name,setName]=useState(location?.name??'');
  const [enabled,setEnabled]=useState(location?.enabled??true);
  const [address,setAddress]=useState(location?.address??{recipient_name:'',phone:'',line1:'',ward:'',district:'',city:''});
  const [busy,setBusy]=useState(false);
  const {confirm,dialog}=useConfirm();
  const snapshot=JSON.stringify([store,name,address,enabled]);
  const [original]=useState(snapshot);
  const revision=usePickupRevision(location,done);
  useUnsavedChanges(snapshot!==original||busy);
  const blocked=busy||revision.blocked||!store||revision.verified!==store;
  const fields=[['recipient_name','Người bàn giao'],['phone','Điện thoại'],['line1','Địa chỉ kho'],['city','Tỉnh / thành phố'],['ward','Phường / xã'],['district','Quận / huyện']] as const;
  return <form onSubmit={async event=>{
    event.preventDefault();if(blocked)return;
    setBusy(true);revision.clearError();
    const body={id,store_id:store,name,address,enabled,expected_version:revision.version};
    try{await callOperation('savePlatformPickup',{body});await done();}
    catch(cause){await revision.recover(cause,body);}finally{setBusy(false);}
  }}>
    <StorePicker value={store} disabled={busy||revision.existing||revision.blocked} onChange={setStore} onVerified={revision.setVerified}/>
    <label>Tên kho<input required maxLength={200} value={name} disabled={busy||revision.blocked} onChange={event=>setName(event.target.value)}/></label>
    <div className="shipping-fields">{fields.map(([key,label])=><label key={key}>{label}<input required={key!=='district'} maxLength={key==='line1'?500:key==='phone'?20:200} value={address[key]??''} disabled={busy||revision.blocked} onChange={event=>setAddress({...address,[key]:event.target.value})}/></label>)}</div>
    <label><span className="pickup-enabled"><input type="checkbox" checked={enabled} disabled={busy||revision.blocked} onChange={event=>setEnabled(event.target.checked)}/> Bật kho PBL6 Delivery</span></label>
    {location?.enabled&&!enabled&&<p role="alert">Tắt kho sẽ ngừng nhận đơn mới cho đến khi bật kho khác.</p>}
    {revision.error!=null&&<ErrorView error={revision.error}/>}
    {revision.comparison}
    <div className="pickup-actions">
    <button type="button" disabled={busy||revision.reading} onClick={async()=>{
      if(snapshot===original||await confirm({title:'Bỏ thay đổi kho?',description:'Nội dung vừa nhập sẽ không được lưu.',danger:true,confirmLabel:'Bỏ thay đổi'}))cancel();
    }}>Hủy</button>
    <button disabled={blocked}>{busy?'Đang lưu…':revision.existing?'Lưu thay đổi':'Tạo kho'}</button>
    </div>
    {dialog}
  </form>;
}
