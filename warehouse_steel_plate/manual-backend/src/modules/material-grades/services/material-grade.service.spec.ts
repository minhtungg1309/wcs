import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MaterialGradeService } from './material-grade.service.js';
import { ConflictException, NotFoundException } from '@nestjs/common';

describe('MaterialGradeService', () => {
  let service: MaterialGradeService;
  let mockRepo: any;

  beforeEach(() => {
    mockRepo = {
      findMatching: vi.fn(),
      countMatching: vi.fn(),
      findById: vi.fn(),
      findByCode: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      countMaterialsUsingGrade: vi.fn(),
    };
    service = new MaterialGradeService(mockRepo);
  });

  it('nên tạo mác thép thành công khi mã chưa tồn tại', async () => {
    mockRepo.findByCode.mockResolvedValue(null);
    mockRepo.create.mockResolvedValue({
      id: 'g-1',
      code: 'SS400',
      name: 'Thép SS400',
      description: null,
      is_deleted: false,
      created_at: new Date(),
      updated_at: null,
      created_by: 'admin',
      updated_by: null,
    });

    const result = await service.create({
      code: 'SS400',
      name: 'Thép SS400',
    });

    expect(result.status).toBe('success');
    expect(result.data.code).toBe('SS400');
    expect(mockRepo.create).toHaveBeenCalled();
  });

  it('nên ném lỗi ConflictException nếu tạo mác thép trùng mã', async () => {
    mockRepo.findByCode.mockResolvedValue({
      id: 'g-1',
      code: 'SS400',
      name: 'Thép SS400',
      description: null,
      is_deleted: false,
      created_at: new Date(),
      updated_at: null,
      created_by: null,
      updated_by: null,
    });

    await expect(
      service.create({
        code: 'SS400',
        name: 'Thép SS400',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('nên ném lỗi NotFoundException khi tìm mác thép không tồn tại', async () => {
    mockRepo.findById.mockResolvedValue(null);

    await expect(service.findById('non-existent')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('không cho phép xóa mác thép nếu đang có vật tư liên kết', async () => {
    mockRepo.findById.mockResolvedValue({
      id: 'g-1',
      code: 'SS400',
      name: 'Thép SS400',
      description: null,
      is_deleted: false,
      created_at: new Date(),
      updated_at: null,
      created_by: null,
      updated_by: null,
    });
    mockRepo.countMaterialsUsingGrade.mockResolvedValue(2);

    await expect(service.delete('g-1')).rejects.toThrow(ConflictException);
  });
});
