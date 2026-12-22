import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../database/prisma.service.js';
import type { RoleRepository } from './role.repository.interface.js';
import type {
  RoleRecord,
  ActionRecord,
  PermissionRecord,
  RolePermissionRecord,
  MenuRecord,
  MenuPermissionRecord,
} from '../../../../shared/types/persistence-records.js';

@Injectable()
export class PrismaRoleRepository implements RoleRepository {
  async findPermissions(): Promise<{ id: string; code: string }[]> {
    return this.prisma.permission.findMany({
      select: { id: true, code: true },
    });
  }
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}
  async countMatching(where: Record<string, unknown>): Promise<number> {
    return this.prisma.role.count({ where });
  }

  async findMatching(
    where: Record<string, unknown>,
    skip: number,
    limit: number,
  ): Promise<RoleRecord[]> {
    return this.prisma.role.findMany({
      where,
      skip,
      take: limit,
      orderBy: { created_at: 'desc' },
    });
  }

  async findById(id: string): Promise<RoleRecord | null> {
    return this.prisma.role.findUnique({
      where: { id },
    });
  }

  async create(
    code: string,
    body: {
      code?: string | undefined;
      name: string;
      description?: string | undefined;
    },
  ): Promise<RoleRecord> {
    return this.prisma.role.create({
      data: {
        code,
        name: body.name,
        description: body.description,
      },
    });
  }

  async update(
    id: string,
    body: {
      code?: string | undefined;
      name?: string | undefined;
      description?: string | undefined;
    },
  ): Promise<RoleRecord> {
    return this.prisma.role.update({
      where: { id },
      data: {
        ...(body.code !== undefined
          ? { code: body.code.trim().toUpperCase() }
          : {}),
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.description !== undefined
          ? { description: body.description }
          : {}),
      },
    });
  }

  async softDelete(id: string): Promise<RoleRecord> {
    return this.prisma.$transaction(async (tx) => {
      const assignedCount = await tx.accountRole.count({
        where: { role_id: id },
      });
      if (assignedCount > 0) {
        throw new ConflictException(
          'Không thể xóa vai trò đang được gán cho tài khoản',
        );
      }
      await tx.rolePermission.deleteMany({ where: { role_id: id } });
      return tx.role.delete({ where: { id } });
    });
  }

  async findActivePermissions(
    roleId: string,
  ): Promise<({ permission: PermissionRecord } & RolePermissionRecord)[]> {
    return this.prisma.rolePermission.findMany({
      where: { role_id: roleId },
      include: { permission: true },
    });
  }

  async syncPermissions(
    roleId: string,
    permissionIds: string[],
  ): Promise<void> {
    const ids = [...new Set(permissionIds)];
    await this.prisma.$transaction(async (tx) => {
      // Only revoke permissions managed by menus (shown in the permission matrix);
      // background resource permissions not attached to any menu (e.g. TOWER, LOCATION, NODE)
      // must be preserved when saving the matrix.
      const menuPermissions = await tx.menuPermission.findMany({
        select: { permission_id: true },
      });
      const managedIds = [
        ...new Set(menuPermissions.map((mp) => mp.permission_id)),
      ];

      await tx.rolePermission.deleteMany({
        where:
          managedIds.length > 0
            ? {
                role_id: roleId,
                permission_id: { in: managedIds, notIn: ids },
              }
            : {
                role_id: roleId,
                permission_id: { notIn: ids },
              },
      });

      if (ids.length > 0) {
        await tx.rolePermission.createMany({
          data: ids.map((permission_id) => ({ role_id: roleId, permission_id })),
          skipDuplicates: true,
        });
      }
    });
  }

  async findActiveById(roleId: string): Promise<RoleRecord | null> {
    return this.prisma.role.findUnique({
      where: { id: roleId },
    });
  }

  async findPermissionIds(
    roleId: string,
  ): Promise<{ permission_id: string }[]> {
    return this.prisma.rolePermission.findMany({
      where: { role_id: roleId },
      select: { permission_id: true },
    });
  }

  async findPermissionMatrixMenus(): Promise<
    ({
      permissions: ({
        permission: { action: ActionRecord } & PermissionRecord;
      } & MenuPermissionRecord)[];
    } & MenuRecord)[]
  > {
    return this.prisma.menu.findMany({
      orderBy: [{ level: 'asc' }, { order_number: 'asc' }],
      include: {
        permissions: {
          include: {
            permission: {
              include: {
                action: true,
              },
            },
          },
        },
      },
    });
  }
}
