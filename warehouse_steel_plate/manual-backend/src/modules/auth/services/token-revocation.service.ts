import { Inject, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { PrismaService } from '../../../database/prisma.service.js';
import { revokeUserSessions } from '../../../database/security-state.js';

/** Millisecond timestamps are 13 digits until the year 2286. */
const MIN_MS_TIMESTAMP = 1e12;

function decodePayload(token: string): Record<string, unknown> | null {
  try {
    const payload: unknown = JSON.parse(
      Buffer.from(token.split('.')[1] ?? '', 'base64url').toString(),
    );
    return payload && typeof payload === 'object'
      ? (payload as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/**
 * When the session was issued, in milliseconds. New tokens carry it in `ver`;
 * older tokens only have `iat`, which is second-resolution.
 */
function issuedAtMs(token: string, version?: string): number | undefined {
  const fromVersion = Number(version);
  if (Number.isSafeInteger(fromVersion) && fromVersion >= MIN_MS_TIMESTAMP)
    return fromVersion;
  const iat = decodePayload(token)?.iat;
  return typeof iat === 'number' && Number.isFinite(iat)
    ? iat * 1000
    : undefined;
}

@Injectable()
export class TokenRevocationService {
  constructor(
    @Inject(PrismaService) private readonly database: PrismaService,
  ) {}
  async revokeToken(token: string): Promise<void> {
    const exp = decodePayload(token)?.exp;
    if (typeof exp !== 'number' || !Number.isFinite(exp))
      throw new Error('Token expiration is required');
    const hash = createHash('sha256').update(token).digest('hex');
    const expiration = new Date(exp * 1000);
    await this.database
      .$executeRaw`INSERT INTO "revoked_tokens" ("hash", "expiresAt") VALUES (${hash}, ${expiration}) ON CONFLICT ("hash") DO UPDATE SET "expiresAt" = EXCLUDED."expiresAt"`;
    await this.database
      .$executeRaw`DELETE FROM "revoked_tokens" WHERE "expiresAt" < NOW()`;
  }
  async revokeAllForUser(userId: string): Promise<void> {
    await revokeUserSessions(this.database, userId);
  }
  async isTokenRevoked(
    token: string,
    userId?: string,
    version?: string,
    parentHash = '',
  ): Promise<boolean> {
    if (!token || !userId) return true;
    const hash = createHash('sha256').update(token).digest('hex');
    const prefix = `reset:${userId}:`;

    // One round trip: this token's (or its parent's) logout marker, plus the
    // user's "revoke all sessions" markers.
    const rows = await this.database.$queryRaw<{ hash: string }[]>`
      SELECT "hash" FROM "revoked_tokens"
      WHERE ("hash" IN (${hash}, ${parentHash}) OR "hash" LIKE ${prefix + '%'})
        AND "expiresAt" > NOW()
    `;
    const resetTimes: number[] = [];
    for (const row of rows) {
      if (!row.hash.startsWith(prefix)) return true;
      resetTimes.push(Number(row.hash.slice(prefix.length)));
    }

    const issuedAt = issuedAtMs(token, version);
    if (issuedAt === undefined) return false;
    return resetTimes.some(
      (resetAt) => Number.isFinite(resetAt) && resetAt >= issuedAt,
    );
  }
}
