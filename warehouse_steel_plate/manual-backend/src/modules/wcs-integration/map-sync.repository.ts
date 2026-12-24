import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import { Prisma } from '../../generated/prisma-client/client.js';
import type { WcsExportMapResult } from './wcs.client.js';

export interface SyncConflictItem {
  location_id: string;
  location_code: string;
  wcs_location_id: string | null;
  reason: 'OCCUPIED_BY_TRAY' | 'RESERVED_BY_ACTIVE_JOB';
  tray_code?: string | null;
  job_code?: string | null;
}

export interface SyncDiffItem {
  code: string;
  wcs_location_id: string;
  location_type: string;
  tower_code: string | null;
  level_number: number | null;
  depth_index: number | null;
}

export interface SyncApplyResult {
  warehouse_id: string;
  wcs_site_id: string;
  map_revision: number;
  towers_upserted: number;
  locations_created: number;
  locations_updated: number;
  locations_disabled: number;
  conflicts: SyncConflictItem[];
  synced_locations: Array<{
    id: string;
    code: string;
    wcs_location_id: string | null;
    location_type: string;
    status: number;
  }>;
}

function mapWcsLocationTypeToWms(type: string): {
  location_scope: 'TOWER' | 'FLOOR';
  location_type: 'STORAGE' | 'BUFFER' | 'HANDOFF' | 'TEMPORARY';
} {
  const upper = (type || 'STORAGE').toUpperCase();
  if (upper === 'FLOOR') {
    return { location_scope: 'FLOOR', location_type: 'TEMPORARY' };
  }
  if (upper === 'BUFFER') {
    return { location_scope: 'TOWER', location_type: 'BUFFER' };
  }
  if (upper === 'HANDOFF') {
    return { location_scope: 'TOWER', location_type: 'HANDOFF' };
  }
  return { location_scope: 'TOWER', location_type: 'STORAGE' };
}

