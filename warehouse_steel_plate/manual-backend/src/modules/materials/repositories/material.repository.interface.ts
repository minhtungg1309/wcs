import type {
  MaterialRecord,
  MaterialSpecificationRecord,
  MaterialGradeRecord,
} from '../../../shared/types/persistence-records.js';

export const MATERIAL_REPOSITORY = Symbol('MATERIAL_REPOSITORY');

export interface MaterialWithDetails extends MaterialRecord {
  material_grade?: MaterialGradeRecord;
  specifications: MaterialSpecificationRecord[];
}

export interface MaterialFilter {
  search?: string;
  material_grade_id?: string;
}

export interface MaterialWrite {
  code: string;
  name: string;
  material_grade_id: string;
  width_mm: number;
  length_mm: number;
  storage_duration_days?: number | null;
  is_frequently_used?: boolean;
  description?: string | null;
  created_by?: string | null;
  updated_by?: string | null;
}

export interface MaterialSpecificationWrite {
  material_id: string;
  thickness_mm: number;
  weight_per_sheet_kg: number;
  max_sheets_per_tray?: number | null;
  note?: string | null;
  is_deleted?: boolean;
  created_by?: string | null;
  updated_by?: string | null;
}

export interface MaterialRepository {
  findMatching(
    filter: MaterialFilter,
    skip?: number,
    limit?: number,
  ): Promise<MaterialWithDetails[]>;
  countMatching(filter: MaterialFilter): Promise<number>;
  findById(id: string): Promise<MaterialWithDetails | null>;
  findByCode(code: string): Promise<MaterialRecord | null>;
  create(
    data: MaterialWrite,
    specifications?: Omit<MaterialSpecificationWrite, 'material_id'>[],
  ): Promise<MaterialWithDetails>;
  update(id: string, data: Partial<MaterialWrite>): Promise<MaterialRecord>;
  softDelete(id: string, updatedBy?: string): Promise<MaterialRecord>;

  // Specifications
  findSpecificationById(specId: string): Promise<MaterialSpecificationRecord | null>;
  findSpecificationByMaterialAndThickness(
    materialId: string,
    thicknessMm: number,
  ): Promise<MaterialSpecificationRecord | null>;
  createSpecification(
    data: MaterialSpecificationWrite,
  ): Promise<MaterialSpecificationRecord>;
  updateSpecification(
    specId: string,
    data: Partial<MaterialSpecificationWrite>,
  ): Promise<MaterialSpecificationRecord>;
  deleteSpecification(specId: string): Promise<MaterialSpecificationRecord>;
  countTraysUsingSpecification(specId: string): Promise<number>;
  countActiveTraysByMaterial(materialId: string): Promise<number>;
}
