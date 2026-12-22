import {
  Inject,
  Injectable,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import {
  MATERIAL_GRADE_REPOSITORY,
  type MaterialGradeRepository,
} from '../repositories/material-grade.repository.interface.js';
import {
  CreateMaterialGradeDto,
  UpdateMaterialGradeDto,
  QueryMaterialGradeDto,
} from '../dto/material-grade.dto.js';

@Injectable()
export class MaterialGradeService {
  constructor(
    @Inject(MATERIAL_GRADE_REPOSITORY)
    private readonly repository: MaterialGradeRepository,
  ) {}

  async findAll(query: QueryMaterialGradeDto) {
    const page = query.page ? Number(query.page) : 1;
    const limit = query.limit ? Number(query.limit) : 20;
    const skip = (page - 1) * limit;

    const filter = {
      search: query.search,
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
    const grade = await this.repository.findById(id);
    if (!grade) {
      throw new NotFoundException(`Không tìm thấy vật liệu với ID: ${id}`);
    }
    return {
      status: 'success',
      elements: grade,
      data: grade,
    };
  }

  async create(dto: CreateMaterialGradeDto, username?: string) {
    const code = dto.code.trim().toUpperCase();
    const existing = await this.repository.findByCode(code);
    if (existing) {
      throw new ConflictException(`Mã vật liệu "${code}" đã tồn tại`);
    }

    const created = await this.repository.create({
      code,
      name: dto.name?.trim(),
      description: dto.description?.trim(),
      created_by: username,
    });

    return {
      status: 'success',
      message: 'Tạo vật liệu thành công',
      data: created,
      elements: created,
    };
  }

  async update(id: string, dto: UpdateMaterialGradeDto, username?: string) {
    const existing = await this.repository.findById(id);
    if (!existing) {
      throw new NotFoundException(`Không tìm thấy vật liệu với ID: ${id}`);
    }

    if (dto.code && dto.code.trim().toUpperCase() !== existing.code) {
      const code = dto.code.trim().toUpperCase();
      const duplicate = await this.repository.findByCode(code);
      if (duplicate && duplicate.id !== id) {
        throw new ConflictException(`Mã vật liệu "${code}" đã tồn tại`);
      }
    }

    const updated = await this.repository.update(id, {
      ...(dto.code && { code: dto.code.trim().toUpperCase() }),
      ...(dto.name !== undefined && { name: dto.name.trim() }),
      ...(dto.description !== undefined && {
        description: dto.description?.trim(),
      }),
      updated_by: username,
    });

    return {
      status: 'success',
      message: 'Cập nhật vật liệu thành công',
      data: updated,
      elements: updated,
    };
  }

  async delete(id: string) {
    const existing = await this.repository.findById(id);
    if (!existing) {
      throw new NotFoundException(`Không tìm thấy vật liệu với ID: ${id}`);
    }

    const countMaterials = await this.repository.countMaterialsUsingGrade(id);
    if (countMaterials > 0) {
      throw new ConflictException(
        `Không thể xóa vật liệu "${existing.code}" vì đang có ${countMaterials} vật tư liên kết`,
      );
    }

    await this.repository.delete(id);

    return {
      status: 'success',
      message: `Đã xóa vật liệu "${existing.code}"`,
    };
  }
}
