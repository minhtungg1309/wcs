import { WarehouseCatalogService } from './warehouses/warehouse-catalog.service.js';
import { TowerService } from './towers/tower.service.js';
import { ZoneService } from './zones/zone.service.js';
import { ZoneTypeService } from './zone-types/zone-type.service.js';
import { NodeService } from './nodes/node.service.js';
import { LocationService } from './locations/location.service.js';
import { WarehouseMapService } from './map/warehouse-map.service.js';
import { PrismaWarehouseRepository } from './repositories/prisma-warehouse.repository.js';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { WarehouseService } from './warehouse.service.js';
import { ConflictException, NotFoundException } from '@nestjs/common';

describe('WarehouseService', () => {
  let service: WarehouseService;
  let mockPrisma: any;
  let mockEventEmitter: any;

  beforeEach(() => {
    mockPrisma = {
      warehouse: {
        findMany: vi.fn(),
        findUnique: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
      },
      warehouse_floor: {
        findMany: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
      },
      tower: {
        findMany: vi.fn(),
        findUnique: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
      },
      tower_floor: {
        findMany: vi.fn(),
        findUnique: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
      },
      zone_type: {
        findMany: vi.fn(),
        upsert: vi.fn(),
      },
      zone: {
        findMany: vi.fn(),
        findUnique: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn(),
      },
      node: {
        findMany: vi.fn(),
        findUnique: vi.fn(),
        create: vi.fn(),
        createMany: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn(),
        count: vi.fn(),
      },
      location: {
        findMany: vi.fn(),
        findFirst: vi.fn(),
        create: vi.fn(),
        createMany: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn(),
        count: vi.fn(),
      },
      direction_group: {
        findFirst: vi.fn(),
        create: vi.fn(),
      },
      material_grade: {
        findMany: vi.fn(),
      },
      material: {
        findMany: vi.fn(),
      },
    };

    mockEventEmitter = {
      emit: vi.fn(),
    };

    const repository = new PrismaWarehouseRepository(mockPrisma);
    const catalog = new WarehouseCatalogService(repository);
    service = new WarehouseService(
      catalog,
      new TowerService(repository, catalog),
      new ZoneService(repository),
      new ZoneTypeService(repository),
      new NodeService(repository),
      new LocationService(repository, mockEventEmitter),
      new WarehouseMapService(repository, catalog),
    );
  });

  describe('Warehouse Basic CRUD', () => {
    it('nên lấy danh sách các kho chưa bị xóa', async () => {
      mockPrisma.warehouse.findMany.mockResolvedValue([
        {
          id: 'wh-1',
          code: 'BP1',
          name: 'Kho Đóng Gói BP1',
          is_deleted: false,
        },
      ]);

      const result = await service.findAllWarehouses();

      expect(result.length).toBe(1);
      expect(result[0].code).toBe('BP1');
    });

    it('nên ném lỗi NotFoundException khi tìm kho không tồn tại', async () => {
      mockPrisma.warehouse.findUnique.mockResolvedValue(null);

      await expect(
        service.findWarehouseById('wh-not-exist'),
      ).rejects.toThrowError(NotFoundException);
    });

    it('nên tạo kho mới thành công', async () => {
      mockPrisma.warehouse.findUnique.mockResolvedValue(null);
      mockPrisma.warehouse.create.mockResolvedValue({
        id: 'wh-new',
        code: 'WH_NEW',
        name: 'Kho Mới',
        number_tower: 1,
        total_position: 0,
      });

      const res = await service.createWarehouse({
        code: 'WH_NEW',
        name: 'Kho Mới',
      });

      expect(mockPrisma.warehouse.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            code: 'WH_NEW',
            name: 'Kho Mới',
          }),
        }),
      );
      expect(res.id).toBe('wh-new');
    });

    it('nên ném lỗi ConflictException nếu tạo kho với mã đã tồn tại', async () => {
      mockPrisma.warehouse.findUnique.mockResolvedValue({
        id: 'wh-1',
        code: 'BP1',
        is_deleted: false,
      });

      await expect(
        service.createWarehouse({
          code: 'BP1',
          name: 'Kho 1',
        }),
      ).rejects.toThrowError(ConflictException);
    });
  });

  describe('Tower (Module) Configuration', () => {
    it('nên lấy danh sách module (towers) của kho', async () => {
      mockPrisma.tower.findMany.mockResolvedValue([
        {
          id: 't-1',
          code: 'M1',
          name: 'Module 1',
          warehouse_id: 'wh-1',
          tower_order: 1,
        },
      ]);

      const res = await service.findTowers('wh-1');
      expect(res.status).toBe('success');
      expect(res.elements.length).toBe(1);
      expect(res.elements[0].code).toBe('M1');
    });

    it('nên bulk upsert module (towers)', async () => {
      mockPrisma.warehouse.findUnique.mockResolvedValue({
        id: 'wh-1',
        is_deleted: false,
      });
      mockPrisma.tower.findUnique.mockResolvedValueOnce({
        id: 't-1',
        name: 'Module Old',
      });
      mockPrisma.tower.update.mockResolvedValue({
        id: 't-1',
        name: 'Module New',
      });
      mockPrisma.tower.findMany.mockResolvedValue([
        { id: 't-1', code: 'M1', name: 'Module New', warehouse_id: 'wh-1' },
      ]);

      const res = await service.bulkUpsertTowers('wh-1', {
        towers: [{ id: 't-1', code: 'M1', name: 'Module New' }],
      });

      expect(res.status).toBe('success');
      expect(mockPrisma.tower.update).toHaveBeenCalled();
    });
  });

  describe('Zone Configuration', () => {
    it('nên auto seed các default zone types nếu bảng zone_types trống', async () => {
      mockPrisma.zone_type.findMany
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([
          { id: 'zt-1', code: 'STORAGE', name: 'Khu vực lưu trữ' },
        ]);

      const res = await service.findZoneTypes();
      expect(res.status).toBe('success');
      expect(mockPrisma.zone_type.upsert).toHaveBeenCalledTimes(9);
    });

  });

  describe('Node & Directions Configuration', () => {
    it('nên bulk cập nhật QR code và hướng di chuyển', async () => {
      mockPrisma.direction_group.findFirst.mockResolvedValue({
        id: 'dg-1',
        neighbor_mask: '1001',
      });

      const res = await service.bulkUpdateNodesQrDirections('wh-1', {
        items: [{ node_id: 'n-1', qrcode: 'QR123' }],
        directions: ['1', '0', '0', '1'],
      });

      expect(res.status).toBe('success');
      expect(mockPrisma.node.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'n-1' },
          data: { qrcode: 'QR123', direction_group_id: 'dg-1' },
        }),
      );
    });
  });
});

