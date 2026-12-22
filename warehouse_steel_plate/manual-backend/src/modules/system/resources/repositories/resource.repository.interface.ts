import type { ResourceRecord } from '../../../../shared/types/persistence-records.js';

export const RESOURCE_REPOSITORY = Symbol('RESOURCE_REPOSITORY');

export interface ResourceRepository {
  countMatching(where: Record<string, unknown>): Promise<number>;
  findMatching(
    where: Record<string, unknown>,
    skip: number,
    limit: number,
  ): Promise<ResourceRecord[]>;
  findById(id: string): Promise<ResourceRecord | null>;
  create(body: {
    code: string;
    name: string;
    description?: string | undefined;
  }): Promise<ResourceRecord>;
  update(
    id: string,
    body: {
      code?: string | undefined;
      name?: string | undefined;
      description?: string | undefined;
    },
  ): Promise<ResourceRecord>;
  softDelete(id: string): Promise<ResourceRecord>;
}
