import { readDirections, directionMask } from './node-directions.js';
import {
  WAREHOUSE_REPOSITORY,
  type WarehouseRepository,
} from '../repositories/warehouse.repository.interface.js';
import { Inject, Injectable } from '@nestjs/common';

import {
  BulkUpdateNodeQrDto,
  UpdateSingleNodeDto,
} from '../dto/warehouse-config.dto.js';

@Injectable()
export class NodeService {
  constructor(
    @Inject(WAREHOUSE_REPOSITORY)
    private readonly repository: WarehouseRepository,
  ) {}
  async findNodes(
    warehouseId: string,
    query?: { page?: number; pagesize?: number },
  ) {
    const page = query?.page ? Number(query.page) : 1;
    const pageSize = query?.pagesize ? Number(query.pagesize) : 2000;
    const skip = (page - 1) * pageSize;

    const where = {
      warehouse_id: warehouseId,
      is_deleted: false,
    };

    const [total, nodes] = await Promise.all([
      this.repository.countNodes(where),
      this.repository.findNodes(where, skip, pageSize),
    ]);

    const elements = nodes.map((n) => ({
      id: n.id,
      code: n.code,
      name: n.name,
      value: n.value,
      direction_group_id: n.direction_group_id,
      x: n.x,
      y: n.y,
      qrcode: n.qrcode || '',
      ...readDirections(n.direction_group?.neighbor_mask),
      tower_id: n.tower_id,
      node_type: n.node_type,
      point_type: n.point_type,
      side_code: n.side_code,
      level_number: n.level_number,
      zone_id: n.zone_id,
      is_storage: n.is_storage,
    }));

    return {
      status: 'success',
      elements,
      total,
      page,
      pagesize: pageSize,
    };
  }

  async bulkUpdateNodesQrDirections(
    warehouseId: string,
    dto: BulkUpdateNodeQrDto,
  ) {
    let dirGroupId: string | null = null;

    if (dto.directions && dto.directions.length > 0) {
      const mask = directionMask(dto.directions);
      let group = await this.repository.findDirectionGroupByMask(mask);
      if (!group) {
        group = await this.repository.createDirectionGroup(mask);
      }
      dirGroupId = group.id;
    }

    const items = dto.items || [];
    for (const item of items) {
      const dataToUpdate: any = {};
      if (item.qrcode !== undefined) {
        dataToUpdate.qrcode = item.qrcode;
      }
      if (dirGroupId) {
        dataToUpdate.direction_group_id = dirGroupId;
      }

      if (Object.keys(dataToUpdate).length > 0) {
        await this.repository.updateNodeDirections(item, dataToUpdate);

        // Also sync qrcode to associated location
        if (item.qrcode !== undefined) {
          await this.repository.clearLocationDirections(item);
        }
      }
    }

    return { status: 'success', success: true };
  }

  async updateSingleNode(
    warehouseId: string,
    nodeId: string,
    dto: UpdateSingleNodeDto,
  ) {
    const dataToUpdate: any = {};

    if (dto.name !== undefined) dataToUpdate.name = dto.name;
    if (dto.code !== undefined) dataToUpdate.code = dto.code;
    if (dto.qrcode !== undefined) dataToUpdate.qrcode = dto.qrcode;

    if (dto.directions && dto.directions.length > 0) {
      const mask = directionMask(dto.directions);
      let group = await this.repository.findDirectionGroupByMask(mask);
      if (!group) {
        group = await this.repository.createDirectionGroup(mask);
      }
      dataToUpdate.direction_group_id = group.id;
    }

    const updated = await this.repository.updateNode(nodeId, dataToUpdate);

    if (
      dto.qrcode !== undefined ||
      dto.name !== undefined ||
      dto.code !== undefined
    ) {
      await this.repository.syncLocationDirections(nodeId, dto);
    }

    return { status: 'success', elements: updated };
  }
}
