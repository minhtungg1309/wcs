import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../../database/prisma.service.js';
import { TokenRevocationService } from './token-revocation.service.js';
import { PrismaAccountRepository } from '../../system/accounts/repositories/prisma-account.repository.js';

function sharedStore() {
  const revokedHashes = new Set<string>();
  return {
    $queryRaw: vi.fn(async (sql: TemplateStringsArray, ...values: string[]) => {
      const prefixes = values
        .filter((v) => typeof v === 'string' && v.endsWith('%'))
        .map((v) => v.slice(0, -1));
      const exact = values.filter((v) => typeof v === 'string' && v !== '');
      return Array.from(revokedHashes)
        .filter(
          (h) => exact.includes(h) || prefixes.some((p) => h.startsWith(p)),
        )
        .map((h) => ({ hash: h }));
    }),
    $executeRaw: vi.fn(
      async (sql: TemplateStringsArray, ...values: string[]) => {
        const query = sql.join('');
        if (query.includes('DELETE') && query.includes('LIKE')) {
          const prefix = values[0]!.replace('%', '');
          for (const h of Array.from(revokedHashes)) {
            if (h.startsWith(prefix)) revokedHashes.delete(h);
          }
        } else if (query.includes('INSERT')) {
          revokedHashes.add(values[0]!);
        }
        return 1;
      },
    ),
  };
}
describe('persistent revocation contracts', () => {
  it.each(['toggle', 'admin'])(
    'keeps old sessions revoked after unlocking through %s and accepts a new session',
    async (route) => {
      const store = sharedStore();
      const tx = {
        ...store,
        account: { update: vi.fn(async () => ({ id: 'user' })) },
      };
      const database = {
        ...tx,
        $transaction: vi.fn(async (cb: (value: typeof tx) => unknown) =>
          cb(tx),
        ),
      };
      const repository = new PrismaAccountRepository(
        database as unknown as PrismaService,
      );
      const service = new TokenRevocationService(
        database as unknown as PrismaService,
      );
      const issuedBeforeLock = String(Date.now() - 1000);
      const token =
        'header.' +
        Buffer.from(JSON.stringify({ exp: 2000000000 })).toString('base64url') +
        '.signature';
      if (route === 'toggle') await repository.setActive('user', false);
      else await repository.updateAdmin('user', { is_active: false });
      await repository.setActive('user', true);
      expect(
        await service.isTokenRevoked(token, 'user', issuedBeforeLock),
      ).toBe(true);
      expect(
        await service.isTokenRevoked(token, 'user', String(Date.now() + 1)),
      ).toBe(false);
    },
  );
  it('revokes sessions across service instances when admin resets password', async () => {
    const db = sharedStore();
    const first = new TokenRevocationService(db as unknown as PrismaService);
    const second = new TokenRevocationService(db as unknown as PrismaService);
    const token =
      'header.' +
      Buffer.from(JSON.stringify({ exp: 2000000000, iat: 1000 })).toString(
        'base64url',
      ) +
      '.signature';
    expect(await second.isTokenRevoked(token, 'user')).toBe(false);
    await first.revokeAllForUser('user');
    expect(await second.isTokenRevoked(token, 'user')).toBe(true);
    const newToken =
      'header.' +
      Buffer.from(
        JSON.stringify({
          exp: 2000000000,
          iat: Math.floor(Date.now() / 1000) + 10,
        }),
      ).toString('base64url') +
      '.signature';
    expect(await first.isTokenRevoked(newToken, 'user')).toBe(false);
  });
  it('keeps a session issued in the same second as a reset, using the ms version', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-11-09T08:00:00.200Z'));
      const db = sharedStore();
      const service = new TokenRevocationService(
        db as unknown as PrismaService,
      );
      const iat = Math.floor(Date.now() / 1000);
      const token = (ver: string) =>
        'header.' +
        Buffer.from(JSON.stringify({ exp: 2000000000, iat, ver })).toString(
          'base64url',
        ) +
        '.' +
        ver;
      const before = String(Date.now());
      await service.revokeAllForUser('user');
      vi.setSystemTime(new Date('2026-11-09T08:00:00.700Z'));
      const after = String(Date.now());

      expect(await service.isTokenRevoked(token(before), 'user', before)).toBe(
        true,
      );
      expect(await service.isTokenRevoked(token(after), 'user', after)).toBe(
        false,
      );
    } finally {
      vi.useRealTimers();
    }
  });
  it('uses the actual token expiry, stores hashes, and shares logout across instances', async () => {
    const db = sharedStore();
    const first = new TokenRevocationService(db as unknown as PrismaService);
    const second = new TokenRevocationService(db as unknown as PrismaService);
    const token =
      'header.' +
      Buffer.from(JSON.stringify({ exp: 2000000000 })).toString('base64url') +
      '.signature';
    await first.revokeToken(token);
    expect(await second.isTokenRevoked(token, 'user')).toBe(true);
    const insert = db.$executeRaw.mock.calls[0]!;
    expect(insert[1]).not.toBe(token);
    expect(insert[2]).toEqual(new Date(2000000000000));
  });
  it('checks logout and revoke-all markers in a single query', async () => {
    const db = sharedStore();
    const service = new TokenRevocationService(db as unknown as PrismaService);
    const token =
      'header.' +
      Buffer.from(JSON.stringify({ exp: 2000000000, iat: 1000 })).toString(
        'base64url',
      ) +
      '.signature';
    expect(
      await service.isTokenRevoked(token, 'user', undefined, 'parent'),
    ).toBe(false);
    expect(db.$queryRaw).toHaveBeenCalledTimes(1);
  });
  it('treats a logged-out parent session as revoked', async () => {
    const db = sharedStore();
    const service = new TokenRevocationService(db as unknown as PrismaService);
    const parent =
      'header.' +
      Buffer.from(JSON.stringify({ exp: 2000000000 })).toString('base64url') +
      '.parent';
    await service.revokeToken(parent);
    const parentHash = db.$executeRaw.mock.calls[0]![1] as string;
    expect(
      await service.isTokenRevoked(
        'header.e30.child',
        'user',
        undefined,
        parentHash,
      ),
    ).toBe(true);
  });
  it('fails closed on persistence failure', async () => {
    const db = sharedStore();
    const service = new TokenRevocationService(db as unknown as PrismaService);
    db.$queryRaw.mockRejectedValueOnce(new Error('DB unavailable'));
    await expect(
      service.isTokenRevoked('header.payload.signature', 'user'),
    ).rejects.toThrow('DB unavailable');
  });
});
