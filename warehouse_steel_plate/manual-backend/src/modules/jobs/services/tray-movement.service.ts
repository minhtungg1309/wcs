import { BadRequestException, ConflictException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { PrismaService } from '../../../database/prisma.service.js';
import type {
  ConfirmTrayMovementDto,
  RecommendOutboundDto,
  StartOutboundBatchDto,
  StartOutboundDto,
  SuggestInboundDto,
  SuggestOutboundDto,
} from '../dto/tray-movement.dto.js';
import { PrismaTrayMovementRepository } from '../repositories/prisma-tray-movement.repository.js';

@Injectable()
export class TrayMovementService {
  private readonly logger = new Logger(TrayMovementService.name);
  constructor(
    @Inject(PrismaTrayMovementRepository)
    private readonly repository: PrismaTrayMovementRepository,
    @Inject(EventEmitter2) private readonly events: EventEmitter2,
    @Inject(PrismaService) private readonly prisma: PrismaService,
  ) {}

  private async assertOrderApproved(
    warehouseId: string,
    orderId: string | undefined,
    expectedType: 'INBOUND' | 'OUTBOUND',
  ) {
    if (!orderId) return;
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, is_deleted: false },
      select: {
        id: true,
        code: true,
        warehouse_id: true,
        type: true,
        approval_status: true,
        status: true,
      },
    });
    if (!order) {
      throw new NotFoundException(`Không tìm thấy phiếu với ID "${orderId}"`);
    }
    if (order.warehouse_id !== warehouseId) {
      throw new BadRequestException(`Phiếu "${order.code}" không thuộc kho hiện tại`);
    }
    if (order.type !== expectedType) {
      throw new BadRequestException(
        `Phiếu "${order.code}" có loại ${order.type}, không khớp với lệnh ${expectedType}`,
      );
    }
    if (order.approval_status !== 'APPROVED') {
      throw new BadRequestException(
        `Phiếu "${order.code}" chưa được phê duyệt hoàn tất (trạng thái hiện tại: ${order.approval_status})`,
      );
    }
    if (order.status === 'COMPLETED' || order.status === 'CANCELLED') {
      throw new BadRequestException(
        `Phiếu "${order.code}" đã đóng (trạng thái: ${order.status})`,
      );
    }
  }

  private async markOrderInProgress(orderId?: string | null, username?: string) {
    if (!orderId) return;
    try {
      await this.prisma.order.updateMany({
        where: { id: orderId, status: 'PENDING', is_deleted: false },
        data: { status: 'IN_PROGRESS', updated_by: username ?? null },
      });
    } catch (error) {
      this.logger.warn(`Không thể cập nhật trạng thái IN_PROGRESS cho phiếu ${orderId}: ${String(error)}`);
    }
  }

  private async syncOrderProgressOnJobCompleted(
    orderId: string | null | undefined,
    jobId: string,
    trayId: string,
    jobType: 'INBOUND' | 'OUTBOUND',
    username?: string,
  ) {
    if (!orderId) return;
    try {
      let specId: string | null = null;
      let movedSheets = 0;

      if (jobType === 'OUTBOUND') {
        const txn = await this.prisma.tray_stock_transaction.findFirst({
          where: { job_id: jobId },
          orderBy: { created_at: 'desc' },
          select: { material_specification_id: true, delta_sheets: true },
        });
        if (txn) {
          specId = txn.material_specification_id;
          movedSheets = Math.abs(txn.delta_sheets);
        }
      }

      if (!specId) {
        const tray = await this.prisma.tray.findUnique({
          where: { id: trayId },
          select: { material_specification_id: true, total_sheets: true },
        });
        if (tray) {
          specId = tray.material_specification_id;
          if (jobType === 'INBOUND') {
            movedSheets = Math.max(0, tray.total_sheets);
          }
        }
      }

      const items = await this.prisma.orderItem.findMany({
        where: { order_id: orderId },
        orderBy: { created_at: 'asc' },
      });

      if (items.length === 0) return;

      if (specId && movedSheets > 0) {
        let remainingToAllocate = movedSheets;
        const matchingItems = items.filter(
          (item) => item.material_specification_id === specId,
        );

        for (let i = 0; i < matchingItems.length && remainingToAllocate > 0; i++) {
          const item = matchingItems[i];
          const needed = Math.max(0, item.quantity_sheets - item.executed_sheets);
          const isLast = i === matchingItems.length - 1;
          const delta = isLast ? remainingToAllocate : Math.min(needed, remainingToAllocate);
          if (delta > 0) {
            item.executed_sheets += delta;
            remainingToAllocate -= delta;
            await this.prisma.orderItem.update({
              where: { id: item.id },
              data: { executed_sheets: item.executed_sheets },
            });
          }
        }
      }

      const allCompleted = items.every(
        (item) => item.executed_sheets >= item.quantity_sheets,
      );
      await this.prisma.order.update({
        where: { id: orderId },
        data: {
          status: allCompleted ? 'COMPLETED' : 'IN_PROGRESS',
          updated_by: username ?? null,
        },
      });
    } catch (error) {
      this.logger.warn(`Không thể đồng bộ tiến độ phiếu ${orderId}: ${String(error)}`);
    }
  }

  async setInboundHandoff(warehouseId: string, trayId: string, towerId: string | null, username?: string, expectedPortId?: string) {
    const port = await this.repository.setInboundHandoff(warehouseId, trayId, towerId, username, expectedPortId);
    if (port) {
      this.events.emit('location.status.updated', {
        warehouse_id: warehouseId,
        location_id: port.id,
        code: port.code,
        name: port.name,
        status: port.status,
        is_occupied: port.is_occupied,
      });
    }
    if (towerId === null) await this.resumeOutboundQueue(warehouseId, username);
    return { status: 'success', data: towerId ? port : null };
  }

  async resumeOutboundQueue(warehouseId: string, username?: string) {
    try {
      const heads = await this.repository.listWaitingOutboundBatchHeads(warehouseId);
      for (const { batchId, jobId } of heads) {
        try {
          const started = await this.repository.startNextOutboundInBatch(warehouseId, batchId, username, jobId);
          if (started) this.events.emit('job.status.updated', started);
        } catch (error) {
          if (error instanceof ConflictException || error instanceof BadRequestException || error instanceof NotFoundException) {
            continue;
          }
          this.logger.warn(`Không thể thử tiếp lệnh xuất ${jobId}: ${String(error)}`);
        }
      }
    } catch (error) {
      this.logger.warn(`Không thể kiểm tra hàng chờ xuất của kho ${warehouseId}: ${String(error)}`);
    }
  }

  async suggestInbound(warehouseId: string, dto: SuggestInboundDto) {
    const plan = await this.repository.suggestInbound(warehouseId, dto);
    return {
      status: 'success',
      data: plan,
    };
  }

  async suggestOutbound(warehouseId: string, dto: SuggestOutboundDto) {
    const plan = await this.repository.suggestOutbound(warehouseId, dto);
    return {
      status: 'success',
      data: plan,
    };
  }

  async listOutboundMaterials(warehouseId: string) {
    return { status: 'success', data: await this.repository.listOutboundMaterials(warehouseId) };
  }

  async recommendOutbound(warehouseId: string, dto: RecommendOutboundDto) {
    return { status: 'success', data: await this.repository.recommendOutbound(warehouseId, dto) };
  }

  async startOutboundBatch(warehouseId: string, dto: StartOutboundBatchDto, username?: string) {
    await this.assertOrderApproved(warehouseId, dto.order_id, 'OUTBOUND');
    const jobs = await this.repository.startOutboundBatch(warehouseId, dto, username);
    await this.markOrderInProgress(dto.order_id, username);
    for (const job of jobs) this.events.emit('job.status.updated', job);
    return { status: 'success', data: jobs, message: `Đã tạo ${jobs.length} lệnh xuất nguyên khay` };
  }

  async startOutbound(warehouseId: string, trayId: string, dto: StartOutboundDto, username?: string) {
    await this.assertOrderApproved(warehouseId, dto.order_id, 'OUTBOUND');
    const { job } = await this.repository.startOutbound(warehouseId, trayId, dto, username);
    await this.markOrderInProgress(dto.order_id, username);
    this.events.emit('job.status.updated', job);
    return { status: 'success', data: job, message: 'Đã bắt đầu job xuất và giữ cổng' };
  }

  async markOutboundAtPort(warehouseId: string, jobId: string, username?: string) {
    const { port, locations } = await this.repository.markOutboundAtPort(warehouseId, jobId, username);
    for (const location of locations) this.events.emit('location.status.updated', location);
    return { status: 'success', data: port, message: 'Đã ghi nhận khay tới cổng xuất' };
  }

  async confirm(
    warehouseId: string,
    trayId: string,
    dto: ConfirmTrayMovementDto,
    username?: string,
  ) {
    await this.assertOrderApproved(warehouseId, dto.order_id, dto.job_type);
    const { job, location, locations, steps, continuedJob } = await this.repository.confirm(
      warehouseId,
      trayId,
      dto,
      username,
    );
    const updatedLocations = locations?.length
      ? locations
      : location
        ? [location]
        : [];
    if (updatedLocations.length > 0) {
      for (const loc of updatedLocations) {
        this.events.emit('location.status.updated', loc);
      }
      this.events.emit('job.status.updated', job);
    }

    if (continuedJob) this.events.emit('job.status.updated', continuedJob);
    if (job.status === 'COMPLETED') {
      await this.syncOrderProgressOnJobCompleted(
        (job as { order_id?: string | null }).order_id ?? dto.order_id,
        job.id,
        trayId,
        dto.job_type,
        username,
      );
      await this.resumeOutboundQueue(warehouseId, username);
    }

    const pushCount = steps.filter((s) => s.kind === 'PUSH_BACK').length;
    const pullCount = steps.filter((s) => s.kind === 'PULL_FORWARD').length;
    const reshuffleCount = steps.filter((s) => s.kind === 'RESHUFFLE').length;

    let message =
      dto.job_type === 'INBOUND'
        ? 'Đã nhập khay vào vị trí'
        : 'Đã xuất khay khỏi vị trí';
    if (dto.job_type === 'INBOUND' && pushCount > 0) {
      message = 'Đã nhập khay và đẩy dồn khay cũ vào ô sâu thành công';
    } else if (dto.job_type === 'OUTBOUND' && reshuffleCount > 0) {
      message = 'Đã tự động đảo khay chắn và xuất khay thành công';
    } else if (dto.job_type === 'OUTBOUND' && pullCount > 0) {
      message = 'Đã xuất khay và kéo dồn khay phía sau ra ô gần thành công';
    }

    return {
      status: 'success',
      data: job,
      steps,
      message,
    };
  }
}
