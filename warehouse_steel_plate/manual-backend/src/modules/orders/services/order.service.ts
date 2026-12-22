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
import { WorkflowStepSettingService } from '../../workflow-step-settings/workflow-step-setting.service.js';
import {
  EDITABLE_APPROVAL_STATUSES,
  WORKFLOW_STEP_STATUS,
  getOrderTypeLabel,
} from '../constants/order.constants.js';
import type {
  CreateOrderCommentDto,
  CreateOrderDto,
  CreateOrderItemDto,
  CreateOrderWorkflowStepDto,
  QueryOrdersDto,
  UpdateOrderDto,
} from '../dto/order.dto.js';

const ACCOUNT_SELECT = {
  id: true,
  code: true,
  username: true,
  name: true,
  email: true,
  avatar: true,
} as const;

const ORDER_DETAIL_INCLUDE = {
  warehouse: { select: { id: true, code: true, name: true } },
  creator: { select: ACCOUNT_SELECT },
  items: {
    include: {
      material_specification: {
        include: {
          material: {
            include: { material_grade: { select: { id: true, code: true, name: true } } },
          },
        },
      },
      tray: { select: { id: true, tray_code: true, total_sheets: true, status: true } },
    },
  },
  workflow_steps: {
    orderBy: { step_order: 'asc' as const },
    include: { account: { select: ACCOUNT_SELECT } },
  },
  attachments: { orderBy: { order_number: 'asc' as const } },
  jobs: {
    orderBy: { created_at: 'desc' as const },
    select: {
      id: true,
      code: true,
      job_type: true,
      status: true,
      tray_id: true,
      created_at: true,
      finished_at: true,
    },
  },
} as const;

