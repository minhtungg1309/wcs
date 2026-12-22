import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../database/prisma.service.js';
import type {
  AccountAccessRecord,
  JwtStrategyRepository,
} from './jwt.repository.interface.js';

@Injectable()
export class PrismaJwtStrategyRepository implements JwtStrategyRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  /**
   * One round trip per request: the account, its live role codes and the
   * permission codes those roles grant. The filters mirror
   * AuthService.getUserPermissions, so both paths grant the same access.
   */
  async findAccountForValidation(
    accountId: string,
  ): Promise<AccountAccessRecord | null> {
    const rows = await this.prisma.$queryRaw<AccountAccessRecord[]>`
      SELECT a."id", a."code", a."username", a."name", a."email",
             a."is_active", a."is_deleted",
             COALESCE(array_agg(DISTINCT r."code") FILTER (WHERE r."code" IS NOT NULL), '{}') AS "roles",
             COALESCE(array_agg(DISTINCT p."code") FILTER (WHERE p."code" IS NOT NULL), '{}') AS "permissions"
      FROM "accounts" a
      LEFT JOIN "account_roles" ar ON ar."account_id" = a."id"
      LEFT JOIN "roles" r ON r."id" = ar."role_id"
      LEFT JOIN "role_permissions" rp ON rp."role_id" = r."id"
      LEFT JOIN "permissions" p ON p."id" = rp."permission_id"
      WHERE a."id" = ${accountId}
      GROUP BY a."id"
    `;
    return rows[0] ?? null;
  }
}
