import {useState} from 'react';
import type {OperationOutputs} from '../api/operations.generated';
import {variantCanOrder} from './variant-availability';
import {variantLabel} from './variant-identity';
type Variant=NonNullable<OperationOutputs['getProduct']['variants']>[number];
export function VariantPicker({productTitle,images,variants,axes,value,disabled,onChange}:{productTitle?:string;images?:OperationOutputs['getProduct']['images'];variants:Variant[];axes?:{code:string;name:string}[];value:string;disabled:boolean;onChange:(id:string, partial?:Record<string,unknown>)=>void}){
 const [pending,setPending]=useState<{values:Record<string,unknown>;hint:string}|null>(null);
 if (variants.length <= 1) {
  // One variant needs no choice, but its size or color is still what the customer buys.
  const only=variants[0]?.variant_values,label=only&&Object.keys(only).length?variantLabel(only,'',productTitle):'';
  return <p className="product-selection-summary">{label?'Phân loại: '+label:'Phân loại tiêu chuẩn'}</p>;
 }
 const current=variants.find(v=>v.id===value),groups=(axes??[]).filter(axis=>variants.some(v=>v.variant_values[axis.code]!==undefined));
 if(!groups.length)return <div className="purchase-variants" aria-label="Chọn phân loại">{variants.map(v=><button type="button" key={v.id} disabled={disabled||!variantCanOrder(v)} aria-pressed={value===v.id} onClick={()=>onChange(v.id!)}>{variantLabel(v.variant_values)}{!variantCanOrder(v)?' · Hết hàng':''}</button>)}</div>;
 // D-171: when the chosen combination does not exist, keep the axis the customer just picked and clear the others
 // instead of silently switching e.g. size L to S. Buying stays off until every axis is chosen again.
 const sel:Record<string,unknown>=current?.variant_values??pending?.values??{};
 const same=(v:Variant,a:string)=>sel[a]!==undefined&&String(v.variant_values[a])===String(sel[a]);
 return <div className="variant-picker">{groups.map((axis,index)=>{
  const standardSizes=['XXS','XS','S','M','L','XL','XXL','XXXL'],defaultValue=String(variants.find(v=>v.is_default)?.variant_values[axis.code]??'');
  const options=[...new Set(variants.map(v=>v.variant_values[axis.code]).filter(v=>v!==undefined&&v!==null).map(String))].sort((a,b)=>standardSizes.includes(a)&&standardSizes.includes(b)?standardSizes.indexOf(a)-standardSizes.indexOf(b):a===defaultValue?-1:b===defaultValue?1:a.localeCompare(b,'vi'));
  if (options.length===1 && sel[axis.code]!==undefined && String(sel[axis.code])===options[0])
    return <p key={axis.code} data-variant-axis={axis.code}>{axis.name} · <strong>{options[0]}</strong></p>;
  return <fieldset key={axis.code} data-variant-axis={axis.code} disabled={disabled}><legend>{axis.name}<strong>{sel[axis.code]!==undefined?String(sel[axis.code]):'Chưa chọn'}</strong></legend><div className="variant-options">{options.map(option=>{
   const candidates=variants.filter(v=>String(v.variant_values[axis.code])===option&&groups.slice(0,index).every(a=>sel[a.code]===undefined||same(v,a.code)));
   const available=candidates.filter(variantCanOrder);
   const exact=available.find(v=>groups.every(a=>a.code===axis.code||sel[a.code]===undefined||same(v,a.code)));
   const choose=()=>{
    if(exact?.id&&groups.every(a=>a.code===axis.code||sel[a.code]!==undefined)){setPending(null);onChange(exact.id);return;}
    if(!available.length||(!current&&String(sel[axis.code])===option))return;
    const kept:Record<string,unknown>={};
    for(const a of groups.slice(0,index))if(sel[a.code]!==undefined)kept[a.code]=sel[a.code];
    kept[axis.code]=option;
    if(available.length===1&&groups.every(a=>kept[a.code]!==undefined||a.code===axis.code)){setPending(null);onChange(available[0].id!);return;}
    const dropped=groups.filter(a=>kept[a.code]===undefined&&sel[a.code]!==undefined);
    const hint=dropped.map(a=>{const left=[...new Set(available.map(v=>String(v.variant_values[a.code])))];return `${option} hết ${a.name.toLowerCase()} ${String(sel[a.code])}. Chọn ${left.join(' hoặc ')}.`;}).join(' ');
    setPending({values:kept,hint});onChange('',kept);
   };
   // Only the first axis (usually colour) carries a photo, and only when the shop tied one to that variant.
   const photo=index===0?images?.find(image=>image.variant_id&&candidates.some(v=>v.id===image.variant_id))?.image_url:undefined;
   return <button type="button" key={option} aria-pressed={sel[axis.code]!==undefined&&String(sel[axis.code])===option} aria-label={axis.name+' '+option+(!available.length?' · Hết hàng':'')} disabled={disabled||!available.length} title={!available.length?'Phân loại này hiện hết hàng':undefined} onClick={choose}>{photo&&<img src={photo} alt="" width={24} height={24} loading="lazy"/>}{option}{!available.length&&<small>Hết hàng</small>}</button>;
  })}</div></fieldset>;
 })}{!current&&pending?.hint&&<p role="alert" className="variant-picker-hint">{pending.hint}</p>}</div>;
}
