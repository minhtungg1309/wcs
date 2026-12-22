import { PrismaAccountRepository } from './repositories/prisma-account.repository.js';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { hashPassword } from '../../auth/utils/password.util.js';
import { AccountService } from './account.service.js';
import {
  NotFoundException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';

describe('AccountService', () => {
  let service: AccountService;
  let mockPrisma: any;

  beforeEach(() => {
    mockPrisma = {
      $transaction: vi.fn(async (cb: (tx: any) => unknown) => cb(mockPrisma)),
      $executeRaw: vi.fn(async () => 1),
      $queryRaw: vi.fn(async () => []),
      account: {
        findMany: vi.fn(),
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        count: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
      },
      warehouse: {
        findMany: vi.fn(),
      },
    };
    service = new AccountService(new PrismaAccountRepository(mockPrisma));
  });

  it('nên lấy danh sách tài khoản kèm phân trang', async () => {
    mockPrisma.account.findMany.mockResolvedValue([
      {
        id: 'acc-1',
        code: 'ACC_01',
        username: 'admin',
        email: 'admin@gmail.com',
        name: 'Admin',
        avatar: null,
        is_active: true,
        created_at: new Date(),
        updated_at: new Date(),
        is_all_warehouses: false,
        roles: [],
        warehouses: [],
      },
    ]);
    mockPrisma.account.count.mockResolvedValue(1);
    mockPrisma.warehouse.findMany.mockResolvedValue([]);

    const result = await service.findAll(1, 10);
    expect(result.elements.length).toBe(1);
    expect(result.total).toBe(1);
    expect(result.elements[0].username).toBe('admin');
  });

  it('nên ném lỗi NotFoundException khi tìm tài khoản không tồn tại', async () => {
    mockPrisma.account.findUnique.mockResolvedValue(null);
    mockPrisma.warehouse.findMany.mockResolvedValue([]);

    await expect(service.findOne('non-existent')).rejects.toThrowError(
      NotFoundException,
    );
  });

  it('nên ném lỗi BadRequestException nếu tạo tài khoản có username/email trùng', async () => {
    mockPrisma.account.findFirst.mockResolvedValue({ id: 'acc-exist' });

    await expect(
      service.create({ username: 'admin', email: 'admin@gmail.com' }),
    ).rejects.toThrowError(BadRequestException);
  });

  it('nên bật/tắt kích hoạt tài khoản thành công', async () => {
    mockPrisma.account.findUnique.mockResolvedValue({
      id: 'acc-1',
      is_deleted: false,
      roles: [],
      warehouses: [],
    });
    mockPrisma.account.update.mockResolvedValue({
      id: 'acc-1',
      is_active: false,
    });

    const result = await service.toggleActive('acc-1', false, {
      id: 'admin-actor',
      roles: ['ADMIN'],
    });
    expect(result.status).toBe('success');
    expect(result.elements.is_active).toBe(false);
  });
});

describe('AccountService – protecting ADMIN accounts', () => {
  const ADMIN_ROLE = { code: 'ADMIN', name: 'Admin' };
  const STAFF_ROLE = { code: 'OPERATOR', name: 'Operator' };
  const manager = { id: 'manager', roles: ['MANAGER'] };
  const admin = { id: 'admin', roles: ['ADMIN'] };

  function accountWith(id: string, role: object) {
    return {
      id,
      is_deleted: false,
      is_active: true,
      roles: [{ role }],
    };
  }

  let repository: Record<string, ReturnType<typeof vi.fn>>;
  let service: AccountService;
  beforeEach(() => {
    repository = {
      findWithRoles: vi.fn(async (id: string) => {
        if (id === 'target-admin') return accountWith(id, ADMIN_ROLE);
        if (id === 'target-staff') return accountWith(id, STAFF_ROLE);
        if (id === 'manager') return accountWith(id, STAFF_ROLE);
        return null;
      }),
      setActive: vi.fn(async (id: string, is_active: boolean) => ({
        id,
        is_active,
      })),
      softDelete: vi.fn(async (id: string) => ({ id })),
      updateAdmin: vi.fn(async (id: string, data: object) => ({ id, ...data })),
      findIdentifierConflict: vi.fn(async () => null),
      countActiveAdmins: vi.fn(async () => 1),
    };
    service = new AccountService(repository as never);
  });

  it('forbids a non-admin from disabling, deleting or editing an ADMIN', async () => {
    await expect(
      service.toggleActive('target-admin', false, manager),
    ).rejects.toThrowError(ForbiddenException);
    await expect(service.remove('target-admin', manager)).rejects.toThrowError(
      ForbiddenException,
    );
    await expect(
      service.updateAdmin('target-admin', { email: 'x@y.z' }, manager),
    ).rejects.toThrowError(ForbiddenException);
    expect(repository.setActive).not.toHaveBeenCalled();
    expect(repository.softDelete).not.toHaveBeenCalled();
    expect(repository.updateAdmin).not.toHaveBeenCalled();
  });

  it('still lets a non-admin manage ordinary staff', async () => {
    await service.toggleActive('target-staff', false, manager);
    await service.remove('target-staff', manager);
    await service.updateAdmin('target-staff', { name: 'New' }, manager);
    expect(repository.setActive).toHaveBeenCalledWith('target-staff', false);
    expect(repository.softDelete).toHaveBeenCalledWith('target-staff');
    expect(repository.updateAdmin).toHaveBeenCalledOnce();
  });

  it('lets an ADMIN manage another ADMIN', async () => {
    await service.toggleActive('target-admin', false, admin);
    await service.remove('target-admin', admin);
    expect(repository.softDelete).toHaveBeenCalledWith('target-admin');
  });

  it('forbids anyone, including ADMIN, from disabling or deleting themselves', async () => {
    await expect(
      service.toggleActive('admin', false, admin),
    ).rejects.toThrowError(ForbiddenException);
    await expect(service.remove('admin', admin)).rejects.toThrowError(
      ForbiddenException,
    );
    await expect(
      service.updateAdmin('admin', { is_active: false }, admin),
    ).rejects.toThrowError(ForbiddenException);
    expect(repository.setActive).not.toHaveBeenCalled();
    expect(repository.softDelete).not.toHaveBeenCalled();
    expect(repository.updateAdmin).not.toHaveBeenCalled();
  });

  it('allows editing or re-activating one’s own account', async () => {
    await service.updateAdmin('manager', { name: 'Me' }, manager);
    await service.toggleActive('manager', true, manager);
    expect(repository.updateAdmin).toHaveBeenCalledOnce();
    expect(repository.setActive).toHaveBeenCalledWith('manager', true);
  });

  it('returns 404 for a missing target instead of mutating it', async () => {
    await expect(service.remove('missing', manager)).rejects.toThrowError(
      NotFoundException,
    );
    expect(repository.softDelete).not.toHaveBeenCalled();
  });
});

describe('AccountService – keeping an ADMIN in the system', () => {
  const ADMIN_ROLE = { code: 'ADMIN', name: 'Admin', is_deleted: false };
  const admin = { id: 'admin', roles: ['ADMIN'] };
  let repository: Record<string, ReturnType<typeof vi.fn>>;
  let service: AccountService;

  beforeEach(() => {
    repository = {
      findWithRoles: vi.fn(async (id: string) => ({
        id,
        is_deleted: false,
        is_active: true,
        roles: [{ is_deleted: false, role: ADMIN_ROLE }],
      })),
      countActiveAdmins: vi.fn(async () => 0),
      findActiveRolesByIds: vi.fn(async (ids: string[]) =>
        ids.map((id) => ({
          id,
          code: id === 'role-admin' ? 'ADMIN' : 'OPERATOR',
          is_deleted: false,
        })),
      ),
      findIdentifierConflict: vi.fn(async () => null),
      syncRoles: vi.fn(async () => undefined),
      setActive: vi.fn(),
      softDelete: vi.fn(),
      updateAdmin: vi.fn(async (id: string) => ({ id })),
    };
    service = new AccountService(repository as never);
  });

  it('refuses to disable or delete the last active ADMIN', async () => {
    await expect(
      service.toggleActive('other-admin', false, admin),
    ).rejects.toThrowError(ForbiddenException);
    await expect(service.remove('other-admin', admin)).rejects.toThrowError(
      ForbiddenException,
    );
    expect(repository.setActive).not.toHaveBeenCalled();
    expect(repository.softDelete).not.toHaveBeenCalled();
  });

  it('refuses to remove the ADMIN role from the last ADMIN', async () => {
    await expect(
      service.syncRoles('other-admin', ['role-op'], admin),
    ).rejects.toThrowError(ForbiddenException);
    await expect(
      service.updateAdmin('other-admin', { role_ids: ['role-op'] }, admin),
    ).rejects.toThrowError(ForbiddenException);
    expect(repository.syncRoles).not.toHaveBeenCalled();
    expect(repository.updateAdmin).not.toHaveBeenCalled();
  });

  it('refuses to let an ADMIN remove their own ADMIN role', async () => {
    repository.countActiveAdmins.mockResolvedValue(3);
    await expect(
      service.syncRoles('admin', ['role-op'], admin),
    ).rejects.toThrowError('Bạn không thể tự gỡ vai trò ADMIN của chính mình');
  });

  it('allows demoting an ADMIN while another one remains', async () => {
    repository.countActiveAdmins.mockResolvedValue(1);
    await service.syncRoles('other-admin', ['role-op', 'role-op'], admin);
    expect(repository.syncRoles).toHaveBeenCalledWith('other-admin', [
      'role-op',
    ]);
  });

  it('rejects unknown or deleted roles', async () => {
    repository.findActiveRolesByIds.mockResolvedValue([]);
    await expect(
      service.syncRoles('other-admin', ['role-admin'], admin),
    ).rejects.toThrowError(BadRequestException);
    expect(repository.syncRoles).not.toHaveBeenCalled();
  });
});

describe('AccountService – identifiers and passwords', () => {
  let repository: Record<string, ReturnType<typeof vi.fn>>;
  let service: AccountService;
  const live = { id: 'acc-1', is_deleted: false, roles: [], warehouses: [] };

  beforeEach(() => {
    vi.stubEnv('PASSWORD_MIN_LENGTH', '12');
    repository = {
      findWithRoles: vi.fn(async () => live),
      findById: vi.fn(),
      findIdentifierConflict: vi.fn(async () => null),
      findActiveRolesByIds: vi.fn(async () => []),
      createWithRoles: vi.fn(async (code: string, data: object) => ({
        id: 'new',
        code,
        password: 'hash',
        ...data,
      })),
      updateProfile: vi.fn(async (id: string, data: object) => ({
        id,
        ...data,
      })),
      updatePassword: vi.fn(),
      resetPassword: vi.fn(),
    };
    service = new AccountService(repository as never);
  });

  afterEach(() => vi.unstubAllEnvs());

  it('rejects a username already used as another account email or code', async () => {
    repository.findIdentifierConflict.mockResolvedValue({ id: 'other' });
    await expect(
      service.updateProfile('acc-1', { username: 'boss@corp.vn' }),
    ).rejects.toThrowError(BadRequestException);
    expect(repository.findIdentifierConflict).toHaveBeenCalledWith(
      ['boss@corp.vn'],
      'acc-1',
    );
    expect(repository.updateProfile).not.toHaveBeenCalled();
  });

  it('rejects a blank username and trims a valid one', async () => {
    await expect(
      service.updateProfile('acc-1', { username: '   ' }),
    ).rejects.toThrowError(BadRequestException);
    await service.updateProfile('acc-1', { username: '  minh  ' });
    expect(repository.updateProfile).toHaveBeenCalledWith('acc-1', {
      username: 'minh',
    });
  });

  it('maps a unique-constraint race to 400 instead of 500', async () => {
    repository.updateProfile.mockRejectedValue({ code: 'P2002' });
    await expect(
      service.updateProfile('acc-1', { username: 'minh' }),
    ).rejects.toThrowError(BadRequestException);
  });

  it('flags new accounts to change the admin-issued password', async () => {
    const result = await service.create({
      username: 'new-user',
      email: 'new@corp.vn',
    });
    expect(repository.createWithRoles.mock.calls[0]![4]).toBe(true);
    expect(result.elements).not.toHaveProperty('password');
    expect(result.elements.temporary_password).toBeTruthy();
  });

  it('persists an avatar supplied when creating an account', async () => {
    await service.create({
      username: 'avatar-user',
      email: 'avatar@corp.vn',
      avatar: '/media/file/avatar.png',
    });
    expect(repository.createWithRoles.mock.calls[0]![1]).toMatchObject({
      avatar: '/media/file/avatar.png',
    });
  });

  it('rejects multiple distinct roles before writing a new account', async () => {
    await expect(
      service.create({
        username: 'new-user',
        email: 'new@corp.vn',
        role_ids: ['one', 'two'],
      }),
    ).rejects.toThrow('chỉ được gán một vai trò');
    expect(repository.createWithRoles).not.toHaveBeenCalled();
  });

  it('rejects reusing the current password', async () => {
    const password = 'same-password-123';
    repository.findById.mockResolvedValue({
      id: 'acc-1',
      is_deleted: false,
      password: await hashPassword(password),
    });
    await expect(
      service.updatePassword('acc-1', {
        old_password: password,
        new_password: password,
      }),
    ).rejects.toThrowError('Mật khẩu mới phải khác mật khẩu hiện tại');
  });

  it('clears the flag on a self change and sets it on an admin override', async () => {
    repository.findById.mockResolvedValue({
      id: 'acc-1',
      is_deleted: false,
      password: await hashPassword('old-password-123'),
    });
    await service.updatePassword('acc-1', {
      old_password: 'old-password-123',
      new_password: 'new-password-123',
    });
    await service.updatePassword(
      'acc-1',
      { new_password: 'admin-set-pass-1' },
      true,
    );
    expect(repository.updatePassword.mock.calls[0]![2]).toBe(false);
    expect(repository.updatePassword.mock.calls[1]![2]).toBe(true);
  });

  it('refuses to change the password of a deleted account', async () => {
    repository.findById.mockResolvedValue({ id: 'acc-1', is_deleted: true });
    await expect(
      service.updatePassword(
        'acc-1',
        { new_password: 'new-password-123' },
        true,
      ),
    ).rejects.toThrowError(NotFoundException);
  });

  it('returns 404 when resetting a missing account', async () => {
    vi.stubEnv('DEFAULT_RESET_PASSWORD', 'reset-pass');
    repository.findWithRoles.mockResolvedValue(null);
    await expect(service.resetPassword('missing')).rejects.toThrowError(
      NotFoundException,
    );
    expect(repository.resetPassword).not.toHaveBeenCalled();
  });
});

describe('AccountService warehouse scope', () => {
  const warehouses = [
    { id: 'wh-1', name: 'Kho 1', code: 'K1' },
    { id: 'wh-2', name: 'Kho 2', code: 'K2' },
  ];
  const account = (overrides: Record<string, unknown> = {}) => ({
    id: 'acc-1',
    code: 'ACC_01',
    username: 'operator',
    email: 'op@example.test',
    name: 'Operator',
    avatar: null,
    is_active: true,
    is_deleted: false,
    is_all_warehouses: false,
    created_at: new Date(),
    updated_at: new Date(),
    roles: [] as unknown[],
    warehouses: [] as unknown[],
    ...overrides,
  });
  const role = (code: string) => ({
    is_deleted: false,
    role: { id: code, code, name: code, is_deleted: false },
  });
  function setup(record: ReturnType<typeof account>) {
    const repository = {
      countMatching: vi.fn().mockResolvedValue(1),
      findMatching: vi.fn().mockResolvedValue([record]),
      findWarehouseNames: vi.fn().mockResolvedValue(warehouses),
      findWithRoles: vi.fn().mockResolvedValue(record),
      findWarehouseSummaries: vi.fn().mockResolvedValue(warehouses),
      findAllWarehouses: vi.fn().mockResolvedValue(warehouses),
      findById: vi.fn().mockResolvedValue(record),
      findWarehousesByIds: vi.fn(async (ids: string[]) =>
        warehouses.filter((w) => ids.includes(w.id)),
      ),
      syncWarehouses: vi.fn().mockResolvedValue(undefined),
    };
    return {
      repository,
      service: new AccountService(repository as never),
    };
  }

  it('shows no warehouses for an account without assignments', async () => {
    const { service } = setup(account());
    const list = await service.findAll(1, 10);
    expect(list.elements[0]).toMatchObject({
      is_all_warehouses: false,
      warehouse_ids: [],
      warehouse_names: [],
    });
  });

  it('lists only the assigned warehouses', async () => {
    const { service } = setup(
      account({
        warehouses: [{ account_id: 'acc-1', warehouse_id: 'wh-2' }],
      }),
    );
    const { elements } = await service.findOne('acc-1');
    expect(elements.warehouse_ids).toEqual(['wh-2']);
    expect(elements.warehouse_names).toEqual(['Kho 2']);
  });

  it.each([
    ['the all-warehouses flag', account({ is_all_warehouses: true })],
    ['the ADMIN role', account({ roles: [role('ADMIN')] })],
  ])('expands to every warehouse for %s', async (_label, record) => {
    const { service } = setup(record);
    const { elements } = await service.findOne('acc-1');
    expect(elements.warehouse_ids).toEqual(['wh-1', 'wh-2']);
  });

  it('stores the flag and de-duplicated ids', async () => {
    const { service, repository } = setup(account());
    await service.syncWarehouses('acc-1', ['wh-1', 'wh-1'], true);
    expect(repository.syncWarehouses).toHaveBeenCalledWith(
      'acc-1',
      ['wh-1'],
      true,
    );
  });

  it('accepts the legacy GLOBAL id as the all-warehouses flag', async () => {
    const { service, repository } = setup(account());
    await service.syncWarehouses('acc-1', ['GLOBAL']);
    expect(repository.syncWarehouses).toHaveBeenCalledWith('acc-1', [], true);
  });

  it('rejects unknown warehouses without saving', async () => {
    const { service, repository } = setup(account());
    await expect(
      service.syncWarehouses('acc-1', ['wh-1', 'missing']),
    ).rejects.toThrow(BadRequestException);
    expect(repository.syncWarehouses).not.toHaveBeenCalled();
  });

  it('no longer requires a role before assigning warehouses', async () => {
    const { service, repository } = setup(account({ roles: [] }));
    await service.syncWarehouses('acc-1', ['wh-1']);
    expect(repository.syncWarehouses).toHaveBeenCalledWith(
      'acc-1',
      ['wh-1'],
      false,
    );
  });
});
