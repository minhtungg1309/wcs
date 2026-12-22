import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import type {
  CreateStepSettingDto,
  QueryWorkflowStepSettingDto,
  SetWorkflowStepSettingDto,
  UpdateStepSettingDto,
} from './dto/workflow-step-setting.dto.js';

const ACCOUNT_SELECT = {
  id: true,
  code: true,
  username: true,
  name: true,
  email: true,
  avatar: true,
} as const;

@Injectable()
export class WorkflowStepSettingService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  private normalizeScope(query?: QueryWorkflowStepSettingDto) {
    return {
      warehouse_id: query?.warehouse_id ?? null,
      order_type: query?.order_type ? query.order_type.toUpperCase() : null,
    };
  }

  private async ensureAccountsExist(accountIds: string[]) {
    const uniqueIds = [...new Set(accountIds)];
    const found = await this.prisma.account.findMany({
      where: { id: { in: uniqueIds }, is_deleted: false },
      select: { id: true },
    });
    if (found.length !== uniqueIds.length) {
      const foundSet = new Set(found.map((a) => a.id));
      const missing = uniqueIds.filter((id) => !foundSet.has(id));
      throw new BadRequestException(
        `Không tìm thấy tài khoản duyệt: ${missing.join(', ')}`,
      );
    }
  }

  private async ensureWarehouseExists(warehouseId?: string | null) {
    if (!warehouseId) return;
    const wh = await this.prisma.warehouse.findFirst({
      where: { id: warehouseId, is_deleted: false },
      select: { id: true },
    });
    if (!wh) {
      throw new NotFoundException(`Không tìm thấy kho với ID "${warehouseId}"`);
    }
  }

  async getDefaultWorkflow(query?: QueryWorkflowStepSettingDto) {
    const scope = this.normalizeScope(query);
    return this.prisma.workflowStepSetting.findMany({
      where: {
        warehouse_id: scope.warehouse_id,
        order_type: scope.order_type,
      },
      orderBy: { step_order: 'asc' },
      include: { account: { select: ACCOUNT_SELECT } },
    });
  }

  /**
   * Resolves default approval steps with fallback chain:
   * (warehouse_id, order_type) -> (warehouse_id, null) -> (null, order_type) -> (null, null)
   */
  async resolveDefaultWorkflow(warehouseId?: string, orderType?: string) {
    const normType = orderType ? orderType.toUpperCase() : null;
    const scopes: Array<{ warehouse_id: string | null; order_type: string | null }> = [];

    if (warehouseId && normType) {
      scopes.push({ warehouse_id: warehouseId, order_type: normType });
    }
    if (warehouseId) {
      scopes.push({ warehouse_id: warehouseId, order_type: null });
    }
    if (normType) {
      scopes.push({ warehouse_id: null, order_type: normType });
    }
    scopes.push({ warehouse_id: null, order_type: null });

    for (const scope of scopes) {
      const steps = await this.prisma.workflowStepSetting.findMany({
        where: scope,
        orderBy: { step_order: 'asc' },
        include: { account: { select: ACCOUNT_SELECT } },
      });
      if (steps.length > 0) return steps;
    }

    return [];
  }

  async setDefaultWorkflow(dto: SetWorkflowStepSettingDto, actorId?: string) {
    const scope = this.normalizeScope(dto);
    await this.ensureWarehouseExists(scope.warehouse_id);
    await this.ensureAccountsExist(dto.steps.map((s) => s.account_id));

    const sorted = [...dto.steps]
      .map((s, idx) => ({
        account_id: s.account_id,
        description: s.description,
        _order: s.step_order ?? idx + 1,
        _idx: idx,
      }))
      .sort((a, b) => a._order - b._order || a._idx - b._idx);

    await this.prisma.$transaction(async (tx) => {
      await tx.workflowStepSetting.deleteMany({
        where: {
          warehouse_id: scope.warehouse_id,
          order_type: scope.order_type,
        },
      });

      await tx.workflowStepSetting.createMany({
        data: sorted.map((s, idx) => ({
          warehouse_id: scope.warehouse_id,
          order_type: scope.order_type,
          step_order: idx + 1,
          account_id: s.account_id,
          description: s.description ?? null,
          created_by: actorId ?? null,
          updated_by: actorId ?? null,
        })),
      });
    });

    return this.getDefaultWorkflow(dto);
  }

  async addStep(dto: CreateStepSettingDto, actorId?: string) {
    const scope = this.normalizeScope(dto);
    await this.ensureWarehouseExists(scope.warehouse_id);
    await this.ensureAccountsExist([dto.account_id]);

    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.workflowStepSetting.findMany({
        where: {
          warehouse_id: scope.warehouse_id,
          order_type: scope.order_type,
        },
        orderBy: { step_order: 'asc' },
      });

      const targetOrder = dto.step_order
        ? Math.min(Math.max(1, dto.step_order), existing.length + 1)
        : existing.length + 1;

      for (const step of existing) {
        if (step.step_order >= targetOrder) {
          await tx.workflowStepSetting.update({
            where: { id: step.id },
            data: { step_order: step.step_order + 1, updated_by: actorId ?? null },
          });
        }
      }

      await tx.workflowStepSetting.create({
        data: {
          warehouse_id: scope.warehouse_id,
          order_type: scope.order_type,
          step_order: targetOrder,
          account_id: dto.account_id,
          description: dto.description ?? null,
          created_by: actorId ?? null,
          updated_by: actorId ?? null,
        },
      });
    });

    return this.getDefaultWorkflow(dto);
  }

  async updateStep(id: string, dto: UpdateStepSettingDto, actorId?: string) {
    const existing = await this.prisma.workflowStepSetting.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new NotFoundException(`Không tìm thấy bước duyệt với ID "${id}"`);
    }

    if (dto.account_id) {
      await this.ensureAccountsExist([dto.account_id]);
    }

    await this.prisma.$transaction(async (tx) => {
      const siblings = await tx.workflowStepSetting.findMany({
        where: {
          warehouse_id: existing.warehouse_id,
          order_type: existing.order_type,
        },
        orderBy: { step_order: 'asc' },
      });

      const withoutCurrent = siblings.filter((s) => s.id !== id);
      const targetOrder = dto.step_order
        ? Math.min(Math.max(1, dto.step_order), siblings.length)
        : existing.step_order;

      const updatedItem = {
        ...existing,
        account_id: dto.account_id ?? existing.account_id,
        description:
          dto.description !== undefined ? dto.description : existing.description,
      };

      const reordered = [...withoutCurrent];
      reordered.splice(targetOrder - 1, 0, updatedItem);

      for (let i = 0; i < reordered.length; i++) {
        const item = reordered[i];
        await tx.workflowStepSetting.update({
          where: { id: item.id },
          data: {
            step_order: i + 1,
            ...(item.id === id
              ? {
                  account_id: updatedItem.account_id,
                  description: updatedItem.description,
                }
              : {}),
            updated_by: actorId ?? null,
          },
        });
      }
    });

    return this.getDefaultWorkflow({
      warehouse_id: existing.warehouse_id ?? undefined,
      order_type: (existing.order_type as 'INBOUND' | 'OUTBOUND' | null) ?? undefined,
    });
  }

  async deleteStep(id: string, actorId?: string) {
    const existing = await this.prisma.workflowStepSetting.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new NotFoundException(`Không tìm thấy bước duyệt với ID "${id}"`);
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.workflowStepSetting.delete({ where: { id } });

      const remaining = await tx.workflowStepSetting.findMany({
        where: {
          warehouse_id: existing.warehouse_id,
          order_type: existing.order_type,
        },
        orderBy: { step_order: 'asc' },
      });

      for (let i = 0; i < remaining.length; i++) {
        if (remaining[i].step_order !== i + 1) {
          await tx.workflowStepSetting.update({
            where: { id: remaining[i].id },
            data: { step_order: i + 1, updated_by: actorId ?? null },
          });
        }
      }
    });

    return this.getDefaultWorkflow({
      warehouse_id: existing.warehouse_id ?? undefined,
      order_type: (existing.order_type as 'INBOUND' | 'OUTBOUND' | null) ?? undefined,
    });
  }

  async resetWorkflow(query?: QueryWorkflowStepSettingDto) {
    const scope = this.normalizeScope(query);
    const result = await this.prisma.workflowStepSetting.deleteMany({
      where: {
        warehouse_id: scope.warehouse_id,
        order_type: scope.order_type,
      },
    });
    return { deleted: result.count };
  }
}
