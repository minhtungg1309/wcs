import { ForbiddenException } from '@nestjs/common';
import type { Prisma } from '../generated/prisma-client/index.js';
import { ADMIN_ROLE } from '../modules/auth/constants/roles.js';

/** All operations that can remove an active ADMIN use the same transaction lock. */
export async function preserveActiveAdmin<T>(
  tx: Prisma.TransactionClient,
  accountId: string,
  mutate: () => Promise<T>,
): Promise<T> {
  // Two integer keys reserved for the account ADMIN invariant. Read committed
  // queries after acquiring this lock see the preceding transaction's changes.
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(74102, 1)::text`;
  const before = await tx.$queryRaw<{ isAdmin: boolean }[]>`
    SELECT EXISTS (
      SELECT 1 FROM "accounts" a
      JOIN "account_roles" ar ON ar."account_id" = a."id"
      JOIN "roles" r ON r."id" = ar."role_id"
      WHERE a."id" = ${accountId} AND a."is_active" AND NOT a."is_deleted" AND r."code" = ${ADMIN_ROLE}
    ) AS "isAdmin"
  `;
  const result = await mutate();
  if (before[0]?.isAdmin) {
    const remaining = await tx.account.count({
      where: {
        is_active: true,
        is_deleted: false,
        roles: {
          some: { role: { code: ADMIN_ROLE } },
        },
      },
    });
    if (remaining === 0)
      throw new ForbiddenException(
        'Hệ thống phải còn ít nhất một tài khoản ADMIN đang hoạt động',
      );
  }
  return result;
}
