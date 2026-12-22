import type {
  TowerItemDto,
  NodeBulkItemDto,
} from '../dto/warehouse-config.dto.js';
import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../database/prisma.service.js';
import type { WarehouseRepository } from './warehouse.repository.interface.js';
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

@Injectable()
export class PrismaWarehouseRepository implements WarehouseRepository {
  async findLocationWarehouse(id: string): Promise<string | null> {
    const location = await this.prisma.location.findUnique({
      where: { id },
      select: { warehouse_id: true },
    });
    return location?.warehouse_id ?? null;
  }

  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}
  async findWarehouses(): Promise<({ towers: TowerRecord[] } & WarehouseRecord)[]> {
    return this.prisma.warehouse.findMany({ where: { is_deleted: false }, include: { towers: { where: { is_deleted: false } } }, orderBy: { created_at: 'desc' } });
  }
  async findWarehouseDetails(id: string): Promise<({ towers: TowerRecord[] } & WarehouseRecord) | null> {
    return this.prisma.warehouse.findUnique({ where: { id }, include: { towers: { where: { is_deleted: false } } } });
  }
  async findWarehouseByCodeForCreate(
    dto: CreateWarehouseDto,
  ): Promise<WarehouseRecord | null> {
    return this.prisma.warehouse.findUnique({ where: { code: dto.code } });
  }

  async createWarehouse(dto: CreateWarehouseDto): Promise<WarehouseRecord> {
    return this.prisma.warehouse.create({
      data: {
        code: dto.code,
        name: dto.name,
        warehouse_type: dto.warehouse_type || 'MANUAL',
        number_tower: dto.number_tower ?? 0,
        total_position: dto.total_position ?? 0,
      },
    });
  }

  async createInitialTower(
    created: WarehouseRecord,
    t: number,
  ): Promise<TowerRecord> {
    return this.prisma.tower.create({
      data: {
        warehouse_id: created.id,
        code: `M${t}`,
        name: `Module ${t}`,
        tower_order: t,
      },
    });
  }

  async findWarehouseByCodeForUpdate(
    dto: UpdateWarehouseDto,
  ): Promise<WarehouseRecord | null> {
    return this.prisma.warehouse.findUnique({
      where: { code: dto.code },
    });
  }

  async updateWarehouse(
    id: string,
    dto: UpdateWarehouseDto,
  ): Promise<WarehouseRecord> {
    return this.prisma.warehouse.update({
      where: { id },
      data: dto,
    });
  }

  async softDeleteWarehouse(id: string): Promise<WarehouseRecord> {
    return this.prisma.warehouse.update({
      where: { id },
      data: { is_deleted: true },
    });
  }

  async findTowers(warehouseId: string): Promise<TowerRecord[]> {
    return this.prisma.tower.findMany({
      where: { warehouse_id: warehouseId, is_deleted: false },
      orderBy: { tower_order: 'asc' },
    });
  }

  async findTowerById(t: TowerItemDto): Promise<TowerRecord | null> {
    return this.prisma.tower.findUnique({ where: { id: t.id } });
  }

  async updateTower(t: TowerItemDto): Promise<TowerRecord> {
    return this.prisma.tower.update({
      where: { id: t.id },
      data: {
        name: t.name,
        code: t.code,
        ...(t.tower_order !== undefined ? { tower_order: t.tower_order } : {}),
        ...(t.status !== undefined ? { status: t.status } : {}),
        ...(t.plc_ip_address !== undefined ? { plc_ip_address: t.plc_ip_address } : {}),
        ...(t.max_capacity_kg !== undefined ? { max_capacity_kg: t.max_capacity_kg } : {}),
        is_deleted: false,
      },
    });
  }

  async createTower(
    t: TowerItemDto,
    warehouseId: string,
  ): Promise<TowerRecord> {
    return this.prisma.tower.create({
      data: {
        ...(t.id ? { id: t.id } : {}),
        warehouse_id: warehouseId,
        name: t.name,
        code: t.code,
        ...(t.tower_order !== undefined ? { tower_order: t.tower_order } : {}),
        ...(t.status !== undefined ? { status: t.status } : {}),
        ...(t.plc_ip_address !== undefined ? { plc_ip_address: t.plc_ip_address } : {}),
        ...(t.max_capacity_kg !== undefined ? { max_capacity_kg: t.max_capacity_kg } : {}),
      },
    });
  }

  async findZoneTypes(): Promise<ZoneTypeRecord[]> {
    return this.prisma.zone_type.findMany({
      orderBy: { code: 'asc' },
    });
  }

  async findZoneTypeById(id: string): Promise<ZoneTypeRecord | null> {
    return this.prisma.zone_type.findUnique({
      where: { id },
    });
  }

  async findZoneTypeByCode(code: string): Promise<ZoneTypeRecord | null> {
    return this.prisma.zone_type.findUnique({
      where: { code },
    });
  }

  async createZoneType(data: { code: string; name: string; image?: string; created_by?: string }): Promise<ZoneTypeRecord> {
    return this.prisma.zone_type.create({
      data: {
        code: data.code,
        name: data.name,
        image: data.image,
        created_by: data.created_by,
      },
    });
  }

  async updateZoneType(id: string, data: { code?: string; name?: string; image?: string; updated_by?: string }): Promise<ZoneTypeRecord> {
    return this.prisma.zone_type.update({
      where: { id },
      data: {
        code: data.code,
        name: data.name,
        image: data.image,
        updated_by: data.updated_by,
      },
    });
  }

  async softDeleteZoneType(id: string, _deleted_by?: string): Promise<ZoneTypeRecord> {
    return this.prisma.zone_type.delete({
      where: { id },
    });
  }

  async countZonesByZoneTypeId(zone_type_id: string): Promise<number> {
    return this.prisma.zone.count({
      where: { zone_type_id },
    });
  }

  async upsertZoneType(item: {
    code: string;
    name: string;
    image: string;
  }): Promise<ZoneTypeRecord> {
    return this.prisma.zone_type.upsert({
      where: { code: item.code },
      update: { name: item.name, image: item.image },
      create: { code: item.code, name: item.name, image: item.image },
    });
  }

  async findZones(
    where: any,
  ): Promise<
    ({ zone_type: ZoneTypeRecord | null; nodes: NodeRecord[] } & ZoneRecord)[]
  > {
    return this.prisma.zone.findMany({
      where,
      include: {
        zone_type: true,
        nodes: {
          where: { is_deleted: false },
          include: { direction_group: true },
        },
      },
      orderBy: { created_at: 'asc' },
    });
  }

  async countNodes(where: import('../../../generated/prisma-client/index.js').Prisma.NodeWhereInput): Promise<number> {
    return this.prisma.node.count({ where });
  }

  async findNodes(
    where: import('../../../generated/prisma-client/index.js').Prisma.NodeWhereInput,
    skip: number,
    pageSize: number,
  ): Promise<({ zone: ZoneRecord | null } & NodeRecord)[]> {
    return this.prisma.node.findMany({
      where,
      skip,
      take: pageSize,
      include: {
        zone: true,
        direction_group: true,
      },
      orderBy: [{ y: 'asc' }, { x: 'asc' }],
    });
  }

  async findDirectionGroupByMask(
    mask: string,
  ): Promise<DirectionGroupRecord | null> {
    return this.prisma.direction_group.findFirst({
      where: { neighbor_mask: mask },
    });
  }

  async createDirectionGroup(mask: string): Promise<DirectionGroupRecord> {
    return this.prisma.direction_group.create({
      data: {
        code: `DIR-${mask}`,
        name: `Hướng ${mask}`,
        neighbor_mask: mask,
      },
    });
  }

  async updateNodeDirections(
    item: NodeBulkItemDto,
    dataToUpdate: any,
  ): Promise<NodeRecord> {
    return this.prisma.node.update({
      where: { id: item.node_id },
      data: dataToUpdate,
    });
  }

  async clearLocationDirections(
    item: NodeBulkItemDto,
  ): Promise<{ count: number }> {
    return this.prisma.location.updateMany({
      where: { node_id: item.node_id },
      data: { qrcode: item.qrcode },
    });
  }

  async updateNode(nodeId: string, dataToUpdate: any): Promise<NodeRecord> {
    return this.prisma.node.update({
      where: { id: nodeId },
      data: dataToUpdate,
    });
  }

  async syncLocationDirections(
    nodeId: string,
    dto: UpdateSingleNodeDto,
  ): Promise<{ count: number }> {
    return this.prisma.location.updateMany({
      where: { node_id: nodeId },
      data: {
        ...(dto.qrcode !== undefined ? { qrcode: dto.qrcode } : {}),
        ...(dto.code !== undefined ? { code: dto.code } : {}),
        ...(dto.name !== undefined ? { name: dto.name } : {}),
      },
    });
  }

  async countLocations(where: import('../../../generated/prisma-client/index.js').Prisma.LocationWhereInput): Promise<number> {
    return this.prisma.location.count({ where });
  }

  async findLocations(
    where: import('../../../generated/prisma-client/index.js').Prisma.LocationWhereInput,
    skip: number,
    limit: number,
  ): Promise<({ zone: ZoneRecord; node: NodeRecord } & LocationRecord)[]> {
    return this.prisma.location.findMany({
      where,
      skip,
      take: limit,
      include: {
        zone: true,
        node: true,
        tray: true,
      },
      orderBy: { code: 'asc' },
    });
  }

  async findActiveJobs(
    warehouseId: string,
  ): Promise<
    { from_location_id: string | null; to_location_id: string | null }[]
  > {
    return this.prisma.job.findMany({
      where: {
        warehouse_id: warehouseId,
        status: { in: ['PENDING', 'RUNNING'] },
      },
      select: {
        to_location_id: true,
        from_location_id: true,
      },
    });
  }

  async updateLocation(
    id: string,
    data: {
      name?: string | undefined;
      code?: string | undefined;
      qrcode?: string | undefined;
      status?: number | undefined;
      is_occupied?: boolean | undefined;
    },
  ): Promise<LocationRecord> {
    if (data.is_occupied !== undefined) {
      throw new BadRequestException(
        'Không thể sửa trực tiếp trạng thái chứa hàng của ô. Trạng thái ô được tự động cập nhật qua lệnh Nhập/Xuất kho.',
      );
    }
    return this.prisma.location.update({
      where: { id },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.code !== undefined ? { code: data.code } : {}),
        ...(data.qrcode !== undefined ? { qrcode: data.qrcode } : {}),
        ...(data.status !== undefined ? { status: data.status } : {}),
      },
    });
  }

  async syncNodeStatus(
    loc: LocationRecord,
    data: {
      name?: string | undefined;
      code?: string | undefined;
      qrcode?: string | undefined;
      status?: number | undefined;
      is_occupied?: boolean | undefined;
    },
  ): Promise<NodeRecord> {
    return this.prisma.node.update({
      where: { id: loc.node_id },
      data: { name: data.name },
    });
  }
}

