import type { TrayTypeRecord } from '../../../../shared/types/persistence-records.js';

export const TRAY_TYPE_REPOSITORY = Symbol('TRAY_TYPE_REPOSITORY');

export interface TrayTypeFilter {
  search?: string;
}

export interface TrayTypeWrite {
  code: string;
  name: string;
  width_mm: number;
  length_mm: number;
  tare_weight_kg: number;
  max_payload_kg: number;
}

export interface TrayTypeRepository {
  findMatching(
    filter: TrayTypeFilter,
    skip?: number,
    limit?: number,
  ): Promise<TrayTypeRecord[]>;
  countMatching(filter: TrayTypeFilter): Promise<number>;
  findById(id: string): Promise<TrayTypeRecord | null>;
  findByCode(code: string): Promise<TrayTypeRecord | null>;
  create(data: TrayTypeWrite): Promise<TrayTypeRecord>;
  update(id: string, data: Partial<TrayTypeWrite>): Promise<TrayTypeRecord>;
  delete(id: string): Promise<TrayTypeRecord>;
  countTraysUsingType(typeId: string): Promise<number>;
}
