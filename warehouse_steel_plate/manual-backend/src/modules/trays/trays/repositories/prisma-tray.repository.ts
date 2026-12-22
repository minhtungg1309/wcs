import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../database/prisma.service.js';
import type {
  TrayRepository,
  TrayFilter,
  TrayWrite,
  TrayWithDetails,
  InventoryReportFilter,
  InventoryReportItem,
  InventoryTransactionFilter,
  InventoryTransactionItem,
} from './tray.repository.interface.js';
import type { TrayRecord } from '../../../../shared/types/persistence-records.js';

@Injectable()
export class PrismaTrayRepository implements TrayRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  private buildWhere(filter: TrayFilter) {
    const where: any = { is_deleted: false };
    if (filter.search) {
      where.tray_code = { contains: filter.search.trim(), mode: 'insensitive' };
    }
    if (filter.warehouse_id) {
      where.warehouse_id = filter.warehouse_id;
    }
    if (filter.tray_type_id) {
      where.tray_type_id = filter.tray_type_id;
    }
    if (filter.material_specification_id) {
      where.material_specification_id = filter.material_specification_id;
    }
    if (filter.status) {
      where.status = filter.status;
    }
    if (filter.is_empty !== undefined) {
      where.total_sheets = filter.is_empty ? 0 : { gt: 0 };
    }
    if (filter.in_storage !== undefined) {
      where.location_id = filter.in_storage ? { not: null } : null;
    }
    return where;
  }

  private defaultIncludes = {
    tray_type: true,
    warehouse: true,
    handoff_location: { select: { id: true, code: true, tower_id: true } },
    location: {
      include: {
        zone: true,
      },
    },
    material_specification: {
      include: {
        material: {
          include: {
            material_grade: true,
          },
        },
      },
    },
  };

  async findMatching(
    filter: TrayFilter,
    skip?: number,
    limit?: number,
  ): Promise<TrayWithDetails[]> {
    return this.prisma.tray.findMany({
      where: this.buildWhere(filter),
      skip,
      take: limit,
      include: this.defaultIncludes,
      orderBy: { tray_code: 'asc' },
    }) as unknown as TrayWithDetails[];
  }

  async countMatching(filter: TrayFilter): Promise<number> {
    return this.prisma.tray.count({
      where: this.buildWhere(filter),
    });
  }

  async findInventoryReport(
    filter: InventoryReportFilter,
    skip: number,
    limit: number,
  ): Promise<{ items: InventoryReportItem[]; total: number }> {
    const where: any = {
      is_deleted: false,
      total_sheets: { gt: 0 },
    };
    if (filter.warehouse_id) {
      where.warehouse_id = filter.warehouse_id;
    }
    if (filter.in_storage !== undefined) {
      where.location_id = filter.in_storage ? { not: null } : null;
    }
    if (filter.material_id || filter.material_grade_id) {
      where.material_specification = {
        material: {
          ...(filter.material_id ? { id: filter.material_id } : {}),
          ...(filter.material_grade_id ? { material_grade_id: filter.material_grade_id } : {}),
        },
      };
    }
    const q = filter.search?.trim();
    if (q) {
      where.OR = [
        { tray_code: { contains: q, mode: 'insensitive' } },
        { location: { code: { contains: q, mode: 'insensitive' } } },
        { material_specification: { material: { code: { contains: q, mode: 'insensitive' } } } },
        { material_specification: { material: { name: { contains: q, mode: 'insensitive' } } } },
        { material_specification: { material: { material_grade: { code: { contains: q, mode: 'insensitive' } } } } },
      ];
    }

    const [trays, activeJobs] = await Promise.all([
      this.prisma.tray.findMany({
        where,
        include: {
          location: {
            include: {
              tower: { select: { id: true, code: true, name: true, tower_order: true } },
            },
          },
          material_specification: {
            include: {
              material: {
                include: {
                  material_grade: true,
                },
              },
            },
          },
        },
      }),
      this.prisma.job.findMany({
        where: {
          ...(filter.warehouse_id ? { warehouse_id: filter.warehouse_id } : {}),
          status: { in: ['PENDING', 'RUNNING'] },
          tray_id: { not: null },
        },
        select: { tray_id: true },
      }),
    ]);

    const reservedTrayIds = new Set(
      activeJobs.map((j) => j.tray_id).filter((id): id is string => Boolean(id)),
    );

    const grouped = new Map<string, InventoryReportItem & { _posMeta: Array<{ order: number; pos: InventoryReportItem['positions'][number] }> }>();

    for (const tray of trays) {
      const spec = tray.material_specification;
      const mat = spec?.material;
      if (!spec || !mat) continue;

      const width = Number(mat.width_mm ?? 0);
      const length = Number(mat.length_mm ?? 0);
      const thickness = Number(spec.thickness_mm ?? 0);
      const sheets = Number(tray.total_sheets ?? 0);
      const weightKg = Number(tray.current_weight_kg ?? 0);

      let group = grouped.get(spec.id);
      if (!group) {
        group = {
          material_specification_id: spec.id,
          material_id: mat.id,
          material_code: mat.code,
          material_name: mat.name,
          material_grade_code: mat.material_grade?.code ?? '',
          material_grade_name: mat.material_grade?.name ?? null,
          width_mm: width,
          length_mm: length,
          thickness_mm: thickness,
          specification: `${width} × ${length} × ${thickness} mm`,
          unit: 'Tấm',
          total_positions: 0,
          total_inventory: 0,
          total_weight_kg: 0,
          positions: [],
          _posMeta: [],
        };
        grouped.set(spec.id, group);
      }

      const loc = tray.location;
      const tower = loc?.tower;
      const towerName = tower?.name ?? (loc ? 'Mặt sàn' : 'Chưa vào ô');
      const towerOrder = tower?.tower_order ?? (loc ? 9998 : 9999);

      group.total_positions += 1;
      group.total_inventory += sheets;
      group.total_weight_kg = Number((group.total_weight_kg + weightKg).toFixed(2));
      group._posMeta.push({
        order: towerOrder,
        pos: {
          tray_id: tray.id,
          tray_code: tray.tray_code,
          tower_name: towerName,
          tower_code: tower?.code ?? null,
          level_number: loc?.level_number ?? null,
          location_code: loc?.code ?? 'Ngoài kho',
          location_scope: loc?.location_scope ?? null,
          status: tray.status,
          is_reserved: reservedTrayIds.has(tray.id),
          quantity: sheets,
          weight_kg: weightKg,
          unit: 'Tấm',
        },
      });
    }

    const allItems: InventoryReportItem[] = [...grouped.values()]
      .sort((a, b) =>
        a.material_code.localeCompare(b.material_code, undefined, { numeric: true }) ||
        a.thickness_mm - b.thickness_mm,
      )
      .map(({ _posMeta, ...item }) => ({
        ...item,
        positions: _posMeta
          .sort((a, b) =>
            a.order - b.order ||
            a.pos.location_code.localeCompare(b.pos.location_code, undefined, { numeric: true }) ||
            a.pos.tray_code.localeCompare(b.pos.tray_code, undefined, { numeric: true }),
          )
          .map((entry) => entry.pos),
      }));

    return {
      items: allItems.slice(skip, skip + limit),
      total: allItems.length,
    };
  }

  async findInventoryTransactions(
    filter: InventoryTransactionFilter,
    skip: number,
    limit: number,
  ): Promise<{ items: InventoryTransactionItem[]; total: number }> {
    const where: any = {};
    if (filter.warehouse_id) {
      where.tray = { warehouse_id: filter.warehouse_id };
    }
    if (filter.material_id) {
      where.material_specification = { material_id: filter.material_id };
    }
    if (filter.transaction_type?.trim()) {
      where.txn_type = filter.transaction_type.trim().toUpperCase();
    }
    if (filter.start_date || filter.end_date) {
      const createdAt: Record<string, Date> = {};
      if (filter.start_date) {
        const start = new Date(`${filter.start_date}T00:00:00.000`);
        if (!Number.isNaN(start.getTime())) createdAt.gte = start;
      }
      if (filter.end_date) {
        const end = new Date(`${filter.end_date}T23:59:59.999`);
        if (!Number.isNaN(end.getTime())) createdAt.lte = end;
      }
      if (Object.keys(createdAt).length) {
        where.created_at = createdAt;
      }
    }
    const q = filter.search?.trim();
    if (q) {
      where.OR = [
        { tray: { tray_code: { contains: q, mode: 'insensitive' } } },
        { job: { code: { contains: q, mode: 'insensitive' } } },
        { material_specification: { material: { code: { contains: q, mode: 'insensitive' } } } },
        { material_specification: { material: { name: { contains: q, mode: 'insensitive' } } } },
        { material_specification: { material: { material_grade: { code: { contains: q, mode: 'insensitive' } } } } },
      ];
    }

    const [total, rows] = await Promise.all([
      this.prisma.tray_stock_transaction.count({ where }),
      this.prisma.tray_stock_transaction.findMany({
        where,
        skip,
        take: limit,
        orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
        include: {
          tray: {
            include: {
              location: {
                include: {
                  tower: { select: { name: true, code: true } },
                },
              },
            },
          },
          material_specification: {
            include: {
              material: {
                include: {
                  material_grade: { select: { code: true } },
                },
              },
            },
          },
          job: {
            include: {
              from_location: {
                include: {
                  tower: { select: { name: true, code: true } },
                },
              },
              to_location: {
                include: {
                  tower: { select: { name: true, code: true } },
                },
              },
            },
          },
        },
      }),
    ]);

    const items: InventoryTransactionItem[] = rows.map((row) => {
      const spec = row.material_specification;
      const mat = spec?.material;
      const width = Number(mat?.width_mm ?? 0);
      const length = Number(mat?.length_mm ?? 0);
      const thickness = Number(spec?.thickness_mm ?? 0);
      const refLoc =
        row.txn_type === 'OUTBOUND'
          ? row.job?.from_location ?? row.tray?.location ?? null
          : row.job?.to_location ?? row.tray?.location ?? null;
      const rackName =
        refLoc?.tower?.name ?? (refLoc ? 'Mặt sàn' : 'Ngoài kho');

      return {
        id: row.id,
        material_id: mat?.id ?? '',
        material_code: mat?.code ?? '',
        material_name: mat?.name ?? '',
        material_grade_code: mat?.material_grade?.code ?? '',
        specification: mat ? `${width} × ${length} × ${thickness} mm` : '-',
        tray_id: row.tray_id,
        tray_code: row.tray?.tray_code ?? '',
        quantity: Math.abs(Number(row.delta_sheets ?? 0)),
        delta_sheets: Number(row.delta_sheets ?? 0),
        rack_name: rackName,
        location: refLoc?.code ?? '-',
        transaction_type: row.txn_type,
        job_code: row.job?.code ?? null,
        note: row.note ?? null,
        created_by: row.created_by ?? null,
        created_at: row.created_at ?? null,
      };
    });

    return { items, total };
  }

  async findById(id: string): Promise<TrayWithDetails | null> {
    return this.prisma.tray.findFirst({
      where: { id, is_deleted: false },
      include: {
        ...this.defaultIncludes,
        sheet_remnants: {
          where: { status: 'AVAILABLE' },
        },
        stock_transactions: {
          take: 20,
          orderBy: { created_at: 'desc' },
        },
      },
    }) as unknown as TrayWithDetails | null;
  }

  async findByCode(trayCode: string): Promise<TrayRecord | null> {
    return this.prisma.tray.findUnique({
      where: { tray_code: trayCode },
    }) as unknown as TrayRecord | null;
  }

  async create(
    data: TrayWrite,
    initialTransaction?: {
      heat_number?: string;
      bundle_code?: string;
      note?: string;
    },
  ): Promise<TrayWithDetails> {
    if (data.location_id) {
      throw new BadRequestException(
        'Khay chỉ được gán ô lưu trữ khi hoàn thành lệnh nhập kho',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const tray = await tx.tray.create({
        data: {
          tray_code: data.tray_code,
          tray_type_id: data.tray_type_id,
          warehouse_id: data.warehouse_id,
          location_id: null,
          material_specification_id: data.material_specification_id,
          status: data.status || 'IDLE',
          total_sheets: data.total_sheets ?? 0,
          current_weight_kg: data.current_weight_kg ?? 0,
          created_by: data.created_by ?? null,
        },
        include: this.defaultIncludes,
      });

      // Nếu có số tấm ban đầu > 0, tạo giao dịch nhập ban đầu vào sổ cái append-only
      if (data.total_sheets && data.total_sheets > 0) {
        await tx.tray_stock_transaction.create({
          data: {
            tray_id: tray.id,
            material_specification_id: data.material_specification_id,
            txn_type: 'INBOUND',
            delta_sheets: data.total_sheets,
            delta_weight_kg: data.current_weight_kg ?? 0,
            heat_number: initialTransaction?.heat_number ?? null,
            bundle_code: initialTransaction?.bundle_code ?? null,
            note: initialTransaction?.note || 'Khởi tạo tồn kho khay ban đầu',
            created_by: data.created_by ?? null,
          },
        });
      }

      return tray as unknown as TrayWithDetails;
    });
  }

  async update(id: string, data: Partial<TrayWrite>): Promise<TrayWithDetails> {
    return this.prisma.tray.update({
      where: { id },
      data: {
        ...(data.tray_code !== undefined && { tray_code: data.tray_code }),
        ...(data.tray_type_id !== undefined && {
          tray_type_id: data.tray_type_id,
        }),
        ...(data.material_specification_id !== undefined && {
          material_specification_id: data.material_specification_id,
        }),
        ...(data.location_id !== undefined && {
          location_id: data.location_id,
        }),
        ...(data.status !== undefined && { status: data.status }),
        ...(data.total_sheets !== undefined && {
          total_sheets: data.total_sheets,
        }),
        ...(data.current_weight_kg !== undefined && {
          current_weight_kg: data.current_weight_kg,
        }),
        ...(data.updated_by !== undefined && { updated_by: data.updated_by }),
      },
      include: this.defaultIncludes,
    }) as unknown as TrayWithDetails;
  }

  async delete(id: string): Promise<TrayRecord> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.tray.findUnique({ where: { id } });
      const tray = await tx.tray.update({
        where: { id },
        data: { is_deleted: true, location_id: null },
      });
      if (existing?.location_id) {
        await tx.location.update({
          where: { id: existing.location_id },
          data: { is_occupied: false },
        });
      }
      return tray as unknown as TrayRecord;
    });
  }

  async countActiveRemnantsOnTray(trayId: string): Promise<number> {
    return this.prisma.sheet_remnant.count({
      where: { tray_id: trayId, status: 'AVAILABLE' },
    });
  }

  async setLocationOccupied(
    locationId: string,
    isOccupied: boolean,
  ): Promise<void> {
    await this.prisma.location.update({
      where: { id: locationId },
      data: { is_occupied: isOccupied },
    });
  }
}
