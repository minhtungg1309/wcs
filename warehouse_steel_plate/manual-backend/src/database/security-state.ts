import type { Prisma } from '../generated/prisma-client/index.js';
import { jwtLifetimeSeconds } from '../config/jwt.config.js';

/**
 * Revokes every session of a user issued before now. The marker must outlive
 * the longest-lived token, so it is kept for the configured JWT lifetime
 * (plus a minute of clock slack) rather than a fixed period.
 */
export async function revokeUserSessions(
  database: Pick<Prisma.TransactionClient, '$executeRaw'>,
  userId: string,
  lifetimeSeconds: number = jwtLifetimeSeconds(),
) {
  const resetTime = Date.now();
  const expiresAt = new Date(resetTime + (lifetimeSeconds + 60) * 1000);
  const prefix = `reset:${userId}:`;
  await database.$executeRaw`DELETE FROM "revoked_tokens" WHERE "hash" LIKE ${prefix + '%'}`;
  await database.$executeRaw`INSERT INTO "revoked_tokens" ("hash", "expiresAt") VALUES (${prefix + resetTime}, ${expiresAt})`;
}
