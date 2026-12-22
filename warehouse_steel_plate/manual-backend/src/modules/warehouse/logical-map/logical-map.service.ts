import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../database/prisma.service.js';

export interface LogicalTrayInfo {
  id: string;
  tray_code: string;
  status: string;
  total_sheets: number;
  current_weight_kg: number;
  tare_weight_kg: number;
  material_code: string | null;
  material_name: string | null;
  material_grade: string | null;
  thickness_mm: number | null;
  width_mm: number | null;
  length_mm: number | null;
}

export interface LogicalLocationSlot {
  id: string;
  code: string;
  name: string;
  tower_id: string | null;
  location_scope: string;
  location_type: string;
  side_code: string | null;
  level_number: number | null;
  lane_code: string | null;
  depth_index: number | null;
  handoff_direction: string | null;
  wcs_location_id: string | null;
  qrcode: string | null;
  status: number;
  is_occupied: boolean;
  is_reserved: boolean;
  active_job_code: string | null;
  tray: LogicalTrayInfo | null;
}

export interface LogicalTowerLevel {
  level_number: number;
  left_slots: LogicalLocationSlot[];  // Ordered outer-to-inner (e.g. D2, D1)
  right_slots: LogicalLocationSlot[]; // Ordered inner-to-outer (e.g. D1, D2)
}

export interface LogicalTowerView {
  id: string;
  code: string;
  name: string;
  tower_order: number;
  status: string;
  wcs_area_id: string | null;
  max_capacity_kg: number | null;
  current_weight_kg: number;
  max_left_depth: number;
  max_right_depth: number;
  levels: LogicalTowerLevel[]; // Sorted descending (top floor first)
}

@Injectable()
export class LogicalMapService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async getLogicalMap(warehouseId: string) {
    const warehouse = await this.prisma.warehouse.findFirst({
      where: { id: warehouseId, is_deleted: false },
      include: { wcs_map_sync: true },
    });
    if (!warehouse) {
      throw new NotFoundException('Kho không tồn tại');
    }

    const [towers, locations, activeJobs] = await Promise.all([
      this.prisma.tower.findMany({
        where: { warehouse_id: warehouseId, is_deleted: false },
        orderBy: [{ tower_order: 'asc' }, { code: 'asc' }],
      }),
      this.prisma.location.findMany({
        where: { warehouse_id: warehouseId, is_deleted: false },
        include: {
          tray: {
            include: {
              tray_type: { select: { tare_weight_kg: true } },
              material_specification: {
                include: {
                  material: {
                    include: { material_grade: { select: { code: true } } },
                  },
                },
              },
            },
          },
          waiting_tray: {
            include: {
              tray_type: { select: { tare_weight_kg: true } },
              material_specification: {
                include: {
                  material: {
                    include: { material_grade: { select: { code: true } } },
                  },
                },
              },
            },
          },
        },
        orderBy: [{ level_number: 'asc' }, { code: 'asc' }],
      }),
      this.prisma.job.findMany({
        where: {
          warehouse_id: warehouseId,
          status: { in: ['PENDING', 'RUNNING'] },
        },
        select: {
          code: true,
          from_location_id: true,
          to_location_id: true,
          outbound_steps: true,
        },
      }),
    ]);

    const jobByLocId = new Map<string, string>();
    for (const j of activeJobs) {
      if (j.from_location_id) jobByLocId.set(j.from_location_id, j.code);
      if (j.to_location_id) jobByLocId.set(j.to_location_id, j.code);
      if (Array.isArray(j.outbound_steps)) {
        for (const s of j.outbound_steps as Array<Record<string, any>>) {
          if (s?.from_location_id) jobByLocId.set(String(s.from_location_id), j.code);
          if (s?.to_location_id) jobByLocId.set(String(s.to_location_id), j.code);
        }
      }
    }

    const mapTray = (t: any): LogicalTrayInfo | null => {
      if (!t || t.is_deleted) return null;
      const spec = t.material_specification;
      const mat = spec?.material;
      return {
        id: t.id,
        tray_code: t.tray_code,
        status: t.status,
        total_sheets: Number(t.total_sheets ?? 0),
        current_weight_kg: Number(t.current_weight_kg ?? 0),
        tare_weight_kg: Number(t.tray_type?.tare_weight_kg ?? 0),
        material_code: mat?.code ?? null,
        material_name: mat?.name ?? null,
        material_grade: mat?.material_grade?.code ?? null,
        thickness_mm: spec?.thickness_mm != null ? Number(spec.thickness_mm) : null,
        width_mm: mat?.width_mm != null ? Number(mat.width_mm) : null,
        length_mm: mat?.length_mm != null ? Number(mat.length_mm) : null,
      };
    };

    const summary = {
      total_locations: locations.length,
      total_storage: 0,
      occupied_storage: 0,
      empty_storage: 0,
      locked_storage: 0,
      reserved_storage: 0,
      total_buffer: 0,
      total_handoff: 0,
      total_floor: 0,
      total_sheets: 0,
      total_weight_kg: 0,
    };

