import {useState} from 'react';
import {callOperation} from '../../api/operations';
import type {OperationOutputs} from '../../api/operations.generated';
import {ErrorView} from '../../bootstrap/components';
import {useConfirm} from '../../components/ConfirmDialog';
import {StorePicker} from './StorePicker';

type Pickup=OperationOutputs['listShippingLocations']['items'][number];
export function PlatformPickupEditor({location,done,cancel}:{cancel:()=>void;location?:Pickup;done:()=>Promise<unknown>}){
  const [id]=useState(()=>location?.id??crypto.randomUUID());
  const [store,setStore]=useState(location?.store_id??'');
  const [name,setName]=useState(location?.name??'');
  const [enabled,setEnabled]=useState(location?.enabled??true);
  const [address,setAddress]=useState(location?.address??{recipient_name:'',phone:'',line1:'',ward:'',district:'',city:''});
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState<unknown>();
  const {confirm,dialog}=useConfirm();
  const snapshot=JSON.stringify([store,name,address,enabled]);
  const [original]=useState(snapshot);
  const fields=[['recipient_name','Người bàn giao'],['phone','Điện thoại'],['line1','Địa chỉ kho'],['city','Tỉnh / thành phố'],['ward','Phường / xã'],['district','Quận / huyện']] as const;
  return <form onSubmit={async event=>{
    event.preventDefault();if(busy)return;
    setBusy(true);setError(undefined);
    try{await callOperation('savePlatformPickup',{body:{id,store_id:store,name,address,enabled,expected_version:location?.version??0}});await done();}
    catch(cause){setError(cause);}finally{setBusy(false);}
  }}>
    <StorePicker value={store} disabled={busy||!!location} onChange={setStore}/>
    <label>Tên kho<input required maxLength={200} value={name} disabled={busy} onChange={event=>setName(event.target.value)}/></label>
    <div className="shipping-fields">{fields.map(([key,label])=><label key={key}>{label}<input required={key!=='district'} maxLength={key==='line1'?500:key==='phone'?20:200} value={address[key]??''} disabled={busy} onChange={event=>setAddress({...address,[key]:event.target.value})}/></label>)}</div>
    <label><span><input type="checkbox" checked={enabled} disabled={busy} onChange={event=>setEnabled(event.target.checked)}/> Dùng PBL6 Delivery cho đơn mới của cửa hàng</span></label>
    {error!=null&&<ErrorView error={error}/>}
    <button disabled={busy||!store}>{busy?'Đang lưu…':location?'Lưu thay đổi':'Tạo kho'}</button>
    <button type="button" disabled={busy} onClick={async()=>{
      if(snapshot===original||await confirm({title:'Bỏ thay đổi kho?',description:'Nội dung vừa nhập sẽ không được lưu.',danger:true,confirmLabel:'Bỏ thay đổi'}))cancel();
    }}>Hủy</button>
    {dialog}
  </form>;
}
