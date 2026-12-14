import { randomUUID } from 'node:crypto';
import { moneyNumber } from '../../../shared/src/money';
import { database } from '../../../shared/src/database';
import { config } from '../../../shared/src/config';
import { audit } from '../../../shared/src/audit';
import { emitEvent } from '../../../shared/src/events';
import { ApiError } from '../../../shared/src/errors';
import { CatalogRepository } from './catalog.repository';
import { attributeErrors, defaultVariantCount, variantSignature,variantAttributeErrors,sameVariantValues } from './catalog.validation';
import type { OperationInputs, OperationOutputs } from '../../../shared/src/operations.generated';
import { InternalClients } from '../../../shared/src/internal-clients';
import { optionalUserId, recordInteraction } from './catalog.telemetry';

type VariantPayload = NonNullable<OperationInputs['createProduct']['body']['variants']>[number];

/** Owner always manages the Store catalogue; a Seller needs the product.store permission group. */
export function hasProductPermission(role:string|undefined,permissions:string[]):boolean {
  if(role!=='OWNER' && role!=='SELLER') return false;
  return role==='OWNER'
    || permissions.includes('product.store.*')
    || permissions.some(code=>code.startsWith('product.store.'));
}

const UNIQUE_CONFLICTS:Record<string,{code:string;message:string}> = {
  sku_store_unique:{code:'SKU_CONFLICT',message:'SKU đã tồn tại trong Store.'},
  variant_signature_unique:{code:'VARIANT_DUPLICATE',message:'Product đã có Variant với cùng bộ thuộc tính.'},
  variant_default_unique:{code:'VARIANT_DEFAULT_CONFLICT',message:'Variant mặc định vừa thay đổi bởi yêu cầu khác. Vui lòng thử lại.'},
};

/**
 * A race that slips past the pre-checks must still answer a business status. By the time the unique
 * index fires the transaction has already aborted, so translating PostgreSQL 23505 on a known
 * constraint into the documented 409 is the only remaining honest response; anything else would
 * surface a raw driver error as a 500.
 */
function uniqueConflictError(error:unknown):ApiError|undefined {
  const source=error as any;
  const databaseError=source?.driverError ?? source;
  if(databaseError?.code!=='23505')return undefined;
  const mapped=UNIQUE_CONFLICTS[String(databaseError.constraint)];
  return mapped ? new ApiError(409,mapped.code,mapped.message) : undefined;
}

export class CatalogService {
  async listAdminProducts(query:{page?:number;size?:number;q?:string;status?:string;moderation_status?:string}){
    return new CatalogRepository(database.manager).pageAdmin(query);
  }
  private async stores(correlation:string) {
    const c=config('M1');return (await new InternalClients('M1',c.internalKeys.M1,{M1:c.catalogUrl,M2:'',M3:c.identityUrl}).call('ActiveStores',undefined,correlation)).ids;
  }

  async listFavorites(query:{page?:number;size?:number},context:any) {
    const page=query.page ?? 1,size=query.size ?? 20,userId=context.user_id;
    const [count]=await database.manager.query('SELECT count(*)::int AS total FROM customer_favorite WHERE user_id=$1',[userId]);
    const rows=await database.manager.query('SELECT product_id FROM customer_favorite WHERE user_id=$1 ORDER BY created_at DESC,product_id LIMIT $2 OFFSET $3',[userId,size,(page-1)*size]);
    return {items:rows.map((row:any)=>row.product_id),page,size,total:count.total};
  }

  async addFavorite(id:string,context:any,correlation:string) {
    const product=await new CatalogRepository(database.manager).publicProduct(id,await this.stores(correlation));
    if(!product)throw new ApiError(404,'NOT_FOUND','Không tìm thấy sản phẩm đang bán.');
    await database.manager.query('INSERT INTO customer_favorite(user_id,product_id) VALUES($1,$2) ON CONFLICT DO NOTHING',[context.user_id,id]);
    return {product_id:id};
  }

  async removeFavorite(id:string,context:any) {
    await database.manager.query('DELETE FROM customer_favorite WHERE user_id=$1 AND product_id=$2',[context.user_id,id]);
    return {product_id:id};
  }