    const towerSlotsMap = new Map<string, LogicalLocationSlot[]>();
    const floorLocations: LogicalLocationSlot[] = [];

    for (const loc of locations) {
      const tray = mapTray(loc.tray) || mapTray(loc.waiting_tray);
      const activeJobCode = jobByLocId.get(loc.id) ?? null;
      const isOccupied = Boolean(tray) || loc.is_occupied;
      const isReserved = Boolean(activeJobCode);

      if (tray) {
        summary.total_sheets += tray.total_sheets;
        summary.total_weight_kg += tray.current_weight_kg;
      }

      if (loc.location_scope === 'FLOOR' || loc.location_type === 'TEMPORARY') {
        summary.total_floor++;
      } else if (loc.location_type === 'BUFFER') {
        summary.total_buffer++;
      } else if (loc.location_type === 'HANDOFF') {
        summary.total_handoff++;
      } else {
        summary.total_storage++;
        if (loc.status !== 1) summary.locked_storage++;
        else if (isReserved) summary.reserved_storage++;
        else if (isOccupied) summary.occupied_storage++;
        else summary.empty_storage++;
      }

      const slot: LogicalLocationSlot = {
        id: loc.id,
        code: loc.code,
        name: loc.name ?? loc.code,
        tower_id: loc.tower_id,
        location_scope: loc.location_scope,
        location_type: loc.location_type,
        side_code: loc.side_code,
        level_number: loc.level_number,
        lane_code: loc.lane_code,
        depth_index: loc.depth_index,
        handoff_direction: loc.handoff_direction,
        wcs_location_id: loc.wcs_location_id,
        qrcode: loc.qrcode,
        status: loc.status,
        is_occupied: isOccupied,
        is_reserved: isReserved,
        active_job_code: activeJobCode,
        tray,
      };

      if (loc.tower_id && loc.location_scope === 'TOWER') {
        const list = towerSlotsMap.get(loc.tower_id) ?? [];
        list.push(slot);
        towerSlotsMap.set(loc.tower_id, list);
      } else {
        floorLocations.push(slot);
      }
    }

    const towerViews: LogicalTowerView[] = towers.map((t, idx) => {
      const tSlots = towerSlotsMap.get(t.id) ?? [];
      const levelSet = new Set<number>();
      let currentWeight = 0;

      for (const s of tSlots) {
        if (s.level_number != null) levelSet.add(s.level_number);
        if (s.tray) {
          currentWeight += s.tray.current_weight_kg + s.tray.tare_weight_kg;
        }
      }

      const sortedLevelsDesc = Array.from(levelSet).sort((a, b) => b - a);
      let maxLeft = 2;
      let maxRight = 2;

      const levels: LogicalTowerLevel[] = sortedLevelsDesc.map((lvl) => {
        const lvlSlots = tSlots.filter((s) => s.level_number === lvl);
        const left: LogicalLocationSlot[] = [];
        const right: LogicalLocationSlot[] = [];

        for (const s of lvlSlots) {
          const side = (s.side_code || '').toUpperCase();
          if (side === 'LEFT' || side === 'A' || side === 'B') {
            left.push(s);
          } else {
            right.push(s);
          }
        }

        // Left side: outer depth first (D2, D1) so D1 sits adjacent to Lifter shaft
        left.sort((a, b) => (b.depth_index ?? 1) - (a.depth_index ?? 1) || a.code.localeCompare(b.code));
        // Right side: inner depth first (D1, D2) so D1 sits adjacent to Lifter shaft
        right.sort((a, b) => (a.depth_index ?? 1) - (b.depth_index ?? 1) || a.code.localeCompare(b.code));

        if (left.length > maxLeft) maxLeft = left.length;
        if (right.length > maxRight) maxRight = right.length;

        return {
          level_number: lvl,
          left_slots: left,
          right_slots: right,
        };
      });

      return {
        id: t.id,
        code: t.code,
        name: t.name,
        tower_order: t.tower_order ?? idx + 1,
        status: t.status,
        wcs_area_id: t.wcs_area_id,
        max_capacity_kg: t.max_capacity_kg != null ? Number(t.max_capacity_kg) : null,
        current_weight_kg: Math.round(currentWeight * 100) / 100,
        max_left_depth: maxLeft,
        max_right_depth: maxRight,
        levels,
      };
    });

    return {
      warehouse: {
        id: warehouse.id,
        code: warehouse.code,
        name: warehouse.name,
        warehouse_type: warehouse.warehouse_type,
        map_source: warehouse.map_source,
        wcs_site_id: warehouse.wcs_site_id,
        map_revision: warehouse.map_revision,
        sync_status: warehouse.wcs_map_sync?.status ?? null,
        last_synced_at: warehouse.wcs_map_sync?.last_synced_at ?? null,
      },
      summary,
      towers: towerViews,
      floor_locations: floorLocations,
    };
  }
}
