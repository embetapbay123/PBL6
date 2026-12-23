/** JSON object key order can differ across HTTP and PostgreSQL JSONB. Never use it as an axis order. */
export function variantLabel(values?:Record<string,unknown>,fallback='Phân loại tiêu chuẩn',productTitle?:string){
 const label=values?._display_name;
 // A single default SKU can inherit the product title. Keep any actual option values.
 if(typeof label==='string'&&label.trim()&&label.trim()!==productTitle?.trim())return label.trim();
 const parts=Object.entries(values??{}).filter(([key])=>key!=='_display_name').sort(([a],[b])=>a<b?-1:a>b?1:0).map(([,value])=>value)
  .filter(value=>value!==null&&value!==undefined&&(typeof value!=='string'||value.trim()!==''))
  .map(value=>typeof value==='object'?JSON.stringify(value):String(value));
 return parts.join(' / ')||fallback;
}
