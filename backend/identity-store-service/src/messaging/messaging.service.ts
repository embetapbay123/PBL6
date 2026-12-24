import type {DataSource} from 'typeorm';
import {config,required} from '../../../shared/src/config';
import {InternalClients} from '../../../shared/src/internal-clients';
import type {OperationOutputs} from '../../../shared/src/operations.generated';
import { database } from '../../../shared/src/database';
import { ApiError } from '../../../shared/src/errors';
import { returnedRow } from '../../../shared/src/postgres-returning';
import type { EntityManager } from 'typeorm';
import {searchPattern} from '../../../shared/src/search';
import {attachmentDto,type ChatAttachmentRow} from './media.service';

type Side='CUSTOMER'|'STORE';
type Context={user_id:string;access_token?:string;store_membership?:{store_id:string;role:string;status?:string;permissions?:string[]}};
const timestamp=(value:Date|string)=>new Date(value).toISOString();
const message=(row:any)=>({id:row.id,conversation_id:row.conversation_id,sender_side:row.sender_side,content:row.content,created_at:timestamp(row.created_at),...(row.order_id?{order_id:row.order_id}:{})});

type OrderContext=OperationOutputs['ResolveConversationOrder'];
export class MessagingService {
  constructor(private readonly source:DataSource=database,private readonly orderLookup?:(id:string,context:Context,side:Side,correlation:string)=>Promise<OrderContext>){}
  private async messages(manager:EntityManager,records:any[]){
    const ids=records.flatMap(row=>row.attachment_ids??[]);
    if(!ids.length)return records.map(message);
    const assets:ChatAttachmentRow[]=await manager.query('SELECT * FROM chat_attachment WHERE id=ANY($1::uuid[]) AND message_id=ANY($2::uuid[])',[ids,records.map(row=>row.id)]);
    return records.map(row=>({...message(row),attachments:(row.attachment_ids??[]).map((id:string)=>assets.find(asset=>asset.id===id&&asset.message_id===row.id)).filter((asset:ChatAttachmentRow|undefined):asset is ChatAttachmentRow=>!!asset).map(attachmentDto)}));
  }
  private checkedOrder(id:string,order:OrderContext){if(order.order_id!==id)throw new ApiError(503,'DEPENDENCY_CONTRACT_INVALID','Kết quả đối chiếu không khớp đơn đã yêu cầu.');return order;}
  private async order(id:string,context:Context,side:Side,correlation:string):Promise<OrderContext>{
    if(this.orderLookup)return this.checkedOrder(id,await this.orderLookup(id,context,side,correlation));
    if(!context.access_token)throw new ApiError(401,'UNAUTHENTICATED','Cần phiên hiện hành để gắn đơn hàng.');
    const c=config('M3'),clients=new InternalClients('M3',c.internalKeys.M3,{M1:c.catalogUrl,M2:required('COMMERCE_URL'),M3:c.identityUrl});
    return this.checkedOrder(id,await clients.call('ResolveConversationOrder',{order_id:id,side,token:context.access_token},correlation));
  }
  private matchesOrder(order:OrderContext,thread:{store_id:string;customer_user_id:string}){
    if(order.store_id!==thread.store_id||order.customer_user_id!==thread.customer_user_id)throw new ApiError(404,'ORDER_CONVERSATION_MISMATCH','Đơn không thuộc khách hàng và Store của hội thoại này.');
  }
  private store(context:Context) {
    const member=context.store_membership;
    if(!member || member.status!=='ACTIVE' || !['OWNER','SELLER'].includes(member.role)
      || (member.role!=='OWNER'&&!member.permissions?.includes('order.store.read_status_cancel')))
      throw new ApiError(403,'FORBIDDEN','Cần quyền xử lý đơn hàng để truy cập tin nhắn Store.');
    return member.store_id;
  }
  private authorize(row:any,context:Context,side:Side) {
    if(!row || (side==='CUSTOMER'?row.customer_user_id!==context.user_id:row.store_id!==this.store(context)))
      throw new ApiError(404,'NOT_FOUND','Không tìm thấy hội thoại của bạn.');
  }
  async start(storeId:string,context:Context,orderId?:string,correlation=''):Promise<OperationOutputs['startStoreConversation']> {
    const order=orderId?await this.order(orderId,context,'CUSTOMER',correlation):undefined;
    if(order)this.matchesOrder(order,{store_id:storeId,customer_user_id:context.user_id});
    return this.source.transaction(async manager=>{
      const [store]=await manager.query("SELECT id,name FROM store WHERE id=$1 AND status='ACTIVE'",[storeId]);
      if(!store)throw new ApiError(404,'NOT_FOUND','Không tìm thấy gian hàng đang hoạt động.');
      await manager.query('INSERT INTO store_conversation(customer_user_id,store_id) VALUES($1,$2) ON CONFLICT (customer_user_id,store_id) DO UPDATE SET customer_hidden=false WHERE store_conversation.customer_hidden',[context.user_id,storeId]);
      const [row]=await manager.query('SELECT id FROM store_conversation WHERE customer_user_id=$1 AND store_id=$2',[context.user_id,storeId]);
      return {id:row.id,...(store.name?{store_name:store.name}:{}),...(order?{order_context:{order_id:order.order_id,store_id:order.store_id,status:order.status,items:order.items}}:{})};
    });
  }
  async list(context:Context,side:Side,page=1,size=20,q?:string,archived=false,onlyUnread=false):Promise<OperationOutputs['listOwnConversations']> {
    const field=side==='CUSTOMER'?'customer_user_id':'store_id',owner=side==='CUSTOMER'?context.user_id:this.store(context);
    const pattern=searchPattern(q);
    const unreadCount=side==='CUSTOMER'
      ?"(SELECT count(*)::int FROM store_message m WHERE m.conversation_id=c.id AND m.sender_side='STORE' AND m.store_sequence>greatest(c.customer_read_sequence,c.customer_deleted_through))"
      :"(SELECT count(*)::int FROM store_message m WHERE m.conversation_id=c.id AND m.sender_side='CUSTOMER' AND m.store_sequence>c.store_read_sequence)";
    const mine=side==='CUSTOMER'?'customer':'store';
    const name=side==='CUSTOMER'?'s.name':"concat_ws(' ',p.display_name,u.email)";
    const visibility=side==='CUSTOMER'?' AND NOT c.customer_hidden':'';
    const cutoff=side==='CUSTOMER'?' AND store_sequence>c.customer_deleted_through':'';
    const where=`c.${field}=$1 AND ($2::text IS NULL OR marketplace_search(${name}) LIKE $2
      OR EXISTS(SELECT 1 FROM store_message search_message WHERE search_message.conversation_id=c.id
        AND marketplace_search(search_message.content) LIKE $2${cutoff}))
      AND ($3::boolean IS NULL OR (c.store_archived_at IS NOT NULL)=$3)${visibility}${onlyUnread?` AND ${unreadCount}>0`:''}`;
    const joins=' FROM store_conversation c JOIN store s ON s.id=c.store_id LEFT JOIN customer_profile p ON p.user_id=c.customer_user_id LEFT JOIN "user" u ON u.id=c.customer_user_id';
    const args=[owner,pattern??null,side==='STORE'?archived:null];
    const [count]=await this.source.manager.query('SELECT count(*)::int AS total'+joins+' WHERE '+where,args);
    const rows=await this.source.manager.query(`SELECT c.id,c.store_id,s.name AS store_name,coalesce(p.display_name,'Khách hàng') AS customer_name,c.updated_at,
      (SELECT coalesce(nullif(content,''),'Đã gửi tệp đính kèm') FROM store_message WHERE conversation_id=c.id${cutoff} ORDER BY store_sequence DESC LIMIT 1) AS last_message,
      (SELECT order_id FROM store_message WHERE conversation_id=c.id AND order_id IS NOT NULL${cutoff} ORDER BY store_sequence DESC LIMIT 1) AS last_order_id,
      (SELECT left(substr(split_part(content,E'\\n',1),11),200) FROM store_message WHERE conversation_id=c.id AND sender_side='CUSTOMER' AND content LIKE 'Sản phẩm: %'${cutoff} ORDER BY store_sequence DESC LIMIT 1) AS last_product_mention,
      c.store_archived_at,c.${mine}_pinned AS pinned,c.${mine}_muted AS muted,${unreadCount} AS unread_count
      ${joins} WHERE ${where} ORDER BY c.${mine}_pinned DESC,c.updated_at DESC,c.id LIMIT $4 OFFSET $5`,[...args,size,(page-1)*size]);
    const unread=side==='STORE'?await this.source.manager.query(`SELECT coalesce(sum((SELECT count(*) FROM store_message m WHERE m.conversation_id=c.id AND m.sender_side='CUSTOMER' AND m.store_sequence>c.store_read_sequence)),0)::int AS total FROM store_conversation c WHERE c.store_id=$1 AND c.store_archived_at IS NULL AND NOT c.store_muted`,[owner])
      :await this.source.manager.query(`SELECT coalesce(sum((SELECT count(*) FROM store_message m WHERE m.conversation_id=c.id AND m.sender_side='STORE' AND m.store_sequence>greatest(c.customer_read_sequence,c.customer_deleted_through))),0)::int AS total FROM store_conversation c WHERE c.customer_user_id=$1 AND NOT c.customer_hidden AND NOT c.customer_muted`,[owner]);
    return {items:rows.map((row:any)=>({id:row.id,store_id:row.store_id,store_name:row.store_name,customer_name:row.customer_name,updated_at:timestamp(row.updated_at),...(row.last_message===null?{}:{last_message:row.last_message}),...(row.last_order_id?{last_order_id:row.last_order_id}:{}),...(row.last_product_mention?{last_product_mention:row.last_product_mention}:{}),unread_count:row.unread_count,pinned:!!row.pinned,muted:!!row.muted,...(side==='STORE'?{archived:!!row.store_archived_at}:{})})),total:count.total,page,size,unread_total:unread[0].total};
  }
  private async storeState(manager:EntityManager,id:string,storeId:string){
    const [row]=await manager.query(`SELECT c.id,c.store_archived_at,(SELECT count(*)::int FROM store_message m WHERE m.conversation_id=c.id AND m.sender_side='CUSTOMER' AND m.store_sequence>c.store_read_sequence) AS unread_count FROM store_conversation c WHERE c.id=$1 AND c.store_id=$2`,[id,storeId]);
    if(!row)throw new ApiError(404,'NOT_FOUND','Không tìm thấy hội thoại của Store.');
    return {id:row.id,archived:!!row.store_archived_at,unread_count:row.unread_count};
  }
  async markRead(id:string,messageId:string,context:Context){
    const storeId=this.store(context);
    return this.source.transaction(async manager=>{
      const [thread]=await manager.query('SELECT id FROM store_conversation WHERE id=$1 AND store_id=$2 FOR UPDATE',[id,storeId]);
      if(!thread)throw new ApiError(404,'NOT_FOUND','Không tìm thấy hội thoại của Store.');
      const [seen]=await manager.query('SELECT store_sequence FROM store_message WHERE id=$1 AND conversation_id=$2',[messageId,id]);
      if(!seen||seen.store_sequence==null)throw new ApiError(404,'NOT_FOUND','Không tìm thấy tin nhắn trong hội thoại.');
      await manager.query('UPDATE store_conversation SET store_read_sequence=greatest(store_read_sequence,$2::bigint) WHERE id=$1',[id,seen.store_sequence]);
      return this.storeState(manager,id,storeId);
    });
  }
  async archive(id:string,archived:boolean,context:Context){
    const storeId=this.store(context);
    return this.source.transaction(async manager=>{
      const row=returnedRow(await manager.query('UPDATE store_conversation SET store_archived_at=CASE WHEN $3 THEN coalesce(store_archived_at,now()) ELSE NULL END WHERE id=$1 AND store_id=$2 RETURNING id',[id,storeId,archived]));
      if(!row)throw new ApiError(404,'NOT_FOUND','Không tìm thấy hội thoại của Store.');
      return this.storeState(manager,id,storeId);
    });
  }
  async setPreferences(id:string,input:{pinned?:boolean;muted?:boolean},context:Context,side:Side){
    const mine=side==='CUSTOMER'?'customer':'store';
    const [scope,owner]=side==='CUSTOMER'?['customer_user_id=$2 AND NOT customer_hidden',context.user_id]:['store_id=$2',this.store(context)];
    const row=returnedRow(await this.source.manager.query(`UPDATE store_conversation SET ${mine}_pinned=coalesce($3::boolean,${mine}_pinned),${mine}_muted=coalesce($4::boolean,${mine}_muted)
      WHERE id=$1 AND ${scope} RETURNING id,${mine}_pinned AS pinned,${mine}_muted AS muted`,[id,owner,input.pinned??null,input.muted??null])) as {id:string;pinned:boolean;muted:boolean}|undefined;
    if(!row)throw new ApiError(404,'NOT_FOUND','Không tìm thấy hội thoại của bạn.');
    return {id:row.id,pinned:row.pinned,muted:row.muted};
  }
  async quickReplies(context:Context){
    const [row]=await this.source.manager.query('SELECT items,version FROM store_quick_reply WHERE store_id=$1',[this.store(context)]);
    return {items:(row?.items??[]) as string[],version:Number(row?.version??0)};
  }
  async replaceQuickReplies(input:{items:string[];expected_version:number},context:Context){
    const storeId=this.store(context),items=input.items.map(item=>item.trim());
    if(items.some(item=>!item))throw new ApiError(422,'VALIDATION_FAILED','Tin nhắn mẫu không được để trống.');
    if(new Set(items).size!==items.length)throw new ApiError(422,'VALIDATION_FAILED','Có hai tin nhắn mẫu giống nhau.');
    // Version 0 means "no row yet": two first saves race on the primary key and only one wins.
    const row=returnedRow(await this.source.manager.query(input.expected_version===0
      ?'INSERT INTO store_quick_reply(store_id,items,updated_by) VALUES($1,$2::text[],$3) ON CONFLICT (store_id) DO NOTHING RETURNING items,version'
      :'UPDATE store_quick_reply SET items=$2::text[],updated_by=$3,updated_at=now(),version=version+1 WHERE store_id=$1 AND version=$4 RETURNING items,version',
      [storeId,items,context.user_id,...(input.expected_version===0?[]:[input.expected_version])])) as {items:string[];version:number}|undefined;
    if(!row)throw new ApiError(409,'VERSION_CONFLICT','Nhân viên khác vừa sửa tin nhắn mẫu. Hãy tải lại rồi sửa tiếp.');
    return {items:row.items,version:Number(row.version)};
  }
  async deleteOwn(id: string, context: Context): Promise<void> {
    await this.source.transaction(async manager => {
      const [thread] = await manager.query(
        'SELECT customer_user_id FROM store_conversation WHERE id=$1 FOR UPDATE', [id]);
      this.authorize(thread, context, 'CUSTOMER');
      await manager.query(`UPDATE store_conversation SET customer_hidden=true,customer_pinned=false,customer_muted=false,
        customer_deleted_through=coalesce((SELECT max(store_sequence) FROM store_message WHERE conversation_id=$1),0)
        WHERE id=$1`, [id]);
    });
  }

