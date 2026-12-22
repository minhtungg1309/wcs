import {
  WAREHOUSE_REPOSITORY,
  type WarehouseRepository,
} from '../repositories/warehouse.repository.interface.js';
import { Inject, Injectable } from '@nestjs/common';

import { BulkTowerDto } from '../dto/warehouse-config.dto.js';
import { WarehouseCatalogService } from '../warehouses/warehouse-catalog.service.js';

@Injectable()
export class TowerService {
  constructor(
    @Inject(WAREHOUSE_REPOSITORY)
    private readonly repository: WarehouseRepository,
    @Inject(WarehouseCatalogService)
    private readonly catalog: WarehouseCatalogService,
  ) {}
  async findTowers(warehouseId: string) {
    const elements = await this.repository.findTowers(warehouseId);

    return {
      status: 'success',
      elements,
      total: elements.length,
    };
  }

  async bulkUpsertTowers(warehouseId: string, dto: BulkTowerDto) {
    await this.catalog.findWarehouseById(warehouseId);

    const towers = dto.towers || [];
    for (const t of towers) {
      if (t.id) {
        const existing = await this.repository.findTowerById(t);
        if (existing) {
          await this.repository.updateTower(t);
          continue;
        }
      }

      await this.repository.createTower(t, warehouseId);
    }

    return this.findTowers(warehouseId);
  }
}
