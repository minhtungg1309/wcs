import { describe, expect, it, vi, beforeEach } from 'vitest';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { OrderService } from './order.service.js';
import { WORKFLOW_STEP_STATUS } from '../constants/order.constants.js';

function createMocks() {
  const tx = {
    order: {
      create: vi.fn(),
      update: vi.fn(),
    },
    orderItem: {
      deleteMany: vi.fn(),
      createMany: vi.fn(),
    },
    orderAttachment: {
      deleteMany: vi.fn(),
      createMany: vi.fn(),
    },
    orderWorkflowStep: {
      deleteMany: vi.fn(),
      createMany: vi.fn(),
      updateMany: vi.fn(),
      update: vi.fn(),
    },
  };

  const prisma = {
    warehouse: { findFirst: vi.fn() },
    material_specification: { findMany: vi.fn() },
    tray: { findMany: vi.fn(), groupBy: vi.fn() },
    account: { findMany: vi.fn() },
    order: {
      count: vi.fn(),
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
    },
    orderComment: { findMany: vi.fn(), create: vi.fn() },
    $transaction: vi.fn((fn: (t: typeof tx) => unknown) => fn(tx)),
    _tx: tx,
  };

  const warehouseAccess = { allowedIds: vi.fn() };
  const workflowSettingService = { resolveDefaultWorkflow: vi.fn() };
  const notificationService = { createNotification: vi.fn().mockResolvedValue([]) };

  const service = new OrderService(
    prisma as any,
    warehouseAccess as any,
    workflowSettingService as any,
    notificationService as any,
  );

  return { prisma, warehouseAccess, workflowSettingService, notificationService, service };
}

describe('OrderService', () => {
  let ctx: ReturnType<typeof createMocks>;

  beforeEach(() => {
    ctx = createMocks();
  });

  it('rejects create when user has no access to warehouse', async () => {
    ctx.warehouseAccess.allowedIds.mockResolvedValue(['wh-other']);

    await expect(
      ctx.service.create(
        {
          warehouse_id: 'wh-1',
          type: 'INBOUND',
          items: [{ material_specification_id: 'spec-1', quantity_sheets: 5 }],
        },
        'user-1',
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('creates INBOUND order with is_approval=true, auto-approves step 1, and notifies step 2', async () => {
    ctx.warehouseAccess.allowedIds.mockResolvedValue(null);
    ctx.prisma.warehouse.findFirst.mockResolvedValue({ id: 'wh-1' });
    ctx.prisma.material_specification.findMany.mockResolvedValue([
      { id: 'spec-1', weight_per_sheet_kg: 120 },
    ]);
    ctx.workflowSettingService.resolveDefaultWorkflow.mockResolvedValue([
      { account_id: 'user-1', step_order: 1, description: 'Lập phiếu' },
      { account_id: 'approver-2', step_order: 2, description: 'Trưởng phòng' },
    ]);
    ctx.prisma.account.findMany.mockResolvedValue([
      { id: 'user-1' },
      { id: 'approver-2' },
    ]);
    ctx.prisma.order.count.mockResolvedValue(0);
    ctx.prisma.order.findUnique.mockResolvedValue(null);
    ctx.prisma._tx.order.create.mockResolvedValue({
      id: 'order-1',
      code: 'PN-20261218-0001',
      warehouse_id: 'wh-1',
      type: 'INBOUND',
      approval_status: 'IN_PROGRESS',
      workflow_steps: [
        { step_order: 1, account_id: 'user-1', status: WORKFLOW_STEP_STATUS.APPROVED },
        { step_order: 2, account_id: 'approver-2', status: WORKFLOW_STEP_STATUS.PENDING },
      ],
    });

    const created = await ctx.service.create(
      {
        warehouse_id: 'wh-1',
        type: 'INBOUND',
        items: [{ material_specification_id: 'spec-1', quantity_sheets: 10 }],
        is_approval: true,
      },
      'user-1',
    );

    expect(created.approval_status).toBe('IN_PROGRESS');
    expect(ctx.notificationService.createNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: 'approver-2',
        ref_id: 'order-1',
      }),
    );
  });

  it('rejects OUTBOUND order when warehouse tray stock is insufficient', async () => {
    ctx.warehouseAccess.allowedIds.mockResolvedValue(null);
    ctx.prisma.warehouse.findFirst.mockResolvedValue({ id: 'wh-1' });
    ctx.prisma.material_specification.findMany.mockResolvedValue([
      { id: 'spec-1', weight_per_sheet_kg: 100 },
    ]);
    ctx.prisma.tray.groupBy.mockResolvedValue([
      { material_specification_id: 'spec-1', _sum: { total_sheets: 4 } },
    ]);

    await expect(
      ctx.service.create(
        {
          warehouse_id: 'wh-1',
          type: 'OUTBOUND',
          items: [{ material_specification_id: 'spec-1', quantity_sheets: 10 }],
        },
        'user-1',
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('blocks deleting an already APPROVED order', async () => {
    ctx.warehouseAccess.allowedIds.mockResolvedValue(null);
    ctx.prisma.order.findFirst.mockResolvedValue({
      id: 'order-1',
      warehouse_id: 'wh-1',
      approval_status: 'APPROVED',
    });

    await expect(ctx.service.remove('order-1', 'user-1')).rejects.toThrow(
      BadRequestException,
    );
  });
});
