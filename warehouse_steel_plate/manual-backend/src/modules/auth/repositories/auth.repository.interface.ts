import type {
  AccountRecord,
  RoleRecord,
  AccountRoleRecord,
  PermissionRecord,
  RolePermissionRecord,
  MenuRecord,
  MenuPermissionRecord,
} from '../../../shared/types/persistence-records.js';

export const AUTH_REPOSITORY = Symbol('AUTH_REPOSITORY');

export interface AuthRepository {
  findLoginAccount(loginDto: {
    username: string;
    password: string;
  }): Promise<
    | ({ roles: ({ role: RoleRecord } & AccountRoleRecord)[] } & AccountRecord)
    | null
  >;
  findProfileAccount(
    userId: string,
  ): Promise<
    | ({ roles: ({ role: RoleRecord } & AccountRoleRecord)[] } & AccountRecord)
    | null
  >;
  findAccountPermissions(userId: string): Promise<
    ({
      role: {
        permissions: ({
          permission: PermissionRecord;
        } & RolePermissionRecord)[];
      } & RoleRecord;
    } & AccountRoleRecord)[]
  >;
  findAccessibleMenuEntries(): Promise<
    ({
      permissions: ({ permission: PermissionRecord } & MenuPermissionRecord)[];
    } & MenuRecord)[]
  >;
}
