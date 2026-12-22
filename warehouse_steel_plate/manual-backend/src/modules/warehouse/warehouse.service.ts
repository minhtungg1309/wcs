import { Inject, Injectable } from '@nestjs/common';
import { WarehouseCatalogService } from './warehouses/warehouse-catalog.service.js';
import { TowerService } from './towers/tower.service.js';
import { ZoneService } from './zones/zone.service.js';
import { ZoneTypeService } from './zone-types/zone-type.service.js';
import { NodeService } from './nodes/node.service.js';
import { LocationService } from './locations/location.service.js';
import { WarehouseMapService } from './map/warehouse-map.service.js';

/** Public facade; business rules live in the focused warehouse services. */
@Injectable()
export class WarehouseService {
  constructor(
    @Inject(WarehouseCatalogService)
    private readonly catalog: WarehouseCatalogService,
    @Inject(TowerService) private readonly tower: TowerService,
    @Inject(ZoneService) private readonly zone: ZoneService,
    @Inject(ZoneTypeService) private readonly zoneType: ZoneTypeService,
    @Inject(NodeService) private readonly node: NodeService,
    @Inject(LocationService) private readonly location: LocationService,
    @Inject(WarehouseMapService) private readonly map: WarehouseMapService,
  ) {}
  findAllWarehouses(
    ...args: Parameters<WarehouseCatalogService['findAllWarehouses']>
  ) {
    return this.catalog.findAllWarehouses(...args);
  }
  findWarehouseById(
    ...args: Parameters<WarehouseCatalogService['findWarehouseById']>
  ) {
    return this.catalog.findWarehouseById(...args);
  }
  createWarehouse(
    ...args: Parameters<WarehouseCatalogService['createWarehouse']>
  ) {
    return this.catalog.createWarehouse(...args);
  }
  updateWarehouse(
    ...args: Parameters<WarehouseCatalogService['updateWarehouse']>
  ) {
    return this.catalog.updateWarehouse(...args);
  }
  deleteWarehouse(
    ...args: Parameters<WarehouseCatalogService['deleteWarehouse']>
  ) {
    return this.catalog.deleteWarehouse(...args);
  }
  findTowers(...args: Parameters<TowerService['findTowers']>) {
    return this.tower.findTowers(...args);
  }
  bulkUpsertTowers(...args: Parameters<TowerService['bulkUpsertTowers']>) {
    return this.tower.bulkUpsertTowers(...args);
  }
  findZoneTypes(...args: Parameters<ZoneTypeService['findZoneTypes']>) {
    return this.zoneType.findZoneTypes(...args);
  }
  findZoneTypeById(...args: Parameters<ZoneTypeService['findZoneTypeById']>) {
    return this.zoneType.findZoneTypeById(...args);
  }
  createZoneType(...args: Parameters<ZoneTypeService['createZoneType']>) {
    return this.zoneType.createZoneType(...args);
  }
  updateZoneType(...args: Parameters<ZoneTypeService['updateZoneType']>) {
    return this.zoneType.updateZoneType(...args);
  }
  deleteZoneType(...args: Parameters<ZoneTypeService['deleteZoneType']>) {
    return this.zoneType.deleteZoneType(...args);
  }
  findZones(...args: Parameters<ZoneService['findZones']>) {
    return this.zone.findZones(...args);
  }
  findNodes(...args: Parameters<NodeService['findNodes']>) {
    return this.node.findNodes(...args);
  }
  bulkUpdateNodesQrDirections(
    ...args: Parameters<NodeService['bulkUpdateNodesQrDirections']>
  ) {
    return this.node.bulkUpdateNodesQrDirections(...args);
  }
  updateSingleNode(...args: Parameters<NodeService['updateSingleNode']>) {
    return this.node.updateSingleNode(...args);
  }
  findLocations(...args: Parameters<LocationService['findLocations']>) {
    return this.location.findLocations(...args);
  }
  updateLocation(...args: Parameters<LocationService['updateLocation']>) {
    return this.location.updateLocation(...args);
  }
  getWarehouseMap(...args: Parameters<WarehouseMapService['getWarehouseMap']>) {
    return this.map.getWarehouseMap(...args);
  }
}

