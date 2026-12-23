import {callOperation} from '../../api/operations';
import {ApiError} from '../../api/client';
import type {OperationOutputs,OperationInputs} from '../../api/operations.generated';

type Order=OperationOutputs['getOwnOrder'];
type Filters=OperationInputs['listOwnOrders']['query'];

async function allPages<T extends {id:string}>(read:(page:number)=>Promise<{items:T[];total:number;page:number}>){
  const rows:T[]=[];
  const ids=new Set<string>();
  for(let page=1;;page++){
    const batch=await read(page);
    if(batch.page!==page||(!batch.items.length&&rows.length<batch.total)||batch.items.some(row=>ids.has(row.id)))
      throw new Error('Danh sách vừa thay đổi. Hãy tải lại.');
    batch.items.forEach(row=>ids.add(row.id));
    rows.push(...batch.items);
    if(rows.length>=batch.total)return rows;
  }
}
export async function reviewedLines(signal?:AbortSignal){
  const reviews=await allPages(page=>callOperation('listOwnReviews',{query:{page,size:100}},{signal}));
  return new Set(reviews.map(row=>row.order_item_id));
}
export async function pendingReviews(product:string|undefined,signal:AbortSignal){
  const [orders,reviewed]=await Promise.all([
    allPages(page=>callOperation('listOwnOrders',{query:{status:'COMPLETED',page,size:100}},{signal})),
    reviewedLines(signal),
  ]);
  return orders.flatMap(order=>order.status!=='COMPLETED'?[]:(order.items??[])
    .filter(item=>typeof item.id==='string'&&!reviewed.has(item.id)&&(!product||item.product_id===product))
    .map(item=>({orderId:order.id,item})));
}
const normalize=(name:string)=>name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/đ/g,'d');
export async function orderHistory(query:Filters,group:string|null,signal:AbortSignal){
  if(group){
    const {orders}=await callOperation('getPurchaseGroupOrders',{path:{id:group}},{signal});
    return {items:orders,total:orders.length,size:Math.max(1,orders.length),page:1};
  }
  const result=await callOperation('listOwnOrders',{query},{signal});
  const term=query.q?.trim();
  // Product matches and current Shop names can overlap. Merge by order ID before paging.
  if(!term||/^[a-f0-9-]{8,}$/i.test(term)||!/[a-zÀ-ỹ]/i.test(term))return result;
  const orders=await allPages(page=>callOperation('listOwnOrders',{query:{...query,q:undefined,page,size:100}},{signal}));
  const snapshotMatches = result.total > result.items.length
    ? await allPages(page=>callOperation('listOwnOrders',{query:{...query,page,size:100}},{signal}))
    : result.items;
  const matchedOrders = new Set(snapshotMatches.map(order=>order.id));
  const ids=Array.from(new Set(orders.map(order=>order.store_id)));
  const matches=new Set<string>();
  for(let i=0;i<ids.length;i+=6){
    await Promise.all(ids.slice(i,i+6).map(async id=>{
      try{
        const store=await callOperation('getPublicStore',{path:{id}},{signal});
        if(normalize(store.name).includes(normalize(term)))matches.add(id);
      }catch(e){if(!(e instanceof ApiError&&e.status===404))throw e;}
    }));
  }
  const filtered=orders.filter(order=>matchedOrders.has(order.id)||matches.has(order.store_id));
  const {page,size}=result;
  return {...result,total:filtered.length,items:filtered.slice((page-1)*size,page*size)};
}

export async function repurchase(order:Order,userId?:string){
  const added:string[]=[],merged:string[]=[],messages:string[]=[];
  let uncertain=false;
  for(const item of order.items??[]){
    const title=String((item.product_snapshot as {title?:string})?.title??item.sku_snapshot??'Sản phẩm');
    if(!item.product_id||!item.variant_id){messages.push(title+' · Thiếu mã phân loại.');continue;}
    if(uncertain){messages.push(title+' · Chưa thêm.');continue;}
    const quantity=typeof item.quantity==='number'&&item.quantity>0?item.quantity:1;
    try{
      const line=await callOperation('addCartItem',{body:{product_id:String(item.product_id),variant_id:String(item.variant_id),quantity}});
      if (line.id && line.quantity > quantity) {
        merged.push(line.id);
        messages.push(title+' · Đã gộp thành '+line.quantity+'. Kiểm tra và chọn lại trong giỏ.');
      } else {
        if(line.id)added.push(line.id);
        messages.push(title+' · Đã thêm '+quantity+'.');
      }
    }catch(error){
      if(!(error instanceof ApiError)||!error.status||error.status>=500||error.status===408){
        uncertain=true;
        messages.push(title+' · Mất kết nối hoặc chưa rõ kết quả. Kiểm tra số lượng trong giỏ trước khi thêm lại.');
      }else messages.push(title+' · '+(error.code==='INSUFFICIENT_STOCK'?'Không đủ hàng.':error.message));
    }
  }
  if(userId&&(added.length||merged.length||uncertain)){
    try{
      sessionStorage.setItem('pbl6_checkout_selection_'+userId,JSON.stringify(added));
      sessionStorage.removeItem('pbl6_cart_seen_'+userId);
    }catch{/* Buyer can still select items manually. */}
  }
  return {open:!!added.length||!!merged.length||uncertain,message:messages.join(' ')};
}
