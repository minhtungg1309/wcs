import {
  WAREHOUSE_REPOSITORY,
  type WarehouseRepository,
} from '../repositories/warehouse.repository.interface.js';
import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';

@Injectable()
export class LocationService {
  constructor(
    @Inject(WAREHOUSE_REPOSITORY)
    private readonly repository: WarehouseRepository,
    @Inject(EventEmitter2) private readonly eventEmitter: EventEmitter2,
  ) {}
  async findLocations(
    warehouseId: string,
    query?: { page?: number; limit?: number },
  ) {
    const page = query?.page ? Number(query.page) : 1;
    const limit = query?.limit ? Number(query.limit) : 1000;
    const skip = (page - 1) * limit;

    const where = {
      warehouse_id: warehouseId,
      is_deleted: false,
      OR: [
        { location_scope: 'TOWER', tower: { is_deleted: false } },
        { location_scope: 'FLOOR' },
      ],
    };

    const [total, rawElements, pendingJobs] = await Promise.all([
      this.repository.countLocations(where),
      this.repository.findLocations(where, skip, limit),
      this.repository.findActiveJobs(warehouseId),
    ]);

    const reservedLocationIds = new Set<string>();
    for (const job of pendingJobs) {
      if (job.to_location_id) reservedLocationIds.add(job.to_location_id);
      if (job.from_location_id) reservedLocationIds.add(job.from_location_id);
    }

    const elements = rawElements.map((loc) => ({
      ...loc,
      is_reserved: reservedLocationIds.has(loc.id),
    }));

    return {
      status: 'success',
      elements,
      total,
      page,
      limit,
    };
  }

  async updateLocation(
    id: string,
    data: {
      name?: string;
      code?: string;
      qrcode?: string;
      status?: number;
      is_occupied?: boolean;
    },
  ) {
    if (data.is_occupied !== undefined) {
      throw new BadRequestException(
        'Không thể sửa trực tiếp trạng thái chứa hàng của ô. Trạng thái ô được tự động cập nhật qua lệnh Nhập/Xuất kho.',
      );
    }

    const loc = await this.repository.updateLocation(id, data);

    if (data.name !== undefined && loc.node_id) {
      await this.repository.syncNodeStatus(loc, data);
    }

    const warehouse_id = await this.repository.findLocationWarehouse(id);
    this.eventEmitter.emit('location.status.updated', {
      warehouse_id,
      location_id: loc.id,
      code: loc.code,
      name: loc.name,
      status: loc.status,
      is_occupied: loc.is_occupied,
    });

    return loc;
  }
}