  async history(id:string,context:Context,side:Side,page=1,size=20):Promise<OperationOutputs['listOwnConversationMessages']> {
    const [thread]=await this.source.manager.query(`SELECT c.id,c.customer_user_id,c.store_id,c.updated_at,c.customer_hidden,c.customer_deleted_through,s.name AS store_name,coalesce(p.display_name,'Khách hàng') AS customer_name
      FROM store_conversation c JOIN store s ON s.id=c.store_id LEFT JOIN customer_profile p ON p.user_id=c.customer_user_id WHERE c.id=$1`,[id]);
    this.authorize(thread,context,side);
    if(side==='CUSTOMER' && thread.customer_hidden) throw new ApiError(404,'NOT_FOUND','Không tìm thấy hội thoại của bạn.');
    const cutoff=side==='CUSTOMER'?thread.customer_deleted_through:0;
    const [count]=await this.source.manager.query('SELECT count(*)::int AS total FROM store_message WHERE conversation_id=$1 AND store_sequence>$2',[id,cutoff]);
    const rows=await this.source.manager.query('SELECT id,conversation_id,sender_side,content,created_at,order_id,attachment_ids FROM store_message WHERE conversation_id=$1 AND store_sequence>$2 ORDER BY store_sequence DESC LIMIT $3 OFFSET $4',[id,cutoff,size,(page-1)*size]);
    // D-67: opening the newest page marks the Store's replies as read for the customer.
    if(side==='CUSTOMER'&&page===1)await this.source.manager.query('UPDATE store_conversation SET customer_read_sequence=greatest(customer_read_sequence,store_message_sequence) WHERE id=$1',[id]);
    return {conversation_id:id,conversation:{id:thread.id,store_id:thread.store_id,store_name:thread.store_name,customer_name:thread.customer_name,updated_at:timestamp(thread.updated_at)},items:await this.messages(this.source.manager,rows),total:count.total,page,size};
  }
  async send(id:string,input:{content:string;client_message_id:string;order_id?:string;attachment_ids?:string[]},context:Context,side:Side,correlation=''):Promise<OperationOutputs['sendOwnConversationMessage']> {
    const content=input.content.trim();
    const attachments=input.attachment_ids??[];
    if((!content&&!attachments.length)||content.length>2000||attachments.length>3||new Set(attachments).size!==attachments.length)throw new ApiError(422,'VALIDATION_FAILED','Nhập tin nhắn hoặc chọn tối đa 3 ảnh hay 1 video.');
    let order:OrderContext|undefined;
    if(input.order_id){
      const [thread]=await this.source.manager.query('SELECT customer_user_id,store_id FROM store_conversation WHERE id=$1',[id]);
      this.authorize(thread,context,side);order=await this.order(input.order_id,context,side,correlation);this.matchesOrder(order,thread);
    }
    return this.source.transaction(async(manager:EntityManager)=>{
      const [thread]=await manager.query('SELECT customer_user_id,store_id FROM store_conversation WHERE id=$1 FOR UPDATE',[id]);
      this.authorize(thread,context,side);if(order)this.matchesOrder(order,thread);
      const [existing]=await manager.query('SELECT * FROM store_message WHERE conversation_id=$1 AND sender_side=$2 AND client_message_id=$3',[id,side,input.client_message_id]);
      if(existing){
        if(existing.content!==content || existing.sender_user_id!==context.user_id||(existing.order_id??null)!==(input.order_id??null)||JSON.stringify(existing.attachment_ids??[])!==JSON.stringify(attachments))throw new ApiError(409,'MESSAGE_KEY_CONFLICT','Mã gửi tin đã được dùng cho nội dung khác.');
        return (await this.messages(manager,[existing]))[0];
      }
      const [store]=await manager.query("SELECT id FROM store WHERE id=$1 AND status='ACTIVE'",[thread.store_id]);
      if(!store)throw new ApiError(409,'STORE_UNAVAILABLE','Gian hàng hiện không nhận tin nhắn.');
      if(attachments.length){
        const assets:ChatAttachmentRow[]=await manager.query('SELECT * FROM chat_attachment WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE',[attachments]);
        if(assets.length!==attachments.length||assets.some(asset=>asset.conversation_id!==id||asset.owner_user_id!==context.user_id||asset.status!=='READY'||asset.message_id||!asset.expires_at||new Date(asset.expires_at).getTime()<=Date.now()))throw new ApiError(409,'CHAT_ATTACHMENT_NOT_READY','Tệp chưa sẵn sàng hoặc không còn thuộc bản nháp này. Hãy chọn lại tệp.');
        if(assets.some(asset=>asset.kind==='VIDEO')&&(assets.length!==1||assets[0].kind!=='VIDEO'))throw new ApiError(422,'CHAT_ATTACHMENT_COMBINATION','Mỗi tin chỉ gửi tối đa 3 ảnh hoặc 1 video.');
      }
      const [row]=await manager.query('INSERT INTO store_message(conversation_id,sender_user_id,sender_side,client_message_id,content,order_id,attachment_ids) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *',[id,context.user_id,side,input.client_message_id,content,input.order_id??null,attachments]);
      if(attachments.length)await manager.query('UPDATE chat_attachment SET message_id=$2,expires_at=NULL,updated_at=now(),version=version+1 WHERE id=ANY($1::uuid[])',[attachments,row.id]);
      await manager.query('UPDATE store_conversation SET updated_at=now(),customer_hidden=false WHERE id=$1',[id]);
      return (await this.messages(manager,[row]))[0];
    });
  }
}
