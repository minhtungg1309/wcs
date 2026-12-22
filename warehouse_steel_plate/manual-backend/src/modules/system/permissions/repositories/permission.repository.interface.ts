import type {
  ResourceRecord,
  ActionRecord,
  PermissionRecord,
} from '../../../../shared/types/persistence-records.js';

export const PERMISSION_REPOSITORY = Symbol('PERMISSION_REPOSITORY');

export interface PermissionRepository {
  countMatching(where: any): Promise<number>;
  findMatching(
    where: any,
    skip: number,
    limit: number,
  ): Promise<
    ({ resource: ResourceRecord; action: ActionRecord } & PermissionRecord)[]
  >;
  findById(
    id: string,
  ): Promise<
    | ({ resource: ResourceRecord; action: ActionRecord } & PermissionRecord)
    | null
  >;
  create(body: {
    code: string;
    resource_id: string;
    action_id: string;
  }): Promise<PermissionRecord>;
  update(
    id: string,
    body: {
      code?: string | undefined;
      resource_id?: string | undefined;
      action_id?: string | undefined;
    },
  ): Promise<PermissionRecord>;
  softDelete(id: string): Promise<PermissionRecord>;
}
