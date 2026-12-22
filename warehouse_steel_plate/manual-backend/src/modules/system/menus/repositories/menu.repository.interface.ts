import type {
  ResourceRecord,
  ActionRecord,
  PermissionRecord,
  MenuRecord,
  MenuPermissionRecord,
} from '../../../../shared/types/persistence-records.js';

export const MENU_REPOSITORY = Symbol('MENU_REPOSITORY');

export interface MenuRepository {
  findTreeEntries(): Promise<
    ({
      permissions: ({
        permission: {
          resource: ResourceRecord;
          action: ActionRecord;
        } & PermissionRecord;
      } & MenuPermissionRecord)[];
    } & MenuRecord)[]
  >;
  findWithPermissions(id: string): Promise<
    | ({
        permissions: ({
          permission: PermissionRecord;
        } & MenuPermissionRecord)[];
      } & MenuRecord)
    | null
  >;
  getMaxSiblingOrder(body: {
    resource_id?: string | null;
    name: string;
    code?: string | undefined;
    icon?: string | undefined;
    path?: string | undefined;
    parent_id?: string | undefined;
    level?: number | undefined;
    order_number?: number | undefined;
  }): Promise<{ _max: { order_number: number | null } }>;
  create(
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
  ): Promise<MenuRecord>;
  update(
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
  ): Promise<MenuRecord>;
  softDelete(id: string): Promise<MenuRecord>;
  softDeleteChildren(id: string): Promise<{ count: number }>;
  findById(menuId: string): Promise<MenuRecord | null>;
  findSiblings(targetMenu: MenuRecord): Promise<MenuRecord[]>;
  saveOrder(otherSiblings: MenuRecord[]): Promise<MenuRecord[]>;
  replacePermissions(menuId: string, permissions: string[]): Promise<void>;
}