  /**
   * Write scope for catalogue mutations. Store comes from the resolved membership, the permission
   * from the live context (so a revoked grant stops working on the next call), and the Store itself
   * must still be sellable before anything is written.
   */
  private async writableStore(context:any,correlation:string):Promise<{storeId:string;actorUserId:string}> {
    const membership=context?.store_membership;
    if(!membership?.store_id)throw new ApiError(403,'FORBIDDEN','Tài khoản không thuộc Store đang hoạt động nào.');
    const permissions:string[]=membership.permissions ?? [];
    if(membership.role!=='OWNER' && !permissions.includes('product.store.*') && !permissions.some(code=>code.startsWith('product.store.')))
      throw new ApiError(403,'FORBIDDEN','Cần quyền quản lý sản phẩm của Store.');
    if(!(await this.stores(correlation)).includes(membership.store_id))
      throw new ApiError(403,'STORE_UNAVAILABLE','Store không được phép bán.');
    return {storeId:membership.store_id,actorUserId:context.user_id};
  }

  /** A Product may only use an active Product type, and its attributes must match that taxonomy. */
  private async validateTaxonomy(repository:CatalogRepository,productTypeId:string,
    attributes:Record<string,unknown>|undefined):Promise<void> {
    const type=await repository.productTypeForWrite(productTypeId);
    if(!type || type.status!=='ACTIVE')throw new ApiError(422,'INVALID_PRODUCT_TYPE','Product type không tồn tại hoặc đã ngừng dùng.');
    if(attributes===undefined)return;
    const problems=attributeErrors(attributes,await repository.attributeDefinitions(productTypeId));
    if(problems.length)throw new ApiError(422,'INVALID_ATTRIBUTES','Thuộc tính không khớp taxonomy của Product type.',problems.map(field=>({field})));
  }

  private validateVariantPayload(variants:VariantPayload[]|undefined):void {
    if(!variants)return;
    const skus=new Set<string>();
    const ids=new Set<string>(),signatures=new Set<string>();
    for(const variant of variants) {
      if(!variant.sku?.trim())throw new ApiError(422,'VALIDATION_FAILED','SKU không được để trống.');
      if(variant.id&&ids.has(variant.id))throw new ApiError(422,'DUPLICATE_VARIANT_ID','Một phân loại không được xuất hiện hai lần.');
      if(variant.id)ids.add(variant.id);
      const signature=variantSignature(variant.variant_values);
      if(signatures.has(signature))throw new ApiError(422,'VARIANT_DUPLICATE','Các phân loại phải có tổ hợp thuộc tính khác nhau.');
      signatures.add(signature);
      if(skus.has(variant.sku))throw new ApiError(422,'DUPLICATE_SKU','SKU trùng trong cùng một Product.',[{field:'sku:'+variant.sku}]);
      skus.add(variant.sku);
    }
    if(defaultVariantCount(variants)>1)throw new ApiError(422,'MULTIPLE_DEFAULT_VARIANTS','Chỉ một Variant được là mặc định.');
  }

  private validatePublishRequirements(moderationStatus:string,variants:Array<{status?:string;is_default?:boolean}>,requireExplicitDefault:boolean):void {
    if(moderationStatus!=='VISIBLE')throw new ApiError(409,'PRODUCT_MODERATION_HIDDEN','Sản phẩm đang bị ẩn kiểm duyệt, không thể đăng bán.');
    const active=variants.filter(variant=>(variant.status ?? 'ACTIVE')==='ACTIVE');
    if(!active.length)throw new ApiError(422,'ACTIVE_VARIANT_REQUIRED','Sản phẩm đang bán phải có ít nhất một phân loại đang bán.');
    if(variants.some(variant=>variant.is_default===true)&&!active.some(variant=>variant.is_default===true))
      throw new ApiError(422,'DEFAULT_VARIANT_STOPPED','Phân loại mặc định của sản phẩm đang bán phải đang hoạt động.');
    if(requireExplicitDefault&&active.length>1&&!active.some(variant=>variant.is_default===true))
      throw new ApiError(422,'ACTIVE_DEFAULT_VARIANT_REQUIRED','Cần chọn một phân loại đang bán làm mặc định.');
  }

