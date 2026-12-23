import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  WAREHOUSE_REPOSITORY,
  type WarehouseRepository,
} from '../repositories/warehouse.repository.interface.js';
import { CreateZoneTypeDto, UpdateZoneTypeDto } from './zone-type.dto.js';

const SYSTEM_ZONE_TYPE_CODES = new Set([
  'STORAGE',
  'INOUT',
  'INBOUND',
  'OUTBOUND',
  'WAITING',
  'CHARGING',
  'MOVING',
  'LIFTER',
  'BUFFER',
]);

@Injectable()
export class ZoneTypeService {
  constructor(
    @Inject(WAREHOUSE_REPOSITORY)
    private readonly repository: WarehouseRepository,
  ) {}

  async findZoneTypes(query?: { search?: string }) {
    let zoneTypes = await this.repository.findZoneTypes();

    if (zoneTypes.length === 0) {
      const defaults = [
        { code: 'STORAGE', name: 'Khu vực lưu trữ', image: 'storage' },
        { code: 'INOUT', name: 'Khu vực nhập/xuất hàng', image: 'inout' },
        { code: 'INBOUND', name: 'Khu vực nhập hàng', image: 'inbound' },
        { code: 'OUTBOUND', name: 'Khu vực xuất hàng', image: 'outbound' },
        { code: 'WAITING', name: 'Khu vực chờ', image: 'waiting' },
        { code: 'CHARGING', name: 'Khu vực sạc', image: 'charging' },
        { code: 'MOVING', name: 'Đường đi', image: 'moving' },
        { code: 'LIFTER', name: 'Thang nâng', image: 'lifter' },
        { code: 'BUFFER', name: 'Khu vực đệm', image: 'buffer' },
      ];

      for (const item of defaults) {
        await this.repository.upsertZoneType(item);
      }

      zoneTypes = await this.repository.findZoneTypes();
    }

    if (query?.search) {
      const search = query.search.toLowerCase();
      zoneTypes = zoneTypes.filter(
        (zt) =>
          zt.name.toLowerCase().includes(search) ||
          zt.code.toLowerCase().includes(search),
      );
    }

    return {
      status: 'success',
      elements: zoneTypes,
      total: zoneTypes.length,
    };
  }

  async findZoneTypeById(id: string) {
    const zoneType = await this.repository.findZoneTypeById(id);
    if (!zoneType) {
      throw new NotFoundException(`Loại khu vực với ID "${id}" không tồn tại`);
    }
    return zoneType;
  }

  async createZoneType(dto: CreateZoneTypeDto, actorId?: string) {
    const existing = await this.repository.findZoneTypeByCode(dto.code);
    if (existing) {
      throw new ConflictException(`Mã loại khu vực "${dto.code}" đã tồn tại`);
    }

    const created = await this.repository.createZoneType({
      code: dto.code.trim().toUpperCase(),
      name: dto.name.trim(),
      image: dto.image?.trim() || dto.description?.trim(),
      created_by: actorId,
    });

    return {
      status: 'success',
      data: created,
    };
  }

  async updateZoneType(id: string, dto: UpdateZoneTypeDto, actorId?: string) {
    const existing = await this.findZoneTypeById(id);
    const existingCode = existing.code.trim().toUpperCase();
    const nextCode = dto.code ? dto.code.trim().toUpperCase() : undefined;

    if (nextCode && nextCode !== existingCode) {
      if (SYSTEM_ZONE_TYPE_CODES.has(existingCode)) {
        throw new BadRequestException(
          `Không thể đổi mã của loại khu vực hệ thống "${existingCode}". Bạn chỉ có thể sửa tên hoặc biểu tượng.`,
        );
      }
      const duplicate = await this.repository.findZoneTypeByCode(nextCode);
      if (duplicate && duplicate.id !== id) {
        throw new ConflictException(`Mã loại khu vực "${nextCode}" đã tồn tại`);
      }
    }

    const updated = await this.repository.updateZoneType(id, {
      code: nextCode,
      name: dto.name ? dto.name.trim() : undefined,
      image: dto.image !== undefined ? dto.image?.trim() : dto.description?.trim(),
      updated_by: actorId,
    });

    return {
      status: 'success',
      data: updated,
    };
  }

  async deleteZoneType(id: string, actorId?: string) {
    const existing = await this.findZoneTypeById(id);
    const existingCode = existing.code.trim().toUpperCase();
    if (SYSTEM_ZONE_TYPE_CODES.has(existingCode)) {
      throw new BadRequestException(
        `Không thể xóa loại khu vực hệ thống "${existingCode}".`,
      );
    }

    // Kiểm tra xem có zone nào đang dùng loại khu vực này không
    const count = await this.repository.countZonesByZoneTypeId(id);
    if (count > 0) {
      throw new BadRequestException(
        `Không thể xóa loại khu vực này vì đang được sử dụng bởi ${count} khu vực trong kho`,
      );
    }

    await this.repository.softDeleteZoneType(id, actorId);

    return {
      status: 'success',
      message: 'Xóa loại khu vực thành công',
    };
  }
}
