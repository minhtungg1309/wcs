import { describe, it, expect, vi, beforeEach } from 'vitest';
import { TrayService } from './tray.service.js';
import { BadRequestException } from '@nestjs/common';

describe('TrayService', () => {
  let service: TrayService;
  let mockTrayRepo: any;
  let mockTrayTypeRepo: any;
  let mockMaterialRepo: any;
  let mockWarehouseRepo: any;

  beforeEach(() => {
    mockTrayRepo = {
      findMatching: vi.fn(),
      countMatching: vi.fn(),
      findById: vi.fn(),
      findByCode: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      countActiveRemnantsOnTray: vi.fn(),
      setLocationOccupied: vi.fn(),
    };
    mockTrayTypeRepo = {
      findMatching: vi.fn(),
      countMatching: vi.fn(),
      findById: vi.fn(),
      findByCode: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      countTraysUsingType: vi.fn(),
    };
    mockMaterialRepo = {
      findMatching: vi.fn(),
      countMatching: vi.fn(),
      findById: vi.fn(),
      findByCode: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      softDelete: vi.fn(),
      findSpecificationById: vi.fn(),
      findSpecificationByMaterialAndThickness: vi.fn(),
      createSpecification: vi.fn(),
      updateSpecification: vi.fn(),
      deleteSpecification: vi.fn(),
      countTraysUsingSpecification: vi.fn(),
      countActiveTraysByMaterial: vi.fn(),
    };
    mockWarehouseRepo = {
      findLocationWarehouse: vi.fn(),
      findWarehouses: vi.fn(),
      findWarehouseDetails: vi.fn(),
      findWarehouseByCodeForCreate: vi.fn(),
      createWarehouse: vi.fn(),
      createInitialFloor: vi.fn(),
      createInitialTower: vi.fn(),
      findWarehouseByCodeForUpdate: vi.fn(),
      updateWarehouse: vi.fn(),
      softDeleteWarehouse: vi.fn(),
      findTowers: vi.fn(),
      createTower: vi.fn(),
      updateTower: vi.fn(),
      findWarehouseFloors: vi.fn(),
      createWarehouseFloor: vi.fn(),
      findTowerFloors: vi.fn(),
      findTowerFloorByCode: vi.fn(),
      createTowerFloor: vi.fn(),
      updateTowerFloor: vi.fn(),
      softDeleteTowerFloor: vi.fn(),
      softDeleteNodesByTowerFloor: vi.fn(),
      countZoneTypes: vi.fn(),
      createDefaultZoneTypes: vi.fn(),
      findZoneTypes: vi.fn(),
      findZones: vi.fn(),
      createZone: vi.fn(),
      updateZone: vi.fn(),
      deleteZonesByIds: vi.fn(),
      unlinkNodesFromZones: vi.fn(),
      countNodes: vi.fn(),
      findNodes: vi.fn(),
      findDirectionGroupByMask: vi.fn(),
      createDirectionGroup: vi.fn(),
      createNodesBulk: vi.fn(),
      updateNode: vi.fn(),
      countLocations: vi.fn(),
      findLocations: vi.fn(),
      findActiveJobs: vi.fn(),
      findWarehouseMapFloors: vi.fn(),
      updateLocation: vi.fn(),
      syncNodeStatus: vi.fn(),
      findCategories: vi.fn(),
      findProducts: vi.fn(),
    };
    service = new TrayService(
      mockTrayRepo,
      mockTrayTypeRepo,
      mockMaterialRepo,
      mockWarehouseRepo,
    );
  });

  it('từ chối khai báo khay nếu kích thước vật tư vượt quá kích thước khay', async () => {
    mockTrayRepo.findByCode.mockResolvedValue(null);
    mockTrayTypeRepo.findById.mockResolvedValue({
      id: 'type-standard',
      code: 'STANDARD_1530',
      name: 'Khay tiêu chuẩn 1500x3000',
      width_mm: 1550,
      length_mm: 3100,
      tare_weight_kg: 450,
      max_payload_kg: 3000,
      created_at: new Date(),
      updated_at: null,
    });

    mockMaterialRepo.findSpecificationById.mockResolvedValue({
      id: 'spec-big',
      material_id: 'mat-big',
      thickness_mm: 20,
      weight_per_sheet_kg: 2500,
      max_sheets_per_tray: null,
      note: null,
      is_deleted: false,
      created_at: new Date(),
      updated_at: null,
      created_by: null,
      updated_by: null,
    });

    mockMaterialRepo.findById.mockResolvedValue({
      id: 'mat-big',
      code: 'VT-BIG',
      name: 'Thép tấm khổ lớn',
      material_grade_id: 'g-1',
      width_mm: 2000, // 2000 > 1550
      length_mm: 8000, // 8000 > 3100
      storage_duration_days: null,
      is_frequently_used: true,
      description: null,
      is_deleted: false,
      created_at: new Date(),
      updated_at: null,
      created_by: null,
      updated_by: null,
      specifications: [],
    });

    mockWarehouseRepo.findWarehouseDetails.mockResolvedValue({
      id: 'wh-1',
      code: 'WH-01',
      name: 'Kho 1',
    });

    await expect(
      service.create({
        tray_code: 'TRAY-01',
        tray_type_id: 'type-standard',
        warehouse_id: 'wh-1',
        material_specification_id: 'spec-big',
        total_sheets: 5,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('từ chối khai báo khay nếu số tấm bằng 0', async () => {
    mockTrayRepo.findByCode.mockResolvedValue(null);
    mockTrayTypeRepo.findById.mockResolvedValue({
      id: 'type-standard',
      code: 'STANDARD_1530',
      name: 'Khay tiêu chuẩn 1500x3000',
      width_mm: 1550,
      length_mm: 3100,
      tare_weight_kg: 450,
      max_payload_kg: 3000,
    });
    mockMaterialRepo.findSpecificationById.mockResolvedValue({
      id: 'spec-1',
      material_id: 'mat-1',
      thickness_mm: 5,
      weight_per_sheet_kg: 100,
      max_sheets_per_tray: 15,
      is_deleted: false,
    });
    mockMaterialRepo.findById.mockResolvedValue({
      id: 'mat-1',
      width_mm: 1500,
      length_mm: 3000,
    });
    mockWarehouseRepo.findWarehouseDetails.mockResolvedValue({
      id: 'wh-1',
      code: 'WH-01',
      name: 'Kho 1',
    });

    await expect(
      service.create({
        tray_code: 'TRAY-02',
        tray_type_id: 'type-standard',
        warehouse_id: 'wh-1',
        material_specification_id: 'spec-1',
        total_sheets: 0,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('từ chối khai báo khay nếu số tấm vượt quá max_sheets_per_tray của quy cách vật tư', async () => {
    mockTrayRepo.findByCode.mockResolvedValue(null);
    mockTrayTypeRepo.findById.mockResolvedValue({
      id: 'type-standard',
      code: 'STANDARD_1530',
      name: 'Khay tiêu chuẩn 1500x3000',
      width_mm: 1550,
      length_mm: 3100,
      tare_weight_kg: 450,
      max_payload_kg: 3000,
    });
    mockMaterialRepo.findSpecificationById.mockResolvedValue({
      id: 'spec-1',
      material_id: 'mat-1',
      thickness_mm: 5,
      weight_per_sheet_kg: 100,
      max_sheets_per_tray: 15,
      is_deleted: false,
    });
    mockMaterialRepo.findById.mockResolvedValue({
      id: 'mat-1',
      width_mm: 1500,
      length_mm: 3000,
    });
    mockWarehouseRepo.findWarehouseDetails.mockResolvedValue({
      id: 'wh-1',
      code: 'WH-01',
      name: 'Kho 1',
    });

    await expect(
      service.create({
        tray_code: 'TRAY-03',
        tray_type_id: 'type-standard',
        warehouse_id: 'wh-1',
        material_specification_id: 'spec-1',
        total_sheets: 16,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('không cho phép đổi quy cách vật tư nếu khay còn hàng tồn > 0 tấm', async () => {
    mockTrayRepo.findById.mockResolvedValue({
      id: 'tray-1',
      tray_code: 'TRAY-01',
      tray_type_id: 'type-1',
      warehouse_id: 'wh-1',
      location_id: null,
      material_specification_id: 'spec-old',
      status: 'IDLE',
      total_sheets: 4, // còn 4 tấm
      current_weight_kg: 3956.4,
      created_at: new Date(),
      updated_at: null,
      created_by: null,
      updated_by: null,
    });

    await expect(
      service.update('tray-1', {
        material_specification_id: 'spec-new',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('chặn ngay ở service nếu truyền location_id khi khai báo khay mà không query DB', async () => {
    await expect(
      service.create({
        tray_code: 'TRAY-04',
        tray_type_id: 'type-standard',
        warehouse_id: 'wh-1',
        material_specification_id: 'spec-1',
        location_id: 'loc-1',
        total_sheets: 5,
      }),
    ).rejects.toThrow(BadRequestException);

    expect(mockTrayRepo.findByCode).not.toHaveBeenCalled();
    expect(mockTrayRepo.create).not.toHaveBeenCalled();
  });
});
