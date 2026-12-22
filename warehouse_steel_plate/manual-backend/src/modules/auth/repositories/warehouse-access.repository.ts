import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../database/prisma.service.js';
import { ADMIN_ROLE } from '../constants/roles.js';

export type WarehouseEntity =
  | 'warehouse'
  | 'tower'
  | 'zone'
  | 'node'
  | 'location';

@Injectable()
export class WarehouseAccessRepository {
  constructor(
    @Inject(PrismaService) private readonly database: PrismaService,
  ) {}
  /** Warehouse ids the account may use, or null when it may use all of them. */
  async allowedIds(userId: string): Promise<string[] | null> {
    const account = await this.database.account.findUnique({
      where: { id: userId },
      select: {
        is_all_warehouses: true,
        roles: {

          select: { role: { select: { code: true } } },
        },
        warehouses: { select: { warehouse_id: true } },
      },
    });
    if (!account) return [];
    if (
      account.is_all_warehouses ||
      account.roles.some((r) => r.role.code === ADMIN_ROLE)
    )
      return null;
    return account.warehouses.map((w) => w.warehouse_id);
  }
  async warehouseOf(
    entity: WarehouseEntity,
    id: string,
  ): Promise<string | null> {
    switch (entity) {
      case 'warehouse':
        return (
          (
            await this.database.warehouse.findUnique({
              where: { id },
              select: { id: true },
            })
          )?.id ?? null
        );
      case 'tower':
        return (
          (
            await this.database.tower.findUnique({
              where: { id },
              select: { warehouse_id: true },
            })
          )?.warehouse_id ?? null
        );
      case 'zone': {
        const zone = await this.database.zone.findUnique({
          where: { id },
          select: { warehouse_id: true, tower: { select: { warehouse_id: true } } },
        });
        return zone?.tower?.warehouse_id ?? zone?.warehouse_id ?? null;
      }
      case 'node': {
        const node = await this.database.node.findUnique({
          where: { id },
          select: { warehouse_id: true, tower: { select: { warehouse_id: true } } },
        });
        return node?.tower?.warehouse_id ?? node?.warehouse_id ?? null;
      }
      case 'location': {
        const location = await this.database.location.findUnique({
          where: { id },
          select: {
            warehouse_id: true,
            tower: { select: { warehouse_id: true } },
            node: { select: { warehouse_id: true } },
            zone: { select: { warehouse_id: true } },
          },
        });
        return location?.warehouse_id ?? location?.tower?.warehouse_id ?? location?.node?.warehouse_id ?? location?.zone?.warehouse_id ?? null;
      }
    }
  }

  async assert(userId: string, warehouseId: string) {
    const allowed = await this.allowedIds(userId);
    if (allowed !== null && !allowed.includes(warehouseId))
      throw new ForbiddenException('Bạn không được truy cập kho này');
  }
}
