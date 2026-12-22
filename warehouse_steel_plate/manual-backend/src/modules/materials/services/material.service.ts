import {
  Inject,
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import {
  MATERIAL_REPOSITORY,
  type MaterialRepository,
} from '../repositories/material.repository.interface.js';
import {
  MATERIAL_GRADE_REPOSITORY,
  type MaterialGradeRepository,
} from '../../material-grades/repositories/material-grade.repository.interface.js';
import {
  CreateMaterialDto,
  UpdateMaterialDto,
  QueryMaterialDto,
  CreateMaterialSpecificationDto,
  UpdateMaterialSpecificationDto,
} from '../dto/material.dto.js';

@Injectable()
export class MaterialService {
  constructor(
    @Inject(MATERIAL_REPOSITORY)
    private readonly repository: MaterialRepository,
    @Inject(MATERIAL_GRADE_REPOSITORY)
    private readonly gradeRepository: MaterialGradeRepository,
  ) {}

  async findAll(query: QueryMaterialDto) {
    const page = query.page ? Number(query.page) : 1;
    const limit = query.limit ? Number(query.limit) : 20;
    const skip = (page - 1) * limit;

    const filter = {
      search: query.search,
      material_grade_id: query.material_grade_id,
    };

    const [total, list] = await Promise.all([
      this.repository.countMatching(filter),
      this.repository.findMatching(filter, skip, limit),
    ]);

    return {
      status: 'success',
      elements: list,
      data: list,
      total,
      page,
      limit,
    };
  }

  async findById(id: string) {
    const material = await this.repository.findById(id);
    if (!material) {
      throw new NotFoundException(`Không tìm thấy vật tư với ID: ${id}`);
    }
    return {
      status: 'success',
      elements: material,
      data: material,
    };
  }

  async create(dto: CreateMaterialDto, username?: string) {
    const code = dto.code.trim();
    const existing = await this.repository.findByCode(code);
    if (existing && !existing.is_deleted) {
      throw new ConflictException(`Mã vật tư "${code}" đã tồn tại`);
    }

    const grade = await this.gradeRepository.findById(dto.material_grade_id);
    if (!grade) {
      throw new NotFoundException(
        `Không tìm thấy mác thép với ID: ${dto.material_grade_id}`,
      );
    }

    // Chuẩn bị danh sách quy cách độ dày (nếu có)
    const specsToWrite = (dto.specifications || []).map((spec) => {
      return {
        thickness_mm: spec.thickness_mm,
        weight_per_sheet_kg: spec.weight_per_sheet_kg ?? 0,
        max_sheets_per_tray: spec.max_sheets_per_tray,
        note: spec.note?.trim() || null,
      };
    });

    // Kiểm tra trùng lặp độ dày trong danh sách đầu vào
    const thicknessSet = new Set<number>();
    for (const s of specsToWrite) {
      if (thicknessSet.has(s.thickness_mm)) {
        throw new BadRequestException(
          `Trùng lặp độ dày ${s.thickness_mm}mm trong danh sách quy cách`,
        );
      }
      thicknessSet.add(s.thickness_mm);
    }

    const created = await this.repository.create(
      {
        code,
        name: dto.name.trim(),
        material_grade_id: dto.material_grade_id,
        width_mm: dto.width_mm,
        length_mm: dto.length_mm,
        storage_duration_days: dto.storage_duration_days ?? null,
        is_frequently_used: dto.is_frequently_used ?? false,
        description: dto.description?.trim() || null,
        created_by: username,
      },
      specsToWrite,
    );

    return {
      status: 'success',
      message: 'Tạo vật tư thép tấm thành công',
      data: created,
      elements: created,
    };
  }

  async update(id: string, dto: UpdateMaterialDto, username?: string) {
    const existing = await this.repository.findById(id);
    if (!existing) {
      throw new NotFoundException(`Không tìm thấy vật tư với ID: ${id}`);
    }

    if (dto.code && dto.code.trim() !== existing.code) {
      const duplicate = await this.repository.findByCode(dto.code.trim());
      if (duplicate && duplicate.id !== id && !duplicate.is_deleted) {
        throw new ConflictException(`Mã vật tư "${dto.code}" đã tồn tại`);
      }
    }

    if (
      dto.material_grade_id &&
      dto.material_grade_id !== existing.material_grade_id
    ) {
      const grade = await this.gradeRepository.findById(dto.material_grade_id);
      if (!grade) {
        throw new NotFoundException(
          `Không tìm thấy mác thép với ID: ${dto.material_grade_id}`,
        );
      }
    }

    const updated = await this.repository.update(id, {
      ...(dto.code && { code: dto.code.trim() }),
      ...(dto.name && { name: dto.name.trim() }),
      ...(dto.material_grade_id && {
        material_grade_id: dto.material_grade_id,
      }),
      ...(dto.width_mm !== undefined && { width_mm: dto.width_mm }),
      ...(dto.length_mm !== undefined && { length_mm: dto.length_mm }),
      ...(dto.storage_duration_days !== undefined && {
        storage_duration_days: dto.storage_duration_days,
      }),
      ...(dto.is_frequently_used !== undefined && {
        is_frequently_used: dto.is_frequently_used,
      }),
      ...(dto.description !== undefined && {
        description: dto.description?.trim() || null,
      }),
      updated_by: username,
    });

    // Nếu có truyền danh sách specifications khi update, thực hiện đồng bộ
    if (dto.specifications && Array.isArray(dto.specifications)) {
      const width = dto.width_mm ?? Number(existing.width_mm);
      const length = dto.length_mm ?? Number(existing.length_mm);

      const existingSpecs = existing.specifications || [];
      const newSpecsInput = dto.specifications;

      // Map độ dày mới
      const newThicknessMap = new Map<number, (typeof newSpecsInput)[0]>();
      for (const s of newSpecsInput) {
        newThicknessMap.set(s.thickness_mm, s);
      }

      // 1. Với các spec hiện tại không còn trong newSpecsInput -> xóa mềm
      for (const oldSpec of existingSpecs) {
        const oldThickness = Number(oldSpec.thickness_mm);
        if (!newThicknessMap.has(oldThickness)) {
          await this.repository.updateSpecification(oldSpec.id, {
            is_deleted: true,
            updated_by: username,
          });
        }
      }

      // 2. Thêm mới hoặc cập nhật (hoặc khôi phục nếu đã xóa mềm) các spec trong newSpecsInput
      for (const s of newSpecsInput) {
        const weight = s.weight_per_sheet_kg ?? 0;

        const matchedOld = existingSpecs.find(
          (os) => Number(os.thickness_mm) === s.thickness_mm,
        );

        if (matchedOld) {
          await this.repository.updateSpecification(matchedOld.id, {
            weight_per_sheet_kg: weight,
            max_sheets_per_tray: s.max_sheets_per_tray,
            note: s.note?.trim() || null,
            is_deleted: false,
            updated_by: username,
          });
        } else {
          const softDeleted =
            await this.repository.findSpecificationByMaterialAndThickness(
              id,
              s.thickness_mm,
            );
          if (softDeleted) {
            await this.repository.updateSpecification(softDeleted.id, {
              weight_per_sheet_kg: weight,
              max_sheets_per_tray: s.max_sheets_per_tray,
              note: s.note?.trim() || null,
              is_deleted: false,
              updated_by: username,
            });
          } else {
            await this.repository.createSpecification({
              material_id: id,
              thickness_mm: s.thickness_mm,
              weight_per_sheet_kg: weight,
              max_sheets_per_tray: s.max_sheets_per_tray,
              note: s.note?.trim() || null,
              created_by: username,
            });
          }
        }
      }
    }

    const result = await this.repository.findById(id);

    return {
      status: 'success',
      message: 'Cập nhật vật tư thành công',
      data: result || updated,
      elements: result || updated,
    };
  }

  async delete(id: string, username?: string) {
    const existing = await this.repository.findById(id);
    if (!existing) {
      throw new NotFoundException(`Không tìm thấy vật tư với ID: ${id}`);
    }

    const activeTrays = await this.repository.countActiveTraysByMaterial(id);
    if (activeTrays > 0) {
      throw new ConflictException(
        `Không thể xóa vật tư "${existing.code}" vì đang có ${activeTrays} khay chứa hàng tồn`,
      );
    }

    await this.repository.softDelete(id, username);

    return {
      status: 'success',
      message: `Đã xóa vật tư "${existing.code}"`,
    };
  }

  // ==========================================
  // Specifications Management
  // ==========================================

  async addSpecification(
    materialId: string,
    dto: CreateMaterialSpecificationDto,
    username?: string,
  ) {
    const material = await this.repository.findById(materialId);
    if (!material) {
      throw new NotFoundException(`Không tìm thấy vật tư với ID: ${materialId}`);
    }

    const existingSpec =
      await this.repository.findSpecificationByMaterialAndThickness(
        materialId,
        dto.thickness_mm,
      );
    if (existingSpec && !existingSpec.is_deleted) {
      throw new ConflictException(
        `Vật tư đã tồn tại quy cách độ dày ${dto.thickness_mm}mm`,
      );
    }

    const weight = dto.weight_per_sheet_kg ?? 0;

    const created = existingSpec
      ? await this.repository.updateSpecification(existingSpec.id, {
          weight_per_sheet_kg: weight,
          max_sheets_per_tray: dto.max_sheets_per_tray,
          note: dto.note?.trim() || null,
          is_deleted: false,
          updated_by: username,
        })
      : await this.repository.createSpecification({
          material_id: materialId,
          thickness_mm: dto.thickness_mm,
          weight_per_sheet_kg: weight,
          max_sheets_per_tray: dto.max_sheets_per_tray,
          note: dto.note?.trim() || null,
          created_by: username,
        });

    return {
      status: 'success',
      message: `Đã thêm quy cách độ dày ${dto.thickness_mm}mm cho vật tư`,
      data: created,
      elements: created,
    };
  }

  async updateSpecification(
    materialId: string,
    specId: string,
    dto: UpdateMaterialSpecificationDto,
    username?: string,
  ) {
    const spec = await this.repository.findSpecificationById(specId);
    if (!spec || spec.material_id !== materialId) {
      throw new NotFoundException(`Không tìm thấy quy cách với ID: ${specId}`);
    }

    if (dto.thickness_mm && dto.thickness_mm !== Number(spec.thickness_mm)) {
      const dup = await this.repository.findSpecificationByMaterialAndThickness(
        materialId,
        dto.thickness_mm,
      );
      if (dup && dup.id !== specId) {
        throw new ConflictException(
          `Vật tư đã có quy cách độ dày ${dto.thickness_mm}mm`,
        );
      }
    }

    const updated = await this.repository.updateSpecification(specId, {
      ...(dto.thickness_mm !== undefined && {
        thickness_mm: dto.thickness_mm,
      }),
      ...(dto.max_sheets_per_tray !== undefined && {
        max_sheets_per_tray: dto.max_sheets_per_tray,
      }),
      ...(dto.weight_per_sheet_kg !== undefined && {
        weight_per_sheet_kg: dto.weight_per_sheet_kg,
      }),
      ...(dto.note !== undefined && { note: dto.note?.trim() || null }),
      updated_by: username,
    });

    return {
      status: 'success',
      message: 'Cập nhật quy cách độ dày thành công',
      data: updated,
      elements: updated,
    };
  }

  async deleteSpecification(materialId: string, specId: string) {
    const spec = await this.repository.findSpecificationById(specId);
    if (!spec || spec.material_id !== materialId || spec.is_deleted) {
      throw new NotFoundException(`Không tìm thấy quy cách với ID: ${specId}`);
    }

    await this.repository.updateSpecification(specId, { is_deleted: true });

    return {
      status: 'success',
      message: 'Đã xóa quy cách độ dày',
    };
  }
}
