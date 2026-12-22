import type {
  AccountRecord,
  RoleRecord,
  AccountRoleRecord,
  AccountWarehouseRecord,
  WarehouseRecord,
} from '../../../../shared/types/persistence-records.js';

export const ACCOUNT_REPOSITORY = Symbol('ACCOUNT_REPOSITORY');

/** An account with its live roles and its warehouse assignments. */
export type AccountWithAccess = AccountRecord & {
  roles: ({ role: RoleRecord } & AccountRoleRecord)[];
  warehouses: AccountWarehouseRecord[];
};

export interface AccountRepository {
  countMatching(where: any): Promise<number>;
  findMatching(
    where: any,
    skip: number,
    limit: number,
  ): Promise<AccountWithAccess[]>;
  findWarehouseNames(): Promise<{ name: string; id: string }[]>;
  findWithRoles(id: string): Promise<AccountWithAccess | null>;
  /** Any account other than `excludeId` using one of `values` as username, email or code. */
  findIdentifierConflict(
    values: string[],
    excludeId?: string,
  ): Promise<{ id: string } | null>;
  createWithRoles(
    code: string,
    data: { username: string; email: string; name: string; avatar?: string },
    hashedPassword: string,
    roleIds: string[],
    mustChangePassword: boolean,
  ): Promise<AccountRecord>;
  /** Live (not deleted) roles among `ids`. */
  findActiveRolesByIds(ids: string[]): Promise<RoleRecord[]>;
  /** Active, non-deleted ADMIN accounts other than `excludeId`. */
  countActiveAdmins(excludeId: string): Promise<number>;
  updateAdmin(
    id: string,
    updateData: any,
    roleIds?: string[],
  ): Promise<AccountRecord>;
  updateProfile(id: string, updateData: any): Promise<AccountRecord>;
  setActive(id: string, isActive: boolean): Promise<AccountRecord>;
  /** Soft-deletes, preserves identifiers/history, and revokes every session. */
  softDelete(id: string): Promise<AccountRecord>;
  findRoles(id: string): Promise<({ role: RoleRecord } & AccountRoleRecord)[]>;
  syncRoles(id: string, roleIds: string[]): Promise<void>;
  findAllWarehouses(): Promise<WarehouseRecord[]>;
  findWarehousesByIds(warehouseIds: string[]): Promise<WarehouseRecord[]>;
  /** Replaces the account's warehouse list and its all-warehouses flag. */
  syncWarehouses(
    accountId: string,
    warehouseIds: string[],
    isAllWarehouses: boolean,
  ): Promise<void>;
  /** Sets the password, flags it for change, and revokes every session. */
  resetPassword(id: string, hashedPassword: string): Promise<AccountRecord>;
  /** Sets the password and must-change flag, and revokes every session. */
  updatePassword(
    id: string,
    hashedPassword: string,
    mustChangePassword: boolean,
  ): Promise<AccountRecord>;
  findById(id: string): Promise<AccountRecord | null>;
  findWarehouseSummaries(): Promise<
    { id: string; name: string; code: string }[]
  >;
}
