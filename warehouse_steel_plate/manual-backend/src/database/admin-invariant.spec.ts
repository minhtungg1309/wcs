import { describe, it, vi, expect } from 'vitest';
import { preserveActiveAdmin } from './admin-invariant.js';

describe('active ADMIN invariant', () => {
  it('takes the shared lock before reading or changing grants and rejects losing the last ADMIN', async () => {
    const order: string[] = [];
    const tx = {
      $queryRaw: vi.fn(async (sql: TemplateStringsArray) => {
        order.push(sql.join('').includes('pg_advisory') ? 'lock' : 'read');
        return [{ isAdmin: true }];
      }),
      account: {
        count: vi.fn(async () => {
          order.push('count');
          return 0;
        }),
      },
    };
    await expect(
      preserveActiveAdmin(tx as never, 'last-admin', async () => {
        order.push('mutate');
        return 'ok';
      }),
    ).rejects.toThrow('ít nhất một tài khoản ADMIN');
    expect(order).toEqual(['lock', 'read', 'mutate', 'count']);
  });

  it('allows an ADMIN mutation if another active ADMIN remains', async () => {
    const tx = {
      $queryRaw: vi.fn(async () => [{ isAdmin: true }]),
      account: { count: vi.fn(async () => 1) },
    };
    await expect(
      preserveActiveAdmin(tx as never, 'admin', async () => 'ok'),
    ).resolves.toBe('ok');
  });

  it('allows managing ordinary accounts even before an ADMIN is configured', async () => {
    const tx = {
      $queryRaw: vi.fn(async () => [{ isAdmin: false }]),
      account: { count: vi.fn() },
    };
    await preserveActiveAdmin(tx as never, 'operator', async () => undefined);
    expect(tx.account.count).not.toHaveBeenCalled();
  });
});