@Injectable()
export class MapSyncRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  findWarehouseWithSync(warehouseId: string) {
    return this.prisma.warehouse.findFirst({
      where: { id: warehouseId, is_deleted: false },
      include: { wcs_map_sync: true },
    });
  }

  findWarehouseByWcsSiteId(wcsSiteId: string) {
    return this.prisma.warehouse.findFirst({
      where: { wcs_site_id: wcsSiteId, is_deleted: false },
      include: { wcs_map_sync: true },
    });
  }

  listWcsLinkedWarehouses() {
    return this.prisma.warehouse.findMany({
      where: {
        is_deleted: false,
        map_source: 'WCS',
        wcs_site_id: { not: null },
      },
      include: { wcs_map_sync: true },
    });
  }

  async linkWarehouseToWcsSite(warehouseId: string, wcsSiteId: string) {
    return this.prisma.$transaction(async (tx) => {
      const wh = await tx.warehouse.update({
        where: { id: warehouseId },
        data: {
          map_source: 'WCS',
          wcs_site_id: wcsSiteId,
        },
      });
      const sync = await tx.wcsMapSync.upsert({
        where: { warehouse_id: warehouseId },
        create: {
          warehouse_id: warehouseId,
          wcs_site_id: wcsSiteId,
          synced_revision: wh.map_revision ?? 0,
          status: 'PENDING',
        },
        update: {
          wcs_site_id: wcsSiteId,
          error_message: null,
        },
      });
      return { warehouse: wh, sync };
    });
  }

  upsertSyncStatus(
    warehouseId: string,
    wcsSiteId: string,
    data: {
      status: string;
      synced_revision?: number;
      last_synced_at?: Date;
      error_message?: string | null;
      conflict_details?: Prisma.InputJsonValue | Prisma.NullableJsonNullValueInput;
    },
  ) {
    return this.prisma.wcsMapSync.upsert({
      where: { warehouse_id: warehouseId },
      create: {
        warehouse_id: warehouseId,
        wcs_site_id: wcsSiteId,
        status: data.status,
        synced_revision: data.synced_revision ?? 0,
        last_synced_at: data.last_synced_at ?? null,
        error_message: data.error_message ?? null,
        conflict_details: data.conflict_details,
      },
      update: {
        wcs_site_id: wcsSiteId,
        status: data.status,
        ...(data.synced_revision !== undefined ? { synced_revision: data.synced_revision } : {}),
        ...(data.last_synced_at !== undefined ? { last_synced_at: data.last_synced_at } : {}),
        ...(data.error_message !== undefined ? { error_message: data.error_message } : {}),
        ...(data.conflict_details !== undefined ? { conflict_details: data.conflict_details } : {}),
      },
    });
  }

  async loadWarehouseSyncContext(
    warehouseId: string,
    client: PrismaService | Prisma.TransactionClient = this.prisma,
  ) {
    const [towers, locations, activeJobs] = await Promise.all([
      client.tower.findMany({
        where: { warehouse_id: warehouseId },
        orderBy: [{ tower_order: 'asc' }, { code: 'asc' }],
      }),
      client.location.findMany({
        where: { warehouse_id: warehouseId },
        include: {
          tray: { select: { id: true, tray_code: true, is_deleted: true } },
          waiting_tray: { select: { id: true, tray_code: true, is_deleted: true } },
        },
      }),
      client.job.findMany({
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

    const activeJobByLocId = new Map<string, string>();
    for (const j of activeJobs) {
      if (j.from_location_id) activeJobByLocId.set(j.from_location_id, j.code);
      if (j.to_location_id) activeJobByLocId.set(j.to_location_id, j.code);
      if (Array.isArray(j.outbound_steps)) {
        for (const step of j.outbound_steps as Array<Record<string, any>>) {
          if (step?.from_location_id) activeJobByLocId.set(String(step.from_location_id), j.code);
          if (step?.to_location_id) activeJobByLocId.set(String(step.to_location_id), j.code);
        }
      }
    }

    return { towers, locations, activeJobByLocId };
  }

  async applyMapSync(
    warehouseId: string,
    exported: WcsExportMapResult,
    options?: { expected_revision?: number },
  ): Promise<SyncApplyResult> {
    return this.prisma.$transaction(async (tx) => {
      // Lock the warehouse row to serialize concurrent map syncs and guard revision
      const lockedRows = await tx.$queryRaw<Array<{ id: string; map_revision: number | null }>>`
        SELECT id, map_revision
        FROM warehouses
        WHERE id = ${warehouseId} AND is_deleted = false
        FOR UPDATE
      `;
      if (!lockedRows.length) {
        throw new ConflictException('Kho không tồn tại hoặc đã bị xóa.');
      }

      if (
        options?.expected_revision !== undefined &&
        options.expected_revision !== null
      ) {
        const currentSync = await tx.wcsMapSync.findUnique({
          where: { warehouse_id: warehouseId },
          select: { synced_revision: true },
        });
        const currentRev =
          currentSync?.synced_revision ?? lockedRows[0].map_revision ?? 0;
        if (currentRev !== options.expected_revision) {
          throw new ConflictException(
            `Bản đồ kho đã thay đổi (revision hiện tại: ${currentRev}, yêu cầu: ${options.expected_revision}). Vui lòng tải lại trước khi đồng bộ.`,
          );
        }
      }

      const context = await this.loadWarehouseSyncContext(warehouseId, tx);
      // 1. Upsert Towers from exported areas
      const existingTowerByAreaId = new Map(
        context.towers
          .filter((t) => t.wcs_area_id)
          .map((t) => [t.wcs_area_id!, t]),
      );
      const existingTowerByCode = new Map(
        context.towers.map((t) => [t.code.toUpperCase(), t]),
      );

      const towerIdByAreaId = new Map<string, string>();
      const towerOrderCounter = { value: 0 };

      for (const area of exported.areas) {
        if (area.type !== 'TOWER' && area.type !== 'DIRECT_STORAGE') {
          continue;
        }
        towerOrderCounter.value++;
        const towerCode = (area.tower_code || area.code).trim();
        const existing =
          existingTowerByAreaId.get(area.id) ||
          existingTowerByCode.get(towerCode.toUpperCase());

        if (existing) {
          const updated = await tx.tower.update({
            where: { id: existing.id },
            data: {
              code: towerCode,
              name: area.name || existing.name,
              tower_order: existing.tower_order ?? towerOrderCounter.value,
              status: existing.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
              source: 'WCS',
              wcs_area_id: area.id,
              map_revision: exported.map_revision,
              is_deleted: false,
            },
          });
          towerIdByAreaId.set(area.id, updated.id);
        } else {
          const created = await tx.tower.create({
            data: {
              warehouse_id: warehouseId,
              code: towerCode,
              name: area.name || towerCode,
              tower_order: towerOrderCounter.value,
              status: 'ACTIVE',
              source: 'WCS',
              wcs_area_id: area.id,
              map_revision: exported.map_revision,
              is_deleted: false,
            },
          });
          towerIdByAreaId.set(area.id, created.id);
        }
      }

      // 2. Index existing WMS Locations (prefer external_location_id -> wcs_location_id -> code)
      const locById = new Map(context.locations.map((l) => [l.id, l]));
      const locByWcsId = new Map(
        context.locations
          .filter((l) => l.wcs_location_id)
          .map((l) => [l.wcs_location_id!, l]),
      );
      const locByCode = new Map(
        context.locations.map((l) => [l.code.toUpperCase(), l]),
      );

      const matchedLocationIds = new Set<string>();
      const syncedLocations: SyncApplyResult['synced_locations'] = [];
      let locationsCreated = 0;
      let locationsUpdated = 0;

      for (const item of exported.locations) {
        const mapped = mapWcsLocationTypeToWms(item.type);
        const towerId =
          mapped.location_scope === 'TOWER'
            ? (towerIdByAreaId.get(item.area_id) ?? null)
            : null;
        const sideCode = item.side ? item.side.trim().toUpperCase() : null;
        const levelNumber =
          typeof item.level === 'number' && Number.isFinite(item.level)
            ? item.level
            : null;
        const depthIndex =
          typeof item.depth === 'number' && Number.isFinite(item.depth)
            ? item.depth
            : 1;
        const handoffDir =
          mapped.location_type === 'HANDOFF'
            ? (item.handoff_direction || 'INOUT').toUpperCase()
            : null;

        const existing =
          (item.external_location_id ? locById.get(item.external_location_id) : undefined) ||
          (item.physical_slot_ref ? locByWcsId.get(item.physical_slot_ref) : undefined) ||
          locByCode.get(item.code.toUpperCase());

        if (existing) {
          matchedLocationIds.add(existing.id);
          const updated = await tx.location.update({
            where: { id: existing.id },
            data: {
              code: item.code,
              name: existing.name || item.code,
              tower_id: towerId,
              location_scope: mapped.location_scope,
              location_type: mapped.location_type,
              side_code: sideCode,
              level_number: levelNumber,
              lane_code: item.lane_code ?? null,
              depth_index: depthIndex,
              handoff_direction: handoffDir,
              source: 'WCS',
              wcs_location_id: item.physical_slot_ref || item.id,
              map_revision: exported.map_revision,
              status: item.is_enabled ? 1 : 0,
              is_deleted: false,
            },
          });
          locationsUpdated++;
          syncedLocations.push({
            id: updated.id,
            code: updated.code,
            wcs_location_id: updated.wcs_location_id,
            location_type: item.type,
            status: updated.status,
          });
        } else {
          const created = await tx.location.create({
            data: {
              warehouse_id: warehouseId,
              tower_id: towerId,
              zone_id: null,
              node_id: null,
              code: item.code,
              name: item.code,
              location_scope: mapped.location_scope,
              location_type: mapped.location_type,
              side_code: sideCode,
              level_number: levelNumber,
              lane_code: item.lane_code ?? null,
              depth_index: depthIndex,
              handoff_direction: handoffDir,
              source: 'WCS',
              wcs_location_id: item.physical_slot_ref || item.id,
              map_revision: exported.map_revision,
              status: item.is_enabled ? 1 : 0,
              is_occupied: false,
              is_deleted: false,
            },
          });
          matchedLocationIds.add(created.id);
          locationsCreated++;
          syncedLocations.push({
            id: created.id,
            code: created.code,
            wcs_location_id: created.wcs_location_id,
            location_type: item.type,
            status: created.status,
          });
        }
      }

      // 3. Handle old WCS-sourced locations not present in the new WCS map.
      // Never disable/delete manual WMS-sourced locations (source !== 'WCS').
      const conflicts: SyncConflictItem[] = [];
      let locationsDisabled = 0;

      for (const oldLoc of context.locations) {
        if (
          oldLoc.is_deleted ||
          matchedLocationIds.has(oldLoc.id) ||
          oldLoc.source !== 'WCS'
        ) {
          continue;
        }

        const tray =
          (oldLoc.tray && !oldLoc.tray.is_deleted ? oldLoc.tray : null) ||
          (oldLoc.waiting_tray && !oldLoc.waiting_tray.is_deleted
            ? oldLoc.waiting_tray
            : null);
        const activeJobCode = context.activeJobByLocId.get(oldLoc.id);

        if (tray || oldLoc.is_occupied) {
          conflicts.push({
            location_id: oldLoc.id,
            location_code: oldLoc.code,
            wcs_location_id: oldLoc.wcs_location_id,
            reason: 'OCCUPIED_BY_TRAY',
            tray_code: tray?.tray_code ?? null,
          });
          continue;
        }
        if (activeJobCode) {
          conflicts.push({
            location_id: oldLoc.id,
            location_code: oldLoc.code,
            wcs_location_id: oldLoc.wcs_location_id,
            reason: 'RESERVED_BY_ACTIVE_JOB',
            job_code: activeJobCode,
          });
          continue;
        }

        await tx.location.update({
          where: { id: oldLoc.id },
          data: {
            status: 0,
            is_deleted: true,
          },
        });
        locationsDisabled++;
      }

      // 4. Update Warehouse summary & WcsMapSync status
      const storageCount = exported.locations.filter(
        (l) => l.type === 'STORAGE' && l.is_enabled,
      ).length;

      await tx.warehouse.update({
        where: { id: warehouseId },
        data: {
          map_source: 'WCS',
          wcs_site_id: exported.site_id,
          map_revision: exported.map_revision,
          number_tower: towerIdByAreaId.size,
          total_position: storageCount,
        },
      });

      const syncStatus = conflicts.length > 0 ? 'CONFLICT' : 'SYNCED';
      await tx.wcsMapSync.upsert({
        where: { warehouse_id: warehouseId },
        create: {
          warehouse_id: warehouseId,
          wcs_site_id: exported.site_id,
          synced_revision: exported.map_revision,
          status: syncStatus,
          last_synced_at: new Date(),
          error_message:
            conflicts.length > 0
              ? `Có ${conflicts.length} vị trí đang chứa khay/job không thể xóa tự động.`
              : null,
          conflict_details: conflicts.length > 0 ? (conflicts as unknown as Prisma.InputJsonValue) : undefined,
        },
        update: {
          wcs_site_id: exported.site_id,
          synced_revision: exported.map_revision,
          status: syncStatus,
          last_synced_at: new Date(),
          error_message:
            conflicts.length > 0
              ? `Có ${conflicts.length} vị trí đang chứa khay/job không thể xóa tự động.`
              : null,
          conflict_details: conflicts.length > 0 ? (conflicts as unknown as Prisma.InputJsonValue) : Prisma.JsonNull,
        },
      });

      return {
        warehouse_id: warehouseId,
        wcs_site_id: exported.site_id,
        map_revision: exported.map_revision,
        towers_upserted: towerIdByAreaId.size,
        locations_created: locationsCreated,
        locations_updated: locationsUpdated,
        locations_disabled: locationsDisabled,
        conflicts,
        synced_locations: syncedLocations,
      };
    });
  }
}
