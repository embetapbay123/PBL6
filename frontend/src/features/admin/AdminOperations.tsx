import {useSearchParams} from 'react-router-dom';
import { FormEvent, useCallback, useEffect, useState } from 'react';
import { ApiError } from '../../api/client';
import { callOperation } from '../../api/operations';
import { Empty, ErrorView, Loading } from '../../bootstrap/components';
import { Modal } from '../../components/Modal';
import { SellerPageHeader, SellerRefreshButton, SellerTabs } from '../../components/seller/SellerPage';
import { ReviewModeration } from './ReviewModeration';
import { ProductModeration } from './ProductModeration';
import { AttributeDefinitions } from './AttributeDefinitions';
import type { OperationOutputs } from '../../api/operations.generated';

type Category = { id: string; name: string; parent_id?: string; status?: string; version?: number };
type ProductType = OperationOutputs['listProductTypes']['items'][number];
export function AdminCatalogManagement() {
  const [params,setParams]=useSearchParams(),requested=params.get('section')??'taxonomy',section=['taxonomy','attributes','products','reviews'].includes(requested)?requested:'taxonomy';
  const [categories, setCategories] = useState<Category[]>([]); const [productTypes, setProductTypes] = useState<ProductType[]>([]);
  const [categoryName, setCategoryName] = useState(''); const [typeName, setTypeName] = useState(''); const [categoryId, setCategoryId] = useState('');
  const [editCategoryId, setEditCategoryId] = useState(''); const [editTypeId, setEditTypeId] = useState('');
  const [form, setForm] = useState<'category'|'type'>();
  const [loading, setLoading] = useState(true); const [busy, setBusy] = useState(false); const [error, setError] = useState<unknown>(); const [notice, setNotice] = useState('');
  const load = useCallback(async () => { setLoading(true); setError(undefined); try {
    const [categoryItems,typeItems]=await Promise.all([
      (async()=>{const items:Category[]=[];for(let page=1;;page++){const result=await callOperation('listCategories',{query:{page,size:100}});items.push(...result.items);if(!result.items.length||items.length>=result.total)return items;}})(),
      (async()=>{const items:ProductType[]=[];for(let page=1;;page++){const result=await callOperation('listProductTypes',{query:{page,size:100}});items.push(...result.items);if(!result.items.length||items.length>=result.total)return items;}})(),
    ]);setCategories(categoryItems);setProductTypes(typeItems);
  } catch (cause) { setError(cause); } finally { setLoading(false); } }, []);
  useEffect(() => {setNotice('');setError(undefined);},[section]);
  useEffect(() => { if(section==='taxonomy'||section==='attributes')void load(); }, [load,section]);
  // D-246: one form per entity. With an item chosen to edit, Enter and the main button update it.
  const submitCategory = (e: FormEvent) => { e.preventDefault(); if (busy) return; void (editCategoryId ? handleUpdateCategory() : handleCreateCategory()); };
  const submitProductType = (e: FormEvent) => { e.preventDefault(); if (busy) return; void (editTypeId ? handleUpdateProductType() : handleCreateProductType()); };
  const handleCreateCategory = async () => {
    setBusy(true); setError(undefined); setNotice('');
    try {
      await callOperation('createCategory', { body: { name: categoryName } });
      setNotice(`Đã tạo danh mục “${categoryName.trim()}”.`); setCategoryName(''); setForm(undefined); await load();
    } catch (cause) { setError(cause); } finally { setBusy(false); }
  };
  const handleUpdateCategory = async () => {
    const item = categories.find(row => row.id === editCategoryId);
    if (!item) return;
    setBusy(true); setError(undefined); setNotice('');
    try {
      if(item.version===undefined)throw new ApiError(503,'VERSION_MISSING','Danh mục chưa có phiên bản. Làm mới danh mục trước khi sửa.');
      await callOperation('updateCategory', {
        path: { id: item.id },
        body: { name: categoryName || item.name, expected_version: item.version },
      });
      setNotice(`Đã đổi danh mục “${item.name}” thành “${(categoryName || item.name).trim()}”.`); setForm(undefined); await load();
    } catch (cause) { setError(cause); } finally { setBusy(false); }
  };
  const handleCreateProductType = async () => {
    setBusy(true); setError(undefined); setNotice('');
    try {
      await callOperation('createProductType', { body: { name: typeName, category_id: categoryId } });
      setNotice(`Đã tạo loại sản phẩm “${typeName.trim()}”.`); setTypeName(''); setForm(undefined); await load();
    } catch (cause) { setError(cause); } finally { setBusy(false); }
  };
  const handleUpdateProductType = async () => {
    const item = productTypes.find(row => row.id === editTypeId);
    if (!item) return;
    setBusy(true); setError(undefined); setNotice('');
    try {
      if(item.version===undefined)throw new ApiError(503,'VERSION_MISSING','Loại sản phẩm chưa có phiên bản. Làm mới danh mục trước khi sửa.');
      await callOperation('updateProductType', {
        path: { id: item.id },
        body: { name: typeName || item.name, expected_version: item.version,...(categoryId?{category_id:categoryId}:{}) },
      });
      setNotice(`Đã cập nhật loại sản phẩm “${(typeName || item.name).trim()}”.`); setForm(undefined); await load();
    } catch (cause) { setError(cause); } finally { setBusy(false); }
  };
  const openCategory = (item?: Category) => { setError(undefined); setNotice(''); setEditCategoryId(item?.id ?? ''); setCategoryName(item?.name ?? ''); setForm('category'); };
  const openType = (item?: ProductType) => { setError(undefined); setNotice(''); setEditTypeId(item?.id ?? ''); setTypeName(item?.name ?? ''); setCategoryId(item?.category_id ?? ''); setForm('type'); };
  const close = () => { if (busy) return; setForm(undefined); setError(undefined); };
  const categoryNames = new Map(categories.map(item => [item.id, item.name]));
  const typeCount = (id: string) => productTypes.filter(item => item.category_id === id).length;
  const taxonomy = section === 'taxonomy' || section === 'attributes';
  return <section className="admin-catalog">
    <SellerPageHeader title="Danh mục và kiểm duyệt" description={taxonomy ? "Danh mục, loại sản phẩm và thuộc tính dùng chung cho mọi Shop." : undefined}
      actions={taxonomy ? <SellerRefreshButton busy={busy || loading} onClick={() => void load()} /> : undefined} />
    <SellerTabs label="Công cụ danh mục" value={section} onChange={value => setParams({ tab: 'catalog', section: value })}
      items={[{ value: 'taxonomy', label: 'Danh mục và loại sản phẩm' }, { value: 'attributes', label: 'Thuộc tính' }, { value: 'products', label: 'Kiểm duyệt sản phẩm' }, { value: 'reviews', label: 'Kiểm duyệt đánh giá' }]} />
    {error !== undefined && !form && <ErrorView error={error} />}{notice && <p role="status">{notice}</p>}
    {taxonomy && (loading ? <Loading /> : <>
      {section === 'taxonomy' && <div id="taxonomy" className="admin-columns">
        <section className="seller-panel admin-panel" aria-labelledby="category-title">
          <div className="admin-panel-title"><h2 id="category-title">{categories.length} danh mục</h2>
            <button type="button" className="ui-button ui-button-primary" onClick={() => openCategory()}>Thêm danh mục</button></div>
          {!categories.length ? <Empty>Chưa có danh mục.</Empty> : <div className="market-table-scroll" role="region" aria-label="Danh sách danh mục" tabIndex={0}><table>
            <thead><tr><th>Tên danh mục</th><th>Loại sản phẩm</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
            <tbody>{categories.map(item => <tr key={item.id}>
              <td>{item.name}</td>
              <td>{typeCount(item.id)}</td>
              <td><span className={'market-badge ' + (item.status === 'ACTIVE' || !item.status ? 'is-success' : 'is-warning')}>{item.status === 'ACTIVE' || !item.status ? 'Hoạt động' : 'Tạm ngưng'}</span></td>
              <td><button type="button" className="ui-button ui-button-secondary" aria-label={'Chỉnh sửa danh mục ' + item.name} onClick={() => openCategory(item)}>Chỉnh sửa</button></td>
            </tr>)}</tbody></table></div>}
        </section>
        <section className="seller-panel admin-panel" aria-labelledby="type-title">
          <div className="admin-panel-title"><h2 id="type-title">{productTypes.length} loại sản phẩm</h2>
            <button type="button" className="ui-button ui-button-primary" disabled={!categories.length} onClick={() => openType()}>Thêm loại sản phẩm</button></div>
          {!productTypes.length ? <Empty>Chưa có loại sản phẩm.</Empty> : <div className="market-table-scroll" role="region" aria-label="Danh sách loại sản phẩm" tabIndex={0}><table>
            <thead><tr><th>Tên loại</th><th>Danh mục</th><th>Thuộc tính</th><th>Thao tác</th></tr></thead>
            <tbody>{productTypes.map(item => <tr key={item.id}>
              <td>{item.name}</td>
              <td>{categoryNames.get(item.category_id ?? '') ?? '—'}</td>
              <td>{item.attribute_definitions?.length ?? 0}</td>
              <td><button type="button" className="ui-button ui-button-secondary" aria-label={'Chỉnh sửa loại sản phẩm ' + item.name} onClick={() => openType(item)}>Chỉnh sửa</button></td>
            </tr>)}</tbody></table></div>}
        </section>
      </div>}
      {section === 'attributes' && <div id="attributes"><AttributeDefinitions types={productTypes} reload={load} onSaved={setNotice}/></div>}
    </>)}
    {form && <Modal label={form === 'category' ? (editCategoryId ? 'Sửa danh mục' : 'Thêm danh mục') : (editTypeId ? 'Sửa loại sản phẩm' : 'Thêm loại sản phẩm')} busy={busy} onClose={close}>
      <form className="shop-dialog seller-dialog" onSubmit={form === 'category' ? submitCategory : submitProductType}>
        <h2>{form === 'category' ? (editCategoryId ? 'Sửa danh mục' : 'Thêm danh mục') : (editTypeId ? 'Sửa loại sản phẩm' : 'Thêm loại sản phẩm')}</h2>
        <div className="shop-dialog-body">
          {error !== undefined && <ErrorView error={error} />}
          {form === 'category'
            ? <label>Tên danh mục<input autoFocus required maxLength={200} disabled={busy} value={categoryName} onChange={event => setCategoryName(event.target.value)} /></label>
            : <><label>Tên loại sản phẩm<input autoFocus required maxLength={200} disabled={busy} value={typeName} onChange={event => setTypeName(event.target.value)} /></label>
              <label>Danh mục<select required disabled={busy} value={categoryId} onChange={event => setCategoryId(event.target.value)}><option value="">Chọn danh mục</option>{categories.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label></>}
        </div>
        <footer>
          <button type="button" className="ui-button ui-button-secondary" disabled={busy} onClick={close}>Hủy</button>
          <button className="ui-button ui-button-primary" disabled={busy}>{busy ? 'Đang lưu…' : 'Lưu'}</button>
        </footer>
      </form>
    </Modal>}
    {section === 'products' && <ProductModeration />}
    {section === 'reviews' && <ReviewModeration />}
  </section>;
}
