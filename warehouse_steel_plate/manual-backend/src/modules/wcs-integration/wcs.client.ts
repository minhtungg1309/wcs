import { BadGatewayException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export interface WcsSiteDto {
  id: string;
  external_site_id?: string | null;
  site_code: string;
  name: string;
  environment: string;
  mode: string;
  status: string;
}

export interface WcsExportMapAreaDto {
  id: string;
  code: string;
  name: string;
  type: string;
  tower_code?: string;
  attributes?: Record<string, unknown>;
}

export interface WcsExportMapLocationDto {
  id: string;
  physical_slot_ref: string;
  external_location_id?: string | null;
  area_id: string;
  code: string;
  type: 'STORAGE' | 'BUFFER' | 'HANDOFF' | 'FLOOR' | string;
  binding_type: string;
  side?: string;
  level?: number | null;
  depth: number;
  lane_code?: string | null;
  handoff_direction?: string;
  is_enabled: boolean;
  device_address?: Record<string, unknown>;
}

export interface WcsExportMapResult {
  site_id: string;
  site_code: string;
  site_name: string;
  external_site_id?: string | null;
  map_version_id: string;
  map_revision: number;
  areas: WcsExportMapAreaDto[];
  locations: WcsExportMapLocationDto[];
}

export interface WcsSyncCatalogItemInput {
  external_location_id: string;
  location_code: string;
  physical_slot_ref?: string | null;
  location_type: 'STORAGE' | 'BUFFER' | 'HANDOFF' | 'FLOOR';
  wms_enabled: boolean;
  metadata?: Record<string, unknown>;
}

export interface WcsSyncCatalogResult {
  site_id: string;
  catalog_synced: number;
  bindings_paired: number;
}

interface WcsEnvelope<T> {
  code?: number;
  message?: string;
  data?: T;
}

function normalizeSite(raw: Record<string, any>): WcsSiteDto {
  return {
    id: String(raw.id ?? raw.ID ?? ''),
    external_site_id: raw.external_site_id ?? raw.ExternalSiteID ?? null,
    site_code: String(raw.site_code ?? raw.SiteCode ?? ''),
    name: String(raw.name ?? raw.Name ?? ''),
    environment: String(raw.environment ?? raw.Environment ?? 'SIMULATION'),
    mode: String(raw.mode ?? raw.Mode ?? 'SIMULATION'),
    status: String(raw.status ?? raw.Status ?? 'ACTIVE'),
  };
}

@Injectable()
export class WcsClient {
  private readonly logger = new Logger(WcsClient.name);
  private readonly baseUrl: string;

  constructor(private readonly config: ConfigService) {
    const configured =
      this.config.get<string>('WCS_API_URL') ||
      process.env.WCS_API_URL ||
      'http://localhost:8090/api/v1/wcs';
    this.baseUrl = configured.replace(/\/+$/, '');
  }

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    const url = `${this.baseUrl}${path.startsWith('/') ? path : `/${path}`}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const res = await fetch(url, {
        ...init,
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          ...(init?.headers ?? {}),
        },
      });
      const text = await res.text();
      let parsed: WcsEnvelope<T> | undefined;
      try {
        parsed = text ? (JSON.parse(text) as WcsEnvelope<T>) : undefined;
      } catch {
        parsed = undefined;
      }
      if (!res.ok) {
        const msg =
          parsed?.message ||
          `WCS request ${init?.method || 'GET'} ${path} failed with HTTP ${res.status}`;
        throw new BadGatewayException(msg);
      }
      return (parsed?.data !== undefined ? parsed.data : (parsed as unknown as T));
    } catch (err: any) {
      if (err instanceof BadGatewayException) throw err;
      this.logger.warn(`WCS request error (${url}): ${err?.message || err}`);
      throw new BadGatewayException(
        `Không thể kết nối tới Go WCS (${url}): ${err?.message || 'connection failed'}`,
      );
    } finally {
      clearTimeout(timer);
    }
  }

  async listSites(): Promise<WcsSiteDto[]> {
    const data = await this.request<{ sites?: any[] }>('/sites', { method: 'GET' });
    return Array.isArray(data?.sites) ? data.sites.map(normalizeSite) : [];
  }

  async upsertSite(input: {
    site_code: string;
    name: string;
    external_site_id?: string | null;
    environment?: string;
    mode?: string;
  }): Promise<WcsSiteDto> {
    const data = await this.request<Record<string, any>>('/sites', {
      method: 'POST',
      body: JSON.stringify({
        site_code: input.site_code,
        name: input.name,
        external_site_id: input.external_site_id ?? undefined,
        environment: input.environment || 'SIMULATION',
        mode: input.mode || 'SIMULATION',
      }),
    });
    return normalizeSite(data || {});
  }

  async exportMap(siteId: string, versionId?: string): Promise<WcsExportMapResult> {
    const qs = versionId ? `?version_id=${encodeURIComponent(versionId)}` : '';
    return this.request<WcsExportMapResult>(`/sites/${siteId}/map/export${qs}`, {
      method: 'GET',
    });
  }

  async syncLocationCatalog(
    siteId: string,
    payload: { catalog_revision: number; items: WcsSyncCatalogItemInput[] },
  ): Promise<WcsSyncCatalogResult> {
    return this.request<WcsSyncCatalogResult>(
      `/sites/${siteId}/location-catalog/sync`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
  }

  async getSiteRuntime(siteId: string): Promise<Record<string, any>> {
    return this.request<Record<string, any>>(`/sites/${siteId}/runtime`, {
      method: 'GET',
    });
  }
}
