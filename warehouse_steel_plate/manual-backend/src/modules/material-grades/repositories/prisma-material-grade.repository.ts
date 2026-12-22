import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../database/prisma.service.js';
import type {
  MaterialGradeRepository,
  MaterialGradeFilter,
  MaterialGradeWrite,
} from './material-grade.repository.interface.js';
import type { MaterialGradeRecord } from '../../../shared/types/persistence-records.js';

@Injectable()
export class PrismaMaterialGradeRepository implements MaterialGradeRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  private buildWhere(filter: MaterialGradeFilter) {
    const where: any = { is_deleted: false };
    if (filter.search) {
      const q = filter.search.trim();
      where.OR = [
        { code: { contains: q, mode: 'insensitive' } },
        { name: { contains: q, mode: 'insensitive' } },
      ];
    }
    return where;
  }

  async findMatching(
    filter: MaterialGradeFilter,
    skip?: number,
    limit?: number,
  ): Promise<MaterialGradeRecord[]> {
    return this.prisma.material_grade.findMany({
      where: this.buildWhere(filter),
      skip,
      take: limit,
      orderBy: { code: 'asc' },
    });
  }

  async countMatching(filter: MaterialGradeFilter): Promise<number> {
    return this.prisma.material_grade.count({
      where: this.buildWhere(filter),
    });
  }

  async findById(id: string): Promise<MaterialGradeRecord | null> {
    const record = await this.prisma.material_grade.findUnique({
      where: { id },
    });
    if (!record || record.is_deleted) return null;
    return record;
  }

  async findByCode(code: string): Promise<MaterialGradeRecord | null> {
    const record = await this.prisma.material_grade.findUnique({
      where: { code },
    });
    if (!record || record.is_deleted) return null;
    return record;
  }

  async create(data: MaterialGradeWrite): Promise<MaterialGradeRecord> {
    return this.prisma.material_grade.create({
      data: {
        code: data.code,
        name: data.name ?? null,
        description: data.description ?? null,
        is_deleted: false,
        created_by: data.created_by ?? null,
      },
    });
  }

  async update(
    id: string,
    data: Partial<MaterialGradeWrite>,
  ): Promise<MaterialGradeRecord> {
    return this.prisma.material_grade.update({
      where: { id },
      data: {
        ...(data.code !== undefined && { code: data.code }),
        ...(data.name !== undefined && { name: data.name }),
        ...(data.description !== undefined && {
          description: data.description,
        }),
        ...(data.updated_by !== undefined && { updated_by: data.updated_by }),
      },
    });
  }

  async delete(id: string): Promise<MaterialGradeRecord> {
    return this.prisma.material_grade.update({
      where: { id },
      data: {
        is_deleted: true,
      },
    });
  }

  async countMaterialsUsingGrade(gradeId: string): Promise<number> {
    return this.prisma.material.count({
      where: { material_grade_id: gradeId, is_deleted: false },
    });
  }
}
