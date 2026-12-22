import { describe, expect, it, vi, beforeEach } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { OrderApprovalService } from './order-approval.service.js';
import { WORKFLOW_STEP_STATUS } from '../constants/order.constants.js';

function createMocks() {
  const tx = {
    orderWorkflowStep: { update: vi.fn().mockResolvedValue({}) },
    orderComment: { create: vi.fn().mockResolvedValue({}) },
    order: { update: vi.fn() },
  };

  const prisma = {
    order: { findFirst: vi.fn() },
    orderWorkflowStep: { findMany: vi.fn() },
    orderComment: { findMany: vi.fn() },
    $transaction: vi.fn((fn: (t: typeof tx) => unknown) => fn(tx)),
    _tx: tx,
  };

  const warehouseAccess = { allowedIds: vi.fn().mockResolvedValue(null) };
  const notificationService = { createNotification: vi.fn().mockResolvedValue([]) };

  const service = new OrderApprovalService(
    prisma as any,
    warehouseAccess as any,
    notificationService as any,
  );

  return { prisma, warehouseAccess, notificationService, service };
}

describe('OrderApprovalService', () => {
  let ctx: ReturnType<typeof createMocks>;

  beforeEach(() => {
    ctx = createMocks();
  });

  it('approves intermediate step, keeps IN_PROGRESS, and notifies next approver', async () => {
    ctx.prisma.order.findFirst.mockResolvedValue({
      id: 'order-1',
      code: 'PN-001',
      warehouse_id: 'wh-1',
      type: 'INBOUND',
      outbound_type: null,
      approval_status: 'IN_PROGRESS',
      created_by: 'u1',
      workflow_steps: [
        { id: 'st-1', step_order: 1, account_id: 'u1', status: WORKFLOW_STEP_STATUS.APPROVED },
        { id: 'st-2', step_order: 2, account_id: 'u2', status: WORKFLOW_STEP_STATUS.PENDING },
        { id: 'st-3', step_order: 3, account_id: 'u3', status: WORKFLOW_STEP_STATUS.PENDING },
      ],
    });
    ctx.prisma._tx.order.update.mockResolvedValue({
      id: 'order-1',
      approval_status: 'IN_PROGRESS',
    });

    const result = await ctx.service.approveStep(
      { order_id: 'order-1', status: 1, comment: 'OK bước 2' },
      'u2',
    );

    expect(result.approval_status).toBe('IN_PROGRESS');
    expect(ctx.prisma._tx.orderWorkflowStep.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'st-2' },
        data: expect.objectContaining({ status: WORKFLOW_STEP_STATUS.APPROVED }),
      }),
    );
    expect(ctx.notificationService.createNotification).toHaveBeenCalledWith(
      expect.objectContaining({ user_id: 'u3', ref_id: 'order-1' }),
    );
  });

  it('marks order APPROVED on final step and notifies creator', async () => {
    ctx.prisma.order.findFirst.mockResolvedValue({
      id: 'order-1',
      code: 'PX-001',
      warehouse_id: 'wh-1',
      type: 'OUTBOUND',
      outbound_type: 'REQUEST_OUTBOUND',
      approval_status: 'IN_PROGRESS',
      created_by: 'u1',
      workflow_steps: [
        { id: 'st-1', step_order: 1, account_id: 'u1', status: WORKFLOW_STEP_STATUS.APPROVED },
        { id: 'st-2', step_order: 2, account_id: 'u2', status: WORKFLOW_STEP_STATUS.PENDING },
      ],
    });
    ctx.prisma._tx.order.update.mockResolvedValue({
      id: 'order-1',
      approval_status: 'APPROVED',
    });

    const result = await ctx.service.approveStep(
      { order_id: 'order-1', status: 1 },
      'u2',
    );

    expect(result.approval_status).toBe('APPROVED');
    expect(ctx.notificationService.createNotification).toHaveBeenCalledWith(
      expect.objectContaining({ user_id: 'u1', type: 'SUCCESS' }),
    );
  });

  it('rejects order, records REJECT comment, and notifies creator', async () => {
    ctx.prisma.order.findFirst.mockResolvedValue({
      id: 'order-1',
      code: 'PN-001',
      warehouse_id: 'wh-1',
      type: 'INBOUND',
      outbound_type: null,
      approval_status: 'IN_PROGRESS',
      created_by: 'u1',
      workflow_steps: [
        { id: 'st-1', step_order: 1, account_id: 'u1', status: WORKFLOW_STEP_STATUS.APPROVED },
        { id: 'st-2', step_order: 2, account_id: 'u2', status: WORKFLOW_STEP_STATUS.PENDING },
      ],
    });
    ctx.prisma._tx.order.update.mockResolvedValue({
      id: 'order-1',
      approval_status: 'REJECTED',
    });

    const result = await ctx.service.approveStep(
      { order_id: 'order-1', status: 0, comment: 'Sai số lượng tấm' },
      'u2',
    );

    expect(result.approval_status).toBe('REJECTED');
    expect(ctx.prisma._tx.orderComment.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'REJECT',
          content: 'Sai số lượng tấm',
        }),
      }),
    );
    expect(ctx.notificationService.createNotification).toHaveBeenCalledWith(
      expect.objectContaining({ user_id: 'u1', type: 'WARNING' }),
    );
  });

  it('throws ForbiddenException when wrong user attempts to approve', async () => {
    ctx.prisma.order.findFirst.mockResolvedValue({
      id: 'order-1',
      code: 'PN-001',
      warehouse_id: 'wh-1',
      type: 'INBOUND',
      approval_status: 'IN_PROGRESS',
      created_by: 'u1',
      workflow_steps: [
        { id: 'st-1', step_order: 1, account_id: 'u1', status: WORKFLOW_STEP_STATUS.APPROVED },
        { id: 'st-2', step_order: 2, account_id: 'u2', status: WORKFLOW_STEP_STATUS.PENDING },
      ],
    });

    await expect(
      ctx.service.approveStep({ order_id: 'order-1', status: 1 }, 'u3'),
    ).rejects.toThrow(ForbiddenException);
  });

  it('reports partial success in approveBulk', async () => {
    ctx.prisma.order.findFirst
      .mockResolvedValueOnce({
        id: 'order-1',
        code: 'PN-001',
        warehouse_id: 'wh-1',
        type: 'INBOUND',
        approval_status: 'IN_PROGRESS',
        created_by: 'u1',
        workflow_steps: [
          { id: 'st-1', step_order: 1, account_id: 'u1', status: WORKFLOW_STEP_STATUS.APPROVED },
          { id: 'st-2', step_order: 2, account_id: 'u2', status: WORKFLOW_STEP_STATUS.PENDING },
        ],
      })
      .mockResolvedValueOnce(null);
    ctx.prisma._tx.order.update.mockResolvedValue({
      id: 'order-1',
      approval_status: 'APPROVED',
    });

    const summary = await ctx.service.approveBulk(
      { order_ids: ['order-1', 'order-missing'], status: 1 },
      'u2',
    );

    expect(summary.total).toBe(2);
    expect(summary.succeeded).toBe(1);
    expect(summary.failed).toBe(1);
  });
});
