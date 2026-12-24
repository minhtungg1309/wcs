import { createHmac } from 'node:crypto';
import { UnauthorizedException } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MapSyncService } from './map-sync.service.js';

describe('MapSyncService safety & auth guards', () => {
  const originalSecret = process.env.WCS_WEBHOOK_SECRET;
  const originalAutoApply = process.env.WCS_SYNC_AUTO_APPLY;
  const originalNodeEnv = process.env.NODE_ENV;

  afterEach(() => {
    if (originalSecret === undefined) delete process.env.WCS_WEBHOOK_SECRET;
    else process.env.WCS_WEBHOOK_SECRET = originalSecret;

    if (originalAutoApply === undefined) delete process.env.WCS_SYNC_AUTO_APPLY;
    else process.env.WCS_SYNC_AUTO_APPLY = originalAutoApply;

    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
  });

  function makeService(overrides?: { wcsClient?: any; repo?: any }) {
    const wcsClient = overrides?.wcsClient ?? {
      exportMap: vi.fn(),
      syncLocationCatalog: vi.fn(),
    };
    const repo = overrides?.repo ?? {
      findWarehouseWithSync: vi.fn(),
      findWarehouseByWcsSiteId: vi.fn(),
      listWcsLinkedWarehouses: vi.fn(),
      loadWarehouseSyncContext: vi.fn(),
      upsertSyncStatus: vi.fn(),
      applyMapSync: vi.fn(),
    };
    return {
      svc: new MapSyncService(wcsClient, repo),
      wcsClient,
      repo,
    };
  }

  it('verifyWebhookAuth accepts valid HMAC-SHA256 signature and rejects invalid signature', () => {
    process.env.WCS_WEBHOOK_SECRET = 'super-secret-key';
    const { svc } = makeService();
    const payload = { event: 'map.published', site_id: 'site-1', map_revision: 2 };
    const raw = JSON.stringify(payload);
    const validSig = 'sha256=' + createHmac('sha256', 'super-secret-key').update(raw).digest('hex');

    expect(() => svc.verifyWebhookAuth(payload, validSig, undefined, raw)).not.toThrow();
    expect(() => svc.verifyWebhookAuth(payload, undefined, 'super-secret-key', raw)).not.toThrow();
    expect(() => svc.verifyWebhookAuth(payload, 'sha256=deadbeef', undefined, raw)).toThrow(
      UnauthorizedException,
    );
    expect(() => svc.verifyWebhookAuth(payload, undefined, undefined, raw)).toThrow(
      UnauthorizedException,
    );
  });

  it('verifyWebhookAuth fails closed in production when WCS_WEBHOOK_SECRET is missing', () => {
    delete process.env.WCS_WEBHOOK_SECRET;
    process.env.NODE_ENV = 'production';
    const { svc } = makeService();

    expect(() => svc.verifyWebhookAuth({ event: 'map.published' })).toThrow(UnauthorizedException);
  });

  it('previewSync never disables manual WMS-sourced locations (source = WMS)', async () => {
    const { svc, wcsClient, repo } = makeService();
    repo.findWarehouseWithSync.mockResolvedValue({
      id: 'wh-1',
      code: 'WH-01',
      wcs_site_id: 'site-1',
      map_revision: 1,
      wcs_map_sync: { synced_revision: 1 },
    });
    wcsClient.exportMap.mockResolvedValue({
      site_id: 'site-1',
      site_code: 'WH-01',
      map_revision: 2,
      areas: [{ id: 'a1', code: 'M1', tower_code: 'M1', type: 'DIRECT_STORAGE' }],
      locations: [
        {
          id: 'b1',
          physical_slot_ref: 'M1:L1:1',
          code: 'M1-1',
          area_id: 'a1',
          type: 'STORAGE',
          level: 1,
          depth: 1,
          is_enabled: true,
        },
      ],
    });
    repo.loadWarehouseSyncContext.mockResolvedValue({
      towers: [],
      locations: [
        {
          id: 'loc-wcs-old',
          code: 'M1-OLD',
          source: 'WCS',
          location_type: 'STORAGE',
          wcs_location_id: 'M1:OLD',
          is_deleted: false,
          is_occupied: false,
          tray: null,
          waiting_tray: null,
        },
        {
          id: 'loc-manual-floor',
          code: 'FLOOR-MANUAL-01',
          source: 'WMS',
          location_type: 'TEMPORARY',
          wcs_location_id: null,
          is_deleted: false,
          is_occupied: false,
          tray: null,
          waiting_tray: null,
        },
      ],
      activeJobByLocId: new Map(),
    });

    const preview = await svc.previewSync('wh-1');
    expect(preview.to_disable.map((d) => d.code)).toEqual(['M1-OLD']);
    expect(preview.conflicts).toEqual([]);
  });

  it('handleMapPublishedWebhook marks PENDING instead of auto-applying by default', async () => {
    delete process.env.WCS_SYNC_AUTO_APPLY;
    const { svc, repo } = makeService();
    repo.findWarehouseWithSync.mockResolvedValue({
      id: 'wh-1',
      code: 'WH-01',
      wcs_site_id: 'site-1',
      map_revision: 1,
      wcs_map_sync: { synced_revision: 1, status: 'SYNCED' },
    });

    const res = await svc.handleMapPublishedWebhook({
      event: 'map.published',
      site_id: 'site-1',
      external_site_id: 'wh-1',
      map_revision: 2,
    });

    expect(res.synced).toBe(false);
    expect(res.update_available).toBe(true);
    expect(repo.applyMapSync).not.toHaveBeenCalled();
    expect(repo.upsertSyncStatus).toHaveBeenCalledWith('wh-1', 'site-1', {
      status: 'PENDING',
      error_message: null,
    });
  });

  it('pollPendingRevisions flags PENDING instead of auto-syncing or retrying FAILED in a loop', async () => {
    delete process.env.WCS_SYNC_AUTO_APPLY;
    const { svc, wcsClient, repo } = makeService();
    repo.listWcsLinkedWarehouses.mockResolvedValue([
      {
        id: 'wh-1',
        code: 'WH-01',
        wcs_site_id: 'site-1',
        map_revision: 1,
        wcs_map_sync: { synced_revision: 1, status: 'SYNCED' },
      },
      {
        id: 'wh-2',
        code: 'WH-02',
        wcs_site_id: 'site-2',
        map_revision: 2,
        wcs_map_sync: { synced_revision: 2, status: 'FAILED' },
      },
    ]);
    wcsClient.exportMap
      .mockResolvedValueOnce({ map_revision: 2 })
      .mockResolvedValueOnce({ map_revision: 2 });

    await svc.pollPendingRevisions();

    expect(repo.applyMapSync).not.toHaveBeenCalled();
    expect(repo.upsertSyncStatus).toHaveBeenCalledTimes(1);
    expect(repo.upsertSyncStatus).toHaveBeenCalledWith('wh-1', 'site-1', {
      status: 'PENDING',
      error_message: null,
    });
  });
});
