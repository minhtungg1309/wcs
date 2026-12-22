import {
  MENU_REPOSITORY,
  type MenuRepository,
} from './repositories/menu.repository.interface.js';
import { Inject, Injectable, NotFoundException } from '@nestjs/common';

@Injectable()
export class MenuService {
  constructor(
    @Inject(MENU_REPOSITORY) private readonly repository: MenuRepository,
  ) {}

  async findAllTree() {
    const menus = await this.repository.findTreeEntries();

    const menuMap = new Map<string, any>();
    menus.forEach((menu) => {
      menuMap.set(menu.id, {
        id: menu.id,
        name: menu.name,
        code: menu.code,
        icon: menu.icon || '',
        parent_id: menu.parent_id || '',
        path: menu.path || '',
        level: menu.level ?? 0,
        order_number: menu.order_number ?? 0,
        resource_id:
          menu.permissions[0]?.permission.resource_id ?? null,
        permissions: menu.permissions.map((mp) => ({
          id: mp.id,
          permission_id: mp.permission_id,
          code: mp.permission.code,
          action: mp.permission.action?.name,
          resource: mp.permission.resource?.name,
        })),
        children: [] as any[],
      });
    });

    const rootNodes: any[] = [];
    menus.forEach((menu) => {
      const node = menuMap.get(menu.id);
      if (menu.parent_id && menuMap.has(menu.parent_id)) {
        menuMap.get(menu.parent_id).children.push(node);
      } else {
        rootNodes.push(node);
      }
    });

    return {
      status: 'success',
      elements: rootNodes,
      data: rootNodes,
    };
  }

  async findOne(id: string) {
    const menu = await this.repository.findWithPermissions(id);

    if (!menu) {
      throw new NotFoundException('Không tìm thấy menu');
    }

    return {
      status: 'success',
      elements: {
        ...menu,
        resource_id:
          menu.permissions?.[0]?.permission.resource_id ?? null,
      },
    };
  }

  async create(body: {
    resource_id?: string | null;
    name: string;
    code?: string;
    icon?: string;
    path?: string;
    parent_id?: string;
    level?: number;
    order_number?: number;
  }) {
    const code =
      body.code ||
      `MENU_${body.name.toUpperCase().replace(/\s+/g, '_')}_${Date.now().toString().slice(-4)}`;

    const maxOrder = await this.repository.getMaxSiblingOrder(body);

    const nextOrder = (maxOrder._max.order_number ?? 0) + 1;

    const menu = await this.repository.create(body, code, nextOrder);

    return {
      status: 'success',
      message: 'Tạo menu thành công',
      elements: menu,
    };
  }

  async update(
    id: string,
    body: {
      resource_id?: string | null;
      name?: string;
      code?: string;
      icon?: string;
      path?: string;
      parent_id?: string;
      level?: number;
      order_number?: number;
    },
  ) {
    const menu = await this.repository.update(id, body);

    return {
      status: 'success',
      message: 'Cập nhật menu thành công',
      elements: menu,
    };
  }

  async remove(id: string) {
    // Hard delete children first to avoid self-FK violation, then delete menu
    await this.repository.softDeleteChildren(id);
    await this.repository.softDelete(id);

    return {
      status: 'success',
      message: 'Xóa menu thành công',
    };
  }

  async reorder(menuId: string, newOrderNumber: number) {
    const targetMenu = await this.repository.findById(menuId);

    if (!targetMenu) {
      throw new NotFoundException('Không tìm thấy menu');
    }

    const siblings = await this.repository.findSiblings(targetMenu);

    const otherSiblings = siblings.filter((m) => m.id !== menuId);
    otherSiblings.splice(newOrderNumber - 1, 0, targetMenu);

    await this.repository.saveOrder(otherSiblings);

    return {
      status: 'success',
      message: 'Sắp xếp thứ tự menu thành công',
    };
  }

  async assignPermissionsToMenu(menuId: string, permissions: string[]) {
    await this.repository.replacePermissions(menuId, permissions);

    return {
      status: 'success',
      message: 'Gán quyền cho menu thành công',
    };
  }
}
