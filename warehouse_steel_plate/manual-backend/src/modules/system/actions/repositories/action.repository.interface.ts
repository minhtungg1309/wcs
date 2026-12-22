import type { ActionRecord } from '../../../../shared/types/persistence-records.js';

export const ACTION_REPOSITORY = Symbol('ACTION_REPOSITORY');

export interface ActionRepository {
  findAll(): Promise<ActionRecord[]>;
  findById(id: string): Promise<ActionRecord | null>;
  create(body: { code: string; name: string }): Promise<ActionRecord>;
  update(
    id: string,
    body: {
      code?: string | undefined;
      name?: string | undefined;
    },
  ): Promise<ActionRecord>;
  softDelete(id: string): Promise<ActionRecord>;
}
