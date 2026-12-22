import type {
  RoleRecord,
  ActionRecord,
  PermissionRecord,
  RolePermissionRecord,
  MenuRecord,
  MenuPermissionRecord,
} from '../../../../shared/types/persistence-records.js';

export const ROLE_REPOSITORY = Symbol('ROLE_REPOSITORY');

export interface RoleRepository {
  findPermissions(): Promise<{ id: string; code: string }[]>;
  countMatching(where: Record<string, unknown>): Promise<number>;
  findMatching(
    where: Record<string, unknown>,
    skip: number,
    limit: number,
  ): Promise<RoleRecord[]>;
  findById(id: string): Promise<RoleRecord | null>;
  create(
    code: string,
    body: {
      code?: string | undefined;
      name: string;
      description?: string | undefined;
    },
  ): Promise<RoleRecord>;
  update(
    id: string,
    body: {
      code?: string | undefined;
      name?: string | undefined;
      description?: string | undefined;
    },
  ): Promise<RoleRecord>;
  softDelete(id: string): Promise<RoleRecord>;
  findActivePermissions(
    roleId: string,
  ): Promise<({ permission: PermissionRecord } & RolePermissionRecord)[]>;
  syncPermissions(roleId: string, permissionIds: string[]): Promise<void>;
  findActiveById(roleId: string): Promise<RoleRecord | null>;
  findPermissionIds(roleId: string): Promise<{ permission_id: string }[]>;
  findPermissionMatrixMenus(): Promise<
    ({
      permissions: ({
        permission: { action: ActionRecord } & PermissionRecord;
      } & MenuPermissionRecord)[];
    } & MenuRecord)[]
  >;
}
