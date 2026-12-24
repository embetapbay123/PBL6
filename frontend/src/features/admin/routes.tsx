import { lazy, useState, useEffect, useCallback } from 'react';
import type { RouteObject } from 'react-router-dom';
import { useSearchParams } from 'react-router-dom';
import { ProtectedRoute, ErrorView, Loading } from '../../bootstrap/components';
import { callOperation } from '../../api/operations';
import { Button } from '../../components/ui/Button';
import { useConfirm } from '../../components/ConfirmDialog';
import { SellerPageHeader, SellerRefreshButton, SellerTabs } from '../../components/seller/SellerPage';
import {storeApplicationAdminRoutes} from './StoreApplicationAdminPage';
import { AdminAiMetrics, AdminDashboardSummary, AdminOrders } from './AdminLiveData';
import {AccountDirectory} from './AccountDirectory';
import { AdminCatalogManagement } from './AdminOperations';
const VoucherPanel=lazy(()=>import('../../live/VoucherPanel').then(module=>({default:module.VoucherPanel})));
const DeliveryReturnsPage=lazy(()=>import('../returns/DeliveryReturnsPage').then(module=>({default:module.DeliveryReturnsPage})));
const ReturnsPage=lazy(()=>import('../returns/ReturnsPage').then(module=>({default:module.ReturnsPage})));
const FinancialReport=lazy(()=>import('../reports/FinancialReport').then(module=>({default:module.FinancialReport})));
const AuditLogPage=lazy(()=>import('./AuditLogPage').then(module=>({default:module.AuditLogPage})));
const ShippingAdmin=lazy(()=>import('../shipping/ShippingAdmin').then(module=>({default:module.ShippingAdmin})));

interface AdminRole { id: string; name: string; permission_ids: string[]; version: number }
interface AdminPermission { id: string; code: string; resource: string; action: string }

const permissionLabels: Record<string, string> = {
  'platform.admin': 'Toàn quyền quản trị sàn',
  'product.store.read_write': 'Quản lý sản phẩm của Shop',
  'inventory.store.read_adjust': 'Xem và điều chỉnh kho hàng',
  'order.store.read_status_cancel': 'Xử lý và hủy đơn hàng',
  'cod.store.collect': 'Ghi nhận thu tiền COD',
  'store.application.manage': 'Duyệt hồ sơ mở Shop',
  'audit.log.read': 'Xem nhật ký',
};
const roleLabels: Record<string, string> = {
  ADMIN: 'Quản trị viên',
  CUSTOMER: 'Người mua',
  STORE_OWNER: 'Chủ Shop',
  SELLER: 'Nhân viên Shop',
};
const roleName = (name?: string) => (name && roleLabels[name]) ?? name ?? '';

