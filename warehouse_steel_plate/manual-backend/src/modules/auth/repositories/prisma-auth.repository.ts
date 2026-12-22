import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../database/prisma.service.js';
import type { AuthRepository } from './auth.repository.interface.js';
import type {
  AccountRecord,
  RoleRecord,
  AccountRoleRecord,
  PermissionRecord,
  RolePermissionRecord,
  MenuRecord,
  MenuPermissionRecord,
} from '../../../shared/types/persistence-records.js';

type AccountWithRoles = {
  roles: ({ role: RoleRecord } & AccountRoleRecord)[];
} & AccountRecord;

/** Role assignments are hard-deleted; deleted roles are filtered by callers. */
const WITH_ROLES = { roles: { include: { role: true } } } as const;

@Injectable()
export class PrismaAuthRepository implements AuthRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async findLoginAccount(loginDto: {
    username: string;
    password: string;
  }): Promise<AccountWithRoles | null> {
    const identifier = loginDto.username.trim();
    const candidates = await this.prisma.account.findMany({
      where: {
        OR: [
          { username: identifier },
          { email: identifier },
          { code: identifier },
        ],
        is_deleted: false,
      },
      include: WITH_ROLES,
      take: 3,
    });
    // Deterministic when one account's username equals another's email/code.
    return (
      candidates.find((a) => a.username === identifier) ??
      candidates.find((a) => a.email === identifier) ??
      candidates.find((a) => a.code === identifier) ??
      null
    );
  }

  async findProfileAccount(userId: string): Promise<AccountWithRoles | null> {
    return this.prisma.account.findUnique({
      where: { id: userId },
      include: WITH_ROLES,
    });
  }

  async findAccountPermissions(userId: string): Promise<
    ({
      role: {
        permissions: ({
          permission: PermissionRecord;
        } & RolePermissionRecord)[];
      } & RoleRecord;
    } & AccountRoleRecord)[]
  > {
    return this.prisma.accountRole.findMany({
      where: { account_id: userId },
      include: {
        role: { include: { permissions: { include: { permission: true } } } },
      },
    });
  }

  async findAccessibleMenuEntries(): Promise<
    ({
      permissions: ({ permission: PermissionRecord } & MenuPermissionRecord)[];
    } & MenuRecord)[]
  > {
    return this.prisma.menu.findMany({
      include: { permissions: { include: { permission: true } } },
      orderBy: { order_number: 'asc' },
    });
  }
}
