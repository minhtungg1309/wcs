import { TowerMapController } from './map/tower-map.controller.js';
import { TowerMapRepository } from './map/tower-map.repository.js';
import { WarehouseCatalogService } from './warehouses/warehouse-catalog.service.js';
import { TowerService } from './towers/tower.service.js';
import { ZoneService } from './zones/zone.service.js';
import { ZoneTypeService } from './zone-types/zone-type.service.js';
import { NodeService } from './nodes/node.service.js';
import { LocationService } from './locations/location.service.js';
import { WarehouseMapService } from './map/warehouse-map.service.js';
import { PrismaModule } from '../../database/prisma.module.js';
import { WAREHOUSE_REPOSITORY } from './repositories/warehouse.repository.interface.js';
import { PrismaWarehouseRepository } from './repositories/prisma-warehouse.repository.js';
import { Module } from '@nestjs/common';
import { WarehouseService } from './warehouse.service.js';
import { WarehouseController } from './warehouses/warehouse.controller.js';
import { TowerController } from './towers/tower.controller.js';
import { ZoneController } from './zones/zone.controller.js';
import { NodeController } from './nodes/node.controller.js';
import { LocationController } from './locations/location.controller.js';
import { ZoneTypeController } from './zone-types/zone-type.controller.js';
import { LogicalMapController } from './logical-map/logical-map.controller.js';
import { LogicalMapService } from './logical-map/logical-map.service.js';

@Module({
  imports: [PrismaModule],
  controllers: [
    TowerMapController,
    WarehouseController,
    TowerController,
    ZoneController,
    NodeController,
    LocationController,
    ZoneTypeController,
    LogicalMapController,
  ],
  providers: [
    TowerMapRepository,
    WarehouseCatalogService,
    TowerService,
    ZoneService,
    ZoneTypeService,
    NodeService,
    LocationService,
    WarehouseMapService,
    LogicalMapService,
    { provide: WAREHOUSE_REPOSITORY, useClass: PrismaWarehouseRepository },
    WarehouseService,
  ],
  exports: [WarehouseService, WAREHOUSE_REPOSITORY],
})
export class WarehouseModule {}
