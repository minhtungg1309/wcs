import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../../database/prisma.service.js';
import { Prisma } from '../../../generated/prisma-client/index.js';

@Injectable()
export class PrismaJobRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async list(
    warehouseId: string,
    search: string,
    page: number,
    limit: number,
    jobType?: 'INBOUND' | 'OUTBOUND' | 'TRANSFER',
  ) {
    const contains = { contains: search, mode: Prisma.QueryMode.insensitive };
    const where: Prisma.JobWhereInput = {
      warehouse_id: warehouseId,
      tray_id: { not: null },
      job_type: jobType ?? { in: ['INBOUND', 'OUTBOUND', 'TRANSFER'] },
      ...(search && {
        OR: [
          { code: contains },
          { tray: { tray_code: contains } },
        ],
      }),
    };
    const [data, total] = await this.prisma.$transaction([
      this.prisma.job.findMany({
        where,
        include: {
          order: {
            select: {
              id: true,
              code: true,
              type: true,
              status: true,
              approval_status: true,
            },
          },
          tray: {
            select: {
              id: true,
              tray_code: true,
              current_weight_kg: true,
              status: true,
            },
          },
          from_location: { select: { id: true, code: true, name: true } },
          to_location: { select: { id: true, code: true, name: true, is_occupied: true } },
          tray_movements: {
            select: {
              id: true,
              status: true,
              created_at: true,
              completed_at: true,
            },
            take: 5,
          },
        },
        orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.job.count({ where }),
    ]);
    return { data, total };
  }

  async getById(warehouseId: string, id: string) {
    const job = await this.prisma.job.findFirst({
      where: { id, warehouse_id: warehouseId },
      include: {
        order: {
          select: {
            id: true,
            code: true,
            type: true,
            status: true,
            approval_status: true,
          },
        },
        tray: {
          select: {
            id: true,
            tray_code: true,
            total_sheets: true,
            current_weight_kg: true,
            status: true,
            tray_type: { select: { code: true, name: true } },
            material_specification: {
              select: {
                id: true,
                thickness_mm: true,
                weight_per_sheet_kg: true,
                max_sheets_per_tray: true,
                material: {
                  select: {
                    code: true,
                    name: true,
                    width_mm: true,
                    length_mm: true,
                    material_grade: { select: { code: true, name: true } },
                  },
                },
              },
            },
          },
        },
        from_location: { select: { id: true, code: true, name: true } },
        to_location: { select: { id: true, code: true, name: true, is_occupied: true } },
        tray_movements: {
          include: {
            tray: { select: { tray_code: true } },
            from_location: { select: { code: true, name: true } },
            to_location: { select: { code: true, name: true } },
          },
          orderBy: { created_at: 'asc' },
        },
        stock_transactions: {
          select: {
            id: true,
            txn_type: true,
            delta_sheets: true,
            delta_weight_kg: true,
          },
        },
      },
    });
    if (!job) {
      throw new NotFoundException('Không tìm thấy job trong kho');
    }
    return job;
  }

  async cancel(warehouseId: string, id: string, username?: string) {
    return this.prisma.$transaction(async (tx) => {
      if (typeof tx.$queryRaw === 'function') {
        await tx.$queryRaw`SELECT id FROM warehouses WHERE id = ${warehouseId} FOR UPDATE`;
      }
      const job = await tx.job.findFirst({
        where: { id, warehouse_id: warehouseId },
      });
      if (!job) {
        throw new NotFoundException('Không tìm thấy job để hủy');
      }

      if (job.status === 'COMPLETED') {
        throw new ConflictException(
          'Job đã hoàn tất vận hành trong tháp, không thể hủy',
        );
      }
      if (job.status === 'CANCELLED') {
        return job;
      }

      if (job.status === 'RUNNING' && job.job_type === 'OUTBOUND' && job.to_location_id) {
        const port = await tx.location.findUnique({ where: { id: job.to_location_id }, select: { is_occupied: true } });
        if (port?.is_occupied) throw new ConflictException('Không thể hủy job khi khay đã ở cổng xuất.');
      }

      // Chỉ giải phóng trạng thái chiếm chỗ nếu ô đích thực sự chưa có khay nào nằm
      if (job.to_location_id && job.job_type === 'INBOUND') {
        const occupyingTray = await tx.tray.findFirst({
          where: { location_id: job.to_location_id },
          select: { id: true },
        });
        if (!occupyingTray) {
          await tx.location.update({
            where: { id: job.to_location_id },
            data: { is_occupied: false },
          });
        }
      }

      return tx.job.update({
        where: { id },
        data: {
          status: 'CANCELLED',
          updated_by: username,
        },
      });
    });
  }
}
