import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MaterialService } from './material.service.js';
import { ConflictException } from '@nestjs/common';

describe('MaterialService', () => {
  let service: MaterialService;
  let mockMaterialRepo: any;
  let mockGradeRepo: any;

  beforeEach(() => {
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
    mockGradeRepo = {
      findMatching: vi.fn(),
      countMatching: vi.fn(),
      findById: vi.fn(),
      findByCode: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      countMaterialsUsingGrade: vi.fn(),
    };
    service = new MaterialService(mockMaterialRepo, mockGradeRepo);
  });

  it('tự động tính weight_per_sheet_kg khi thêm quy cách độ dày nếu không nhập', async () => {
    mockMaterialRepo.findByCode.mockResolvedValue(null);
    mockGradeRepo.findById.mockResolvedValue({
      id: 'grade-1',
      code: 'SS400',
      name: 'Thép SS400',
      description: null,
      is_deleted: false,
      created_at: new Date(),
      updated_at: null,
      created_by: null,
      updated_by: null,
    });

    mockMaterialRepo.create.mockImplementation(async (data: any, specs: any) => {
      return {
        id: 'mat-1',
        ...data,
        storage_duration_days: null,
        description: null,
        is_deleted: false,
        created_at: new Date(),
        updated_at: null,
        created_by: null,
        updated_by: null,
        specifications: (specs || []).map((s: any, idx: number) => ({
          id: `spec-${idx}`,
          material_id: 'mat-1',
          thickness_mm: s.thickness_mm,
          weight_per_sheet_kg: s.weight_per_sheet_kg,
          max_sheets_per_tray: s.max_sheets_per_tray ?? null,
          note: s.note || null,
          is_deleted: s.is_deleted ?? false,
          created_at: new Date(),
          updated_at: null,
          created_by: null,
          updated_by: null,
        })),
      };
    });

    const res = await service.create({
      code: 'VT-SS400-1500X6000',
      name: 'Thép tấm SS400 1500x6000',
      material_grade_id: 'grade-1',
      width_mm: 1500,
      length_mm: 6000,
      specifications: [
        {
          thickness_mm: 14,
          weight_per_sheet_kg: 989.1,
          max_sheets_per_tray: 12,
        },
      ],
    });

    expect(res.status).toBe('success');
    expect(mockMaterialRepo.create).toHaveBeenCalled();
    const passedSpecs = mockMaterialRepo.create.mock.calls[0][1];
    expect(passedSpecs[0].weight_per_sheet_kg).toBe(989.1);
    expect(passedSpecs[0].max_sheets_per_tray).toBe(12);
    expect(res.data.specifications[0].max_sheets_per_tray).toBe(12);
  });

  it('không cho phép xóa vật tư nếu đang có khay chứa hàng tồn', async () => {
    mockMaterialRepo.findById.mockResolvedValue({
      id: 'mat-1',
      code: 'VT-SS400',
      name: 'Thép SS400',
      material_grade_id: 'g-1',
      width_mm: 1500,
      length_mm: 6000,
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

    mockMaterialRepo.countActiveTraysByMaterial.mockResolvedValue(3);

    await expect(service.delete('mat-1')).rejects.toThrow(ConflictException);
  });
});
