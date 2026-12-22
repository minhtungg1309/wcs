import { Inject, Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { PrismaJobRepository } from '../repositories/prisma-job.repository.js';
import { TrayMovementService } from './tray-movement.service.js';

@Injectable()
export class JobService {
  constructor(
    @Inject(PrismaJobRepository)
    private readonly repository: PrismaJobRepository,
    @Inject(EventEmitter2) private readonly events: EventEmitter2,
    @Inject(TrayMovementService) private readonly movements: TrayMovementService,
  ) {}

  async list(
    warehouseId: string,
    search: string,
    page: number,
    limit: number,
    jobType?: 'INBOUND' | 'OUTBOUND' | 'TRANSFER',
  ) {
    const safePage = Math.min(Math.max(page, 1), 100000);
    const safeLimit = Math.min(Math.max(limit, 1), 100);
    const { data, total } = await this.repository.list(
      warehouseId,
      search.trim().slice(0, 255),
      safePage,
      safeLimit,
      jobType,
    );
    return { status: 'success', data, total, page: safePage, limit: safeLimit };
  }

  async getById(warehouseId: string, id: string) {
    const job = await this.repository.getById(warehouseId, id);
    return { status: 'success', data: job };
  }

  async cancel(warehouseId: string, id: string, username?: string) {
    const job = await this.repository.cancel(warehouseId, id, username);
    this.events.emit('job.status.updated', job);
    await this.movements.resumeOutboundQueue(warehouseId, username);
    return {
      status: 'success',
      data: job,
      message: 'Hủy job thành công',
    };
  }
}