  private async validateVariantAxes(repository:CatalogRepository,typeId:string,variants:VariantPayload[],existing:any[]=[]){
    const definitions=await repository.attributeDefinitions(typeId),before=new Map(existing.map(row=>[row.id,row]));
    const details:Array<{field:string;reason:string}>=[];
    for(const [index,variant] of variants.entries()){
      const prior=variant.id?before.get(variant.id):undefined;
      // Retiring a malformed historical row must not require rewriting its identity.
      // New/changed values, or making it sellable again, still require today's axes.
      if(prior&&(variant.status??prior.status)==='STOPPED'&&sameVariantValues(variant.variant_values,prior.variant_values))continue;
      for(const problem of variantAttributeErrors(variant.variant_values,definitions)){
        const split=problem.indexOf(':'),kind=problem.slice(0,split),code=problem.slice(split+1);
        const reason:Record<string,string>={missing:'Cần nhập giá trị cho trục bắt buộc.',unknown:'Thuộc tính này không được cấu hình là trục phân loại.',type:'Kiểu dữ liệu chưa đúng với trục đã cấu hình.',allowed_values:'Giá trị không thuộc các lựa chọn được phép.',empty:'Bỏ thuộc tính tùy chọn nếu không có giá trị.'};
        details.push({field:`variants.${index}.variant_values${code?'.'+code:''}`,reason:reason[kind]??'Giá trị phân loại chưa hợp lệ.'});
      }
    }
    if(details.length)throw new ApiError(422,'INVALID_VARIANT_ATTRIBUTES','Thuộc tính phân loại chưa khớp cấu hình. Kiểm tra trục bắt buộc, kiểu dữ liệu và các lựa chọn.',details);
  }

  /** Insert or update the submitted Variants and give every new Variant a zero-stock inventory row. */
  private async writeVariants(repository:CatalogRepository,productId:string,storeId:string,
    variants:VariantPayload[],markSoleDefault:boolean):Promise<void> {
    if(!variants.length)return;
    // A valid batch may swap SKU/attribute combinations between existing IDs.
    // Immediate unique indexes would otherwise reject the first intermediate row.
    // The caller proves ownership first; every parked row is restored or rolled back.
    await repository.stageVariantIdentities(productId,storeId,variants.flatMap(v=>v.id?[v.id]:[]),randomUUID());
    if(variants.some(variant=>variant.is_default===true))await repository.clearDefaultVariants(productId);
    for(const [index,variant] of variants.entries()) {
      if(await repository.skuTakenInStore(storeId,variant.sku,variant.id ?? null))
        throw new ApiError(409,'SKU_CONFLICT','SKU đã tồn tại trong Store.',[{field:'sku:'+variant.sku}]);
      if(variant.id) {
        await repository.updateVariantFields(variant.id,productId,storeId,{sku:variant.sku,priceVnd:variant.price_vnd,
          variantValues:variant.variant_values,signature:variantSignature(variant.variant_values),
          isDefault:variant.is_default,status:variant.status});
      } else {
        const row=await repository.insertVariant({productId,storeId,sku:variant.sku,priceVnd:variant.price_vnd,
          variantValues:variant.variant_values,signature:variantSignature(variant.variant_values),
          isDefault:variant.is_default ?? (markSoleDefault && index===0),status:variant.status ?? 'ACTIVE'});
        await repository.insertInventoryForVariant(row.id,storeId);
      }
    }
  }

  /**
   * Public list. Store visibility comes from M3 `ActiveStores`, so a locked Store disappears from
   * the catalog even though its rows still exist. Search telemetry is only written for an
   * authenticated caller with a non-empty query: guests never produce personal behaviour, and a
   * telemetry failure can never fail the read.
   */
  async list(query:OperationInputs['listProducts']['query'],authorization:unknown,correlation:string):Promise<OperationOutputs['listProducts']> {
    if(query.min_price_vnd!==undefined&&query.max_price_vnd!==undefined&&query.min_price_vnd>query.max_price_vnd)
      throw new ApiError(422,'VALIDATION_FAILED','Giá từ không được lớn hơn giá đến.');
    // The contract applies page/size defaults in the request DTO; the generated type keeps them
    // optional, so the boundary normalises them once before they reach the repository.
    const page=await new CatalogRepository(database.manager).page(await this.stores(correlation),
      {...query,page:query.page ?? 1,size:query.size ?? 20});
    // A plain listing produces no personal event. Resolve live identity only when a
    // search can actually be recorded; Store visibility above remains authoritative.
    const userId=query.q ? await optionalUserId(authorization,correlation) : null;
    if(userId && query.q) await recordInteraction('SearchRecorded',{user_id:userId,query:query.q},correlation);
    return page;
  }

