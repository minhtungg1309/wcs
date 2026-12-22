import { Inject, Injectable } from '@nestjs/common';
import { readDirections } from '../nodes/node-directions.js';
import {
  WAREHOUSE_REPOSITORY,
  type WarehouseRepository,
} from '../repositories/warehouse.repository.interface.js';

@Injectable()
export class ZoneService {
  constructor(
    @Inject(WAREHOUSE_REPOSITORY)
    private readonly repository: WarehouseRepository,
  ) {}

  async findZones(warehouseId: string) {
    const where = { warehouse_id: warehouseId, is_deleted: false };

    const zones = await this.repository.findZones(where);

    const elements = zones.map((z) => ({
      id: z.id,
      name: z.name,
      code: z.code,
      warehouse_id: z.warehouse_id,
      zone_scope: z.zone_scope,
      tower_id: z.tower_id,
      description: z.description,
      zone_type_id: z.zone_type_id,
      zone_type_code: z.zone_type?.code || '',
      zone_type_name: z.zone_type?.name || '',
      nodes: z.nodes.map((n) => ({
        id: n.id,
        code: n.code,
        name: n.name,
        x: n.x,
        y: n.y,
        qrcode: n.qrcode || '',
        ...readDirections(n.direction_group?.neighbor_mask),
        node_type: n.node_type,
        point_type: n.point_type,
        tower_id: n.tower_id,
        side_code: n.side_code,
        level_number: n.level_number,
        zone_id: n.zone_id,
        is_storage: n.is_storage,
      })),
    }));

    return {
      status: 'success',
      elements,
      total: elements.length,
    };
  }
}
