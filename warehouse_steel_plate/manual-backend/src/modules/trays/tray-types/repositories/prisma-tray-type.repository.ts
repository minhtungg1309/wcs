import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../database/prisma.service.js';
import type {
  TrayTypeRepository,
  TrayTypeFilter,
  TrayTypeWrite,
} from './tray-type.repository.interface.js';
import type { TrayTypeRecord } from '../../../../shared/types/persistence-records.js';

@Injectable()
export class PrismaTrayTypeRepository implements TrayTypeRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  private buildWhere(filter: TrayTypeFilter) {
    const where: any = {};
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
    filter: TrayTypeFilter,
    skip?: number,
    limit?: number,
  ): Promise<TrayTypeRecord[]> {
    return this.prisma.tray_type.findMany({
      where: this.buildWhere(filter),
      skip,
      take: limit,
      orderBy: { code: 'asc' },
    }) as unknown as TrayTypeRecord[];
  }

  async countMatching(filter: TrayTypeFilter): Promise<number> {
    return this.prisma.tray_type.count({
      where: this.buildWhere(filter),
    });
  }

  async findById(id: string): Promise<TrayTypeRecord | null> {
    return this.prisma.tray_type.findUnique({
      where: { id },
    }) as unknown as TrayTypeRecord | null;
  }

  async findByCode(code: string): Promise<TrayTypeRecord | null> {
    return this.prisma.tray_type.findUnique({
      where: { code },
    }) as unknown as TrayTypeRecord | null;
  }

  async create(data: TrayTypeWrite): Promise<TrayTypeRecord> {
    return this.prisma.tray_type.create({
      data: {
        code: data.code,
        name: data.name,
        width_mm: data.width_mm,
        length_mm: data.length_mm,
        tare_weight_kg: data.tare_weight_kg,
        max_payload_kg: data.max_payload_kg,
      },
    }) as unknown as TrayTypeRecord;
  }

  async update(
    id: string,
    data: Partial<TrayTypeWrite>,
  ): Promise<TrayTypeRecord> {
    return this.prisma.tray_type.update({
      where: { id },
      data: {
        ...(data.code !== undefined && { code: data.code }),
        ...(data.name !== undefined && { name: data.name }),
        ...(data.width_mm !== undefined && { width_mm: data.width_mm }),
        ...(data.length_mm !== undefined && { length_mm: data.length_mm }),
        ...(data.tare_weight_kg !== undefined && {
          tare_weight_kg: data.tare_weight_kg,
        }),
        ...(data.max_payload_kg !== undefined && {
          max_payload_kg: data.max_payload_kg,
        }),
      },
    }) as unknown as TrayTypeRecord;
  }

  async delete(id: string): Promise<TrayTypeRecord> {
    return this.prisma.tray_type.delete({
      where: { id },
    }) as unknown as TrayTypeRecord;
  }

  async countTraysUsingType(typeId: string): Promise<number> {
    return this.prisma.tray.count({
      where: { tray_type_id: typeId },
    });
  }
}
