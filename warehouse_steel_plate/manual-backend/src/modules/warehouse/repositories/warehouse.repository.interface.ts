import type {
  TowerItemDto,
  NodeBulkItemDto,
} from '../dto/warehouse-config.dto.js';
import type {
  WarehouseRecord,
  TowerRecord,
  ZoneTypeRecord,
  ZoneRecord,
  DirectionGroupRecord,
  NodeRecord,
  LocationRecord,
} from '../../../shared/types/persistence-records.js';
import type {
  CreateWarehouseDto,
  UpdateWarehouseDto,
} from '../warehouses/warehouse.dto.js';
import type {
  UpdateSingleNodeDto,
} from '../dto/warehouse-config.dto.js';

export const WAREHOUSE_REPOSITORY = Symbol('WAREHOUSE_REPOSITORY');

export interface WarehouseRepository {
  findLocationWarehouse(id: string): Promise<string | null>;
  findWarehouses(): Promise<({ towers: TowerRecord[] } & WarehouseRecord)[]>;
  findWarehouseDetails(id: string): Promise<({ towers: TowerRecord[] } & WarehouseRecord) | null>;
  findWarehouseByCodeForCreate(
    dto: CreateWarehouseDto,
  ): Promise<WarehouseRecord | null>;
  createWarehouse(dto: CreateWarehouseDto): Promise<WarehouseRecord>;
  createInitialTower(created: WarehouseRecord, t: number): Promise<TowerRecord>;
  findWarehouseByCodeForUpdate(
    dto: UpdateWarehouseDto,
  ): Promise<WarehouseRecord | null>;
  updateWarehouse(
    id: string,
    dto: UpdateWarehouseDto,
  ): Promise<WarehouseRecord>;
  softDeleteWarehouse(id: string): Promise<WarehouseRecord>;
  findTowers(warehouseId: string): Promise<TowerRecord[]>;
  findTowerById(t: TowerItemDto): Promise<TowerRecord | null>;
  updateTower(t: TowerItemDto): Promise<TowerRecord>;
  createTower(t: TowerItemDto, warehouseId: string): Promise<TowerRecord>;
  findZoneTypes(): Promise<ZoneTypeRecord[]>;
  findZoneTypeById(id: string): Promise<ZoneTypeRecord | null>;
  findZoneTypeByCode(code: string): Promise<ZoneTypeRecord | null>;
  createZoneType(data: { code: string; name: string; image?: string; created_by?: string }): Promise<ZoneTypeRecord>;
  updateZoneType(id: string, data: { code?: string; name?: string; image?: string; updated_by?: string }): Promise<ZoneTypeRecord>;
  softDeleteZoneType(id: string, deleted_by?: string): Promise<ZoneTypeRecord>;
  countZonesByZoneTypeId(zone_type_id: string): Promise<number>;
  upsertZoneType(item: {
    code: string;
    name: string;
    image: string;
  }): Promise<ZoneTypeRecord>;
  findZones(
    where: any,
  ): Promise<
    ({ zone_type: ZoneTypeRecord | null; nodes: NodeRecord[] } & ZoneRecord)[]
  >;
  countNodes(where: object): Promise<number>;
  findNodes(where: object, skip: number, pageSize: number): Promise<({ zone: ZoneRecord | null } & NodeRecord)[]>;
  findDirectionGroupByMask(mask: string): Promise<DirectionGroupRecord | null>;
  createDirectionGroup(mask: string): Promise<DirectionGroupRecord>;
  updateNodeDirections(
    item: NodeBulkItemDto,
    dataToUpdate: any,
  ): Promise<NodeRecord>;
  clearLocationDirections(item: NodeBulkItemDto): Promise<{ count: number }>;
  updateNode(nodeId: string, dataToUpdate: any): Promise<NodeRecord>;
  syncLocationDirections(
    nodeId: string,
    dto: UpdateSingleNodeDto,
  ): Promise<{ count: number }>;
  countLocations(where: object): Promise<number>;
  findLocations(where: object, skip: number, limit: number): Promise<({ zone: ZoneRecord; node: NodeRecord } & LocationRecord)[]>;
  findActiveJobs(
    warehouseId: string,
  ): Promise<
    { from_location_id: string | null; to_location_id: string | null }[]
  >;
  updateLocation(
    id: string,
    data: {
      name?: string | undefined;
      code?: string | undefined;
      qrcode?: string | undefined;
      status?: number | undefined;
      is_occupied?: boolean | undefined;
    },
  ): Promise<LocationRecord>;
  syncNodeStatus(
    loc: LocationRecord,
    data: {
      name?: string | undefined;
      code?: string | undefined;
      qrcode?: string | undefined;
      status?: number | undefined;
      is_occupied?: boolean | undefined;
    },
  ): Promise<NodeRecord>;
}

