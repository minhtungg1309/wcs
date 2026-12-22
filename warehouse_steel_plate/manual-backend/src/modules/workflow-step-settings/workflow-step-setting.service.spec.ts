import { describe, expect, it, vi, beforeEach } from 'vitest';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { WorkflowStepSettingService } from './workflow-step-setting.service.js';

function createMockPrisma() {
  const tx = {
    workflowStepSetting: {
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
      createMany: vi.fn().mockResolvedValue({ count: 2 }),
      findMany: vi.fn().mockResolvedValue([]),
      update: vi.fn().mockResolvedValue({}),
      create: vi.fn().mockResolvedValue({}),
      delete: vi.fn().mockResolvedValue({}),
    },
  };
  return {
    account: {
      findMany: vi.fn(),
    },
    warehouse: {
      findFirst: vi.fn(),
    },
    workflowStepSetting: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      deleteMany: vi.fn(),
    },
    $transaction: vi.fn((fn: (t: typeof tx) => unknown) => fn(tx)),
    _tx: tx,
  };
}

describe('WorkflowStepSettingService', () => {
  let prisma: ReturnType<typeof createMockPrisma>;
  let service: WorkflowStepSettingService;

  beforeEach(() => {
    prisma = createMockPrisma();
    service = new WorkflowStepSettingService(prisma as any);
  });

  it('resolves default workflow using scope fallback chain', async () => {
    const globalSteps = [
      { id: 's1', step_order: 1, account_id: 'u1', description: 'Lập phiếu' },
      { id: 's2', step_order: 2, account_id: 'u2', description: 'Duyệt' },
    ];
    prisma.workflowStepSetting.findMany
      .mockResolvedValueOnce([]) // (wh1, INBOUND)
      .mockResolvedValueOnce([]) // (wh1, null)
      .mockResolvedValueOnce([]) // (null, INBOUND)
      .mockResolvedValueOnce(globalSteps); // (null, null)

    const result = await service.resolveDefaultWorkflow('wh1', 'INBOUND');

    expect(result).toEqual(globalSteps);
    expect(prisma.workflowStepSetting.findMany).toHaveBeenCalledTimes(4);
  });

  it('rejects setDefaultWorkflow when an account does not exist', async () => {
    prisma.account.findMany.mockResolvedValue([{ id: 'u1' }]);

    await expect(
      service.setDefaultWorkflow({
        steps: [{ account_id: 'u1' }, { account_id: 'missing-u2' }],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('sets default workflow contiguously inside a transaction', async () => {
    prisma.account.findMany.mockResolvedValue([{ id: 'u1' }, { id: 'u2' }]);
    prisma.workflowStepSetting.findMany.mockResolvedValue([
      { id: 's1', step_order: 1, account_id: 'u2' },
      { id: 's2', step_order: 2, account_id: 'u1' },
    ]);

    const res = await service.setDefaultWorkflow(
      {
        steps: [
          { account_id: 'u1', step_order: 2, description: 'Cấp 2' },
          { account_id: 'u2', step_order: 1, description: 'Cấp 1' },
        ],
      },
      'actor-1',
    );

    expect(prisma._tx.workflowStepSetting.deleteMany).toHaveBeenCalledOnce();
    expect(prisma._tx.workflowStepSetting.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({ step_order: 1, account_id: 'u2', description: 'Cấp 1' }),
        expect.objectContaining({ step_order: 2, account_id: 'u1', description: 'Cấp 2' }),
      ],
    });
    expect(res).toHaveLength(2);
  });

  it('deletes a step and renumbers remaining steps contiguously', async () => {
    prisma.workflowStepSetting.findUnique.mockResolvedValue({
      id: 's2',
      warehouse_id: null,
      order_type: null,
      step_order: 2,
    });
    prisma._tx.workflowStepSetting.findMany.mockResolvedValue([
      { id: 's1', step_order: 1 },
      { id: 's3', step_order: 3 },
    ]);
    prisma.workflowStepSetting.findMany.mockResolvedValue([
      { id: 's1', step_order: 1 },
      { id: 's3', step_order: 2 },
    ]);

    await service.deleteStep('s2', 'actor-1');

    expect(prisma._tx.workflowStepSetting.delete).toHaveBeenCalledWith({
      where: { id: 's2' },
    });
    expect(prisma._tx.workflowStepSetting.update).toHaveBeenCalledWith({
      where: { id: 's3' },
      data: { step_order: 2, updated_by: 'actor-1' },
    });
  });

  it('throws NotFoundException when deleting non-existent step', async () => {
    prisma.workflowStepSetting.findUnique.mockResolvedValue(null);
    await expect(service.deleteStep('unknown')).rejects.toThrow(NotFoundException);
  });
});
