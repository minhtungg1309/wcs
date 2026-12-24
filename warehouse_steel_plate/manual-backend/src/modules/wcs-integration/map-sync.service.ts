import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  UnauthorizedException,
} from '@nestjs/common';
import {
  MapSyncRepository,
  type SyncConflictItem,
  type SyncDiffItem,
} from './map-sync.repository.js';
import { WcsClient, type WcsSyncCatalogItemInput } from './wcs.client.js';

export interface LinkWarehouseWcsDto {
  wcs_site_id?: string;
}

export interface SyncWarehouseWcsDto {
  wcs_site_id?: string;
  version_id?: string;
  expected_revision?: number;
}

export interface MapPublishedWebhookDto {
  event?: string;
  site_id?: string;
  site_code?: string;
  external_site_id?: string | null;
  map_version_id?: string;
  map_revision?: number;
}

@Injectable()
export class MapSyncService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MapSyncService.name);
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private pollingInFlight = false;

  constructor(
    @Inject(WcsClient) private readonly wcsClient: WcsClient,
    @Inject(MapSyncRepository) private readonly repo: MapSyncRepository,
  ) {}

  onModuleInit() {
    const intervalMs = Number(process.env.WCS_SYNC_POLL_MS || 60000);
    if (Number.isFinite(intervalMs) && intervalMs >= 5000) {
      this.pollTimer = setInterval(() => {
        void this.pollPendingRevisions();
      }, intervalMs);
    }
  }

  onModuleDestroy() {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  async listWcsSites() {
    const sites = await this.wcsClient.listSites();
    return { sites };
  }

  async linkWarehouseToWcs(warehouseId: string, dto: LinkWarehouseWcsDto) {
    const wh = await this.repo.findWarehouseWithSync(warehouseId);
    if (!wh) {
      throw new NotFoundException('Kho không tồn tại');
    }

    let targetSiteId = dto.wcs_site_id?.trim();
    let linkedSite;

    if (targetSiteId) {
      const sites = await this.wcsClient.listSites();
      const found = sites.find((s) => s.id === targetSiteId);
      if (!found) {
        throw new NotFoundException(`Site WCS "${targetSiteId}" không tồn tại`);
      }
      // Pair external_site_id back to WCS without recreating the map
      linkedSite = await this.wcsClient.upsertSite({
        site_code: found.site_code,
        name: found.name || wh.name,
        external_site_id: wh.id,
        environment: found.environment,
        mode: found.mode,
      });
      targetSiteId = linkedSite.id;
    } else {
      // Create or find Site in WCS by warehouse code
      linkedSite = await this.wcsClient.upsertSite({
        site_code: wh.code,
        name: wh.name,
        external_site_id: wh.id,
        environment: 'SIMULATION',
        mode: 'SIMULATION',
      });
      targetSiteId = linkedSite.id;
    }

    const result = await this.repo.linkWarehouseToWcsSite(wh.id, targetSiteId);
    return {
      warehouse: result.warehouse,
      sync: result.sync,
      wcs_site: linkedSite,
    };
  }

  async getSyncStatus(warehouseId: string) {
    const wh = await this.repo.findWarehouseWithSync(warehouseId);
    if (!wh) {
      throw new NotFoundException('Kho không tồn tại');
    }

    let latestWcsRevision: number | null = null;
    let wcsReachable = false;
    let wcsLocationCount: number | null = null;

    if (wh.wcs_site_id) {
      try {
        const exported = await this.wcsClient.exportMap(wh.wcs_site_id);
        latestWcsRevision = exported.map_revision;
        wcsLocationCount = exported.locations.length;
        wcsReachable = true;
      } catch {
        wcsReachable = false;
      }
    }

    return {
      warehouse_id: wh.id,
      warehouse_code: wh.code,
      warehouse_name: wh.name,
      map_source: wh.map_source,
      wcs_site_id: wh.wcs_site_id,
      map_revision: wh.map_revision,
      sync: wh.wcs_map_sync,
      latest_wcs_revision: latestWcsRevision,
      wcs_location_count: wcsLocationCount,
      wcs_reachable: wcsReachable,
      has_update:
        latestWcsRevision !== null &&
        latestWcsRevision > (wh.wcs_map_sync?.synced_revision ?? wh.map_revision ?? 0),
    };
  }

  async getWcsRuntime(warehouseId: string) {
    const wh = await this.repo.findWarehouseWithSync(warehouseId);
    if (!wh) {
      throw new NotFoundException('Kho không tồn tại');
    }
    if (!wh.wcs_site_id) {
      return {
        connected: false,
        reason: 'Kho chưa liên kết với Site WCS',
        warehouse_id: wh.id,
        wcs_site_id: null,
        devices: [],
        load_units: [],
        active_executions: [],
        fetched_at: new Date().toISOString(),
      };
    }
    try {
      const runtime = await this.wcsClient.getSiteRuntime(wh.wcs_site_id);
      return {
        connected: true,
        warehouse_id: wh.id,
        wcs_site_id: wh.wcs_site_id,
        site_code: runtime?.site_code ?? wh.code,
        mode: runtime?.mode ?? 'SIMULATION',
        devices: Array.isArray(runtime?.devices) ? runtime.devices : [],
        load_units: Array.isArray(runtime?.load_units) ? runtime.load_units : [],
        active_executions: Array.isArray(runtime?.active_executions)
          ? runtime.active_executions
          : [],
        fetched_at: new Date().toISOString(),
      };
    } catch (err: any) {
      return {
        connected: false,
        reason: err?.message || 'Không thể kết nối Go WCS',
        warehouse_id: wh.id,
        wcs_site_id: wh.wcs_site_id,
        devices: [],
        load_units: [],
        active_executions: [],
        fetched_at: new Date().toISOString(),
      };
    }
  }

  async exportLocationCatalogForWcs(warehouseId: string) {
    const wh = await this.repo.findWarehouseWithSync(warehouseId);
    if (!wh) {
      throw new NotFoundException('Kho không tồn tại');
    }
    const ctx = await this.repo.loadWarehouseSyncContext(warehouseId);
    const towerCodeById = new Map(ctx.towers.map((t) => [t.id, t.code]));
    const activeLocs = ctx.locations.filter((l) => !l.is_deleted);

    return {
      warehouse_id: wh.id,
      warehouse_code: wh.code,
      warehouse_name: wh.name,
      catalog_revision: wh.map_revision ?? 1,
      total: activeLocs.length,
      items: activeLocs.map((l) => ({
        external_location_id: l.id,
        location_code: l.code,
        physical_slot_ref: l.wcs_location_id,
        location_type:
          l.location_scope === 'FLOOR' || l.location_type === 'TEMPORARY'
            ? 'FLOOR'
            : l.location_type,
        tower_code: l.tower_id ? (towerCodeById.get(l.tower_id) ?? null) : null,
        side_code: l.side_code,
        level_number: l.level_number,
        depth_index: l.depth_index,
        lane_code: l.lane_code,
        handoff_direction: l.handoff_direction,
        wms_enabled: l.status === 1,
      })),
    };
  }

  async previewSync(warehouseId: string, wcsSiteIdOverride?: string, versionId?: string) {
    const wh = await this.repo.findWarehouseWithSync(warehouseId);
    if (!wh) {
      throw new NotFoundException('Kho không tồn tại');
    }
    const siteId = wcsSiteIdOverride?.trim() || wh.wcs_site_id;
    if (!siteId) {
      throw new BadRequestException('Kho chưa được liên kết với Site WCS.');
    }

    const [exported, context] = await Promise.all([
      this.wcsClient.exportMap(siteId, versionId),
      this.repo.loadWarehouseSyncContext(warehouseId),
    ]);

    const areaTowerMap = new Map(
      exported.areas.map((a) => [a.id, a.tower_code || a.code]),
    );
    const locById = new Map(context.locations.map((l) => [l.id, l]));
    const locByWcsId = new Map(
      context.locations
        .filter((l) => l.wcs_location_id)
        .map((l) => [l.wcs_location_id!, l]),
    );
    const locByCode = new Map(
      context.locations.map((l) => [l.code.toUpperCase(), l]),
    );

    const matchedIds = new Set<string>();
    const toCreate: SyncDiffItem[] = [];
    const toUpdate: SyncDiffItem[] = [];

    for (const item of exported.locations) {
      const existing =
        (item.external_location_id ? locById.get(item.external_location_id) : undefined) ||
        (item.physical_slot_ref ? locByWcsId.get(item.physical_slot_ref) : undefined) ||
        locByCode.get(item.code.toUpperCase());

      const diffEntry: SyncDiffItem = {
        code: item.code,
        wcs_location_id: item.physical_slot_ref || item.id,
        location_type: item.type,
        tower_code: areaTowerMap.get(item.area_id) ?? null,
        level_number: item.level ?? null,
        depth_index: item.depth ?? 1,
      };

      if (existing) {
        matchedIds.add(existing.id);
        toUpdate.push(diffEntry);
      } else {
        toCreate.push(diffEntry);
      }
    }

    const toDisable: Array<{ id: string; code: string; location_type: string }> = [];
    const conflicts: SyncConflictItem[] = [];

    for (const oldLoc of context.locations) {
      if (
        oldLoc.is_deleted ||
        matchedIds.has(oldLoc.id) ||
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
      } else if (activeJobCode) {
        conflicts.push({
          location_id: oldLoc.id,
          location_code: oldLoc.code,
          wcs_location_id: oldLoc.wcs_location_id,
          reason: 'RESERVED_BY_ACTIVE_JOB',
          job_code: activeJobCode,
        });
      } else {
        toDisable.push({
          id: oldLoc.id,
          code: oldLoc.code,
          location_type: oldLoc.location_type,
        });
      }
    }

    return {
      warehouse_id: wh.id,
      wcs_site_id: exported.site_id,
      site_code: exported.site_code,
      map_revision: exported.map_revision,
      synced_revision: wh.wcs_map_sync?.synced_revision ?? wh.map_revision ?? 0,
      areas_count: exported.areas.length,
      total_wcs_locations: exported.locations.length,
      summary: {
        to_create: toCreate.length,
        to_update: toUpdate.length,
        to_disable: toDisable.length,
        conflicts: conflicts.length,
      },
      to_create: toCreate,
      to_update: toUpdate,
      to_disable: toDisable,
      conflicts,
    };
  }

  async syncMap(warehouseId: string, dto?: SyncWarehouseWcsDto) {
    const wh = await this.repo.findWarehouseWithSync(warehouseId);
    if (!wh) {
      throw new NotFoundException('Kho không tồn tại');
    }

    let siteId = dto?.wcs_site_id?.trim() || wh.wcs_site_id;
    if (!siteId) {
      throw new BadRequestException(
        'Kho chưa được liên kết với Site WCS. Vui lòng liên kết Site WCS trước khi đồng bộ.',
      );
    }

    if (dto?.wcs_site_id && dto.wcs_site_id !== wh.wcs_site_id) {
      await this.linkWarehouseToWcs(warehouseId, { wcs_site_id: dto.wcs_site_id });
      siteId = dto.wcs_site_id;
    }

    await this.repo.upsertSyncStatus(warehouseId, siteId, {
      status: 'SYNCING',
      error_message: null,
    });

    try {
      const exported = await this.withRetry(() =>
        this.wcsClient.exportMap(siteId!, dto?.version_id),
      );
      const applied = await this.repo.applyMapSync(warehouseId, exported, {
        expected_revision: dto?.expected_revision,
      });

      // Pair WMS Location IDs back to WCS catalog & bindings
      const catalogItems: WcsSyncCatalogItemInput[] = applied.synced_locations.map(
        (loc) => ({
          external_location_id: loc.id,
          location_code: loc.code,
          physical_slot_ref: loc.wcs_location_id,
          location_type:
            loc.location_type === 'BUFFER' ||
            loc.location_type === 'HANDOFF' ||
            loc.location_type === 'FLOOR'
              ? loc.location_type
              : 'STORAGE',
          wms_enabled: loc.status === 1,
        }),
      );

      let catalogPairResult = {
        site_id: siteId,
        catalog_synced: 0,
        bindings_paired: 0,
      };
      try {
        catalogPairResult = await this.withRetry(() =>
          this.wcsClient.syncLocationCatalog(siteId!, {
            catalog_revision: applied.map_revision,
            items: catalogItems,
          }),
        );
      } catch (pairErr: any) {
        this.logger.warn(
          `Synced WMS locations for ${wh.code}, but pairing catalog back to WCS failed: ${pairErr?.message}`,
        );
      }

      return {
        ...applied,
        catalog_synced: catalogPairResult.catalog_synced,
        bindings_paired: catalogPairResult.bindings_paired,
      };
    } catch (err: any) {
      await this.repo.upsertSyncStatus(warehouseId, siteId, {
        status: 'FAILED',
        error_message: err?.message || 'Đồng bộ bản đồ từ WCS thất bại',
      });
      throw err;
    }
  }

  verifyWebhookAuth(
    payload: MapPublishedWebhookDto,
    signatureHeader?: string,
    secretHeader?: string,
    rawBody?: Buffer | string,
  ): void {
    const expectedSecret = (process.env.WCS_WEBHOOK_SECRET || '').trim();
    if (!expectedSecret) {
      if (process.env.NODE_ENV === 'production') {
        throw new UnauthorizedException(
          'WCS_WEBHOOK_SECRET chưa được cấu hình trên môi trường production',
        );
      }
      this.logger.warn(
        'WCS_WEBHOOK_SECRET chưa được cấu hình; bỏ qua kiểm tra chữ ký webhook ở môi trường dev.',
      );
      return;
    }

    const safeEquals = (a: string, b: string): boolean => {
      const bufA = Buffer.from(a, 'utf8');
      const bufB = Buffer.from(b, 'utf8');
      if (bufA.length !== bufB.length) return false;
      return timingSafeEqual(bufA, bufB);
    };

    if (signatureHeader && signatureHeader.trim()) {
      const provided = signatureHeader.trim().replace(/^sha256=/i, '');
      const bodyStr =
        rawBody !== undefined
          ? Buffer.isBuffer(rawBody)
            ? rawBody.toString('utf8')
            : String(rawBody)
          : JSON.stringify(payload ?? {});
      const computed = createHmac('sha256', expectedSecret)
        .update(bodyStr)
        .digest('hex');
      if (safeEquals(provided.toLowerCase(), computed.toLowerCase())) {
        return;
      }
    }

    if (secretHeader && safeEquals(secretHeader.trim(), expectedSecret)) {
      return;
    }

    throw new UnauthorizedException('Chữ ký webhook WCS không hợp lệ');
  }

  async handleMapPublishedWebhook(payload: MapPublishedWebhookDto) {
    let wh = payload.external_site_id
      ? await this.repo.findWarehouseWithSync(payload.external_site_id)
      : null;
    if (!wh && payload.site_id) {
      wh = await this.repo.findWarehouseByWcsSiteId(payload.site_id);
    }
    if (!wh) {
      return {
        acknowledged: true,
        synced: false,
        update_available: false,
        reason: 'No matching WMS warehouse linked to this WCS site',
      };
    }

    const currentRev = wh.wcs_map_sync?.synced_revision ?? wh.map_revision ?? 0;
    if (
      typeof payload.map_revision === 'number' &&
      payload.map_revision <= currentRev &&
      wh.wcs_map_sync?.status === 'SYNCED'
    ) {
      return {
        acknowledged: true,
        synced: false,
        update_available: false,
        reason: `Revision ${payload.map_revision} already synced`,
      };
    }

    const autoApply = process.env.WCS_SYNC_AUTO_APPLY === 'true';
    if (!autoApply) {
      const siteId = payload.site_id || wh.wcs_site_id || '';
      if (siteId) {
        await this.repo.upsertSyncStatus(wh.id, siteId, {
          status: 'PENDING',
          error_message: null,
        });
      }
      this.logger.log(
        `Webhook map.published received for ${wh.code} (rev ${currentRev} -> ${payload.map_revision ?? 'latest'}); marked PENDING for manual approval.`,
      );
      return {
        acknowledged: true,
        synced: false,
        update_available: true,
        warehouse_id: wh.id,
        current_revision: currentRev,
        latest_wcs_revision: payload.map_revision ?? null,
        reason: 'Marked PENDING for manual preview & sync approval',
      };
    }

    const result = await this.syncMap(wh.id, {
      wcs_site_id: payload.site_id || wh.wcs_site_id || undefined,
      version_id: payload.map_version_id,
      expected_revision: currentRev,
    });
    return {
      acknowledged: true,
      synced: true,
      update_available: false,
      warehouse_id: wh.id,
      map_revision: result.map_revision,
      locations_created: result.locations_created,
      locations_updated: result.locations_updated,
      conflicts: result.conflicts.length,
    };
  }

  async pollPendingRevisions() {
    if (this.pollingInFlight) return;
    this.pollingInFlight = true;
    try {
      const autoApply = process.env.WCS_SYNC_AUTO_APPLY === 'true';
      const warehouses = await this.repo.listWcsLinkedWarehouses();
      for (const wh of warehouses) {
        if (!wh.wcs_site_id) continue;
        try {
          const exported = await this.wcsClient.exportMap(wh.wcs_site_id);
          const currentRev = wh.wcs_map_sync?.synced_revision ?? wh.map_revision ?? 0;
          if (exported.map_revision > currentRev) {
            if (autoApply) {
              this.logger.log(
                `Auto-syncing warehouse ${wh.code} from WCS revision ${currentRev} -> ${exported.map_revision}`,
              );
              await this.syncMap(wh.id, { expected_revision: currentRev });
            } else if (wh.wcs_map_sync?.status !== 'PENDING') {
              this.logger.log(
                `Detected new WCS map revision for ${wh.code} (${currentRev} -> ${exported.map_revision}); marking PENDING.`,
              );
              await this.repo.upsertSyncStatus(wh.id, wh.wcs_site_id, {
                status: 'PENDING',
                error_message: null,
              });
            }
          }
        } catch {
          // Silent skip during background poll when WCS is offline
        }
      }
    } finally {
      this.pollingInFlight = false;
    }
  }

  private async withRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
    let lastErr: unknown;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        return await fn();
      } catch (err) {
        lastErr = err;
        if (attempt < maxRetries) {
          await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
        }
      }
    }
    throw lastErr;
  }
}