function RolesManagement() {
  const [roles, setRoles] = useState<AdminRole[]>([]);
  const [permissions, setPermissions] = useState<AdminPermission[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [selectedPermissionIds, setSelectedPermissionIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [notice, setNotice] = useState('');
  const { confirm, dialog } = useConfirm();
  const selectedRole = roles.find(role => role.id === selectedId);

  const load = useCallback(async () => {
    setLoading(true); setError(undefined);
    try {
      const result = await callOperation('listRoles', {});
      setRoles(result.roles as unknown as AdminRole[]); setPermissions(result.permissions as unknown as AdminPermission[]);
      setSelectedId(current => result.roles.some(role => role.id === current) ? current : result.roles[0]?.id ?? '');

    } catch (e) { setRoles([]); setPermissions([]); setError(e); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { setSelectedPermissionIds(selectedRole?.permission_ids ?? []); }, [selectedId, roles]);

  const added = selectedPermissionIds.filter(id=>!selectedRole?.permission_ids.includes(id)).length;
  const removed = selectedRole?.permission_ids.filter(id=>!selectedPermissionIds.includes(id)).length ?? 0;
  const dirty = added + removed > 0;
  const save = async () => {
    if (!selectedRole || busy || loading || !dirty || selectedRole.name==='CUSTOMER') return;
    const losingAdmin = selectedRole.name === 'ADMIN' && !selectedPermissionIds.some(id => permissions.find(p => p.id === id)?.code === 'platform.admin');
    if (losingAdmin && !(await confirm({
      title: 'Bỏ quyền quản trị sàn?',
      description: 'Vai trò Quản trị viên sẽ mất quyền vào mọi trang quản trị, kể cả tài khoản của bạn.',
      danger: true,
      confirmLabel: 'Bỏ quyền quản trị',
    }))) return;
    setBusy(true); setError(undefined); setNotice('');
    try {
      await callOperation('updateRole', {
        path: { id: selectedRole.id },
        body: {
          permission_ids: selectedPermissionIds,
          expected_version: selectedRole.version,
        },
      });
      setNotice('Đã cập nhật quyền. Quyền mới có hiệu lực từ lần truy cập tiếp theo.');
      await load();
    } catch (e) { setError(e); }
    finally { setBusy(false); }
  };

  const choose = async (id: string) => {
    if (busy || id === selectedId) return;
    if (dirty && !(await confirm({
      title: 'Bỏ thay đổi chưa lưu?',
      description: 'Quyền vừa chọn cho vai trò ' + roleName(selectedRole?.name) + ' chưa được lưu.',
      confirmLabel: 'Bỏ thay đổi',
    }))) return;
    setNotice(''); setError(undefined); setSelectedId(id);
  };
  const customer = selectedRole?.name === 'CUSTOMER';
  const members = selectedRole ? permissions.filter(permission => selectedPermissionIds.includes(permission.id)).length : 0;

  return <section>
    {dialog}
    <SellerPageHeader title="Phân quyền" description="Quyền đã lưu áp dụng từ lần truy cập tiếp theo của mọi tài khoản thuộc vai trò."
      actions={<SellerRefreshButton busy={loading} onClick={() => { if (!dirty) void load(); else void confirm({ title: 'Bỏ thay đổi chưa lưu?', description: 'Làm mới sẽ đọc lại quyền đang áp dụng.', confirmLabel: 'Làm mới' }).then(ok => { if (ok) void load(); }); }} />} />
    {error !== undefined && <ErrorView error={error} onRetry={() => void load()} />}
    {notice && <p role="status">{notice}</p>}
    {loading ? <Loading /> : !!roles.length && <div className="seller-panel admin-panel">
      <SellerTabs label="Vai trò" value={selectedId} onChange={id => void choose(id)}
        items={roles.map(role => ({ value: role.id, label: roleName(role.name) }))} />
      {selectedRole && <div className="admin-panel-body">
        <h2>{members}/{permissions.length} quyền</h2>
        {customer && <p role="note">Quyền của người mua không chỉnh được ở đây.</p>}
        <ul className="admin-permissions">
          {permissions.map(permission => {
            const lockedPlatformAdmin = permission.code === 'platform.admin' && (selectedRole.name === 'ADMIN' || !selectedPermissionIds.includes(permission.id));
            const disabled = busy || loading || customer || lockedPlatformAdmin;
            return <li key={permission.id}>
              <label>
                <input type="checkbox" checked={selectedPermissionIds.includes(permission.id)} disabled={disabled}
                  onChange={event => setSelectedPermissionIds(current => event.target.checked
                    ? [...new Set([...current, permission.id])]
                    : current.filter(id => id !== permission.id))} />
                {permissionLabels[permission.code] ?? permission.code}
              </label>
              {lockedPlatformAdmin && !customer && <small>{selectedRole.name === 'ADMIN' ? 'Luôn bật để sàn không mất quyền quản trị.' : 'Chỉ dành cho Quản trị viên.'}</small>}
            </li>;
          })}
        </ul>
        <details className="technical-id"><summary>Mã kỹ thuật</summary>
          <small>Vai trò: {selectedRole.name}</small>
          {permissions.map(permission => <small key={permission.id}>{permissionLabels[permission.code] ?? 'Quyền'}: {permission.code}</small>)}
        </details>
        {!customer && <div className="admin-form-actions">
          {dirty && <span role="status">Thêm {added} quyền · Bỏ {removed} quyền</span>}
          <Button variant="secondary" disabled={busy || !dirty} onClick={() => setSelectedPermissionIds(selectedRole.permission_ids)}>
            Bỏ thay đổi
          </Button>
          <Button disabled={busy || loading || !dirty} onClick={save}>
            {busy ? 'Đang lưu…' : 'Lưu quyền'}
          </Button>
        </div>}
      </div>}
    </div>}
  </section>;
}

function AdminDashboard() {
  const [params] = useSearchParams();
  const value = params.get('tab') ?? 'dashboard';
  const tab = ['users','stores','roles','catalog','orders','shipping','returns','delivery-returns','vouchers','dashboard','ai','audit','reports'].includes(value) ? value : 'dashboard';

  return (
    <>
      {tab === 'users' ? <AccountDirectory key="users" kind="users" /> : tab === 'stores' ? <AccountDirectory key="stores" kind="stores" /> : tab === 'roles' ? <RolesManagement />
        : tab === 'catalog' ? <AdminCatalogManagement /> : tab === 'orders' ? <AdminOrders /> : tab === 'returns' ? <ReturnsPage scope="ADMIN"/> : tab === 'delivery-returns' ? <DeliveryReturnsPage admin/> : tab === 'vouchers' ? <VoucherPanel scope="PLATFORM"/>
          : tab === 'shipping' ? <ShippingAdmin/> : tab === 'reports' ? <FinancialReport scope="ADMIN"/> : tab === 'dashboard' ? <AdminDashboardSummary /> : tab === 'audit' ? <AuditLogPage/> : <AdminAiMetrics />}
    </>
  );
}

export const adminRoutes: RouteObject[] = [
  ...storeApplicationAdminRoutes,
  {
    path: '/admin/*',
    element: (
      <ProtectedRoute roles={['ADMIN']}>
        <AdminDashboard />
      </ProtectedRoute>
    ),
  },
];
