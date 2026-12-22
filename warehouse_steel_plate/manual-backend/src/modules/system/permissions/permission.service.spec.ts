import { PrismaPermissionRepository } from './repositories/prisma-permission.repository.js';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PermissionService } from './permission.service.js';
import { NotFoundException, ForbiddenException } from '@nestjs/common';

describe('PermissionService', () => {
  let service: PermissionService;
  let mockPrisma: any;

  beforeEach(() => {
    mockPrisma = {
      permission: {
        findMany: vi.fn(),
        findUnique: vi.fn(),
        count: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
      },
      rolePermission: {
        deleteMany: vi.fn(),
      },
      menuPermission: {
        deleteMany: vi.fn(),
      },
      $transaction: vi.fn(async (arg) => {
        if (typeof arg === 'function') {
          return arg(mockPrisma);
        }
        return Promise.all(arg);
      }),
    };
    service = new PermissionService(new PrismaPermissionRepository(mockPrisma));
  });

  it('nên lấy danh sách quyền', async () => {
    mockPrisma.permission.findMany.mockResolvedValue([
      { id: 'perm-1', code: 'PRODUCT:CREATE', resource: {}, action: {} },
    ]);
    mockPrisma.permission.count.mockResolvedValue(1);

    const result = await service.findAll(1, 10);
    expect(result.status).toBe('success');
    expect(result.elements.length).toBe(1);
    expect(result.elements[0].code).toBe('PRODUCT:CREATE');
  });

  it('nên lấy chi tiết quyền theo ID', async () => {
    mockPrisma.permission.findUnique.mockResolvedValue({
      id: 'perm-1',
      code: 'PRODUCT:CREATE',
      is_deleted: false,
    });

    const result = await service.findOne('perm-1');
    expect(result.status).toBe('success');
    expect(result.elements.id).toBe('perm-1');
  });

  it('nên ném lỗi NotFoundException khi không tìm thấy quyền', async () => {
    mockPrisma.permission.findUnique.mockResolvedValue(null);

    await expect(service.findOne('invalid-id')).rejects.toThrowError(
      NotFoundException,
    );
  });

  it('nên tạo quyền mới thành công', async () => {
    mockPrisma.permission.create.mockResolvedValue({
      id: 'perm-2',
      code: 'PRODUCT:VIEW',
      resource_id: 'res-1',
      action_id: 'act-1',
    });

    const result = await service.create({
      code: 'PRODUCT:VIEW',
      resource_id: 'res-1',
      action_id: 'act-1',
    });
    expect(result.status).toBe('success');
    expect(result.elements.code).toBe('PRODUCT:VIEW');
  });

  it('nên cập nhật quyền thành công', async () => {
    mockPrisma.permission.findUnique.mockResolvedValue({
      id: 'perm-1',
      code: 'PRODUCT:VIEW',
    });
    mockPrisma.permission.update.mockResolvedValue({
      id: 'perm-1',
      code: 'PRODUCT:READ',
    });

    const result = await service.update('perm-1', { code: 'PRODUCT:READ' });
    expect(result.status).toBe('success');
    expect(result.elements.code).toBe('PRODUCT:READ');
  });

  it('nên xóa cứng quyền thành công', async () => {
    mockPrisma.permission.findUnique.mockResolvedValue({
      id: 'perm-1',
      code: 'PRODUCT:VIEW',
    });
    mockPrisma.permission.delete.mockResolvedValue({
      id: 'perm-1',
    });

    const result = await service.delete('perm-1');
    expect(result.status).toBe('success');
    expect(mockPrisma.rolePermission.deleteMany).toHaveBeenCalledWith({
      where: { permission_id: 'perm-1' },
    });
    expect(mockPrisma.menuPermission.deleteMany).toHaveBeenCalledWith({
      where: { permission_id: 'perm-1' },
    });
    expect(mockPrisma.permission.delete).toHaveBeenCalledWith({
      where: { id: 'perm-1' },
    });
  });

  it('protects core permissions from deletion or renaming, including legacy codes', async () => {
    mockPrisma.permission.findUnique.mockResolvedValue({
      id: 'core',
      code: 'ACCOUNT_UPDATE',
    });
    await expect(service.delete('core')).rejects.toThrow(ForbiddenException);
    await expect(service.update('core', { code: 'OTHER' })).rejects.toThrow(
      ForbiddenException,
    );
    expect(mockPrisma.permission.update).not.toHaveBeenCalled();
  });
});
