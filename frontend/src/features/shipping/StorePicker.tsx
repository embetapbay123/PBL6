import {useEffect,useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {callOperation} from '../../api/operations';
import type {OperationOutputs} from '../../api/operations.generated';
import {ErrorView} from '../../bootstrap/components';

type Store=OperationOutputs['listStores']['items'][number];
const shortId=(id:string)=>'#'+id.slice(-8).toUpperCase();
const statusLabel=(status:string)=>status==='ACTIVE'?'Đang hoạt động':status==='LOCKED'?'Đã khóa':status;
export const storeOptionLabel=(store:Store)=>`${store.name} · ${shortId(store.id)} · ${statusLabel(store.status)}`;

/**
 * D-244/D-245: find a Store by name, code or owner on the server instead of the first 100 rows,
 * and show code, status and owner so two Stores with the same name cannot be confused.
 */
export function StorePicker({value,onChange,disabled,onVerified}:{value:string;onChange:(id:string)=>void;disabled?:boolean;onVerified:(id:string)=>void}){
  const [draft,setDraft]=useState(''),[term,setTerm]=useState('');
  useEffect(()=>{const timer=setTimeout(()=>setTerm(draft.trim()),300);return()=>clearTimeout(timer);},[draft]);
  const results=useQuery({
    queryKey:['shipping-store-search',term],
    queryFn:({signal})=>callOperation('listStores',{query:{page:1,size:20,...(term?{q:term}:{})}},{signal}),
    enabled:!disabled,
  });
  const chosen=useQuery({
    queryKey:['shipping-store-chosen',value],
    queryFn:({signal})=>callOperation('listStores',{query:{page:1,size:1,ids:value}},{signal}),
    enabled:!!value,
    retry:false,
  });
  const current=!chosen.error?chosen.data?.items.find(item=>item.id===value):undefined;
  useEffect(()=>onVerified(current?.id??''),[current?.id,onVerified]);
  const options=results.data?.items??[];
  return <div className="shipping-store-picker">
    {!disabled&&<label>Tìm cửa hàng<input type="search" value={draft} maxLength={100} placeholder="Tên, mã cửa hàng hoặc email chủ"
      onKeyDown={event=>{if(event.key==='Enter'){event.preventDefault();setTerm(draft.trim());}}}
      onChange={event=>{setDraft(event.target.value);if(value)onChange('');}}/></label>}
    <label>Cửa hàng<select required value={value} disabled={disabled} onChange={event=>onChange(event.target.value)}>
      <option value="">{results.isFetching?'Đang tìm…':'Chọn cửa hàng'}</option>
      {current&&!options.some(item=>item.id===current.id)&&<option value={current.id}>{storeOptionLabel(current)}</option>}
      {!current&&value&&!options.some(item=>item.id===value)&&<option value={value}>{shortId(value)}</option>}
      {options.map(item=><option key={item.id} value={item.id}>{storeOptionLabel(item)}</option>)}
    </select></label>
    {!disabled&&results.data&&results.data.total>options.length&&<p className="muted">Có {results.data.total} cửa hàng phù hợp, đang hiện {options.length}. Gõ thêm tên hoặc mã để thu hẹp.</p>}
    {current&&<p role="status">Đã chọn <strong>{current.name}</strong> · mã {shortId(current.id)} · {statusLabel(current.status)} · chủ {current.owner_display_name??current.owner_email??'chưa rõ'}{current.status!=='ACTIVE'&&' · Cửa hàng đang bị khóa.'}</p>}
    {results.error&&<ErrorView error={results.error}/>}
    {value&&!current&&!chosen.isFetching&&<p role="alert">Chưa xác minh được cửa hàng {shortId(value)}. <button type="button" onClick={()=>void chosen.refetch()}>Tải lại cửa hàng</button></p>}
  </div>;
}
