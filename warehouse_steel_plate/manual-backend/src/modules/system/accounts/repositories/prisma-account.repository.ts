import { revokeUserSessions } from '../../../../database/security-state.js';
import { preserveActiveAdmin } from '../../../../database/admin-invariant.js';
import { ADMIN_ROLE } from '../../../auth/constants/roles.js';
import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../database/prisma.service.js';
import type {
  AccountRepository,
  AccountWithAccess,
} from './account.repository.interface.js';
import type {
  AccountRecord,
  RoleRecord,
  AccountRoleRecord,
  WarehouseRecord,
} from '../../../../shared/types/persistence-records.js';

/** Live roles and warehouse assignments, as AccountWithAccess expects. */
const WITH_ACCESS = {
  roles: { include: { role: true } },
  warehouses: true,
} as const;

@Injectable()
export class PrismaAccountRepository implements AccountRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}
  async countMatching(where: any): Promise<number> {
    return this.prisma.account.count({ where });
  }

  async findMatching(
    where: any,
    skip: number,
    limit: number,
  ): Promise<AccountWithAccess[]> {
    return this.prisma.account.findMany({
      where,
      skip,
      take: limit,
      orderBy: { created_at: 'desc' },
      include: WITH_ACCESS,
    });
  }

  async findWarehouseNames(): Promise<{ name: string; id: string }[]> {
    return this.prisma.warehouse.findMany({
      where: { is_deleted: false },
      select: { id: true, name: true },
      orderBy: { created_at: 'asc' },
    });
  }

  async findWithRoles(id: string): Promise<AccountWithAccess | null> {
    return this.prisma.account.findUnique({
      where: { id },
      include: WITH_ACCESS,
    });
  }

  async findIdentifierConflict(
    values: string[],
    excludeId?: string,
  ): Promise<{ id: string } | null> {
    return this.prisma.account.findFirst({
      where: {
        ...(excludeId ? { id: { not: excludeId } } : {}),
        OR: [
          { username: { in: values } },
          { email: { in: values } },
          { code: { in: values } },
        ],
      },
      select: { id: true },
    });
  }

  async createWithRoles(
    code: string,
    data: { username: string; email: string; name: string; avatar?: string },
    hashedPassword: string,
    roleIds: string[],
    mustChangePassword: boolean,
  ): Promise<AccountRecord> {
    return this.prisma.account.create({
      data: {
        code,
        username: data.username,
        email: data.email,
        name: data.name,
        avatar: data.avatar,
        password: hashedPassword,
        must_change_password: mustChangePassword,
        roles: {
          create: roleIds.map((rId) => ({
            role_id: rId,
          })),
        },
      },
    });
  }

  async findActiveRolesByIds(ids: string[]): Promise<RoleRecord[]> {
    if (!ids.length) return [];
    return this.prisma.role.findMany({
      where: { id: { in: ids } },
    });
  }

  async countActiveAdmins(excludeId: string): Promise<number> {
    return this.prisma.account.count({
      where: {
        id: { not: excludeId },
        is_active: true,
        is_deleted: false,
        roles: {
          some: { role: { code: ADMIN_ROLE } },
        },
      },
    });
  }

  async updateAdmin(
    id: string,
    updateData: any,
    roleIds?: string[],
  ): Promise<AccountRecord> {
    if (updateData.is_active === false || roleIds !== undefined) {
      return this.prisma.$transaction(async (tx) =>
        preserveActiveAdmin(tx, id, async () => {
          const account = await tx.account.update({
            where: { id },
            data: updateData,
          });
          if (roleIds !== undefined) {
            await tx.accountRole.deleteMany({ where: { account_id: id } });
            await tx.accountRole.createMany({
              data: [...new Set(roleIds)].map((role_id) => ({
                account_id: id,
                role_id,
              })),
            });
          }
          if (updateData.is_active === false) await revokeUserSessions(tx, id);
          return account;
        }),
      );
    }
    return this.prisma.account.update({
      where: { id },
      data: updateData,
    });
  }

  async updateProfile(id: string, updateData: any): Promise<AccountRecord> {
    return this.prisma.account.update({
      where: { id },
      data: updateData,
    });
  }

  async setActive(id: string, isActive: boolean): Promise<AccountRecord> {
    return this.updateAdmin(id, { is_active: isActive });
  }

  /**
   * Preserve the account and identifiers for historical attribution.
   * Deleted identifiers remain reserved to avoid confusing different people.
   */
  async softDelete(id: string): Promise<AccountRecord> {
    return this.prisma.$transaction(async (tx) =>
      preserveActiveAdmin(tx, id, async () => {
        const account = await tx.account.update({
          where: { id },
          data: {
            is_deleted: true,
            is_active: false,
          },
        });
        await revokeUserSessions(tx, id);
        return account;
      }),
    );
  }

  async findRoles(
    id: string,
  ): Promise<({ role: RoleRecord } & AccountRoleRecord)[]> {
    return this.prisma.accountRole.findMany({
      where: { account_id: id },
      include: { role: true },
    });
  }

  /** Warehouse access belongs to the account, so roles can be swapped freely. */
  async syncRoles(id: string, roleIds: string[]): Promise<void> {
    await this.prisma.$transaction(async (tx) =>
      preserveActiveAdmin(tx, id, async () => {
        await tx.accountRole.deleteMany({ where: { account_id: id } });
        await tx.accountRole.createMany({
          data: [...new Set(roleIds)].map((role_id) => ({
            account_id: id,
            role_id,
          })),
        });
      }),
    );
  }

  async findAllWarehouses(): Promise<WarehouseRecord[]> {
    return this.prisma.warehouse.findMany({
      where: { is_deleted: false },
    });
  }

  async findWarehousesByIds(
    warehouseIds: string[],
  ): Promise<WarehouseRecord[]> {
    return this.prisma.warehouse.findMany({
      where: { id: { in: warehouseIds }, is_deleted: false },
    });
  }

  async syncWarehouses(
    accountId: string,
    warehouseIds: string[],
    isAllWarehouses: boolean,
  ): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.account.update({
        where: { id: accountId },
        data: { is_all_warehouses: isAllWarehouses },
      }),
      this.prisma.accountWarehouse.deleteMany({
        where: { account_id: accountId },
      }),
      this.prisma.accountWarehouse.createMany({
        data: warehouseIds.map((warehouse_id) => ({
          account_id: accountId,
          warehouse_id,
        })),
      }),
    ]);
  }

  async resetPassword(
    id: string,
    hashedPassword: string,
  ): Promise<AccountRecord> {
    return this.prisma.$transaction(async (tx) => {
      const account = await tx.account.update({
        where: { id },
        data: { password: hashedPassword, must_change_password: true },
      });
      await revokeUserSessions(tx, id);
      return account;
    });
  }

  /**
   * Revokes every session, including the caller's: a leaked token must not
   * outlive a password change, and re-login clears the must-change flag that
   * is baked into the old token.
   */
  async updatePassword(
    id: string,
    hashedPassword: string,
    mustChangePassword: boolean,
  ): Promise<AccountRecord> {
    return this.prisma.$transaction(async (tx) => {
      const account = await tx.account.update({
        where: { id },
        data: {
          password: hashedPassword,
          must_change_password: mustChangePassword,
        },
      });
      await revokeUserSessions(tx, id);
      return account;
    });
  }
  async findById(id: string): Promise<AccountRecord | null> {
    return this.prisma.account.findUnique({ where: { id } });
  }
  async findWarehouseSummaries(): Promise<
    { id: string; name: string; code: string }[]
  > {
    return this.prisma.warehouse.findMany({
      where: { is_deleted: false },
      select: { id: true, name: true, code: true },
      orderBy: { created_at: 'asc' },
    });
  }
}
