import { PrismaRoleRepository } from './repositories/prisma-role.repository.js';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { RoleService } from './role.service.js';
import { ForbiddenException, NotFoundException } from '@nestjs/common';

describe('RoleService', () => {
  let service: RoleService;
  let mockPrisma: any;

  beforeEach(() => {
    mockPrisma = {
      role: {
        findMany: vi.fn(),
        findUnique: vi.fn(),
        count: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
      },
      accountRole: {
        count: vi.fn().mockResolvedValue(0),
      },
      rolePermission: {
        findMany: vi.fn(),
        deleteMany: vi.fn(),
        createMany: vi.fn(),
      },
      menu: {
        findMany: vi.fn(),
      },
      menuPermission: {
        findMany: vi.fn().mockResolvedValue([]),
      },
      permission: {
        findMany: vi.fn(async () => [
          { id: 'perm-1', code: 'WAREHOUSE:READ' },
          { id: 'perm-2', code: 'WAREHOUSE:UPDATE' },
        ]),
      },
      $transaction: vi.fn((arg) =>
        typeof arg === 'function' ? arg(mockPrisma) : Promise.all(arg),
      ),
    };
    service = new RoleService(new PrismaRoleRepository(mockPrisma));
  });

  it('nên lấy danh sách vai trò kèm phân trang', async () => {
    mockPrisma.role.findMany.mockResolvedValue([
      { id: 'role-1', code: 'ADMIN', name: 'Administrator', is_deleted: false },
    ]);
    mockPrisma.role.count.mockResolvedValue(1);

    const result = await service.findAll(1, 10);
    expect(result.elements.length).toBe(1);
    expect(result.total).toBe(1);
    expect(result.elements[0].code).toBe('ADMIN');
  });

  it('nên tìm thấy một vai trò theo ID', async () => {
    mockPrisma.role.findUnique.mockResolvedValue({
      id: 'role-1',
      code: 'ADMIN',
      name: 'Administrator',
      is_deleted: false,
    });

    const result = await service.findOne('role-1');
    expect(result.status).toBe('success');
    expect(result.elements.code).toBe('ADMIN');
  });

  it('nên ném lỗi NotFoundException khi vai trò không tồn tại', async () => {
    mockPrisma.role.findUnique.mockResolvedValue(null);

    await expect(service.findOne('role-1')).rejects.toThrowError(
      NotFoundException,
    );
  });

  it('nên tạo vai trò mới', async () => {
    mockPrisma.role.create.mockResolvedValue({
      id: 'role-2',
      code: 'MANAGER',
      name: 'Manager',
    });

    const result = await service.create({ name: 'Manager' });
    expect(result.status).toBe('success');
    expect(result.elements.code).toBe('MANAGER');
  });

  it('nên cập nhật thông tin vai trò', async () => {
    mockPrisma.role.findUnique.mockResolvedValue({
      id: 'role-1',
      code: 'MANAGER',
    });
    mockPrisma.role.update.mockResolvedValue({
      id: 'role-1',
      name: 'Super Admin',
    });

    const result = await service.update('role-1', { name: 'Super Admin' });
    expect(result.status).toBe('success');
    expect(result.elements.name).toBe('Super Admin');
  });

  it('nên xóa cứng vai trò khi chưa gán tài khoản nào', async () => {
    mockPrisma.role.findUnique.mockResolvedValue({
      id: 'role-1',
      code: 'MANAGER',
    });
    mockPrisma.accountRole.count.mockResolvedValue(0);
    mockPrisma.role.delete.mockResolvedValue({
      id: 'role-1',
    });

    const result = await service.delete('role-1');
    expect(result.status).toBe('success');
    expect(mockPrisma.rolePermission.deleteMany).toHaveBeenCalledWith({
      where: { role_id: 'role-1' },
    });
    expect(mockPrisma.role.delete).toHaveBeenCalledWith({
      where: { id: 'role-1' },
    });
  });

  it('refuses to rename or delete the ADMIN role', async () => {
    mockPrisma.role.findUnique.mockResolvedValue({
      id: 'r-admin',
      code: 'ADMIN',
    });
    await expect(
      service.update('r-admin', { code: 'SUPERUSER' }),
    ).rejects.toThrowError(ForbiddenException);
    await expect(service.delete('r-admin')).rejects.toThrowError(
      ForbiddenException,
    );
    expect(mockPrisma.role.update).not.toHaveBeenCalled();
  });

  it('still allows editing the ADMIN role name', async () => {
    mockPrisma.role.findUnique.mockResolvedValue({
      id: 'r-admin',
      code: 'ADMIN',
    });
    mockPrisma.role.update.mockResolvedValue({
      id: 'r-admin',
      name: 'Quản trị',
    });
    await service.update('r-admin', { code: 'admin', name: 'Quản trị' });
    expect(mockPrisma.role.update).toHaveBeenCalledOnce();
  });

  it('refuses to turn another role into ADMIN', async () => {
    mockPrisma.role.findUnique.mockResolvedValue({
      id: 'r-mgr',
      code: 'MANAGER',
    });
    await expect(
      service.update('r-mgr', { code: ' admin ' }),
    ).rejects.toThrowError(ForbiddenException);
    await expect(
      service.create({ name: 'x', code: 'Admin' }),
    ).rejects.toThrowError(ForbiddenException);
    expect(mockPrisma.role.update).not.toHaveBeenCalled();
    expect(mockPrisma.role.create).not.toHaveBeenCalled();
  });

  it('returns 404 when updating a missing role', async () => {
    mockPrisma.role.findUnique.mockResolvedValue(null);
    await expect(service.update('nope', { name: 'x' })).rejects.toThrowError(
      NotFoundException,
    );
  });

  it('nên đồng bộ danh sách quyền cho vai trò qua transaction', async () => {
    mockPrisma.role.findUnique.mockResolvedValue({
      id: 'role-1',
      code: 'OPERATOR',
    });
    const result = await service.syncPermissions('role-1', [
      'perm-1',
      'perm-2',
    ]);
    expect(result.status).toBe('success');
    expect(mockPrisma.rolePermission.deleteMany).toHaveBeenCalledWith({
      where: {
        role_id: 'role-1',
        permission_id: { notIn: ['perm-1', 'perm-2'] },
      },
    });
    expect(mockPrisma.rolePermission.createMany).toHaveBeenCalledWith({
      data: [
        { role_id: 'role-1', permission_id: 'perm-1' },
        { role_id: 'role-1', permission_id: 'perm-2' },
      ],
      skipDuplicates: true,
    });
  });

  it('prevents removing core ADMIN grants but allows changing business grants', async () => {
    mockPrisma.role.findUnique.mockResolvedValue({
      id: 'role-1',
      code: 'ADMIN',
    });
    mockPrisma.permission.findMany.mockResolvedValue([
      { id: 'core', code: 'ROLE_UPDATE' },
      { id: 'business', code: 'WAREHOUSE:READ' },
    ]);
    await expect(
      service.syncPermissions('role-1', ['business']),
    ).rejects.toThrow(ForbiddenException);
    expect(mockPrisma.rolePermission.deleteMany).not.toHaveBeenCalled();
    await service.syncPermissions('role-1', ['core']);
    expect(mockPrisma.rolePermission.createMany).toHaveBeenCalledOnce();
  });

  it('rejects missing roles and unknown permission IDs', async () => {
    mockPrisma.role.findUnique.mockResolvedValue(null);
    await expect(service.syncPermissions('missing', [])).rejects.toThrow(
      NotFoundException,
    );
    mockPrisma.role.findUnique.mockResolvedValue({
      id: 'role-1',
      code: 'OPERATOR',
    });
    await expect(
      service.syncPermissions('role-1', ['missing']),
    ).rejects.toThrow('Có quyền không tồn tại');
  });

  it('preserves non-menu permissions when syncing from the permission matrix', async () => {
    mockPrisma.role.findUnique.mockResolvedValue({
      id: 'role-1',
      code: 'ADMIN',
    });
    mockPrisma.permission.findMany.mockResolvedValue([
      { id: 'perm-1', code: 'WAREHOUSE:READ' },
      { id: 'perm-2', code: 'WAREHOUSE:UPDATE' },
      { id: 'perm-bg', code: 'TOWER:READ' },
    ]);
    mockPrisma.menuPermission.findMany.mockResolvedValue([
      { permission_id: 'perm-1' },
      { permission_id: 'perm-2' },
    ]);

    await service.syncPermissions('role-1', ['perm-1']);

    expect(mockPrisma.rolePermission.deleteMany).toHaveBeenCalledWith({
      where: {
        role_id: 'role-1',
        permission_id: {
          in: ['perm-1', 'perm-2'],
          notIn: ['perm-1'],
        },
      },
    });
  });
});
