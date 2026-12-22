import { randomUUID, createHash } from 'node:crypto';
import { PrismaClient } from '../src/generated/prisma-client/index.js';
import { TokenRevocationService } from '../src/modules/auth/services/token-revocation.service.js';
import { PrismaAccountRepository } from '../src/modules/system/accounts/repositories/prisma-account.repository.js';
import type { PrismaService } from '../src/database/prisma.service.js';
import { hashPassword } from '../src/modules/auth/utils/password.util.js';

describe('PostgreSQL security integration', () => {
  const id = randomUUID();
  const db = new PrismaClient();
  const first = new TokenRevocationService(db as PrismaService);
  const second = new TokenRevocationService(db as PrismaService);
  const issuedAt = Math.floor(Date.now() / 1000) - 10;
  const token = `test.${Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 60, iat: issuedAt })).toString('base64url')}.${id}`;
  const hash = createHash('sha256').update(token).digest('hex');
  beforeAll(async () => {
    await db.account.create({
      data: {
        id,
        code: `test-${id}`,
        username: `test-${id}`,
        email: `${id}@security.test`,
        password: await hashPassword('Synthetic-fixture-password-only'),
      },
    });
  });
  afterAll(async () => {
    await db.account.deleteMany({ where: { id } });
    await db.$executeRaw`DELETE FROM "RevokedToken" WHERE "hash" = ${hash} OR "hash" LIKE ${'reset:' + id + ':%'}`;
    await db.$disconnect();
  });
  it('shares revocations and allows new sessions even in the same second', async () => {
    expect(await second.isTokenRevoked(token, id)).toBe(false);
    await first.revokeAllForUser(id);
    expect(await second.isTokenRevoked(token, id)).toBe(true);
    const newToken = `test.${Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 60, iat: Math.floor(Date.now() / 1000) + 10 })).toString('base64url')}.${id}`;
    expect(await first.isTokenRevoked(newToken, id)).toBe(false);
  });
  it('revokes existing sessions on both updatePassword and resetPassword', async () => {
    const issuedJustBefore = () =>
      `test.${Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 60, iat: Math.floor(Date.now() / 1000) - 1 })).toString('base64url')}.${id}`;

    await db.$executeRaw`DELETE FROM "RevokedToken" WHERE "hash" LIKE ${'reset:' + id + ':%'}`;
    const sessionBeforeChange = issuedJustBefore();
    expect(await second.isTokenRevoked(sessionBeforeChange, id)).toBe(false);
    await new PrismaAccountRepository(db as PrismaService).updatePassword(
      id,
      await hashPassword('Another-synthetic-password-only'),
      false,
    );
    expect(await second.isTokenRevoked(sessionBeforeChange, id)).toBe(true);
    expect(
      (await db.account.findUniqueOrThrow({ where: { id } })).password,
    ).toMatch(/^\$2/);

    await db.$executeRaw`DELETE FROM "RevokedToken" WHERE "hash" LIKE ${'reset:' + id + ':%'}`;
    const userToken = issuedJustBefore();
    expect(await second.isTokenRevoked(userToken, id)).toBe(false);
    await new PrismaAccountRepository(db as PrismaService).resetPassword(
      id,
      await hashPassword('Admin-reset-password-only'),
    );
    expect(await second.isTokenRevoked(userToken, id)).toBe(true);
  });
  it('shares single-token logout without storing raw bearer tokens', async () => {
    await first.revokeToken(token);
    expect(await second.isTokenRevoked(token, id)).toBe(true);
    expect(
      await second.isTokenRevoked('socket-ticket', id, undefined, hash),
    ).toBe(true);
    const rows = await db.$queryRaw<
      { hash: string }[]
    >`SELECT "hash" FROM "RevokedToken" WHERE "hash" = ${hash}`;
    expect(rows[0]?.hash).toBe(hash);
  });
  it('rolls back a resetPassword if revocation cannot be persisted', async () => {
    const before = await db.account.findUniqueOrThrow({ where: { id } });
    const failing = {
      $transaction: (callback: (client: unknown) => unknown) =>
        db.$transaction(async (tx) =>
          callback(
            new Proxy(tx, {
              get(target, key, receiver) {
                if (key === '$executeRaw')
                  return async () => {
                    throw new Error('Revocation failed');
                  };
                return Reflect.get(target, key, receiver);
              },
            }),
          ),
        ),
    };
    await expect(
      new PrismaAccountRepository(
        failing as unknown as PrismaService,
      ).resetPassword(id, await hashPassword('Never-committed-password')),
    ).rejects.toThrow('Revocation failed');
    expect(
      (await db.account.findUniqueOrThrow({ where: { id } })).password,
    ).toBe(before.password);
  });
});
