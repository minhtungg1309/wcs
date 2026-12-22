import { PrismaActionRepository } from './repositories/prisma-action.repository.js';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ActionService } from './action.service.js';
import { NotFoundException } from '@nestjs/common';

describe('ActionService', () => {
  let service: ActionService;
  let mockPrisma: any;

  beforeEach(() => {
    mockPrisma = {
      action: {
        findMany: vi.fn(),
        findUnique: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
      },
    };
    service = new ActionService(new PrismaActionRepository(mockPrisma));
  });

  it('nên lấy danh sách hành động', async () => {
    mockPrisma.action.findMany.mockResolvedValue([
      { id: 'act-1', code: 'CREATE', name: 'Thêm mới', is_deleted: false },
    ]);

    const result = await service.findAll();
    expect(result.status).toBe('success');
    expect(result.elements.length).toBe(1);
    expect(result.elements[0].code).toBe('CREATE');
  });

  it('nên lấy chi tiết hành động theo ID', async () => {
    mockPrisma.action.findUnique.mockResolvedValue({
      id: 'act-1',
      code: 'CREATE',
      name: 'Thêm mới',
      is_deleted: false,
    });

    const result = await service.findOne('act-1');
    expect(result.status).toBe('success');
    expect(result.elements.code).toBe('CREATE');
  });

  it('nên ném lỗi NotFoundException khi không tìm thấy hành động', async () => {
    mockPrisma.action.findUnique.mockResolvedValue(null);

    await expect(service.findOne('invalid-id')).rejects.toThrowError(
      NotFoundException,
    );
  });

  it('nên tạo hành động mới', async () => {
    mockPrisma.action.create.mockResolvedValue({
      id: 'act-2',
      code: 'EXPORT',
      name: 'Xuất dữ liệu',
    });

    const result = await service.create({
      code: 'EXPORT',
      name: 'Xuất dữ liệu',
    });
    expect(result.status).toBe('success');
    expect(result.elements.code).toBe('EXPORT');
  });

  it('nên cập nhật hành động', async () => {
    mockPrisma.action.update.mockResolvedValue({
      id: 'act-1',
      name: 'Tạo mới dữ liệu',
    });

    const result = await service.update('act-1', { name: 'Tạo mới dữ liệu' });
    expect(result.status).toBe('success');
    expect(result.elements.name).toBe('Tạo mới dữ liệu');
  });

  it('nên xóa cứng hành động', async () => {
    mockPrisma.action.delete.mockResolvedValue({
      id: 'act-1',
    });

    const result = await service.delete('act-1');
    expect(result.status).toBe('success');
    expect(mockPrisma.action.delete).toHaveBeenCalledWith({
      where: { id: 'act-1' },
    });
  });
});
