import { Inject, Injectable, BadRequestException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../../../database/prisma.service.js';
import type { MenuRepository } from './menu.repository.interface.js';
import type {
  ResourceRecord,
  ActionRecord,
  PermissionRecord,
  MenuRecord,
  MenuPermissionRecord,
} from '../../../../shared/types/persistence-records.js';

@Injectable()
export class PrismaMenuRepository implements MenuRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}
  async findTreeEntries(): Promise<
    ({
      permissions: ({
        permission: {
          resource: ResourceRecord;
          action: ActionRecord;
        } & PermissionRecord;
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
                resource: true,
              },
            },
          },
        },
      },
    });
  }

  async findWithPermissions(id: string): Promise<
    | ({
        permissions: ({
          permission: PermissionRecord;
        } & MenuPermissionRecord)[];
      } & MenuRecord)
    | null
  > {
    return this.prisma.menu.findUnique({
      where: { id },
      include: {
        permissions: {
          include: { permission: true },
        },
      },
    });
  }

  async getMaxSiblingOrder(body: {
    resource_id?: string | null;
    name: string;
    code?: string | undefined;
    icon?: string | undefined;
    path?: string | undefined;
    parent_id?: string | undefined;
    level?: number | undefined;
    order_number?: number | undefined;
  }): Promise<{ _max: { order_number: number | null } }> {
    return this.prisma.menu.aggregate({
      where: { parent_id: body.parent_id || null },
      _max: { order_number: true },
    });
  }

  async create(
    body: {
      resource_id?: string | null;
      name: string;
      code?: string | undefined;
      icon?: string | undefined;
      path?: string | undefined;
      parent_id?: string | undefined;
      level?: number | undefined;
      order_number?: number | undefined;
    },
    code: string,
    nextOrder: number,
  ): Promise<MenuRecord> {
    return this.prisma.$transaction(async (tx) => {
      const permissions = await this.resourcePermissions(tx, body.resource_id);
      const menu = await tx.menu.create({
        data: {
          name: body.name,
          code,
          icon: body.icon,
          path: body.path,
          parent_id: body.parent_id || null,
          level: body.level ?? (body.parent_id ? 1 : 0),
          order_number: body.order_number ?? nextOrder,
        },
      });
      if (permissions !== undefined) {
        await tx.menuPermission.deleteMany({ where: { menu_id: menu.id } });
        for (const permission of permissions) {
          await tx.menuPermission.create({
            data: { menu_id: menu.id, permission_id: permission.id },
          });
        }
      }
      return menu;
    });
  }

  async update(
    id: string,
    body: {
      resource_id?: string | null;
      name?: string | undefined;
      code?: string | undefined;
      icon?: string | undefined;
      path?: string | undefined;
      parent_id?: string | undefined;
      level?: number | undefined;
      order_number?: number | undefined;
    },
  ): Promise<MenuRecord> {
    return this.prisma.$transaction(async (tx) => {
      const permissions = await this.resourcePermissions(tx, body.resource_id);
      const menu = await tx.menu.update({
        where: { id },
        data: {
          ...(body.name !== undefined ? { name: body.name } : {}),
          ...(body.code !== undefined ? { code: body.code } : {}),
          ...(body.icon !== undefined ? { icon: body.icon } : {}),
          ...(body.path !== undefined ? { path: body.path } : {}),
          ...(body.parent_id !== undefined
            ? { parent_id: body.parent_id || null }
            : {}),
          ...(body.level !== undefined ? { level: body.level } : {}),
          ...(body.order_number !== undefined
            ? { order_number: body.order_number }
            : {}),
        },
      });
      if (permissions !== undefined) {
        await tx.menuPermission.deleteMany({ where: { menu_id: menu.id } });
        for (const permission of permissions) {
          await tx.menuPermission.create({
            data: { menu_id: menu.id, permission_id: permission.id },
          });
        }
      }
      return menu;
    });
  }

  private async resourcePermissions(
    tx: Prisma.TransactionClient,
    resourceId: string | null | undefined,
  ): Promise<{ id: string }[] | undefined> {
    if (resourceId === undefined) return undefined;
    if (resourceId === null) return [];
    const resource = await tx.resource.findUnique({
      where: { id: resourceId },
    });
    if (!resource)
      throw new BadRequestException('Nhóm quyền không tồn tại hoặc đã bị xóa');
    const permissions = await tx.permission.findMany({
      where: { resource_id: resourceId },
      select: { id: true },
    });
    if (!permissions.length)
      throw new BadRequestException(
        'Nhóm quyền chưa có quyền nào. Vui lòng tạo quyền trước khi gắn menu',
      );
    return permissions;
  }

  async softDelete(id: string): Promise<MenuRecord> {
    return this.prisma.$transaction(async (tx) => {
      await tx.menuPermission.deleteMany({ where: { menu_id: id } });
      return tx.menu.delete({ where: { id } });
    });
  }

  async softDeleteChildren(id: string): Promise<{ count: number }> {
    return this.prisma.$transaction(async (tx) => {
      const children = await tx.menu.findMany({
        where: { parent_id: id },
        select: { id: true },
      });
      const childIds = children.map((c) => c.id);
      if (childIds.length > 0) {
        await tx.menuPermission.deleteMany({
          where: { menu_id: { in: childIds } },
        });
      }
      return tx.menu.deleteMany({
        where: { parent_id: id },
      });
    });
  }

  async findById(menuId: string): Promise<MenuRecord | null> {
    return this.prisma.menu.findUnique({
      where: { id: menuId },
    });
  }

  async findSiblings(targetMenu: MenuRecord): Promise<MenuRecord[]> {
    return this.prisma.menu.findMany({
      where: {
        parent_id: targetMenu.parent_id,
      },
      orderBy: { order_number: 'asc' },
    });
  }

  async saveOrder(otherSiblings: MenuRecord[]): Promise<MenuRecord[]> {
    return this.prisma.$transaction(
      otherSiblings.map((menu, idx) =>
        this.prisma.menu.update({
          where: { id: menu.id },
          data: { order_number: idx + 1 },
        }),
      ),
    );
  }

  async replacePermissions(
    menuId: string,
    permissions: string[],
  ): Promise<void> {
    return this.prisma.$transaction(async (tx) => {
      // Remove current permissions
      await tx.menuPermission.deleteMany({
        where: { menu_id: menuId },
      });

      // Add new permissions
      for (const pId of permissions) {
        await tx.menuPermission.create({
          data: {
            menu_id: menuId,
            permission_id: pId,
          },
        });
      }
    });
  }
}