  /** A hidden Product, a locked Store and an unknown id all answer 404 without leaking which one it was. */
  async detail(id:string,authorization:unknown,correlation:string):Promise<OperationOutputs['getProduct']> {
    const product=await new CatalogRepository(database.manager).publicProduct(id,await this.stores(correlation));
    if(!product)throw new ApiError(404,'NOT_FOUND','Không tìm thấy sản phẩm.');
    const userId=await optionalUserId(authorization,correlation);
    if(userId) await recordInteraction('InteractionRecorded',{user_id:userId,product_id:id,event_type:'VIEW'},correlation);
    return product;
  }

  /** Taxonomy lookups are public reference data; only ACTIVE rows are exposed. */
  async listCategories(query:OperationInputs['listCategories']['query']):Promise<OperationOutputs['listCategories']> {
    return new CatalogRepository(database.manager).pageCategories(query.page ?? 1,query.size ?? 20);
  }

  async listProductTypes(query:OperationInputs['listProductTypes']['query']):Promise<OperationOutputs['listProductTypes']> {
    return new CatalogRepository(database.manager).pageProductTypes(query.page ?? 1,query.size ?? 20);
  }

  /**
   * Store scope for catalogue management comes from the resolved membership, never from the
   * request, and the permission is checked on the live context so a revoked grant stops working on
   * the next call even while an old JWT is still valid.
   */
  private requireProductScope(context:any):string {
    const membership=context?.store_membership;
    if(!membership?.store_id)throw new ApiError(403,'FORBIDDEN','Tài khoản không thuộc Store đang hoạt động nào.');
    if(!hasProductPermission(membership.role,membership.permissions ?? []))
      throw new ApiError(403,'FORBIDDEN','Cần quyền quản lý sản phẩm của Store.');
    return membership.store_id;
  }

  /**
   * listOwnStoreProducts — danh sách **quản lý** của chính Store người gọi.
   *
   * Khác hẳn danh sách công khai: trả cả DRAFT/STOPPED và HIDDEN để Seller còn thấy sản phẩm của
   * mình, và trả variant/ảnh ở mọi trạng thái. Store lấy từ membership nên hai Store không thể đọc
   * dữ liệu quản lý của nhau dù có đoán id.
   */
  async listOwnStoreProducts(query:OperationInputs['listOwnStoreProducts']['query'],context:any):
  Promise<OperationOutputs['listOwnStoreProducts']> {
    const storeId=this.requireProductScope(context);
    return new CatalogRepository(database.manager).pageOwnStore(storeId,query.page ?? 1,query.size ?? 20,query);
  }

  async getOwnStoreProduct(id:string,context:any):Promise<OperationOutputs['getOwnStoreProduct']> {
    const product=await new CatalogRepository(database.manager).ownStoreProduct(id,this.requireProductScope(context));
    if(!product)throw new ApiError(404,'NOT_FOUND','Không tìm thấy sản phẩm trong Store.');
    return product;
  }