@Injectable()
export class OrderService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(WarehouseAccessRepository)
    private readonly warehouseAccess: WarehouseAccessRepository,
    @Inject(WorkflowStepSettingService)
    private readonly workflowSettingService: WorkflowStepSettingService,
    @Inject(NotificationService)
    private readonly notificationService: NotificationService,
  ) {}

  private async assertWarehouseAccess(userId: string, warehouseId: string) {
    const allowed = await this.warehouseAccess.allowedIds(userId);
    if (allowed !== null && !allowed.includes(warehouseId)) {
      throw new ForbiddenException('Bạn không có quyền truy cập kho này');
    }
  }

  private async resolveAllowedWarehouses(userId: string, requestedWarehouseId?: string) {
    const allowed = await this.warehouseAccess.allowedIds(userId);
    if (requestedWarehouseId) {
      if (allowed !== null && !allowed.includes(requestedWarehouseId)) {
        throw new ForbiddenException('Bạn không có quyền truy cập kho này');
      }
      return { warehouse_id: requestedWarehouseId };
    }
    if (allowed !== null) {
      return { warehouse_id: { in: allowed } };
    }
    return {};
  }

  private async validateItems(
    warehouseId: string,
    orderType: string,
    items: CreateOrderItemDto[],
  ) {
    const specIds = [...new Set(items.map((i) => i.material_specification_id))];
    const specs = await this.prisma.material_specification.findMany({
      where: { id: { in: specIds }, is_deleted: false },
      select: { id: true, weight_per_sheet_kg: true },
    });
    if (specs.length !== specIds.length) {
      const found = new Set(specs.map((s) => s.id));
      const missing = specIds.filter((id) => !found.has(id));
      throw new BadRequestException(
        `Không tìm thấy quy cách thép tấm: ${missing.join(', ')}`,
      );
    }

    const trayIds = [
      ...new Set(items.map((i) => i.tray_id).filter((id): id is string => Boolean(id))),
    ];
    if (trayIds.length > 0) {
      const trays = await this.prisma.tray.findMany({
        where: { id: { in: trayIds }, warehouse_id: warehouseId, is_deleted: false },
        select: { id: true },
      });
      if (trays.length !== trayIds.length) {
        throw new BadRequestException(
          'Một hoặc nhiều khay không tồn tại hoặc không thuộc kho đã chọn',
        );
      }
    }

    if (orderType === 'OUTBOUND') {
      const requestedBySpec = new Map<string, number>();
      for (const item of items) {
        requestedBySpec.set(
          item.material_specification_id,
          (requestedBySpec.get(item.material_specification_id) ?? 0) +
            item.quantity_sheets,
        );
      }

      const trayStock = await this.prisma.tray.groupBy({
        by: ['material_specification_id'],
        where: {
          warehouse_id: warehouseId,
          is_deleted: false,
          material_specification_id: { in: specIds },
        },
        _sum: { total_sheets: true },
      });

      const availableMap = new Map(
        trayStock.map((row) => [
          row.material_specification_id,
          row._sum.total_sheets ?? 0,
        ]),
      );

      for (const [specId, needed] of requestedBySpec.entries()) {
        const available = availableMap.get(specId) ?? 0;
        if (available < needed) {
          throw new BadRequestException(
            `Không đủ tồn kho cho quy cách "${specId}" (cần ${needed} tấm, hiện có ${available} tấm)`,
          );
        }
      }
    }

    return new Map(specs.map((s) => [s.id, Number(s.weight_per_sheet_kg)]));
  }

  private async resolveWorkflowSteps(
    warehouseId: string,
    orderType: string,
    creatorId: string,
    provided?: CreateOrderWorkflowStepDto[],
  ) {
    let rawSteps: Array<{ account_id: string; description: string | null }>;

    if (provided && provided.length > 0) {
      rawSteps = [...provided]
        .map((s, idx) => ({
          account_id: s.account_id,
          step_order: s.step_order ?? idx + 1,
          description: s.description ?? null,
          _idx: idx,
        }))
        .sort((a, b) => a.step_order - b.step_order || a._idx - b._idx)
        .map((s) => ({
          account_id: s.account_id,
          description: s.description,
        }));
    } else {
      const defaults = await this.workflowSettingService.resolveDefaultWorkflow(
        warehouseId,
        orderType,
      );
      rawSteps = defaults.map((s) => ({
        account_id: s.account_id,
        description: s.description ?? null,
      }));
    }

    // Bước 1 luôn là tài khoản đang đăng nhập (người lập phiếu)
    if (rawSteps.length === 0 || rawSteps[0].account_id !== creatorId) {
      rawSteps = [
        { account_id: creatorId, description: 'Người lập phiếu' },
        ...rawSteps.filter((s) => s.account_id !== creatorId),
      ];
    }

    const steps = rawSteps.map((s, idx) => ({
      account_id: s.account_id,
      step_order: idx + 1,
      description: s.description,
    }));

    if (steps.length < 2) {
      throw new BadRequestException(
        'Luồng phê duyệt phải có tối thiểu 1 người duyệt sau bước người lập phiếu. Vui lòng chọn người duyệt hoặc thiết lập luồng duyệt mặc định.',
      );
    }

    const accountIds = [...new Set(steps.map((s) => s.account_id))];
    const accounts = await this.prisma.account.findMany({
      where: { id: { in: accountIds }, is_deleted: false },
      select: { id: true },
    });
    if (accounts.length !== accountIds.length) {
      const found = new Set(accounts.map((a) => a.id));
      const missing = accountIds.filter((id) => !found.has(id));
      throw new BadRequestException(
        `Không tìm thấy tài khoản trong luồng duyệt: ${missing.join(', ')}`,
      );
    }

    return steps;
  }

  private async generateOrderCode(type: string): Promise<string> {
    const prefix = type === 'INBOUND' ? 'PN' : 'PX';
    const now = new Date();
    const ymd = now.toISOString().slice(0, 10).replace(/-/g, '');
    const startOfDay = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
    );
    const countToday = await this.prisma.order.count({
      where: {
        type,
        created_at: { gte: startOfDay },
      },
    });
    const seq = String(countToday + 1).padStart(4, '0');
    const candidate = `${prefix}-${ymd}-${seq}`;
    const exists = await this.prisma.order.findUnique({
      where: { code: candidate },
      select: { id: true },
    });
    if (!exists) return candidate;
    return `${prefix}-${ymd}-${Date.now().toString().slice(-5)}`;
  }

  private async notifyNextApprover(
    order: { id: string; code: string; warehouse_id: string; type: string; outbound_type?: string | null },
    recipientId: string,
  ) {
    const label = getOrderTypeLabel(order.type, order.outbound_type);
    await this.notificationService.createNotification({
      user_id: recipientId,
      warehouse_id: order.warehouse_id,
      title: `Yêu cầu phê duyệt ${label}`,
      content: `${label} mã ${order.code} đang chờ bạn phê duyệt.`,
      type: 'INFO',
      category: 'ORDER_APPROVAL',
      ref_type: 'ORDER',
      ref_id: order.id,
      ref_code: order.code,
    });
  }

  async create(dto: CreateOrderDto, userId: string, isApprovalQuery?: boolean) {
    await this.assertWarehouseAccess(userId, dto.warehouse_id);

    const warehouse = await this.prisma.warehouse.findFirst({
      where: { id: dto.warehouse_id, is_deleted: false },
      select: { id: true },
    });
    if (!warehouse) {
      throw new NotFoundException(`Không tìm thấy kho với ID "${dto.warehouse_id}"`);
    }

    const weightPerSheetMap = await this.validateItems(
      dto.warehouse_id,
      dto.type,
      dto.items,
    );
    const workflowSteps = await this.resolveWorkflowSteps(
      dto.warehouse_id,
      dto.type,
      userId,
      dto.workflow_steps,
    );

    const code = dto.code?.trim() || (await this.generateOrderCode(dto.type));
    const codeExists = await this.prisma.order.findUnique({
      where: { code },
      select: { id: true },
    });
    if (codeExists) {
      throw new BadRequestException(`Mã phiếu "${code}" đã tồn tại`);
    }

    const shouldApproveStep1 = Boolean(dto.is_approval || isApprovalQuery);
    const now = new Date();
    const initialApprovalStatus = shouldApproveStep1 ? 'IN_PROGRESS' : 'PENDING';

    const created = await this.prisma.$transaction(async (tx) => {
      return tx.order.create({
        data: {
          code,
          warehouse_id: dto.warehouse_id,
          type: dto.type,
          outbound_type: dto.type === 'OUTBOUND' ? (dto.outbound_type ?? null) : null,
          approval_status: initialApprovalStatus,
          status: 'PENDING',
          description: dto.description ?? null,
          execute_by: dto.execute_by ?? undefined,
          created_by: userId,
          updated_by: userId,
          items: {
            create: dto.items.map((item) => {
              const weightPerSheet =
                weightPerSheetMap.get(item.material_specification_id) ?? 0;
              const computedWeight =
                item.weight_kg !== undefined
                  ? item.weight_kg
                  : Number((weightPerSheet * item.quantity_sheets).toFixed(2));
              return {
                material_specification_id: item.material_specification_id,
                tray_id: item.tray_id ?? null,
                quantity_sheets: item.quantity_sheets,
                weight_kg: computedWeight,
                heat_number: item.heat_number ?? null,
                bundle_code: item.bundle_code ?? null,
                production_order_code: item.production_order_code ?? null,
                note: item.note ?? null,
              };
            }),
          },
          workflow_steps: {
            create: workflowSteps.map((step, idx) => ({
              step_order: step.step_order,
              account_id: step.account_id,
              description: step.description,
              status:
                shouldApproveStep1 && idx === 0
                  ? WORKFLOW_STEP_STATUS.APPROVED
                  : WORKFLOW_STEP_STATUS.PENDING,
              approved_at: shouldApproveStep1 && idx === 0 ? now : null,
            })),
          },
          ...(dto.attachments && dto.attachments.length > 0
            ? {
                attachments: {
                  create: dto.attachments.map((att, idx) => ({
                    file_name: att.file_name,
                    file_path: att.file_path,
                    mime_type: att.mime_type ?? null,
                    file_size: att.file_size ?? null,
                    order_number: idx + 1,
                  })),
                },
              }
            : {}),
        },
        include: ORDER_DETAIL_INCLUDE,
      });
    });

    if (shouldApproveStep1 && created.workflow_steps[1]) {
      await this.notifyNextApprover(created, created.workflow_steps[1].account_id);
    }

    return created;
  }

  async findAll(query: QueryOrdersDto, userId: string) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const warehouseFilter = await this.resolveAllowedWarehouses(
      userId,
      query.warehouse_id,
    );

    const where: any = {
      is_deleted: false,
      ...warehouseFilter,
    };

    if (query.type) where.type = query.type;
    if (query.outbound_type) where.outbound_type = query.outbound_type;
    if (query.approval_status) where.approval_status = query.approval_status;
    if (query.status) where.status = query.status;
    if (query.search?.trim()) {
      const s = query.search.trim();
      where.OR = [
        { code: { contains: s, mode: 'insensitive' } },
        { description: { contains: s, mode: 'insensitive' } },
      ];
    }
    if (query.start_date || query.end_date) {
      where.created_at = {};
      if (query.start_date) {
        where.created_at.gte = new Date(`${query.start_date}T00:00:00.000Z`);
      }
      if (query.end_date) {
        where.created_at.lte = new Date(`${query.end_date}T23:59:59.999Z`);
      }
    }

    const [items, total] = await Promise.all([
      this.prisma.order.findMany({
        where,
        orderBy: { created_at: 'desc' },
        skip,
        take: limit,
        include: ORDER_DETAIL_INCLUDE,
      }),
      this.prisma.order.count({ where }),
    ]);

    return {
      items,
      total,
      page,
      limit,
      total_pages: Math.ceil(total / limit),
    };
  }

  async findMyOrders(query: QueryOrdersDto, userId: string) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;

    const warehouseFilter = await this.resolveAllowedWarehouses(
      userId,
      query.warehouse_id,
    );

    const where: any = {
      is_deleted: false,
      ...warehouseFilter,
      OR: [
        { created_by: userId },
        { workflow_steps: { some: { account_id: userId } } },
      ],
    };

    if (query.type) where.type = query.type;
    if (query.outbound_type) where.outbound_type = query.outbound_type;
    if (query.status) where.status = query.status;
    if (query.search?.trim()) {
      const s = query.search.trim();
      where.AND = [
        {
          OR: [
            { code: { contains: s, mode: 'insensitive' } },
            { description: { contains: s, mode: 'insensitive' } },
          ],
        },
      ];
    }
    if (query.start_date || query.end_date) {
      where.created_at = {};
      if (query.start_date) {
        where.created_at.gte = new Date(`${query.start_date}T00:00:00.000Z`);
      }
      if (query.end_date) {
        where.created_at.lte = new Date(`${query.end_date}T23:59:59.999Z`);
      }
    }

    if (query.approval_status && query.approval_status !== 'PENDING') {
      where.approval_status = query.approval_status;
    }

    const candidates = await this.prisma.order.findMany({
      where,
      orderBy: { created_at: 'desc' },
      include: ORDER_DETAIL_INCLUDE,
    });

    const filtered =
      query.approval_status === 'PENDING'
        ? candidates.filter((order) => {
            if (
              order.approval_status !== 'PENDING' &&
              order.approval_status !== 'IN_PROGRESS'
            ) {
              return false;
            }
            const activeStep = order.workflow_steps.find(
              (s) => s.status === WORKFLOW_STEP_STATUS.PENDING,
            );
            return activeStep?.account_id === userId;
          })
        : candidates;

    const total = filtered.length;
    const start = (page - 1) * limit;
    const items = filtered.slice(start, start + limit);

    return {
      items,
      total,
      page,
      limit,
      total_pages: Math.ceil(total / limit),
    };
  }

  async findOne(id: string, userId: string) {
    const order = await this.prisma.order.findFirst({
      where: { id, is_deleted: false },
      include: ORDER_DETAIL_INCLUDE,
    });
    if (!order) {
      throw new NotFoundException(`Không tìm thấy phiếu với ID "${id}"`);
    }
    await this.assertWarehouseAccess(userId, order.warehouse_id);
    return order;
  }

  async update(
    id: string,
    dto: UpdateOrderDto,
    userId: string,
    isApprovalQuery?: boolean,
  ) {
    const existing = await this.prisma.order.findFirst({
      where: { id, is_deleted: false },
      include: { workflow_steps: { orderBy: { step_order: 'asc' } } },
    });
    if (!existing) {
      throw new NotFoundException(`Không tìm thấy phiếu với ID "${id}"`);
    }
    await this.assertWarehouseAccess(userId, existing.warehouse_id);

    if (!EDITABLE_APPROVAL_STATUSES.has(existing.approval_status)) {
      throw new BadRequestException(
        `Không thể chỉnh sửa phiếu ở trạng thái "${existing.approval_status}"`,
      );
    }

    const weightPerSheetMap = dto.items
      ? await this.validateItems(existing.warehouse_id, existing.type, dto.items)
      : null;

    const newSteps = dto.workflow_steps
      ? await this.resolveWorkflowSteps(
          existing.warehouse_id,
          existing.type,
          existing.created_by,
          dto.workflow_steps,
        )
      : null;

    const shouldApproveStep1 = Boolean(dto.is_approval || isApprovalQuery);
    const now = new Date();

    const updated = await this.prisma.$transaction(async (tx) => {
      if (dto.items && weightPerSheetMap) {
        await tx.orderItem.deleteMany({ where: { order_id: id } });
        await tx.orderItem.createMany({
          data: dto.items.map((item) => {
            const weightPerSheet =
              weightPerSheetMap.get(item.material_specification_id) ?? 0;
            const computedWeight =
              item.weight_kg !== undefined
                ? item.weight_kg
                : Number((weightPerSheet * item.quantity_sheets).toFixed(2));
            return {
              order_id: id,
              material_specification_id: item.material_specification_id,
              tray_id: item.tray_id ?? null,
              quantity_sheets: item.quantity_sheets,
              weight_kg: computedWeight,
              heat_number: item.heat_number ?? null,
              bundle_code: item.bundle_code ?? null,
              production_order_code: item.production_order_code ?? null,
              note: item.note ?? null,
            };
          }),
        });
      }

      if (dto.attachments) {
        await tx.orderAttachment.deleteMany({ where: { order_id: id } });
        if (dto.attachments.length > 0) {
          await tx.orderAttachment.createMany({
            data: dto.attachments.map((att, idx) => ({
              order_id: id,
              file_name: att.file_name,
              file_path: att.file_path,
              mime_type: att.mime_type ?? null,
              file_size: att.file_size ?? null,
              order_number: idx + 1,
            })),
          });
        }
      }

      if (newSteps) {
        await tx.orderWorkflowStep.deleteMany({ where: { order_id: id } });
        await tx.orderWorkflowStep.createMany({
          data: newSteps.map((step, idx) => ({
            order_id: id,
            step_order: step.step_order,
            account_id: step.account_id,
            description: step.description,
            status:
              shouldApproveStep1 && idx === 0
                ? WORKFLOW_STEP_STATUS.APPROVED
                : WORKFLOW_STEP_STATUS.PENDING,
            approved_at: shouldApproveStep1 && idx === 0 ? now : null,
          })),
        });
      } else if (shouldApproveStep1 || existing.approval_status === 'REJECTED') {
        await tx.orderWorkflowStep.updateMany({
          where: { order_id: id },
          data: { status: WORKFLOW_STEP_STATUS.PENDING, approved_at: null, comment: null },
        });
        if (shouldApproveStep1) {
          const firstStep = existing.workflow_steps[0];
          if (firstStep) {
            await tx.orderWorkflowStep.update({
              where: { id: firstStep.id },
              data: { status: WORKFLOW_STEP_STATUS.APPROVED, approved_at: now },
            });
          }
        }
      }

      const nextApprovalStatus = shouldApproveStep1
        ? 'IN_PROGRESS'
        : existing.approval_status === 'REJECTED'
          ? 'PENDING'
          : existing.approval_status;

      return tx.order.update({
        where: { id },
        data: {
          outbound_type:
            dto.outbound_type !== undefined ? dto.outbound_type : existing.outbound_type,
          description:
            dto.description !== undefined ? dto.description : existing.description,
          execute_by: dto.execute_by !== undefined ? dto.execute_by : undefined,
          approval_status: nextApprovalStatus,
          updated_by: userId,
        },
        include: ORDER_DETAIL_INCLUDE,
      });
    });

    if (shouldApproveStep1 && updated.workflow_steps[1]) {
      await this.notifyNextApprover(updated, updated.workflow_steps[1].account_id);
    }

    return updated;
  }

  async remove(id: string, userId: string) {
    const existing = await this.prisma.order.findFirst({
      where: { id, is_deleted: false },
      select: { id: true, warehouse_id: true, approval_status: true },
    });
    if (!existing) {
      throw new NotFoundException(`Không tìm thấy phiếu với ID "${id}"`);
    }
    await this.assertWarehouseAccess(userId, existing.warehouse_id);

    if (!EDITABLE_APPROVAL_STATUSES.has(existing.approval_status)) {
      throw new BadRequestException(
        `Chỉ được xóa phiếu ở trạng thái DRAFT, PENDING hoặc REJECTED (hiện tại: "${existing.approval_status}")`,
      );
    }

    await this.prisma.order.update({
      where: { id },
      data: { is_deleted: true, updated_by: userId },
    });

    return { deleted: true, id };
  }

  async getComments(orderId: string, userId: string) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, is_deleted: false },
      select: { id: true, warehouse_id: true },
    });
    if (!order) {
      throw new NotFoundException(`Không tìm thấy phiếu với ID "${orderId}"`);
    }
    await this.assertWarehouseAccess(userId, order.warehouse_id);

    return this.prisma.orderComment.findMany({
      where: { order_id: orderId },
      orderBy: { created_at: 'desc' },
      include: { account: { select: ACCOUNT_SELECT } },
    });
  }

  async addComment(orderId: string, dto: CreateOrderCommentDto, userId: string) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, is_deleted: false },
      select: { id: true, warehouse_id: true },
    });
    if (!order) {
      throw new NotFoundException(`Không tìm thấy phiếu với ID "${orderId}"`);
    }
    await this.assertWarehouseAccess(userId, order.warehouse_id);

    return this.prisma.orderComment.create({
      data: {
        order_id: orderId,
        account_id: userId,
        action: 'COMMENT',
        content: dto.content.trim(),
      },
      include: { account: { select: ACCOUNT_SELECT } },
    });
  }
}
