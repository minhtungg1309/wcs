import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../../database/prisma.service.js';
import { WarehouseAccessRepository } from '../../auth/repositories/warehouse-access.repository.js';
import { NotificationService } from '../../notification/notification.service.js';
import {
  WORKFLOW_STEP_STATUS,
  getOrderTypeLabel,
} from '../constants/order.constants.js';
import type {
  ApproveBulkOrderDto,
  ApproveWorkflowStepDto,
} from '../dto/order.dto.js';

const ACCOUNT_SELECT = {
  id: true,
  code: true,
  username: true,
  name: true,
  email: true,
  avatar: true,
} as const;

@Injectable()
export class OrderApprovalService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(WarehouseAccessRepository)
    private readonly warehouseAccess: WarehouseAccessRepository,
    @Inject(NotificationService)
    private readonly notificationService: NotificationService,
  ) {}

  private async assertWarehouseAccess(userId: string, warehouseId: string) {
    const allowed = await this.warehouseAccess.allowedIds(userId);
    if (allowed !== null && !allowed.includes(warehouseId)) {
      throw new ForbiddenException('Bạn không có quyền truy cập kho này');
    }
  }

  async approveStep(dto: ApproveWorkflowStepDto, userId: string) {
    const order = await this.prisma.order.findFirst({
      where: { id: dto.order_id, is_deleted: false },
      include: {
        workflow_steps: {
          orderBy: { step_order: 'asc' },
          include: { account: { select: ACCOUNT_SELECT } },
        },
      },
    });

    if (!order) {
      throw new NotFoundException(`Không tìm thấy phiếu với ID "${dto.order_id}"`);
    }

    await this.assertWarehouseAccess(userId, order.warehouse_id);

    if (order.approval_status === 'APPROVED') {
      throw new BadRequestException('Phiếu này đã hoàn thành phê duyệt');
    }
    if (order.approval_status === 'REJECTED') {
      throw new BadRequestException(
        'Phiếu đang ở trạng thái bị trả lại, cần chỉnh sửa và gửi duyệt lại',
      );
    }

    const currentStep = order.workflow_steps.find(
      (s) => s.status === WORKFLOW_STEP_STATUS.PENDING,
    );
    if (!currentStep) {
      throw new BadRequestException('Không còn bước nào đang chờ phê duyệt');
    }

    if (currentStep.account_id !== userId) {
      throw new ForbiddenException(
        'Chưa đến lượt bạn duyệt hoặc bạn không phải người phụ trách bước duyệt hiện tại',
      );
    }

    const now = new Date();
    const trimmedComment = dto.comment?.trim() || null;
    const isApprove = dto.status === 1;

    const nextStep = isApprove
      ? order.workflow_steps.find((s) => s.step_order > currentStep.step_order)
      : undefined;

    const nextOrderApprovalStatus = isApprove
      ? nextStep
        ? 'IN_PROGRESS'
        : 'APPROVED'
      : 'REJECTED';

    const updatedOrder = await this.prisma.$transaction(async (tx) => {
      await tx.orderWorkflowStep.update({
        where: { id: currentStep.id },
        data: {
          status: isApprove
            ? WORKFLOW_STEP_STATUS.APPROVED
            : WORKFLOW_STEP_STATUS.REJECTED,
          approved_at: now,
          comment: trimmedComment,
        },
      });

      if (trimmedComment || !isApprove) {
        await tx.orderComment.create({
          data: {
            order_id: order.id,
            account_id: userId,
            action: isApprove ? 'APPROVE' : 'REJECT',
            content:
              trimmedComment ??
              (isApprove ? 'Đã phê duyệt' : 'Trả lại phiếu'),
          },
        });
      }

      return tx.order.update({
        where: { id: order.id },
        data: {
          approval_status: nextOrderApprovalStatus,
          updated_by: userId,
        },
        include: {
          workflow_steps: {
            orderBy: { step_order: 'asc' },
            include: { account: { select: ACCOUNT_SELECT } },
          },
        },
      });
    });

    const label = getOrderTypeLabel(order.type, order.outbound_type);

    if (isApprove && nextStep) {
      await this.notificationService.createNotification({
        user_id: nextStep.account_id,
        warehouse_id: order.warehouse_id,
        title: `Yêu cầu phê duyệt ${label}`,
        content: `${label} mã ${order.code} đã qua bước ${currentStep.step_order} và đang chờ bạn phê duyệt.`,
        type: 'INFO',
        category: 'ORDER_APPROVAL',
        ref_type: 'ORDER',
        ref_id: order.id,
        ref_code: order.code,
      });
    } else if (isApprove && !nextStep) {
      await this.notificationService.createNotification({
        user_id: order.created_by,
        warehouse_id: order.warehouse_id,
        title: `${label} đã được phê duyệt`,
        content: `${label} mã ${order.code} đã hoàn tất phê duyệt và sẵn sàng thực hiện.`,
        type: 'SUCCESS',
        category: 'ORDER_APPROVAL',
        ref_type: 'ORDER',
        ref_id: order.id,
        ref_code: order.code,
      });
    } else {
      await this.notificationService.createNotification({
        user_id: order.created_by,
        warehouse_id: order.warehouse_id,
        title: `${label} bị trả lại`,
        content: `${label} mã ${order.code} bị trả lại tại bước ${currentStep.step_order}${trimmedComment ? `: ${trimmedComment}` : ''}.`,
        type: 'WARNING',
        category: 'ORDER_APPROVAL',
        ref_type: 'ORDER',
        ref_id: order.id,
        ref_code: order.code,
      });
    }

    return updatedOrder;
  }

  async approveBulk(dto: ApproveBulkOrderDto, userId: string) {
    const uniqueIds = [...new Set(dto.order_ids)];
    const results: Array<{
      order_id: string;
      success: boolean;
      approval_status?: string;
      error?: string;
    }> = [];

    for (const orderId of uniqueIds) {
      try {
        const updated = await this.approveStep(
          { order_id: orderId, status: dto.status, comment: dto.comment },
          userId,
        );
        results.push({
          order_id: orderId,
          success: true,
          approval_status: updated.approval_status,
        });
      } catch (err: unknown) {
        const message =
          err instanceof Error ? err.message : 'Lỗi không xác định khi duyệt phiếu';
        results.push({
          order_id: orderId,
          success: false,
          error: message,
        });
      }
    }

    const succeeded = results.filter((r) => r.success).length;
    return {
      total: uniqueIds.length,
      succeeded,
      failed: uniqueIds.length - succeeded,
      results,
    };
  }

  async getWorkflowSteps(orderId: string, userId: string) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, is_deleted: false },
      select: { id: true, warehouse_id: true },
    });
    if (!order) {
      throw new NotFoundException(`Không tìm thấy phiếu với ID "${orderId}"`);
    }
    await this.assertWarehouseAccess(userId, order.warehouse_id);

    return this.prisma.orderWorkflowStep.findMany({
      where: { order_id: orderId },
      orderBy: { step_order: 'asc' },
      include: { account: { select: ACCOUNT_SELECT } },
    });
  }

  async getTimeline(orderId: string, userId: string) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, is_deleted: false },
      select: {
        id: true,
        code: true,
        warehouse_id: true,
        type: true,
        approval_status: true,
        status: true,
        created_at: true,
      },
    });
    if (!order) {
      throw new NotFoundException(`Không tìm thấy phiếu với ID "${orderId}"`);
    }
    await this.assertWarehouseAccess(userId, order.warehouse_id);

    const [workflow_steps, comments] = await Promise.all([
      this.prisma.orderWorkflowStep.findMany({
        where: { order_id: orderId },
        orderBy: { step_order: 'asc' },
        include: { account: { select: ACCOUNT_SELECT } },
      }),
      this.prisma.orderComment.findMany({
        where: { order_id: orderId },
        orderBy: { created_at: 'desc' },
        include: { account: { select: ACCOUNT_SELECT } },
      }),
    ]);

    const rejection_history = comments.filter((c) => c.action === 'REJECT');

    return {
      order_id: order.id,
      code: order.code,
      type: order.type,
      approval_status: order.approval_status,
      status: order.status,
      created_at: order.created_at,
      workflow_steps,
      comments,
      rejection_history,
    };
  }
}