  /**
   * listStoreProducts — danh sách **công khai** của một Store.
   *
   * Dùng lại đúng predicate của catalog công khai (ACTIVE + VISIBLE + Store đang bán), nên một
   * Product DRAFT/HIDDEN không bao giờ lọt ra ngoài. Store do M3 báo ngừng hoạt động thì trả 404
   * thay vì một trang rỗng, để không ai tưởng Store đó vẫn đang bán.
   */
  async listStoreProducts(id:string,query:OperationInputs['listStoreProducts']['query'],correlation:string):
  Promise<OperationOutputs['listStoreProducts']> {
    if(!(await this.stores(correlation)).includes(id))
      throw new ApiError(404,'NOT_FOUND','Không tìm thấy Store đang bán.');
    const repository = new CatalogRepository(database.manager);
    const page = repository.page([id], {page:query.page ?? 1,size:query.size ?? 20,q:query.q,sort:query.sort,category_id:query.category_id});
    if (!query.include_categories) return page;
    const [result, categories] = await Promise.all([page, repository.storeCategoryCounts(id)]);
    return {...result, categories};
  }

  /**
   * createProduct — tạo Product (và Variant đi kèm) trong một transaction.
   *
   * Product mới mặc định `DRAFT` để Seller soạn xong mới đăng bán. Product, Variant, tồn kho 0,
   * audit và outbox `ProductChanged` cùng commit hoặc cùng rollback, nên không có Product "mồ côi"
   * hay một event báo thay đổi cho thứ chưa được lưu.
   */
  async createProduct(input:OperationInputs['createProduct']['body'],context:any,correlation:string):
  Promise<OperationOutputs['createProduct']> {
    const {storeId,actorUserId}=await this.writableStore(context,correlation);
    this.validateVariantPayload(input.variants);
    // Creating a Product must never address an existing Variant. `ProductCreate.variants` reuses the
    // `ProductVariant` schema, so the runtime contract accepts an `id`; letting it through would let
    // one Store rewrite another Store's Variant by id. An existing Variant is only editable through
    // updateProduct, which proves ownership first, and the repository scopes the SQL as well.
    if(input.variants?.some(variant=>variant.id!==undefined))
      throw new ApiError(422,'VARIANT_ID_NOT_ALLOWED','Tạo Product không nhận Variant có id; chỉ gửi Variant mới.');
    const variants=input.variants ?? [];
    const targetStatus=input.status ?? 'DRAFT';
    if(targetStatus==='ACTIVE'){
      const projected=variants.map((variant,index)=>({status:variant.status ?? 'ACTIVE',is_default:variant.is_default ?? (variants.length===1&&index===0)}));
      this.validatePublishRequirements('VISIBLE',projected,true);
    }
    return database.transaction(async manager=>{
      const repository=new CatalogRepository(manager);
      await this.validateTaxonomy(repository,input.product_type_id,input.attributes);
      await this.validateVariantAxes(repository,input.product_type_id,variants);
      const created=await repository.insertProduct({storeId,productTypeId:input.product_type_id,title:input.title,
        description:input.description ?? null,attributes:input.attributes,status:targetStatus});
      await this.writeVariants(repository,created.id,storeId,variants,variants.length===1);
      await audit(manager,'M1',actorUserId,'Product',created.id,'CREATE',correlation,null,
        {id:created.id,title:created.title,status:created.status,version:created.version});
      await emitEvent(manager,'ProductChanged',{product_id:created.id,store_id:storeId,version:created.version,
        sale_status:created.status,moderation_status:created.moderation_status},correlation);
      return (await repository.withAllVariants([created]))[0];
    }).catch(error=>{throw uniqueConflictError(error)??error;});
  }

