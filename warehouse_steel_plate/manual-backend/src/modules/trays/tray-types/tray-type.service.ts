import {
  Inject,
  Injectable,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import {
  TRAY_TYPE_REPOSITORY,
  type TrayTypeRepository,
} from './repositories/tray-type.repository.interface.js';
import {
  CreateTrayTypeDto,
  UpdateTrayTypeDto,
  QueryTrayTypeDto,
} from './tray-type.dto.js';

@Injectable()
export class TrayTypeService {
  constructor(
    @Inject(TRAY_TYPE_REPOSITORY)
    private readonly repository: TrayTypeRepository,
  ) {}

  async findAll(query: QueryTrayTypeDto) {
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
    const trayType = await this.repository.findById(id);
    if (!trayType) {
      throw new NotFoundException(`Không tìm thấy loại khay với ID: ${id}`);
    }
    return {
      status: 'success',
      elements: trayType,
      data: trayType,
    };
  }

  async create(dto: CreateTrayTypeDto) {
    const code = dto.code.trim().toUpperCase();
    const existing = await this.repository.findByCode(code);
    if (existing) {
      throw new ConflictException(`Mã loại khay "${code}" đã tồn tại`);
    }

    const created = await this.repository.create({
      code,
      name: dto.name.trim(),
      width_mm: dto.width_mm,
      length_mm: dto.length_mm,
      tare_weight_kg: dto.tare_weight_kg ?? 450.0,
      max_payload_kg: dto.max_payload_kg ?? 3000.0,
    });

    return {
      status: 'success',
      message: 'Tạo loại khay thành công',
      data: created,
      elements: created,
    };
  }

  async update(id: string, dto: UpdateTrayTypeDto) {
    const existing = await this.repository.findById(id);
    if (!existing) {
      throw new NotFoundException(`Không tìm thấy loại khay với ID: ${id}`);
    }

    if (dto.code && dto.code.trim().toUpperCase() !== existing.code) {
      const code = dto.code.trim().toUpperCase();
      const duplicate = await this.repository.findByCode(code);
      if (duplicate && duplicate.id !== id) {
        throw new ConflictException(`Mã loại khay "${code}" đã tồn tại`);
      }
    }

    const updated = await this.repository.update(id, {
      ...(dto.code && { code: dto.code.trim().toUpperCase() }),
      ...(dto.name && { name: dto.name.trim() }),
      ...(dto.width_mm !== undefined && { width_mm: dto.width_mm }),
      ...(dto.length_mm !== undefined && { length_mm: dto.length_mm }),
      ...(dto.tare_weight_kg !== undefined && {
        tare_weight_kg: dto.tare_weight_kg,
      }),
      ...(dto.max_payload_kg !== undefined && {
        max_payload_kg: dto.max_payload_kg,
      }),
    });

    return {
      status: 'success',
      message: 'Cập nhật loại khay thành công',
      data: updated,
      elements: updated,
    };
  }

  async delete(id: string) {
    const existing = await this.repository.findById(id);
    if (!existing) {
      throw new NotFoundException(`Không tìm thấy loại khay với ID: ${id}`);
    }

    const trayCount = await this.repository.countTraysUsingType(id);
    if (trayCount > 0) {
      throw new ConflictException(
        `Không thể xóa loại khay "${existing.code}" vì đang có ${trayCount} khay sử dụng`,
      );
    }

    await this.repository.delete(id);

    return {
      status: 'success',
      message: `Đã xóa loại khay "${existing.code}"`,
    };
  }
}
