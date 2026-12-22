import type { MaterialGradeRecord } from '../../../shared/types/persistence-records.js';

export const MATERIAL_GRADE_REPOSITORY = Symbol('MATERIAL_GRADE_REPOSITORY');

export interface MaterialGradeFilter {
  search?: string;
}

export interface MaterialGradeWrite {
  code: string;
  name?: string | null;
  description?: string | null;
  created_by?: string | null;
  updated_by?: string | null;
}

export interface MaterialGradeRepository {
  findMatching(
    filter: MaterialGradeFilter,
    skip?: number,
    limit?: number,
  ): Promise<MaterialGradeRecord[]>;
  countMatching(filter: MaterialGradeFilter): Promise<number>;
  findById(id: string): Promise<MaterialGradeRecord | null>;
  findByCode(code: string): Promise<MaterialGradeRecord | null>;
  create(data: MaterialGradeWrite): Promise<MaterialGradeRecord>;
  update(
    id: string,
    data: Partial<MaterialGradeWrite>,
  ): Promise<MaterialGradeRecord>;
  delete(id: string): Promise<MaterialGradeRecord>;
  countMaterialsUsingGrade(gradeId: string): Promise<number>;
}
