import { PrismaResourceRepository } from './repositories/prisma-resource.repository.js';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ResourceService } from './resource.service.js';
import { NotFoundException } from '@nestjs/common';

describe('ResourceService', () => {
  let service: ResourceService;
  let mockPrisma: any;

  beforeEach(() => {
    mockPrisma = {
      resource: {
        findMany: vi.fn(),
        findUnique: vi.fn(),
        count: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
      },
    };
    service = new ResourceService(new PrismaResourceRepository(mockPrisma));
  });

  it('nên lấy danh sách tài nguyên hệ thống', async () => {
    mockPrisma.resource.findMany.mockResolvedValue([
      { id: 'res-1', code: 'PRODUCT', name: 'Sản phẩm', is_deleted: false },
    ]);
    mockPrisma.resource.count.mockResolvedValue(1);

    const result = await service.findAll(1, 10);
    expect(result.status).toBe('success');
    expect(result.elements.length).toBe(1);
    expect(result.elements[0].code).toBe('PRODUCT');
  });

  it('nên lấy chi tiết tài nguyên theo ID', async () => {
    mockPrisma.resource.findUnique.mockResolvedValue({
      id: 'res-1',
      code: 'PRODUCT',
      name: 'Sản phẩm',
      is_deleted: false,
    });

    const result = await service.findOne('res-1');
    expect(result.status).toBe('success');
    expect(result.elements.code).toBe('PRODUCT');
  });

  it('nên ném lỗi NotFoundException khi không tìm thấy tài nguyên', async () => {
    mockPrisma.resource.findUnique.mockResolvedValue(null);

    await expect(service.findOne('invalid-id')).rejects.toThrowError(
      NotFoundException,
    );
  });

  it('nên tạo tài nguyên mới', async () => {
    mockPrisma.resource.create.mockResolvedValue({
      id: 'res-2',
      code: 'WAREHOUSE',
      name: 'Kho hàng',
    });

    const result = await service.create({
      code: 'WAREHOUSE',
      name: 'Kho hàng',
    });
    expect(result.status).toBe('success');
    expect(result.elements.code).toBe('WAREHOUSE');
  });

  it('nên cập nhật tài nguyên', async () => {
    mockPrisma.resource.update.mockResolvedValue({
      id: 'res-1',
      name: 'Quản lý sản phẩm',
    });

    const result = await service.update('res-1', { name: 'Quản lý sản phẩm' });
    expect(result.status).toBe('success');
    expect(result.elements.name).toBe('Quản lý sản phẩm');
  });

  it('nên xóa cứng tài nguyên', async () => {
    mockPrisma.resource.delete.mockResolvedValue({
      id: 'res-1',
    });

    const result = await service.delete('res-1');
    expect(result.status).toBe('success');
    expect(mockPrisma.resource.delete).toHaveBeenCalledWith({
      where: { id: 'res-1' },
    });
  });
});
