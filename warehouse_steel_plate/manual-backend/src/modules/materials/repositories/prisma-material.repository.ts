import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../database/prisma.service.js';
import type {
  MaterialRepository,
  MaterialFilter,
  MaterialWrite,
  MaterialSpecificationWrite,
  MaterialWithDetails,
} from './material.repository.interface.js';
import type {
  MaterialRecord,
  MaterialSpecificationRecord,
} from '../../../shared/types/persistence-records.js';

@Injectable()
export class PrismaMaterialRepository implements MaterialRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  private buildWhere(filter: MaterialFilter) {
    const where: any = { is_deleted: false };
    if (filter.search) {
      const q = filter.search.trim();
      where.OR = [
        { code: { contains: q, mode: 'insensitive' } },
        { name: { contains: q, mode: 'insensitive' } },
      ];
    }
    if (filter.material_grade_id) {
      where.material_grade_id = filter.material_grade_id;
    }
    return where;
  }

  async findMatching(
    filter: MaterialFilter,
    skip?: number,
    limit?: number,
  ): Promise<MaterialWithDetails[]> {
    return this.prisma.material.findMany({
      where: this.buildWhere(filter),
      skip,
      take: limit,
      include: {
        material_grade: true,
        specifications: {
          where: { is_deleted: false },
          orderBy: { thickness_mm: 'asc' },
        },
      },
      orderBy: { code: 'asc' },
    }) as unknown as MaterialWithDetails[];
  }

  async countMatching(filter: MaterialFilter): Promise<number> {
    return this.prisma.material.count({
      where: this.buildWhere(filter),
    });
  }

  async findById(id: string): Promise<MaterialWithDetails | null> {
    return this.prisma.material.findUnique({
      where: { id },
      include: {
        material_grade: true,
        specifications: {
          where: { is_deleted: false },
          orderBy: { thickness_mm: 'asc' },
        },
      },
    }) as unknown as MaterialWithDetails | null;
  }

  async findByCode(code: string): Promise<MaterialRecord | null> {
    return this.prisma.material.findUnique({
      where: { code },
    }) as unknown as MaterialRecord | null;
  }

  async create(
    data: MaterialWrite,
    specifications?: Omit<MaterialSpecificationWrite, 'material_id'>[],
  ): Promise<MaterialWithDetails> {
    return this.prisma.material.create({
      data: {
        code: data.code,
        name: data.name,
        material_grade_id: data.material_grade_id,
        width_mm: data.width_mm,
        length_mm: data.length_mm,
        storage_duration_days: data.storage_duration_days ?? null,
        is_frequently_used: data.is_frequently_used ?? false,
        description: data.description ?? null,
        created_by: data.created_by ?? null,
        ...(specifications && specifications.length > 0 && {
          specifications: {
            create: specifications.map((s) => ({
              thickness_mm: s.thickness_mm,
              weight_per_sheet_kg: s.weight_per_sheet_kg,
              max_sheets_per_tray: s.max_sheets_per_tray,
              note: s.note ?? null,
              is_deleted: s.is_deleted ?? false,
              created_by: data.created_by ?? null,
            })),
          },
        }),
      },
      include: {
        material_grade: true,
        specifications: {
          where: { is_deleted: false },
          orderBy: { thickness_mm: 'asc' },
        },
      },
    }) as unknown as MaterialWithDetails;
  }

  async update(
    id: string,
    data: Partial<MaterialWrite>,
  ): Promise<MaterialRecord> {
    return this.prisma.material.update({
      where: { id },
      data: {
        ...(data.code !== undefined && { code: data.code }),
        ...(data.name !== undefined && { name: data.name }),
        ...(data.material_grade_id !== undefined && {
          material_grade_id: data.material_grade_id,
        }),
        ...(data.width_mm !== undefined && { width_mm: data.width_mm }),
        ...(data.length_mm !== undefined && { length_mm: data.length_mm }),
        ...(data.storage_duration_days !== undefined && {
          storage_duration_days: data.storage_duration_days,
        }),
        ...(data.is_frequently_used !== undefined && {
          is_frequently_used: data.is_frequently_used,
        }),
        ...(data.description !== undefined && {
          description: data.description,
        }),
        ...(data.updated_by !== undefined && { updated_by: data.updated_by }),
      },
    }) as unknown as MaterialRecord;
  }

  async softDelete(id: string, updatedBy?: string): Promise<MaterialRecord> {
    return this.prisma.material.update({
      where: { id },
      data: {
        is_deleted: true,
        updated_by: updatedBy ?? null,
      },
    }) as unknown as MaterialRecord;
  }

  async findSpecificationById(
    specId: string,
  ): Promise<MaterialSpecificationRecord | null> {
    return this.prisma.material_specification.findUnique({
      where: { id: specId },
    }) as unknown as MaterialSpecificationRecord | null;
  }

  async findSpecificationByMaterialAndThickness(
    materialId: string,
    thicknessMm: number,
  ): Promise<MaterialSpecificationRecord | null> {
    return this.prisma.material_specification.findUnique({
      where: {
        uq_material_specifications_material_thickness: {
          material_id: materialId,
          thickness_mm: thicknessMm,
        },
      },
    }) as unknown as MaterialSpecificationRecord | null;
  }

  async createSpecification(
    data: MaterialSpecificationWrite,
  ): Promise<MaterialSpecificationRecord> {
    return this.prisma.material_specification.create({
      data: {
        material_id: data.material_id,
        thickness_mm: data.thickness_mm,
        weight_per_sheet_kg: data.weight_per_sheet_kg,
        max_sheets_per_tray: data.max_sheets_per_tray,
        note: data.note ?? null,
        is_deleted: data.is_deleted ?? false,
        created_by: data.created_by ?? null,
      },
    }) as unknown as MaterialSpecificationRecord;
  }

  async updateSpecification(
    specId: string,
    data: Partial<MaterialSpecificationWrite>,
  ): Promise<MaterialSpecificationRecord> {
    return this.prisma.material_specification.update({
      where: { id: specId },
      data: {
        ...(data.thickness_mm !== undefined && {
          thickness_mm: data.thickness_mm,
        }),
        ...(data.max_sheets_per_tray !== undefined && {
          max_sheets_per_tray: data.max_sheets_per_tray,
        }),
        ...(data.weight_per_sheet_kg !== undefined && {
          weight_per_sheet_kg: data.weight_per_sheet_kg,
        }),
        ...(data.note !== undefined && { note: data.note }),
        ...(data.is_deleted !== undefined && { is_deleted: data.is_deleted }),
        ...(data.updated_by !== undefined && { updated_by: data.updated_by }),
      },
    }) as unknown as MaterialSpecificationRecord;
  }

  async deleteSpecification(
    specId: string,
  ): Promise<MaterialSpecificationRecord> {
    return this.prisma.material_specification.update({
      where: { id: specId },
      data: { is_deleted: true },
    }) as unknown as MaterialSpecificationRecord;
  }

  async countTraysUsingSpecification(specId: string): Promise<number> {
    return this.prisma.tray.count({
      where: { material_specification_id: specId, is_deleted: false },
    });
  }

  async countActiveTraysByMaterial(materialId: string): Promise<number> {
    return this.prisma.tray.count({
      where: {
        is_deleted: false,
        material_specification: {
          material_id: materialId,
        },
        total_sheets: { gt: 0 },
      },
    });
  }
}