  /**
   * updateProduct — sửa Product đầy đủ (không còn giới hạn title/description).
   *
   * `expected_version` chống ghi đè khi hai người sửa cùng lúc. `variants` là **tập thay thế**:
   * Variant có `id` được cập nhật, không có `id` thì thêm mới theo SKU, và Variant biến mất khỏi
   * payload bị **STOPPED** chứ không xoá — xoá sẽ phá lịch sử reservation và stock movement.
   */
  async updateProduct(id:string,input:OperationInputs['updateProduct']['body'],context:any,correlation:string):
  Promise<OperationOutputs['updateProduct']> {
    const {storeId,actorUserId}=await this.writableStore(context,correlation);
    this.validateVariantPayload(input.variants);
    return database.transaction(async manager=>{
      const repository=new CatalogRepository(manager);
      const before=await repository.lockProduct(id,storeId);
      if(!before)throw new ApiError(404,'NOT_FOUND','Không tìm thấy sản phẩm trong Store.');
      if(before.version!==input.expected_version)throw new ApiError(409,'VERSION_CONFLICT','Dữ liệu đã thay đổi. Vui lòng tải lại.');
      const current=await repository.productRowForStore(id,storeId);
      // Validate the state that will actually be stored: changing only `product_type_id` keeps the
      // current attribute map, so validating `input.attributes` alone would let a Product end up
      // missing a required attribute of its new type, or keeping keys that belong only to the old one.
      const finalProductTypeId=input.product_type_id ?? current.product_type_id;
      const finalAttributes=input.attributes ?? current.attributes;
      const finalStatus=input.status ?? current.status;
      const onlyRetiring=input.status==='STOPPED'&&input.product_type_id===undefined&&input.attributes===undefined&&input.variants===undefined;
      if(!onlyRetiring)await this.validateTaxonomy(repository,finalProductTypeId,finalAttributes);

      const checkAxes=!!input.variants||finalProductTypeId!==current.product_type_id||finalStatus==='ACTIVE';
      const variantsBefore=checkAxes?await repository.variantsOfProduct(id):undefined;
      if(input.variants){const owned=new Set(variantsBefore!.map((v:any)=>v.id));for(const v of input.variants)if(v.id&&!owned.has(v.id))throw new ApiError(404,'VARIANT_NOT_FOUND','Variant không thuộc sản phẩm này.');}
      if(checkAxes)await this.validateVariantAxes(repository,finalProductTypeId,input.variants??variantsBefore!,variantsBefore);
      if(finalStatus==='ACTIVE'&&!onlyRetiring){
        let projected:Array<{status?:string;is_default?:boolean}>;
        if(input.variants){
          const byId=new Map<string,any>(variantsBefore!.map((v:any)=>[v.id,v]));
          const hasExplicitDefault=input.variants.some(variant=>variant.is_default===true);
          projected=input.variants.map((variant,index,arr)=>{
            const prior=variant.id?byId.get(variant.id):undefined;
            return {status:variant.status ?? prior?.status ?? 'ACTIVE',
              is_default:variant.is_default ?? (hasExplicitDefault ? false : (prior?.is_default ?? (arr.length===1&&!prior&&index===0)))};
          });
        }else{
          projected=variantsBefore!;
        }
        this.validatePublishRequirements(current.moderation_status,projected,Boolean(input.variants));
      }
      const after=await repository.updateProductFields(id,{productTypeId:input.product_type_id,title:input.title,
        description:input.description,attributes:input.attributes,status:input.status});

      if(input.variants) {
        const existing=variantsBefore!;
        await this.writeVariants(repository,id,storeId,input.variants,input.variants.length===1);
        const keptIds=new Set(input.variants.map(variant=>variant.id).filter(Boolean));
        const keptSkus=new Set(input.variants.map(variant=>variant.sku));
        for(const row of existing) {
          if(keptIds.has(row.id) || keptSkus.has(row.sku)) continue;
          if(row.status!=='STOPPED') await repository.stopVariant(row.id,id,storeId);
        }
      }

      await audit(manager,'M1',actorUserId,'Product',id,'UPDATE',correlation,
        {product_type_id:current.product_type_id,title:current.title,description:current.description,
          attributes:current.attributes,status:current.status,version:current.version,...(variantsBefore?{variants:variantsBefore}:{} )},
        {product_type_id:after.product_type_id,title:after.title,description:after.description,
          attributes:after.attributes,status:after.status,version:after.version,...(variantsBefore?{variants:await repository.variantsOfProduct(id)}:{})});
      await emitEvent(manager,'ProductChanged',{product_id:id,store_id:storeId,version:after.version,
        sale_status:after.status,moderation_status:after.moderation_status},correlation);
      return (await repository.withAllVariants([after]))[0];
    }).catch(error=>{throw uniqueConflictError(error)??error;});
  }
  /**
   * Write scope for catalogue mutations. Store comes from the resolved membership, the permission
   * from the live context, and the Store must still be sellable before anything is written.
   */
  private async storeForWrite(context:any,correlation:string):Promise<{storeId:string;actorUserId:string}> {
    const membership=context?.store_membership;
    if(!membership?.store_id)throw new ApiError(403,'FORBIDDEN','Tài khoản không thuộc Store đang hoạt động nào.');
    const permissions:string[]=membership.permissions ?? [];
    if(membership.role!=='OWNER' && !permissions.includes('product.store.*') && !permissions.some(code=>code.startsWith('product.store.')))
      throw new ApiError(403,'FORBIDDEN','Cần quyền quản lý sản phẩm của Store.');
    if(!(await this.stores(correlation)).includes(membership.store_id))
      throw new ApiError(403,'STORE_UNAVAILABLE','Store không được phép bán.');
    return {storeId:membership.store_id,actorUserId:context.user_id};
  }

