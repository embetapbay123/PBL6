import {useState} from 'react';
import {ApiError,isUncertainMutation} from '../../api/client';
import {callOperation} from '../../api/operations';
import type {OperationOutputs} from '../../api/operations.generated';

type Pickup=OperationOutputs['listShippingLocations']['items'][number];
type Draft=Pick<Pickup,'id'|'store_id'|'name'|'address'|'enabled'|'shop_id'>;

/** Never advance the editor's version until the operator has seen the saved copy. */
export function usePickupRevision(location:Pickup|undefined,done:()=>Promise<unknown>){
  const [base,setBase]=useState(location);
  const [error,setError]=useState<unknown>();
  const [verified,setVerified]=useState('');
  const [pending,setPending]=useState<Draft>();
  const [latest,setLatest]=useState<Pickup>();
  const [reading,setReading]=useState(false);
  const [readError,setReadError]=useState('');
  async function read(draft:Draft){
    setReading(true);setReadError('');
    try{
      const {items}=await callOperation('listShippingLocations');
      const saved=items.find(row=>row.id===draft.id);
      if(!saved){
        if(base)setReadError('Kho không còn trong danh sách. Hãy kiểm tra lại.');
        else {setPending(undefined);setError(new Error('Chưa tìm thấy kho đã tạo. Kiểm tra lại trước khi lưu.'));}
        return;
      }
      if(saved.store_id!==draft.store_id||saved.shop_id!==draft.shop_id){
        setReadError('Kho đã gắn với cửa hàng khác. Hãy đóng biểu mẫu và kiểm tra lại.');
        return;
      }
      const keys=['recipient_name','phone','line1','ward','city','district','new_address'] as const;
      if(saved.name===draft.name&&saved.enabled===draft.enabled&&
          keys.every(key=>(saved.address[key]??'')===(draft.address[key]??''))){
        await done();
      }else setLatest(saved);
    }catch{setReadError('Chưa đọc được kho đã lưu. Kiểm tra trước khi lưu lại.');}
    finally{setReading(false);}
  }
  async function recover(error:unknown,draft:Draft){
    if(!isUncertainMutation(error)&&!(error instanceof ApiError&&error.code==='VERSION_CONFLICT')){setError(error);return;}
    setPending(draft);
    await read(draft);
  }
  const a=latest?.address;
  const comparison=pending&&<div role="status">
    {reading?'Đang kiểm tra kho đã lưu…':latest&&a?<>
      <p>Bản đang lưu · {latest.name} · {latest.enabled?'Đang hoạt động':'Đã tắt'}</p>
      <p>{[a.recipient_name,a.phone,a.line1,a.ward,a.district,a.city].filter(Boolean).join(' · ')}</p>
      <button type="button" onClick={()=>{setBase(latest);setLatest(undefined);setPending(undefined);}}>Giữ bản nhập để sửa tiếp</button>
    </>:<><p>{readError}</p><button type="button" onClick={()=>void read(pending)}>Đọc lại kho</button></>}
  </div>;
  return {version:base?.version??0,existing:!!base,reading,error,clearError:()=>setError(undefined),verified,setVerified,recover,comparison,blocked:!!pending};
}
