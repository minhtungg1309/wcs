import {
  WAREHOUSE_REPOSITORY,
  type WarehouseRepository,
} from '../repositories/warehouse.repository.interface.js';
import {
  Inject,
  Injectable,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';

import {
  CreateWarehouseDto,
  UpdateWarehouseDto,
} from './warehouse.dto.js';

@Injectable()
export class WarehouseCatalogService {
  constructor(
    @Inject(WAREHOUSE_REPOSITORY)
    private readonly repository: WarehouseRepository,
  ) {}
  async findAllWarehouses() {
    return this.repository.findWarehouses();
  }

  async findWarehouseById(id: string) {
    const wh = await this.repository.findWarehouseDetails(id);

    if (!wh || wh.is_deleted) {
      throw new NotFoundException('Kho không tồn tại');
    }
    return wh;
  }

  async createWarehouse(dto: CreateWarehouseDto) {
    const existing = await this.repository.findWarehouseByCodeForCreate(dto);
    if (existing && !existing.is_deleted) {
      throw new ConflictException(`Mã kho "${dto.code}" đã tồn tại`);
    }

    const created = await this.repository.createWarehouse(dto);

    // Auto-create default towers if specified
    const numTowers = created.number_tower ?? 0;
    for (let t = 1; t <= numTowers; t++) {
      await this.repository.createInitialTower(created, t);
    }

    return created;
  }

  async updateWarehouse(id: string, dto: UpdateWarehouseDto) {
    const existing = await this.findWarehouseById(id);
    if (dto.code && dto.code !== existing.code) {
      const duplicate = await this.repository.findWarehouseByCodeForUpdate(dto);
      if (duplicate && duplicate.id !== id) {
        throw new ConflictException('Mã kho đã tồn tại');
      }
    }
    return this.repository.updateWarehouse(id, dto);
  }

  async deleteWarehouse(id: string) {
    await this.findWarehouseById(id);
    return this.repository.softDeleteWarehouse(id);
  }
}