  /**
   * createVariant — thêm một Variant cho Product đã có.
   *
   * Variant mới luôn bắt đầu với tồn kho 0 nên inventory và quote thấy ngay, nhưng chưa bán được
   * cho tới khi Seller nhập hàng. Variant đầu tiên của Product tự thành mặc định; một Variant mặc
   * định mới sẽ bỏ cờ của Variant cũ vì `variant_default_unique` chỉ cho một.
   */
  async createVariant(id:string,input:OperationInputs['createVariant']['body'],context:any,correlation:string):
  Promise<OperationOutputs['createVariant']> {
    const {storeId,actorUserId}=await this.storeForWrite(context,correlation);
    return database.transaction(async manager=>{
      const repository=new CatalogRepository(manager);
      // Lock the Product before reading or changing its Variants. `updateProduct` locks the same row
      // first, so the two write paths share one lock order.
      const product=await repository.lockProductForVariants(id,storeId);
      if(!product)throw new ApiError(404,'NOT_FOUND','Không tìm thấy sản phẩm trong Store.');
      if(!input.sku?.trim())throw new ApiError(422,'VALIDATION_FAILED','SKU không được để trống.');
      try {
        await this.validateTaxonomy(repository,product.product_type_id,undefined);
        await this.validateVariantAxes(repository,product.product_type_id,[{...input,status:'ACTIVE'}]);
        if(await repository.skuUsedInStore(storeId,input.sku))
          throw new ApiError(409,'SKU_CONFLICT','SKU đã tồn tại trong Store.',[{field:'sku:'+input.sku}]);
        const signature=variantSignature(input.variant_values);
        if(await repository.signatureUsedInProduct(id,signature))
          throw new ApiError(409,'VARIANT_DUPLICATE','Product đã có Variant với cùng bộ thuộc tính.');
        const existing=await repository.variantRowsOfProduct(id);
        const isDefault=input.is_default ?? existing.length===0;
        if(isDefault)await repository.unsetDefaultVariants(id);
        const variant=await repository.addVariantRow({productId:id,storeId,sku:input.sku,priceVnd:input.price_vnd,
          variantValues:input.variant_values,signature,isDefault,status:'ACTIVE'});
        await repository.addInventoryRow(variant.id,storeId);
        const after=await repository.touchProductRow(id);
        await audit(manager,'M1',actorUserId,'Product',id,'VARIANT_ADD',correlation,
          {version:product.version},{variant_id:variant.id,sku:variant.sku,price_vnd:variant.price_vnd,variant_values:variant.variant_values,version:after.version});
        await emitEvent(manager,'ProductChanged',{product_id:id,store_id:storeId,version:after.version,
          sale_status:after.status,moderation_status:after.moderation_status},correlation);
        return {id:variant.id,sku:variant.sku,price_vnd:moneyNumber(variant.price_vnd),
          variant_values:variant.variant_values,is_default:variant.is_default,status:variant.status};
      } catch(error) {
        // The Product lock serialises writes for one Product, but a SKU is unique across the whole
        // Store, so another Product can still take it first and a unique violation can escape the
        // pre-checks. The transaction has already aborted at that point, so answer the documented
        // conflict rather than letting a raw driver error become a 500.
        throw uniqueConflictError(error) ?? error;
      }
    });
  }

