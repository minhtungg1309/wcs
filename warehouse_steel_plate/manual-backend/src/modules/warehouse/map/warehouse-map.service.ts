import { TowerMapRepository } from './tower-map.repository.js';
import {
  WAREHOUSE_REPOSITORY,
  type WarehouseRepository,
} from '../repositories/warehouse.repository.interface.js';
import { Inject, Injectable, Optional } from '@nestjs/common';

import { WarehouseCatalogService } from '../warehouses/warehouse-catalog.service.js';

@Injectable()
export class WarehouseMapService {
  constructor(
    @Inject(WAREHOUSE_REPOSITORY)
    private readonly repository: WarehouseRepository,
    @Inject(WarehouseCatalogService)
    private readonly catalog: WarehouseCatalogService,
    @Optional() @Inject(TowerMapRepository) private readonly towerMap?: TowerMapRepository,
  ) {}
  async getWarehouseMap(warehouseId: string) {
    const warehouse = await this.catalog.findWarehouseById(warehouseId);

    if (this.towerMap) {
      return { warehouse, ...(await this.towerMap.read(warehouseId)) };
    }

    throw new Error('Kho chưa cấu hình mặt cắt dọc tower.');
  }
}
