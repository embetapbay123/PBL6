jest.mock('../../shared/src/database', () => ({ database: { transaction: jest.fn(), query: jest.fn() } }));
jest.mock('../../shared/src/audit', () => ({ audit: jest.fn() }));
jest.mock('../../shared/src/events', () => ({ emitEvent: jest.fn() }));

import { database } from '../../shared/src/database';
import { emitEvent } from '../../shared/src/events';
import { AdministrationRepository } from '../../identity-store-service/src/administration/administration.repository';
import { AdministrationService } from '../../identity-store-service/src/administration/administration.service';

describe('AdministrationRepository event contracts', () => {
  const transaction = database.transaction as jest.Mock;
  const emit = emitEvent as jest.Mock;
  beforeEach(() => { jest.clearAllMocks(); });

  test.each([
    ['UserLocked', { user_id: 'target', version: 3 }],
    ['StoreStatusChanged', { store_id: 'store-1', status: 'LOCKED', version: 3 }],
  ])('%s emits exactly its declared payload', async (kind, payload) => {
    const manager = { query: jest.fn()
      .mockResolvedValueOnce([{ id: 'target', version: 2, status: 'ACTIVE' }])
      .mockResolvedValueOnce(kind === 'UserLocked' ? [] : [{ id: 'target', version: 3, status: 'LOCKED' }])
      .mockResolvedValueOnce(kind === 'UserLocked' ? [{ id: 'target', version: 3, status: 'LOCKED' }] : [])
      .mockResolvedValue([]) };
    transaction.mockImplementation(async (callback: any) => callback(manager));
    const repo = new AdministrationRepository();
    if (kind === 'UserLocked') await repo.updateUserState('user-1', 'LOCKED', 'reason', 2, 'actor', 'corr');
    else await repo.updateStoreState('store-1', 'LOCKED', 'reason', 2, 'actor', 'corr');
    expect(emit).toHaveBeenCalledWith(manager, kind, payload, 'corr');
  });

  test('UserLocked emits the updated version from the persisted user row', async () => {
    const manager = { query: jest.fn()
      .mockResolvedValueOnce([{ id: 'user-1', version: 2, status: 'ACTIVE' }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 'user-1', version: 3, status: 'LOCKED' }])
      .mockResolvedValue([]) };
    transaction.mockImplementation(async (callback: any) => callback(manager));

    await new AdministrationRepository().updateUserState('user-1', 'LOCKED', 'reason', 2, 'actor', 'corr');

    expect(emit).toHaveBeenCalledWith(manager, 'UserLocked', { user_id: 'user-1', version: 3 }, 'corr');
  });

  test('refuses self-lock, locking last active ADMIN, PENDING->ACTIVE, and removing platform.admin from ADMIN', async () => {
    await expect(new AdministrationRepository().updateUserState('admin-1', 'LOCKED', 'test', 0, 'admin-1', 'self'))
      .rejects.toMatchObject({ status: 409, response: expect.objectContaining({ code: 'CANNOT_LOCK_SELF' }) });

    const pendingMgr = { query: jest.fn().mockResolvedValueOnce([{ id: 'user-p', version: 0, status: 'PENDING' }]) };
    transaction.mockImplementation(async (cb: any) => cb(pendingMgr));
    await expect(new AdministrationRepository().updateUserState('user-p', 'ACTIVE', 'activate', 0, 'admin-1', 'pending'))
      .rejects.toMatchObject({ status: 409, response: expect.objectContaining({ code: 'INVALID_STATE_TRANSITION' }) });

    const lastAdminMgr = {
      query: jest.fn()
        .mockResolvedValueOnce([{ id: 'admin-2', version: 0, status: 'ACTIVE' }])
        .mockResolvedValueOnce([{ found: 1 }])
        .mockResolvedValueOnce([{ id: 'role-admin' }])
        .mockResolvedValueOnce([{ total: 1 }]),
    };
    transaction.mockImplementation(async (cb: any) => cb(lastAdminMgr));
    await expect(new AdministrationRepository().updateUserState('admin-2', 'LOCKED', 'last', 0, 'admin-1', 'last'))
      .rejects.toMatchObject({ status: 409, response: expect.objectContaining({ code: 'CANNOT_LOCK_LAST_ADMIN' }) });

    const roleMgr = {
      query: jest.fn()
        .mockResolvedValueOnce([{ id: 'role-admin', code: 'ADMIN', version: 1 }])
        .mockResolvedValueOnce([{ permission_id: 'p-admin' }])
        .mockResolvedValueOnce([]),
    };
    transaction.mockImplementation(async (cb: any) => cb(roleMgr));
    await expect(new AdministrationRepository().updateRole('role-admin', [], 1, 'admin-1', 'strip-admin'))
      .rejects.toMatchObject({ status: 422, response: expect.objectContaining({ code: 'ADMIN_PERMISSION_PROTECTED' }) });
  });

  test('global role updates do not claim membership permissions were changed', async () => {
    const manager = { query: jest.fn()
      .mockResolvedValueOnce([{ id: 'role-1', code: 'CUSTOMER', version: 1 }])
      .mockResolvedValueOnce([{ permission_id: 'perm-old' }])
      .mockResolvedValueOnce([{ id: 'perm-old' }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]) };
    transaction.mockImplementation(async (callback: any) => callback(manager));
    await new AdministrationRepository().updateRole('role-1', [], 1, 'actor', 'corr');
    expect(emit).not.toHaveBeenCalled();
  });

  test('activating a User does not emit a lock that withdraws fresh personalization consent', async () => {
    const manager = { query: jest.fn()
      .mockResolvedValueOnce([{ id: 'user-1', version: 2, status: 'LOCKED', email_verified_at: new Date() }])
      .mockResolvedValueOnce([{ id: 'user-1', version: 3, status: 'ACTIVE' }])
      .mockResolvedValue([]) };
    transaction.mockImplementation(async (callback: any) => callback(manager));
    await new AdministrationRepository().updateUserState('user-1', 'ACTIVE', 'reason', 2, 'actor', 'corr');
    expect(emit).not.toHaveBeenCalled();
  });

  test('role permission update delegates to the repository implementation', async () => {
    const updated = { id: 'role-1', permission_ids: ['perm-1'], version: 4 };
    const repository = { updateRole: jest.fn().mockResolvedValue(updated) };
    const service = new AdministrationService(repository as any);
    await expect(service.updateRole('role-1', ['perm-1'], 3, 'actor', 'corr')).resolves.toEqual(updated);
    expect(repository.updateRole).toHaveBeenCalledWith('role-1', ['perm-1'], 3, 'actor', 'corr');
  });

  test('role permission update rejects a stale version before changing permissions', async () => {
    const manager = { query: jest.fn().mockResolvedValueOnce([{ id: 'role-1', version: 4 }]) };
    transaction.mockImplementation(async (callback: any) => callback(manager));

    await expect(new AdministrationRepository().updateRole('role-1', [], 3, 'actor', 'corr'))
      .rejects.toMatchObject({ status: 409, response: expect.objectContaining({ code: 'VERSION_CONFLICT' }) });
    expect(manager.query).toHaveBeenCalledTimes(1);
  });

  test('role permission update validates IDs before deleting current grants', async () => {
    const manager = { query: jest.fn()
      .mockResolvedValueOnce([{ id: 'role-1', code: 'ADMIN', version: 4 }])
      .mockResolvedValueOnce([{ permission_id: 'perm-current' }])
      .mockResolvedValueOnce([]) };
    transaction.mockImplementation(async (callback: any) => callback(manager));

    await expect(new AdministrationRepository().updateRole('role-1', ['missing-permission'], 4, 'actor', 'corr'))
      .rejects.toMatchObject({ status: 422, response: expect.objectContaining({ code: 'VALIDATION_FAILED' }) });
    expect(manager.query).toHaveBeenCalledTimes(3);
    expect(manager.query.mock.calls[2][0]).toContain('FROM permission WHERE id = ANY($1::uuid[])');
  });
});