  /**
   * addProductImage — gắn ảnh vào Product, hoặc vào một Variant nếu `variant_id` được gửi.
   *
   * Ảnh không đổi giá hay tồn kho nên **không** tăng `version` và không phát `ProductChanged`; chỉ
   * ghi audit. Nhờ vậy thêm ảnh không làm mọi client phải tải lại vì một thay đổi không liên quan
   * tới giá. `position` bỏ trống thì ảnh được nối vào cuối.
   */
  async addProductImage(id:string,input:OperationInputs['addProductImage']['body'],context:any,correlation:string):
  Promise<OperationOutputs['addProductImage']> {
    const {storeId,actorUserId}=await this.storeForWrite(context,correlation);
    return database.transaction(async manager=>{
      const repository=new CatalogRepository(manager);
      const product=await repository.lockProductForVariants(id,storeId);
      if(!product)throw new ApiError(404,'NOT_FOUND','Không tìm thấy sản phẩm trong Store.');
      if((await repository.activeImageIds(id)).length>=20)
        throw new ApiError(422,'IMAGE_LIMIT_REACHED','Mỗi sản phẩm chỉ được có tối đa 20 ảnh đang hiển thị.');
      if(input.variant_id) {
        const variants=await repository.variantRowsOfProduct(id);
        if(!variants.some((row:any)=>row.id===input.variant_id))
          throw new ApiError(404,'VARIANT_NOT_FOUND','Variant không thuộc sản phẩm này.');
      }
      const position=input.position ?? await repository.nextImagePosition(id);
      const image=await repository.addImageRow({productId:id,variantId:input.variant_id ?? null,
        url:input.image_url,position});
      await audit(manager,'M1',actorUserId,'Product',id,'IMAGE_ADD',correlation,
        {version:product.version},{image_id:image.id,position:image.position});
      return {id:image.id,product_id:image.product_id,image_url:image.image_url,position:image.position,...(image.variant_id?{variant_id:image.variant_id}:{})};
    });
  }

  async removeProductImage(id:string,imageId:string,context:any,correlation:string) {
    const {storeId,actorUserId}=await this.storeForWrite(context,correlation);
    return database.transaction(async manager=>{
      const repository=new CatalogRepository(manager);
      const product=await repository.lockProductForVariants(id,storeId);
      if(!product)throw new ApiError(404,'NOT_FOUND','Không tìm thấy sản phẩm trong Store.');
      const image=await repository.lockImage(imageId,id);
      if(!image)throw new ApiError(404,'NOT_FOUND','Không tìm thấy ảnh của sản phẩm.');
      if(image.status!=='STOPPED'){
        await repository.stopImage(imageId,id);
        await audit(manager,'M1',actorUserId,'Product',id,'IMAGE_REMOVE',correlation,{image_id:imageId,status:image.status},{image_id:imageId,status:'STOPPED'});
      }
      return {id:imageId,product_id:id};
    });
  }

  async reorderProductImages(id:string,input:{expected_image_ids:string[];image_ids:string[]},context:any,correlation:string) {
    const {storeId,actorUserId}=await this.storeForWrite(context,correlation);
    return database.transaction(async manager=>{
      const repository=new CatalogRepository(manager);
      if(!await repository.lockProductForVariants(id,storeId))throw new ApiError(404,'NOT_FOUND','Không tìm thấy sản phẩm trong Store.');
      const current=await repository.activeImageIds(id);
      if(current.length!==input.expected_image_ids.length || current.some((image,index)=>image!==input.expected_image_ids[index]))
        throw new ApiError(409,'IMAGE_ORDER_CONFLICT','Danh sách ảnh đã thay đổi. Vui lòng tải lại.');
      const desired=new Set(input.image_ids);
      if(desired.size!==current.length || current.some(image=>!desired.has(image)))
        throw new ApiError(422,'INVALID_IMAGE_ORDER','Thứ tự mới phải chứa đúng các ảnh hiện có.');
      if(current.some((image,index)=>image!==input.image_ids[index])) {
        for(const [index,image] of input.image_ids.entries())await repository.setImagePosition(image,id,index);
        await audit(manager,'M1',actorUserId,'Product',id,'IMAGE_REORDER',correlation,{image_ids:current},{image_ids:input.image_ids});
      }
      return {product_id:id,image_ids:input.image_ids};
    });
  }


}
