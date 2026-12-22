import { describe, expect, it, vi } from 'vitest';
import { PrismaAccountRepository } from './prisma-account.repository.js';
import type { PrismaService } from '../../../../database/prisma.service.js';

function fakePrisma() {
  const op =
    (name: string) =>
    (args: unknown): { op: string; args: unknown } => ({ op: name, args });
  const prisma = {
    $transaction: vi.fn(
      async (operations: unknown[] | ((tx: unknown) => unknown)) =>
        typeof operations === 'function' ? operations(prisma) : operations,
    ),
    $queryRaw: vi.fn(async () => []),
    accountRole: {
      deleteMany: vi.fn(op('accountRole.deleteMany')),
      createMany: vi.fn(op('accountRole.createMany')),
    },
    account: {
      update: vi.fn(op('account.update')),
    },
    accountWarehouse: {
      deleteMany: vi.fn(op('accountWarehouse.deleteMany')),
      createMany: vi.fn(op('accountWarehouse.createMany')),
    },
  };
  return {
    prisma,
    repository: new PrismaAccountRepository(prisma as unknown as PrismaService),
  };
}

describe('PrismaAccountRepository', () => {
  it('replaces roles in one transaction without touching warehouses', async () => {
    const { prisma, repository } = fakePrisma();

    await repository.syncRoles('account-1', ['role-1', 'role-2', 'role-1']);

    expect(prisma.$transaction).toHaveBeenCalledOnce();
    expect(prisma.accountRole.deleteMany).toHaveBeenCalledWith({
      where: { account_id: 'account-1' },
    });
    expect(prisma.accountRole.createMany).toHaveBeenCalledWith({
      data: [
        { account_id: 'account-1', role_id: 'role-1' },
        { account_id: 'account-1', role_id: 'role-2' },
      ],
    });
    expect(prisma.accountWarehouse.deleteMany).not.toHaveBeenCalled();
  });

  it('replaces the warehouse list and flag in one transaction', async () => {
    const { prisma, repository } = fakePrisma();

    await repository.syncWarehouses('account-1', ['wh-1', 'wh-2'], false);

    const operations = prisma.$transaction.mock.calls[0]![0] as {
      op: string;
    }[];
    expect(operations.map((o) => o.op)).toEqual([
      'account.update',
      'accountWarehouse.deleteMany',
      'accountWarehouse.createMany',
    ]);
    expect(prisma.account.update).toHaveBeenCalledWith({
      where: { id: 'account-1' },
      data: { is_all_warehouses: false },
    });
    expect(prisma.accountWarehouse.createMany).toHaveBeenCalledWith({
      data: [
        { account_id: 'account-1', warehouse_id: 'wh-1' },
        { account_id: 'account-1', warehouse_id: 'wh-2' },
      ],
    });
  });

  it('propagates a transaction failure instead of reporting success', async () => {
    const { prisma, repository } = fakePrisma();
    const error = new Error('Transaction failed');
    prisma.$transaction.mockRejectedValue(error);
    await expect(repository.syncRoles('account-1', ['role-1'])).rejects.toBe(
      error,
    );
  });
});

describe('PrismaAccountRepository.softDelete', () => {
  it('preserves identifiers and history while disabling and revoking sessions', async () => {
    const tx = {
      account: {
        findUniqueOrThrow: vi.fn(async () => ({
          username: 'minh',
          email: 'minh@corp.vn',
          code: 'C'.repeat(50),
        })),
        update: vi.fn(async (args: { data: object }) => args.data),
      },
      $executeRaw: vi.fn(async () => 1),
      $queryRaw: vi.fn(async () => []),
    };
    const prisma = {
      $transaction: vi.fn(async (cb: (t: typeof tx) => unknown) => cb(tx)),
    };
    const repository = new PrismaAccountRepository(
      prisma as unknown as PrismaService,
    );

    const data = (await repository.softDelete('acc-1')) as unknown as {
      username: string;
      email: string;
      code: string;
      is_deleted: boolean;
    };

    expect(data.is_deleted).toBe(true);
    expect(tx.account.update).toHaveBeenCalledWith({
      where: { id: 'acc-1' },
      data: { is_deleted: true, is_active: false },
    });
    expect(tx.$executeRaw).toHaveBeenCalled();
  });
});

describe('account status session revocation', () => {
  function setup() {
    const tx = {
      account: { update: vi.fn(async () => ({ id: 'acc-1' })) },
      $executeRaw: vi.fn(async () => 1),
      $queryRaw: vi.fn(async () => []),
    };
    const prisma = {
      account: tx.account,
      $transaction: vi.fn(async (cb: (value: typeof tx) => unknown) => cb(tx)),
    };
    return {
      tx,
      prisma,
      repository: new PrismaAccountRepository(
        prisma as unknown as PrismaService,
      ),
    };
  }

  it.each(['toggle', 'admin'])(
    'revokes sessions in the same transaction when disabled through %s',
    async (route) => {
      const { tx, prisma, repository } = setup();
      if (route === 'toggle') await repository.setActive('acc-1', false);
      else await repository.updateAdmin('acc-1', { is_active: false });
      expect(prisma.$transaction).toHaveBeenCalledOnce();
      expect(tx.$executeRaw).toHaveBeenCalled();
    },
  );

  it('does not clear revocation markers when reactivating', async () => {
    const { tx, repository } = setup();
    await repository.setActive('acc-1', true);
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });

  it('propagates revocation failure so the transaction cannot commit', async () => {
    const { tx, repository } = setup();
    tx.$executeRaw.mockRejectedValue(new Error('revocation failed'));
    await expect(repository.setActive('acc-1', false)).rejects.toThrow(
      'revocation failed',
    );
  });
});
