import { ValidationPipe } from '@nestjs/common';
import { CreateMenuDto, UpdateMenuDto } from './dto/menu.dto.js';
import { PrismaMenuRepository } from './repositories/prisma-menu.repository.js';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MenuService } from './menu.service.js';
import { NotFoundException } from '@nestjs/common';

describe('MenuService', () => {
  let service: MenuService;
  let mockPrisma: any;

  beforeEach(() => {
    mockPrisma = {
      menu: {
        findMany: vi.fn(),
        findUnique: vi.fn(),
        aggregate: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
        deleteMany: vi.fn(),
      },
      menuPermission: {
        deleteMany: vi.fn(),
        create: vi.fn(),
      },
      $transaction: vi.fn(async (arg) => {
        if (typeof arg === 'function') {
          return arg(mockPrisma);
        }
        return Promise.all(arg);
      }),
    };
    service = new MenuService(new PrismaMenuRepository(mockPrisma));
  });

  it('nên trả về cây phân cấp menu', async () => {
    mockPrisma.menu.findMany.mockResolvedValue([
      {
        id: 'menu-root',
        name: 'Hệ thống',
        code: 'MENU_SYSTEM',
        icon: 'settings.svg',
        parent_id: null,
        path: '/system',
        level: 0,
        order_number: 1,
        permissions: [],
      },
      {
        id: 'menu-child',
        name: 'Người dùng',
        code: 'MENU_USERS',
        icon: 'users.svg',
        parent_id: 'menu-root',
        path: '/system/users',
        level: 1,
        order_number: 1,
        permissions: [],
      },
    ]);

    const result = await service.findAllTree();
    expect(result.status).toBe('success');
    expect(result.elements.length).toBe(1);
    expect(result.elements[0].children.length).toBe(1);
    expect(result.elements[0].children[0].id).toBe('menu-child');
  });

  it('nên tìm thấy thông tin một menu', async () => {
    mockPrisma.menu.findUnique.mockResolvedValue({
      id: 'menu-1',
      name: 'Kho hàng',
      is_deleted: false,
    });

    const result = await service.findOne('menu-1');
    expect(result.status).toBe('success');
    expect(result.elements.id).toBe('menu-1');
  });

  it('nên ném lỗi NotFoundException khi không tìm thấy menu', async () => {
    mockPrisma.menu.findUnique.mockResolvedValue(null);

    await expect(service.findOne('invalid-id')).rejects.toThrowError(
      NotFoundException,
    );
  });

  it('nên tạo menu mới với thứ tự tự động tăng', async () => {
    mockPrisma.menu.aggregate.mockResolvedValue({ _max: { order_number: 2 } });
    mockPrisma.menu.create.mockResolvedValue({
      id: 'menu-new',
      name: 'Báo cáo',
      order_number: 3,
    });

    const result = await service.create({ name: 'Báo cáo' });
    expect(result.status).toBe('success');
    expect(mockPrisma.menu.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          name: 'Báo cáo',
          order_number: 3,
        }),
      }),
    );
  });

  it('nên cập nhật thông tin menu', async () => {
    mockPrisma.menu.update.mockResolvedValue({
      id: 'menu-1',
      name: 'Báo cáo tổng hợp',
    });

    const result = await service.update('menu-1', { name: 'Báo cáo tổng hợp' });
    expect(result.status).toBe('success');
    expect(result.elements.name).toBe('Báo cáo tổng hợp');
  });

  it('nên xóa cứng menu và các menu con', async () => {
    mockPrisma.menu.findMany.mockResolvedValue([{ id: 'child-1' }]);
    mockPrisma.menu.deleteMany.mockResolvedValue({ count: 1 });
    mockPrisma.menu.delete.mockResolvedValue({
      id: 'menu-1',
    });

    const result = await service.remove('menu-1');
    expect(result.status).toBe('success');
    expect(mockPrisma.menuPermission.deleteMany).toHaveBeenCalledWith({
      where: { menu_id: { in: ['child-1'] } },
    });
    expect(mockPrisma.menu.deleteMany).toHaveBeenCalledWith({
      where: { parent_id: 'menu-1' },
    });
    expect(mockPrisma.menuPermission.deleteMany).toHaveBeenCalledWith({
      where: { menu_id: 'menu-1' },
    });
    expect(mockPrisma.menu.delete).toHaveBeenCalledWith({
      where: { id: 'menu-1' },
    });
  });

  it('nên gán quyền cho menu thành công', async () => {
    const result = await service.assignPermissionsToMenu('menu-1', [
      'perm-1',
      'perm-2',
    ]);
    expect(result.status).toBe('success');
    expect(mockPrisma.menuPermission.deleteMany).toHaveBeenCalledWith({
      where: { menu_id: 'menu-1' },
    });
    expect(mockPrisma.menuPermission.create).toHaveBeenCalledTimes(2);
  });
  it('accepts resource_id through the strict validation pipe for create and update', async () => {
    const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
    for (const metatype of [CreateMenuDto, UpdateMenuDto]) {
      const result = await pipe.transform({ name: 'Menu', resource_id: 'res-1' }, { type: 'body', metatype });
      expect(result.resource_id).toBe('res-1');
    }
  });

});
