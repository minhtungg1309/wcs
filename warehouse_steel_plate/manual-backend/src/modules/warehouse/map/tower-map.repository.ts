import { directionMask, readDirections } from '../nodes/node-directions.js';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { BadRequestException, Inject, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { PrismaService } from '../../../database/prisma.service.js';
import type { Prisma } from '../../../generated/prisma-client/index.js';
import type { SaveTowerMapDto, SaveTowerZonesDto, TowerPositionDto, TowerNodeConfigDto } from './tower-map.dto.js';
import { validateStorageAddresses, validateTowerLayout } from '../towers/tower-address.js';

function resolvePointType(zoneTypeCode?: string | null): string | null {
  switch ((zoneTypeCode || '').trim().toUpperCase()) {
    case 'STORAGE':
      return 'STORAGE';
    case 'LIFTER':
      return 'LIFTER';
    case 'INOUT':
    case 'INBOUND':
    case 'OUTBOUND':
      return 'HANDOFF';
    case 'WAITING':
    case 'BUFFER':
    case 'CHARGING':
      return 'WAIT';
    case 'MOVING':
      return 'ROUTE';
    default:
      return null;
  }
}

@Injectable()
export class TowerMapRepository {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Optional() @Inject(EventEmitter2) private readonly events?: EventEmitter2,
  ) { }

  private async warehouse(tx: Prisma.TransactionClient, id: string, lock = false) {
    if (lock) await tx.$queryRaw`SELECT id FROM warehouses WHERE id = ${id} FOR UPDATE`;
    const warehouse = await tx.warehouse.findFirst({ where: { id, is_deleted: false } });
    if (!warehouse) throw new NotFoundException('Kho không tồn tại.');
    return warehouse;
  }

  async saveGrid(warehouseId: string, input: unknown) {
    const { rows, columns, cell_size, number_tower } = (input ?? {}) as {
      rows?: number;
      columns?: number;
      cell_size?: number;
      number_tower?: number;
    };
    if (
      typeof rows !== 'number' || typeof columns !== 'number' ||
      !Number.isInteger(rows) || !Number.isInteger(columns) ||
      rows < 1 || columns < 1 || rows > 32767 || columns > 32767
    ) {
      throw new BadRequestException('Số hàng và số cột phải là số nguyên dương không quá 32767.');
    }
    if (cell_size !== undefined && (typeof cell_size !== 'number' || !Number.isFinite(cell_size) || cell_size <= 0 || cell_size > 100)) {
      throw new BadRequestException('Kích thước ô phải lớn hơn 0 và không quá 100 m.');
    }
    if (number_tower !== undefined && (typeof number_tower !== 'number' || !Number.isInteger(number_tower) || number_tower < 1 || number_tower > 200)) {
      throw new BadRequestException('Số module phải là số nguyên từ 1 đến 200.');
    }

    return this.db.$transaction(async tx => {
      await this.warehouse(tx, warehouseId, true);
      const outside = await tx.node.count({
        where: {
          warehouse_id: warehouseId,
          is_deleted: false,
          OR: [{ x: { gt: columns } }, { y: { gt: rows } }],
        },
      });
      if (outside) throw new BadRequestException('Có ô vị trí nằm ngoài kích thước mới.');

      if (number_tower !== undefined) {
        const currentTowers = await tx.tower.findMany({
          orderBy: [{ tower_order: 'asc' }, { created_at: 'asc' }],
          where: { warehouse_id: warehouseId, is_deleted: false },
        });
        if (number_tower > currentTowers.length) {
          for (let t = currentTowers.length + 1; t <= number_tower; t++) {
            await tx.tower.create({
              data: { warehouse_id: warehouseId, code: `M${t}`, name: `Module ${t}`, tower_order: t },
            });
          }
          await tx.warehouse.update({ where: { id: warehouseId }, data: { number_tower } });
        } else if (number_tower < currentTowers.length) {
          const removeIds = currentTowers.slice(number_tower).map(t => t.id);
          const removeNodes = await tx.node.findMany({ where: { tower_id: { in: removeIds }, is_deleted: false }, select: { id: true } });
          await this.assertRemovable(tx, removeNodes.map(n => n.id));
          await tx.location.updateMany({ where: { tower_id: { in: removeIds }, is_deleted: false }, data: { is_deleted: true } });
          await tx.node.updateMany({ where: { tower_id: { in: removeIds }, is_deleted: false }, data: { is_deleted: true } });
          await tx.zone.updateMany({ where: { tower_id: { in: removeIds }, is_deleted: false }, data: { is_deleted: true } });
          await tx.tower.updateMany({ where: { id: { in: removeIds } }, data: { is_deleted: true } });
          const total = await tx.location.count({ where: { warehouse_id: warehouseId, is_deleted: false, location_type: { in: ['STORAGE', 'TEMPORARY'] } } });
          await tx.warehouse.update({ where: { id: warehouseId }, data: { number_tower, total_position: total } });
        } else {
          await tx.warehouse.update({ where: { id: warehouseId }, data: { number_tower } });
        }
      }

      const grid = { rows, columns, ...(cell_size !== undefined ? { cell_size } : {}) };
      return tx.warehouseElevation.upsert({
        where: { warehouse_id: warehouseId },
        create: { ...grid, warehouse_id: warehouseId },
        update: grid,
      });
    });
  }

  async read(warehouseId: string) {
    const wh = await this.warehouse(this.db, warehouseId);
    const [elevation, towers, floorNodes, allZones] = await Promise.all([
      this.db.warehouseElevation.findUnique({ where: { warehouse_id: warehouseId } }),
      this.db.tower.findMany({
        where: { warehouse_id: warehouseId, is_deleted: false },
        orderBy: [{ tower_order: 'asc' }, { created_at: 'asc' }],
        include: {
          nodes: {
            where: { is_deleted: false, node_type: 'TOWER' },
            include: { location: true },
          },
        },
      }),
      this.db.node.findMany({
        where: { warehouse_id: warehouseId, node_type: 'FLOOR', is_deleted: false },
        include: { location: true },
        orderBy: [{ y: 'asc' }, { x: 'asc' }],
      }),
      this.db.zone.findMany({
        where: { warehouse_id: warehouseId, is_deleted: false },
        include: {
          zone_type: true,
        },
        orderBy: { created_at: 'asc' },
      }),
    ]);

    const mapNode = (n: (typeof floorNodes)[number]) => {
      const liveLocation = n.location && !n.location.is_deleted ? n.location : null;
      return {
        ...n,
        location: liveLocation,
        locations: liveLocation ? [liveLocation] : [],
        ...readDirections(null),
      };
    };

    const mappedTowers = towers.map(t => {
      const mappedNodes = t.nodes.map(mapNode);
      return {
        ...t,
        max_capacity_kg: t.max_capacity_kg != null ? Number(t.max_capacity_kg) : null,
        nodes: mappedNodes,
        capacity: mappedNodes.filter(n => n.is_storage && n.location).length,
      };
    });

    const mappedFloorNodes = floorNodes.map(mapNode);
    const allLiveNodes = [...mappedTowers.flatMap(t => t.nodes), ...mappedFloorNodes];

    // Only synthesize virtual nodes/zones when this warehouse is synced from Go WCS
    // and has no legacy Node records. Never wipe out a real manual WarehouseElevation!
    if (wh.map_source === 'WCS' && allLiveNodes.length === 0) {
      return this.synthesizeReadFromLocations(warehouseId, towers);
    }

    return {
      elevation: elevation
        ? { ...elevation, cell_size: Number(elevation.cell_size) }
        : null,
      towers: mappedTowers,
      floor_nodes: mappedFloorNodes,
      zones: allZones.map(z => ({
        ...z,
        zone_type_code: z.zone_type?.code,
        zone_type_name: z.zone_type?.name,
        nodes: allLiveNodes.filter(n => n.zone_id === z.id),
      })),
    };
  }

  private async synthesizeReadFromLocations(
    warehouseId: string,
    towers: Array<{
      id: string;
      code: string;
      name: string;
      warehouse_id: string;
      tower_order: number | null;
      status: string;
      max_capacity_kg: any;
      is_deleted: boolean;
      created_at: Date | null;
      updated_at: Date | null;
    }>,
  ) {
    const [locations, zoneTypes] = await Promise.all([
      this.db.location.findMany({
        where: { warehouse_id: warehouseId, is_deleted: false },
        orderBy: [{ level_number: 'asc' }, { code: 'asc' }],
      }),
      this.db.zone_type.findMany(),
    ]);

    if (towers.length === 0 && locations.length === 0) {
      return { elevation: null, towers: [], floor_nodes: [], zones: [] };
    }

    const ztByCode = new Map(zoneTypes.map((zt) => [zt.code.toUpperCase(), zt]));
    const virtualZones: any[] = [];
    const zoneNodesMap = new Map<string, any[]>();

    const ensureZone = (
      towerId: string | null,
      towerCode: string,
      zoneScope: 'TOWER' | 'FLOOR',
      zoneTypeCode: string,
      label: string,
    ) => {
      const zKey = `${towerId ?? 'FLOOR'}:${zoneTypeCode}`;
      let z = virtualZones.find((entry) => entry._key === zKey);
      if (!z) {
        const zt = ztByCode.get(zoneTypeCode);
        z = {
          _key: zKey,
          id: `virt-zone-${zKey}`,
          warehouse_id: warehouseId,
          zone_scope: zoneScope,
          tower_id: towerId,
          zone_type_id: zt?.id ?? `virt-zt-${zoneTypeCode}`,
          code: `${zoneTypeCode}-${towerCode}`,
          name: `${label} ${towerCode}`.trim(),
          description: null,
          is_deleted: false,
          zone_type: zt ?? { id: `virt-zt-${zoneTypeCode}`, code: zoneTypeCode, name: label },
          zone_type_code: zoneTypeCode,
          zone_type_name: zt?.name ?? label,
        };
        virtualZones.push(z);
        zoneNodesMap.set(z.id, []);
      }
      return z;
    };

    const locsByTower = new Map<string, typeof locations>();
    const floorLocs: typeof locations = [];
    for (const loc of locations) {
      if (loc.tower_id && loc.location_scope === 'TOWER') {
        const list = locsByTower.get(loc.tower_id) ?? [];
        list.push(loc);
        locsByTower.set(loc.tower_id, list);
      } else {
        floorLocs.push(loc);
      }
    }

    let cursorX = 1;
    let maxY = 6;
    const mappedTowers: any[] = [];

    for (const t of towers) {
      const tLocs = locsByTower.get(t.id) ?? [];
      let maxLeftDepth = 2;
      let maxRightDepth = 2;
      const levelSet = new Set<number>();

      for (const loc of tLocs) {
        if (loc.level_number != null) levelSet.add(loc.level_number);
        const side = (loc.side_code || '').toUpperCase();
        const depth = Math.max(1, loc.depth_index ?? 1);
        if (side === 'LEFT' || side === 'A' || side === 'B') {
          if (depth > maxLeftDepth) maxLeftDepth = depth;
        } else {
          if (depth > maxRightDepth) maxRightDepth = depth;
        }
      }

      const levels = Array.from(levelSet).sort((a, b) => a - b);
      const minLvl = levels[0] ?? 1;
      const maxLvl = levels[levels.length - 1] ?? 6;
      if (maxLvl > maxY) maxY = maxLvl;

      const lifterX = cursorX + maxLeftDepth;
      const towerNodes: any[] = [];
      const occupiedCoords = new Set<string>();

      const pushNode = (node: any, zone: any) => {
        towerNodes.push(node);
        zoneNodesMap.get(zone.id)?.push(node);
        occupiedCoords.add(`${node.x},${node.y}`);
      };

      // 1. Place every synced WMS Location (STORAGE, BUFFER, HANDOFF)
      for (const loc of tLocs) {
        const lvl = loc.level_number ?? 1;
        const side = (loc.side_code || '').toUpperCase();
        const depth = Math.max(1, loc.depth_index ?? 1);
        const isLeft = side === 'LEFT' || side === 'A' || side === 'B';
        const x =
          loc.display_x != null
            ? loc.display_x
            : isLeft
              ? lifterX - depth
              : lifterX + depth;
        const y = loc.display_y != null ? loc.display_y : lvl;
        if (y > maxY) maxY = y;

        let pointType = 'STORAGE';
        let zoneTypeCode = 'STORAGE';
        let zoneLabel = 'Khu lưu trữ';
        if (loc.location_type === 'BUFFER') {
          pointType = 'WAIT';
          zoneTypeCode = 'BUFFER';
          zoneLabel = 'Khu đệm';
        } else if (loc.location_type === 'HANDOFF') {
          pointType = 'HANDOFF';
          zoneTypeCode = (loc.handoff_direction || 'INOUT').toUpperCase();
          if (!['INOUT', 'INBOUND', 'OUTBOUND'].includes(zoneTypeCode)) {
            zoneTypeCode = 'INOUT';
          }
          zoneLabel = 'Cổng nhập xuất';
        }

        const z = ensureZone(t.id, t.code, 'TOWER', zoneTypeCode, zoneLabel);
        pushNode(
          {
            id: `virt-node-${loc.id}`,
            warehouse_id: warehouseId,
            tower_id: t.id,
            node_type: 'TOWER',
            point_type: pointType,
            zone_id: z.id,
            code: loc.code,
            name: loc.name ?? loc.code,
            x,
            y,
            is_storage: loc.location_type === 'STORAGE',
            side_code: loc.side_code,
            level_number: lvl,
            qrcode: loc.qrcode ?? '',
            value: null,
            is_deleted: false,
            location: loc,
            locations: [loc],
            ...readDirections(null),
          },
          z,
        );
      }

      // 2. Place vertical Lifter shaft at lifterX across minLvl..maxLvl
      const lifterZone = ensureZone(t.id, t.code, 'TOWER', 'LIFTER', 'Thang nâng');
      const movingZone = ensureZone(t.id, t.code, 'TOWER', 'MOVING', 'Trục thang');
      for (let lvl = minLvl; lvl <= maxLvl; lvl++) {
        const isBase = lvl === minLvl;
        const z = isBase ? lifterZone : movingZone;
        pushNode(
          {
            id: `virt-lifter-${t.id}-L${lvl}`,
            warehouse_id: warehouseId,
            tower_id: t.id,
            node_type: 'TOWER',
            point_type: isBase ? 'LIFTER' : 'ROUTE',
            zone_id: z.id,
            code: `${t.code}-L${lvl}-LIFTER`,
            name: `${t.code}-L${lvl}-LIFTER`,
            x: lifterX,
            y: lvl,
            is_storage: false,
            side_code: null,
            level_number: lvl,
            qrcode: '',
            value: null,
            is_deleted: false,
            location: null,
            locations: [],
            ...readDirections(null),
          },
          z,
        );
      }

      // 3. Fill remaining base-level cell next to HANDOFF (so tower footprint is a clean rectangle)
      const towerStartX = cursorX;
      const towerEndX = lifterX + maxRightDepth;
      for (let x = towerStartX; x <= towerEndX; x++) {
        if (!occupiedCoords.has(`${x},${minLvl}`)) {
          pushNode(
            {
              id: `virt-route-${t.id}-${x}-${minLvl}`,
              warehouse_id: warehouseId,
              tower_id: t.id,
              node_type: 'TOWER',
              point_type: 'ROUTE',
              zone_id: movingZone.id,
              code: `${t.code}-${x}-${minLvl}`,
              name: `${t.code}-${x}-${minLvl}`,
              x,
              y: minLvl,
              is_storage: false,
              side_code: null,
              level_number: minLvl,
              qrcode: '',
              value: null,
              is_deleted: false,
              location: null,
              locations: [],
              ...readDirections(null),
            },
            movingZone,
          );
        }
      }

      mappedTowers.push({
        ...t,
        max_capacity_kg: t.max_capacity_kg != null ? Number(t.max_capacity_kg) : null,
        nodes: towerNodes,
        capacity: towerNodes.filter((n) => n.is_storage && n.location).length,
      });

      cursorX = towerEndX + 3; // 2-column gap between towers (matches original M1 x=1..5, M2 x=8..12)
    }

    // 4. Floor locations (if any)
    const mappedFloorNodes: any[] = [];
    if (floorLocs.length > 0) {
      const floorZone = ensureZone(null, 'FLOOR', 'FLOOR', 'STORAGE', 'Khu vực mặt sàn');
      floorLocs.forEach((loc, idx) => {
        const x = loc.display_x ?? cursorX + idx;
        const y = loc.display_y ?? 1;
        const fNode = {
          id: `virt-node-${loc.id}`,
          warehouse_id: warehouseId,
          tower_id: null,
          node_type: 'FLOOR',
          point_type: 'STORAGE',
          zone_id: floorZone.id,
          code: loc.code,
          name: loc.name ?? loc.code,
          x,
          y,
          is_storage: true,
          side_code: loc.side_code,
          level_number: loc.level_number ?? 1,
          qrcode: loc.qrcode ?? '',
          value: null,
          is_deleted: false,
          location: loc,
          locations: [loc],
          ...readDirections(null),
        };
        mappedFloorNodes.push(fNode);
        zoneNodesMap.get(floorZone.id)?.push(fNode);
      });
    }

    const totalCols = Math.max(
      14,
      cursorX + Math.max(0, floorLocs.length - 1),
    );
    const totalRows = Math.max(8, maxY + 2);

    return {
      elevation: {
        warehouse_id: warehouseId,
        rows: totalRows,
        columns: totalCols,
        cell_size: 1,
      },
      towers: mappedTowers,
      floor_nodes: mappedFloorNodes,
      zones: virtualZones.map(({ _key, ...z }) => ({
        ...z,
        nodes: zoneNodesMap.get(z.id) ?? [],
      })),
    };
  }

  private async assertRemovable(tx: Prisma.TransactionClient, nodeIds: string[]) {
    if (!nodeIds.length) return;
    const busy = await tx.location.count({
      where: {
        node_id: { in: nodeIds },
        OR: [
          { is_occupied: true },
          { tray: { isNot: null } },
          { waiting_tray: { isNot: null } },
          { from_jobs: { some: { status: { notIn: ['COMPLETED', 'FAILED', 'CANCELLED'] } } } },
          { to_jobs: { some: { status: { notIn: ['COMPLETED', 'FAILED', 'CANCELLED'] } } } },
        ],
      },
    });
    if (busy) throw new BadRequestException('Không thể bỏ vị trí đang có khay hoặc công việc chưa hoàn tất.');
    const locations = await tx.location.findMany({
      where: { node_id: { in: nodeIds } },
      select: { id: true, warehouse_id: true },
    });
    if (!locations.length) return;
    const planned = await tx.job.findFirst({
      where: {
        warehouse_id: { in: locations.map((location) => location.warehouse_id) },
        status: 'RUNNING',
        OR: locations.flatMap(({ id }) => [
          { outbound_steps: { array_contains: [{ from_location_id: id }] } },
          { outbound_steps: { array_contains: [{ to_location_id: id }] } },
        ]),
      },
      select: { id: true },
    });
    if (planned) throw new BadRequestException('Không thể thay đổi vị trí đang được job xuất giữ chỗ.');
  }

  async saveLayout(warehouseId: string, dto: SaveTowerMapDto) {
    await this.db.$transaction(async tx => {
      await this.warehouse(tx, warehouseId, true);
      const [towers, elevation, floorNodes] = await Promise.all([
        tx.tower.findMany({ where: { warehouse_id: warehouseId, is_deleted: false }, orderBy: [{ tower_order: 'asc' }, { created_at: 'asc' }] }),
        tx.warehouseElevation.findUnique({ where: { warehouse_id: warehouseId } }),
        tx.node.findMany({ where: { warehouse_id: warehouseId, node_type: 'FLOOR', is_deleted: false }, select: { x: true, y: true } }),
      ]);
      if (!elevation) throw new BadRequestException('Hãy thiết lập kích thước bản đồ 2D trước.');
      const floorCellSet = new Set(floorNodes.map(n => `${n.x},${n.y}`));
      validateTowerLayout(dto.towers, elevation.rows, elevation.columns, floorCellSet);

      const submittedIds = new Set(dto.towers.map(t => t.id).filter((id): id is string => Boolean(id)));
      const removedTowers = towers.filter(old => !submittedIds.has(old.id));
      if (removedTowers.length) {
        const removeIds = removedTowers.map(t => t.id);
        const removeNodes = await tx.node.findMany({ where: { tower_id: { in: removeIds }, is_deleted: false }, select: { id: true } });
        await this.assertRemovable(tx, removeNodes.map(n => n.id));
        await tx.location.updateMany({ where: { tower_id: { in: removeIds }, is_deleted: false }, data: { is_deleted: true } });
        await tx.node.updateMany({ where: { tower_id: { in: removeIds }, is_deleted: false }, data: { is_deleted: true } });
        await tx.zone.updateMany({ where: { tower_id: { in: removeIds }, is_deleted: false }, data: { is_deleted: true } });
        await tx.tower.updateMany({ where: { id: { in: removeIds } }, data: { is_deleted: true } });
      }

      let nextOrder = Math.max(0, ...towers.map(t => t.tower_order ?? 0)) + 1;
      for (const tower of dto.towers) {
        const existingTower = tower.id ? towers.find(old => old.id === tower.id) : undefined;
        if (tower.id && !existingTower) throw new BadRequestException('Module không thuộc kho.');
        let targetTowerId: string;
        const towerMeta = {
          name: tower.name.trim(),
          ...(tower.status !== undefined ? { status: tower.status } : {}),
          ...(tower.max_capacity_kg !== undefined ? { max_capacity_kg: tower.max_capacity_kg } : {}),
        };
        if (existingTower) {
          await tx.tower.update({ where: { id: existingTower.id }, data: towerMeta });
          targetTowerId = existingTower.id;
        } else {
          const createdTower = await tx.tower.create({
            data: {
              warehouse_id: warehouseId,
              code: tower.code.trim() || `M${nextOrder}`,
              ...towerMeta,
              status: tower.status || 'NEW',
              tower_order: nextOrder++,
            },
          });
          targetTowerId = createdTower.id;
        }

        const oldNodes = existingTower ? await tx.node.findMany({ where: { tower_id: targetTowerId, node_type: 'TOWER' } }) : [];
        const liveNodes = oldNodes.filter(n => !n.is_deleted);
        const claimed = new Set<string>();
        for (const node of tower.nodes) {
          const existing = node.id ? oldNodes.find(n => n.id === node.id) : oldNodes.find(n => n.x === node.x && n.y === node.y && !n.is_deleted);
          if (node.id && !existing) throw new BadRequestException('Vị trí không thuộc tower.');
          if (existing) {
            if (claimed.has(existing.id)) throw new BadRequestException('Node bị lặp.');
            claimed.add(existing.id);
            await tx.node.update({ where: { id: existing.id }, data: { x: node.x, y: node.y, is_deleted: false } });
          } else {
            const created = await tx.node.create({
              data: {
                warehouse_id: warehouseId,
                tower_id: targetTowerId,
                node_type: 'TOWER',
                code: node.code,
                name: node.name,
                x: node.x,
                y: node.y,
                level_number: node.level_number ?? node.y,
                is_storage: false,
              },
            });
            claimed.add(created.id);
          }
        }
        const removed = liveNodes.filter(n => !claimed.has(n.id)).map(n => n.id);
        await this.assertRemovable(tx, removed);
        if (removed.length) {
          await tx.location.updateMany({ where: { node_id: { in: removed } }, data: { is_deleted: true } });
          await tx.node.updateMany({ where: { id: { in: removed } }, data: { is_deleted: true } });
        }
      }

      const [liveTowers, total] = await Promise.all([
        tx.tower.count({ where: { warehouse_id: warehouseId, is_deleted: false } }),
        tx.location.count({ where: { warehouse_id: warehouseId, is_deleted: false, location_type: { in: ['STORAGE', 'TEMPORARY'] } } }),
      ]);
      await tx.warehouse.update({ where: { id: warehouseId }, data: { number_tower: liveTowers, total_position: total } });
    }, { timeout: 30000 });
    return this.read(warehouseId);
  }

  async saveZones(warehouseId: string, dto: SaveTowerZonesDto) {
    await this.db.$transaction(async tx => {
      await this.warehouse(tx, warehouseId, true);
      const [towers, previousZones, grid, allWarehouseNodes] = await Promise.all([
        tx.tower.findMany({ where: { warehouse_id: warehouseId, is_deleted: false } }),
        tx.zone.findMany({ where: { warehouse_id: warehouseId, is_deleted: false } }),
        tx.warehouseElevation.findUnique({ where: { warehouse_id: warehouseId } }),
        tx.node.findMany({
          where: { warehouse_id: warehouseId },
          orderBy: [{ is_deleted: 'asc' }, { created_at: 'asc' }],
          select: { id: true, tower_id: true, node_type: true, x: true, y: true, is_deleted: true },
        }),
      ]);

      const towerIds = towers.map(t => t.id);
      const towerIdSet = new Set(towerIds);
      const liveTowerCellSet = new Set(
        allWarehouseNodes.filter(n => !n.is_deleted && n.node_type === 'TOWER').map(n => `${n.x},${n.y}`),
      );
      const floorNodeByCell = new Map<string, { id: string; x: number; y: number; is_deleted: boolean }>();
      for (const n of allWarehouseNodes) {
        if (n.node_type === 'FLOOR') {
          const key = `${n.x},${n.y}`;
          if (!floorNodeByCell.has(key)) floorNodeByCell.set(key, n);
        }
      }

      const retainedZones = new Set<string>();
      const assignedNodes = new Set<string>();
      const seenZoneCodes = new Set<string>();

      for (const zone of dto.zones) {
        const normalizedCode = zone.code.trim();
        const codeKey = normalizedCode.toUpperCase();
        if (seenZoneCodes.has(codeKey)) {
          throw new BadRequestException(`Mã khu vực "${normalizedCode}" bị trùng trong kho.`);
        }
        seenZoneCodes.add(codeKey);

        const isFloor = zone.zone_scope === 'FLOOR' || Boolean(zone.floor_cells?.length) || !zone.tower_id;
        const zoneScope: 'TOWER' | 'FLOOR' = isFloor ? 'FLOOR' : 'TOWER';
        const towerId = isFloor ? null : (zone.tower_id ?? null);

        if (!isFloor && (!towerId || !towerIdSet.has(towerId))) {
          throw new BadRequestException('Khu vực tháp phải thuộc một module tháp hợp lệ.');
        }
        if (zone.id) {
          const prev = previousZones.find(z => z.id === zone.id);
          if (!prev || prev.zone_scope !== zoneScope || prev.tower_id !== towerId || retainedZones.has(zone.id)) {
            throw new BadRequestException('Khu vực không thuộc phạm vi hợp lệ hoặc bị lặp.');
          }
        }

        const type = await tx.zone_type.findUnique({ where: { id: zone.zone_type_id } });
        if (!type) throw new BadRequestException('Loại khu vực không hợp lệ.');

        const typeCode = type.code.trim().toUpperCase();
        const isStorageType = typeCode === 'STORAGE';
        const isHandoffType = typeCode === 'INOUT' || typeCode === 'INBOUND' || typeCode === 'OUTBOUND';
        const isBufferType = typeCode === 'BUFFER';
        const hasLocation = isFloor
          ? (isStorageType || isBufferType)
          : (isStorageType || isHandoffType || isBufferType);
        const towerLocationType = isStorageType
          ? 'STORAGE'
          : isHandoffType
            ? 'HANDOFF'
            : 'BUFFER';

        let nodeIds = zone.node_ids;
        if (isFloor) {
          if (!grid) throw new BadRequestException('Hãy lưu kích thước bản đồ trước.');
          if (!zone.floor_cells?.length) throw new BadRequestException('Khu vực mặt sàn cần ít nhất một vị trí.');
          nodeIds = [];
          for (const { x, y } of zone.floor_cells) {
            if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y) || x < 1 || y < 1 || x > grid.columns || y > grid.rows) {
              throw new BadRequestException('Ô mặt sàn nằm ngoài bản đồ.');
            }
            const key = `${x},${y}`;
            if (liveTowerCellSet.has(key)) {
              throw new BadRequestException('Ô mặt sàn trùng với ô của tháp.');
            }
            let floorNode = floorNodeByCell.get(key);
            if (floorNode) {
              if (floorNode.is_deleted) {
                await tx.node.update({ where: { id: floorNode.id }, data: { is_deleted: false } });
                floorNode.is_deleted = false;
              }
            } else {
              const code = `SAN-${x}-${y}`;
              const created = await tx.node.create({
                data: {
                  warehouse_id: warehouseId,
                  tower_id: null,
                  node_type: 'FLOOR',
                  code,
                  name: code,
                  x,
                  y,
                  is_storage: false,
                },
              });
              floorNode = { id: created.id, x, y, is_deleted: false };
              floorNodeByCell.set(key, floorNode);
            }
            nodeIds.push(floorNode.id);
          }
        }

        if (!nodeIds.length) throw new BadRequestException('Khu vực cần ít nhất một vị trí.');
        for (const id of nodeIds) {
          if (assignedNodes.has(id)) throw new BadRequestException('Một node không thể thuộc nhiều khu vực.');
          assignedNodes.add(id);
        }

        const nodes = await tx.node.findMany({
          where: {
            id: { in: nodeIds },
            warehouse_id: warehouseId,
            node_type: zoneScope,
            tower_id: towerId,
            is_deleted: false,
          },
        });
        if (nodes.length !== nodeIds.length) {
          throw new BadRequestException('Node không thuộc phạm vi khu vực hoặc bị lặp.');
        }

        if (!hasLocation) await this.assertRemovable(tx, nodes.map(n => n.id));

        const zoneData = {
          warehouse_id: warehouseId,
          zone_scope: zoneScope,
          tower_id: towerId,
          name: zone.name.trim(),
          code: normalizedCode,
          zone_type_id: type.id,
        };
        const saved = zone.id
          ? await tx.zone.update({ where: { id: zone.id }, data: zoneData })
          : await tx.zone.create({ data: zoneData });
        retainedZones.add(saved.id);

        const pointType = resolvePointType(type.code);

        if (!isFloor && towerId) {
          const towerMeta = towers.find((t) => t.id === towerId);
          const towerCode = towerMeta?.code || 'T';
          // Preserve side labels already assigned to a column in this tower; assign only missing ones.
          const [allStorage, lifterNode] = await Promise.all([
            tx.node.findMany({ where: { tower_id: towerId, is_deleted: false, is_storage: true } }),
            tx.node.findFirst({
              where: { tower_id: towerId, is_deleted: false, point_type: 'LIFTER' },
              select: { x: true },
            }),
          ]);
          const sides = new Map<number, string>();
          for (const node of allStorage) if (node.side_code) sides.set(node.x, node.side_code);
          for (const x of [...new Set(nodes.map(n => n.x))].sort((a, b) => a - b)) {
            if (!sides.has(x)) {
              let index = 1;
              const used = new Set(sides.values());
              let side = 'A';
              while (used.has(side)) {
                index++;
                side = index <= 26 ? String.fromCharCode(64 + index) : `S${index}`;
              }
              sides.set(x, side);
            }
          }

          // Precompute depth_index per (side, level) when a tower has a LIFTER axis
          const depthByNodeId = new Map<string, number>();
          if (isStorageType) {
            const byLane = new Map<string, typeof nodes>();
            for (const n of nodes) {
              const s = (n.side_code || sides.get(n.x) || 'A').trim().toUpperCase();
              const lv = n.level_number || n.y;
              const k = `${s}:${lv}`;
              const arr = byLane.get(k) ?? [];
              arr.push(n);
              byLane.set(k, arr);
            }
            for (const laneNodes of byLane.values()) {
              const ordered = [...laneNodes].sort((a, b) => {
                if (lifterNode) {
                  return Math.abs(a.x - lifterNode.x) - Math.abs(b.x - lifterNode.x);
                }
                return a.x - b.x;
              });
              ordered.forEach((n, idx) => depthByNodeId.set(n.id, idx + 1));
            }
          }

          const normalizedTypeCode = type.code.trim().toUpperCase();
          const handoffDir = isHandoffType
            ? (['INOUT', 'INBOUND', 'OUTBOUND'].includes(normalizedTypeCode) ? normalizedTypeCode : 'INOUT')
            : null;

          for (const node of nodes) {
            const resolvedSide = node.side_code || sides.get(node.x)!;
            const resolvedLevel = node.level_number || node.y;
            const storageAddress = { side_code: resolvedSide, level_number: resolvedLevel };
            const nonStorageAddress = { side_code: null as string | null, level_number: resolvedLevel };
            const locAddress = isStorageType ? storageAddress : nonStorageAddress;
            const laneCode = isStorageType
              ? `${towerCode}-${resolvedSide.trim().toUpperCase()}-L${String(resolvedLevel).padStart(2, '0')}`
              : null;
            const depthIndex = isStorageType ? (depthByNodeId.get(node.id) ?? 1) : 1;
            await tx.node.update({
              where: { id: node.id },
              data: {
                zone_id: saved.id,
                point_type: pointType,
                is_storage: isStorageType,
                ...locAddress,
              },
            });
            if (hasLocation) {
              const existingLoc = await tx.location.findUnique({ where: { node_id: node.id } });
              if (existingLoc && (
                existingLoc.location_type !== towerLocationType ||
                (isHandoffType && (
                  existingLoc.zone_id !== saved.id ||
                  previousZones.find((previous) => previous.id === saved.id)?.zone_type_id !== type.id
                ))
              )) {
                await this.assertRemovable(tx, [node.id]);
              }
              const locData = {
                warehouse_id: warehouseId,
                location_scope: 'TOWER',
                tower_id: towerId,
                zone_id: saved.id,
                location_type: towerLocationType,
                lane_code: laneCode,
                depth_index: depthIndex,
                handoff_direction: handoffDir,
                ...locAddress,
                is_deleted: false,
              };
              if (existingLoc) {
                await tx.location.update({ where: { id: existingLoc.id }, data: locData });
              } else {
                await tx.location.create({
                  data: { ...locData, node_id: node.id, code: node.code, name: node.name, qrcode: node.qrcode || node.code },
                });
              }
            } else {
              await tx.location.updateMany({ where: { node_id: node.id, is_deleted: false }, data: { is_deleted: true } });
            }
          }
        } else {
          // FLOOR zone: temporary storage locations (STORAGE / BUFFER) do not require tower_id, side_code, or level_number.
          for (const node of nodes) {
            await tx.node.update({
              where: { id: node.id },
              data: {
                zone_id: saved.id,
                point_type: pointType,
                is_storage: hasLocation,
                side_code: null,
                level_number: null,
              },
            });
            if (hasLocation) {
              const existingLoc = await tx.location.findUnique({ where: { node_id: node.id } });
              const locData = {
                warehouse_id: warehouseId,
                location_scope: 'FLOOR',
                tower_id: null,
                zone_id: saved.id,
                location_type: 'TEMPORARY',
                side_code: null,
                level_number: null,
                is_deleted: false,
              };
              if (existingLoc) {
                await tx.location.update({ where: { id: existingLoc.id }, data: locData });
              } else {
                await tx.location.create({
                  data: { ...locData, node_id: node.id, code: node.code, name: node.name, qrcode: node.qrcode || node.code },
                });
              }
            } else {
              await tx.location.updateMany({ where: { node_id: node.id, is_deleted: false }, data: { is_deleted: true } });
            }
          }
        }
      }

      // Unassigned nodes cleanup
      const unassigned = await tx.node.findMany({
        where: {
          warehouse_id: warehouseId,
          is_deleted: false,
          zone_id: { not: null },
          id: { notIn: [...assignedNodes] },
        },
        select: { id: true, node_type: true },
      });
      await this.assertRemovable(tx, unassigned.map(n => n.id));
      if (unassigned.length) {
        const unassignedTowerIds = unassigned.filter(n => n.node_type === 'TOWER').map(n => n.id);
        const unassignedFloorIds = unassigned.filter(n => n.node_type === 'FLOOR').map(n => n.id);
        await tx.location.updateMany({ where: { node_id: { in: unassigned.map(n => n.id) } }, data: { is_deleted: true } });
        if (unassignedTowerIds.length) {
          await tx.node.updateMany({
            where: { id: { in: unassignedTowerIds } },
            data: { zone_id: null, is_storage: false, point_type: null },
          });
        }
        // Soft-delete orphan floor nodes so cells are immediately freed on the unified grid.
        if (unassignedFloorIds.length) {
          await tx.node.updateMany({
            where: { id: { in: unassignedFloorIds } },
            data: { zone_id: null, is_storage: false, point_type: null, is_deleted: true },
          });
        }
      }

      await tx.zone.updateMany({
        where: { warehouse_id: warehouseId, is_deleted: false, id: { notIn: [...retainedZones] } },
        data: { is_deleted: true },
      });

      for (const towerId of towerIds) {
        const storageNodes = await tx.node.findMany({ where: { tower_id: towerId, is_deleted: false, is_storage: true } });
        validateStorageAddresses(storageNodes);
      }

      const total = await tx.location.count({ where: { warehouse_id: warehouseId, is_deleted: false, location_type: { in: ['STORAGE', 'TEMPORARY'] } } });
      await tx.warehouse.update({ where: { id: warehouseId }, data: { total_position: total } });
    }, { timeout: 30000 });
    return this.read(warehouseId);
  }

  async configureNode(warehouseId: string, nodeId: string, dto: TowerNodeConfigDto) {
    return this.db.$transaction(async tx => {
      await this.warehouse(tx, warehouseId, true);
      const node = await tx.node.findFirst({
        where: { id: nodeId, warehouse_id: warehouseId, is_deleted: false },
      });
      if (!node) throw new NotFoundException('Node không thuộc kho.');

      const data: Prisma.NodeUncheckedUpdateInput = {};
      if (dto.name !== undefined) {
        if (!dto.name?.trim()) throw new BadRequestException('Tên vị trí không được trống.');
        data.name = dto.name.trim();
      }
      if (dto.qrcode !== undefined) data.qrcode = dto.qrcode;
      if (dto.value !== undefined) data.value = dto.value;
      if (dto.side_code !== undefined || dto.level_number !== undefined) {
        if (node.node_type !== 'TOWER' || !node.tower_id || !node.is_storage) {
          throw new BadRequestException('Chỉ vị trí lưu trữ trong tháp mới có bên chứa và mức khay.');
        }
        const address = {
          side_code: dto.side_code?.trim().toUpperCase() || node.side_code,
          level_number: dto.level_number ?? node.level_number,
        };
        if (address.side_code !== node.side_code || address.level_number !== node.level_number) {
          await this.assertRemovable(tx, [node.id]);
        }
        const others = await tx.node.findMany({
          where: { tower_id: node.tower_id, is_deleted: false, is_storage: true, id: { not: node.id } },
        });
        validateStorageAddresses([...others, address]);
        Object.assign(data, address);
      }

      const updated = await tx.node.update({ where: { id: node.id }, data });
      await tx.location.updateMany({
        where: { node_id: node.id, is_deleted: false },
        data: {
          ...(dto.name !== undefined ? { name: updated.name } : {}),
          ...(dto.qrcode !== undefined ? { qrcode: updated.qrcode } : {}),
          ...(node.node_type === 'TOWER' && (dto.side_code !== undefined || dto.level_number !== undefined)
            ? { side_code: updated.side_code, level_number: updated.level_number }
            : {}),
        },
      });
      return { ...updated, ...readDirections(null) };
    });
  }

  async updatePosition(warehouseId: string, id: string, dto: TowerPositionDto) {
    const updated = await this.db.$transaction(async tx => {
      await this.warehouse(tx, warehouseId, true);
      const location = await tx.location.findFirst({
        where: { id, warehouse_id: warehouseId, is_deleted: false },
      });
      if (!location) throw new NotFoundException('Vị trí không thuộc kho.');

      const data: Prisma.LocationUncheckedUpdateInput = {
        name: dto.name.trim(),
        ...(dto.qrcode !== undefined ? { qrcode: dto.qrcode } : {}),
      };
      const nodeData: Prisma.NodeUncheckedUpdateInput = {
        name: dto.name.trim(),
        ...(dto.qrcode !== undefined ? { qrcode: dto.qrcode } : {}),
      };

      if (location.location_scope === 'TOWER' && location.tower_id) {
        const address = {
          side_code: dto.side_code?.trim().toUpperCase() || location.side_code,
          level_number: dto.level_number ?? location.level_number,
        };
        if (location.node_id) {
          if (address.side_code !== location.side_code || address.level_number !== location.level_number) {
            await this.assertRemovable(tx, [location.node_id]);
          }
          const others = await tx.node.findMany({
            where: { tower_id: location.tower_id, is_deleted: false, is_storage: true, id: { not: location.node_id } },
          });
          validateStorageAddresses([...others, address]);
        }
        Object.assign(data, address);
        Object.assign(nodeData, address);
      }

      if (location.node_id) {
        await tx.node.update({ where: { id: location.node_id }, data: nodeData });
      }
      return tx.location.update({ where: { id }, data });
    });
    this.events?.emit('location.status.updated', { ...updated, warehouse_id: warehouseId, location_id: updated.id });
    return updated;
  }
}
