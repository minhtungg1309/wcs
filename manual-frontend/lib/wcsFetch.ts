import type {
  WcsSite,
  WcsOperationalArea,
  WcsMapVersion,
  WcsSubMap,
  WcsNode,
  WcsEdge,
  WcsStation,
  WcsTopologyLink,
  WcsTrafficZone,
  WcsLocationBinding,
  WcsBindingAccessPoint,
  WcsMapSnapshot,
} from '@/types/wcs';

const DEFAULT_WCS_BASE_URL = 'http://localhost:8090/api/v1/wcs';

export function getWcsBaseUrl(): string {
  const raw =
    process.env.WCS_API_BASE_INTERNAL ||
    process.env.NEXT_PUBLIC_WCS_API_URL ||
    DEFAULT_WCS_BASE_URL;
  return raw.replace(/\/+$/, '');
}

export interface WcsEnvelope<T = any> {
  code: number;
  message: string;
  data?: T;
}

export async function wcsFetch<T = any>(
  endpoint: string,
  options: RequestInit & { params?: Record<string, string>; timeoutMs?: number } = {},
): Promise<T> {
  const baseUrl = getWcsBaseUrl();
  const path = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  let url = `${baseUrl}${path}`;

  if (options.params) {
    const sp = new URLSearchParams(options.params);
    if (sp.toString()) url += `?${sp.toString()}`;
  }

  const { params: _params, timeoutMs = 15000, ...fetchOptions } = options;
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(fetchOptions.body ? { 'Content-Type': 'application/json' } : {}),
    ...(fetchOptions.headers as Record<string, string> | undefined),
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(url, {
      ...fetchOptions,
      headers,
      cache: 'no-store',
      signal: fetchOptions.signal ?? controller.signal,
    });
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new Error(`Kết nối tới Go WCS quá thời gian (${Math.round(timeoutMs / 1000)}s): ${path}`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }

  const contentType = res.headers.get('content-type') || '';
  const isJson = contentType.includes('application/json');
  const payload = isJson ? await res.json() : await res.text();

  if (!res.ok) {
    const msg =
      (isJson && payload && typeof payload.message === 'string' && payload.message) ||
      `HTTP ${res.status} ${res.statusText}`;
    const err = new Error(msg) as Error & { status?: number; data?: any };
    err.status = res.status;
    err.data = isJson ? payload?.data ?? payload : payload;
    throw err;
  }

  if (isJson && payload && typeof payload === 'object' && 'data' in payload) {
    return (payload as WcsEnvelope<T>).data as T;
  }
  return payload as T;
}

function parseJsonField(val: any): Record<string, any> | null {
  if (!val) return null;
  if (typeof val === 'object') return val;
  if (typeof val === 'string') {
    try {
      return JSON.parse(val);
    } catch {
      return null;
    }
  }
  return null;
}

export function normalizeSite(raw: any): WcsSite {
  return {
    id: String(raw?.id ?? raw?.ID ?? ''),
    external_site_id: raw?.external_site_id ?? raw?.ExternalSiteID ?? null,
    site_code: String(raw?.site_code ?? raw?.SiteCode ?? ''),
    name: String(raw?.name ?? raw?.Name ?? ''),
    environment: (raw?.environment ?? raw?.Environment ?? 'SIMULATION') as WcsSite['environment'],
    mode: (raw?.mode ?? raw?.Mode ?? 'SIMULATION') as WcsSite['mode'],
    status: String(raw?.status ?? raw?.Status ?? 'ACTIVE'),
    created_at: raw?.created_at ?? raw?.CreatedAt,
    updated_at: raw?.updated_at ?? raw?.UpdatedAt,
  };
}

export function normalizeArea(raw: any): WcsOperationalArea {
  return {
    id: String(raw?.id ?? raw?.ID ?? ''),
    site_id: String(raw?.site_id ?? raw?.SiteID ?? ''),
    code: String(raw?.code ?? raw?.Code ?? ''),
    name: String(raw?.name ?? raw?.Name ?? ''),
    area_type: (raw?.area_type ?? raw?.AreaType ?? 'DIRECT_STORAGE') as WcsOperationalArea['area_type'],
    dispatch_owner: (raw?.dispatch_owner ?? raw?.DispatchOwner ?? 'WCS') as WcsOperationalArea['dispatch_owner'],
    workflow_strategy: raw?.workflow_strategy ?? raw?.WorkflowStrategy ?? null,
    attributes: parseJsonField(raw?.attributes ?? raw?.Attributes),
    created_at: raw?.created_at ?? raw?.CreatedAt,
  };
}

export function normalizeMapVersion(raw: any): WcsMapVersion {
  return {
    id: String(raw?.id ?? raw?.ID ?? ''),
    site_id: String(raw?.site_id ?? raw?.SiteID ?? ''),
    revision: Number(raw?.revision ?? raw?.Revision ?? 0),
    catalog_revision: Number(raw?.catalog_revision ?? raw?.CatalogRevision ?? 0),
    status: (raw?.status ?? raw?.Status ?? 'DRAFT') as WcsMapVersion['status'],
    published_at: raw?.published_at ?? raw?.PublishedAt ?? null,
    created_at: raw?.created_at ?? raw?.CreatedAt,
  };
}

export function normalizeSubMap(raw: any): WcsSubMap {
  return {
    id: String(raw?.id ?? raw?.ID ?? ''),
    site_id: String(raw?.site_id ?? raw?.SiteID ?? ''),
    area_id: raw?.area_id ?? raw?.AreaID ?? null,
    map_version_id: String(raw?.map_version_id ?? raw?.MapVersionID ?? ''),
    code: String(raw?.code ?? raw?.Code ?? ''),
    floor_no: Number(raw?.floor_no ?? raw?.FloorNo ?? 1),
    coordinate_system: (raw?.coordinate_system ?? raw?.CoordinateSystem ?? 'GRID_MM') as WcsSubMap['coordinate_system'],
    width_mm: Number(raw?.width_mm ?? raw?.WidthMM ?? 0),
    height_mm: Number(raw?.height_mm ?? raw?.HeightMM ?? 0),
    origin_x_mm: Number(raw?.origin_x_mm ?? raw?.OriginXMM ?? 0),
    origin_y_mm: Number(raw?.origin_y_mm ?? raw?.OriginYMM ?? 0),
    background_url: raw?.background_url ?? raw?.BackgroundURL ?? null,
    attributes: parseJsonField(raw?.attributes ?? raw?.Attributes),
    is_active: Boolean(raw?.is_active ?? raw?.IsActive ?? true),
    created_at: raw?.created_at ?? raw?.CreatedAt,
  };
}

export function normalizeNode(raw: any): WcsNode {
  return {
    id: String(raw?.id ?? raw?.ID ?? ''),
    sub_map_id: String(raw?.sub_map_id ?? raw?.SubMapID ?? ''),
    code: String(raw?.code ?? raw?.Code ?? ''),
    x: Number(raw?.x ?? raw?.X ?? 0),
    y: Number(raw?.y ?? raw?.Y ?? 0),
    z: Number(raw?.z ?? raw?.Z ?? 0),
    heading_deg: Number(raw?.heading_deg ?? raw?.HeadingDeg ?? 0),
    point_type: String(raw?.point_type ?? raw?.PointType ?? 'ROUTE'),
    required_capabilities: raw?.required_capabilities ?? raw?.RequiredCapabilities ?? [],
    attributes: parseJsonField(raw?.attributes ?? raw?.Attributes),
    is_enabled: Boolean(raw?.is_enabled ?? raw?.IsEnabled ?? true),
  };
}

export function normalizeEdge(raw: any): WcsEdge {
  return {
    id: String(raw?.id ?? raw?.ID ?? ''),
    sub_map_id: String(raw?.sub_map_id ?? raw?.SubMapID ?? ''),
    from_node_id: String(raw?.from_node_id ?? raw?.FromNodeID ?? ''),
    to_node_id: String(raw?.to_node_id ?? raw?.ToNodeID ?? ''),
    edge_type: String(raw?.edge_type ?? raw?.EdgeType ?? 'LINE'),
    distance_mm: Number(raw?.distance_mm ?? raw?.DistanceMM ?? 0),
    cost_weight: Number(raw?.cost_weight ?? raw?.CostWeight ?? 100),
    max_velocity_mms: raw?.max_velocity_mms ?? raw?.MaxVelocityMMS ?? null,
    limit_weight_kg: raw?.limit_weight_kg ?? raw?.LimitWeightKG ?? null,
    required_capabilities: raw?.required_capabilities ?? raw?.RequiredCapabilities ?? [],
    control_points: raw?.control_points ?? raw?.ControlPoints ?? null,
    attributes: parseJsonField(raw?.attributes ?? raw?.Attributes),
    is_enabled: Boolean(raw?.is_enabled ?? raw?.IsEnabled ?? true),
  };
}

export function normalizeStation(raw: any): WcsStation {
  return {
    id: String(raw?.id ?? raw?.ID ?? ''),
    site_id: String(raw?.site_id ?? raw?.SiteID ?? ''),
    area_id: raw?.area_id ?? raw?.AreaID ?? null,
    map_version_id: String(raw?.map_version_id ?? raw?.MapVersionID ?? ''),
    sub_map_id: raw?.sub_map_id ?? raw?.SubMapID ?? null,
    node_id: raw?.node_id ?? raw?.NodeID ?? null,
    code: String(raw?.code ?? raw?.Code ?? ''),
    station_type: String(raw?.station_type ?? raw?.StationType ?? ''),
    carry_mode: String(raw?.carry_mode ?? raw?.CarryMode ?? 'CARRY_LOAD'),
    capacity: Number(raw?.capacity ?? raw?.Capacity ?? 1),
    attributes: parseJsonField(raw?.attributes ?? raw?.Attributes),
    status: String(raw?.status ?? raw?.Status ?? 'ACTIVE'),
  };
}

export function normalizeTopologyLink(raw: any): WcsTopologyLink {
  return {
    id: String(raw?.id ?? raw?.ID ?? ''),
    map_version_id: String(raw?.map_version_id ?? raw?.MapVersionID ?? ''),
    from_station_id: String(raw?.from_station_id ?? raw?.FromStationID ?? ''),
    to_station_id: String(raw?.to_station_id ?? raw?.ToStationID ?? ''),
    link_type: String(raw?.link_type ?? raw?.LinkType ?? ''),
    required_capabilities: raw?.required_capabilities ?? raw?.RequiredCapabilities ?? [],
    travel_cost_ms: Number(raw?.travel_cost_ms ?? raw?.TravelCostMS ?? 5000),
    bidirectional: Boolean(raw?.bidirectional ?? raw?.Bidirectional ?? true),
    attributes: parseJsonField(raw?.attributes ?? raw?.Attributes),
    is_enabled: Boolean(raw?.is_enabled ?? raw?.IsEnabled ?? true),
  };
}

export function normalizeTrafficZone(raw: any): WcsTrafficZone {
  return {
    id: String(raw?.id ?? raw?.ID ?? ''),
    map_version_id: String(raw?.map_version_id ?? raw?.MapVersionID ?? ''),
    sub_map_id: raw?.sub_map_id ?? raw?.SubMapID ?? null,
    code: String(raw?.code ?? raw?.Code ?? ''),
    zone_type: String(raw?.zone_type ?? raw?.ZoneType ?? ''),
    max_devices: Number(raw?.max_devices ?? raw?.MaxDevices ?? 1),
    node_codes: raw?.node_codes ?? raw?.NodeCodes ?? [],
    geometry: raw?.geometry ?? raw?.Geometry ?? null,
    is_locked: Boolean(raw?.is_locked ?? raw?.IsLocked ?? false),
  };
}

export function normalizeBinding(raw: any): WcsLocationBinding {
  return {
    id: String(raw?.id ?? raw?.ID ?? ''),
    site_id: String(raw?.site_id ?? raw?.SiteID ?? ''),
    map_version_id: String(raw?.map_version_id ?? raw?.MapVersionID ?? ''),
    catalog_id: raw?.catalog_id ?? raw?.CatalogID ?? null,
    external_location_id: raw?.external_location_id ?? raw?.ExternalLocationID ?? null,
    location_code: String(raw?.location_code ?? raw?.LocationCode ?? ''),
    location_type: (raw?.location_type ?? raw?.LocationType ?? 'STORAGE') as WcsLocationBinding['location_type'],
    binding_type: (raw?.binding_type ?? raw?.BindingType ?? 'GRAPH_NODE') as WcsLocationBinding['binding_type'],
    physical_slot_ref: String(raw?.physical_slot_ref ?? raw?.PhysicalSlotRef ?? ''),
    area_id: String(raw?.area_id ?? raw?.AreaID ?? ''),
    lane_code: raw?.lane_code ?? raw?.LaneCode ?? null,
    depth_index: Number(raw?.depth_index ?? raw?.DepthIndex ?? 1),
    device_address: parseJsonField(raw?.device_address ?? raw?.DeviceAddress),
    max_weight_kg: raw?.max_weight_kg ?? raw?.MaxWeightKG ?? null,
    is_enabled: Boolean(raw?.is_enabled ?? raw?.IsEnabled ?? true),
    updated_at: raw?.updated_at ?? raw?.UpdatedAt,
  };
}

export function normalizeAccessPoint(raw: any): WcsBindingAccessPoint {
  return {
    id: String(raw?.id ?? raw?.ID ?? ''),
    binding_id: String(raw?.binding_id ?? raw?.BindingID ?? ''),
    sub_map_id: raw?.sub_map_id ?? raw?.SubMapID ?? null,
    access_node_id: raw?.access_node_id ?? raw?.AccessNodeID ?? null,
    station_id: raw?.station_id ?? raw?.StationID ?? null,
    operation: String(raw?.operation ?? raw?.Operation ?? 'BOTH'),
    approach_dir: Number(raw?.approach_dir ?? raw?.ApproachDir ?? 0),
    device_class: raw?.device_class ?? raw?.DeviceClass ?? null,
    required_capabilities: raw?.required_capabilities ?? raw?.RequiredCapabilities ?? [],
    priority: Number(raw?.priority ?? raw?.Priority ?? 1),
    is_enabled: Boolean(raw?.is_enabled ?? raw?.IsEnabled ?? true),
  };
}

export function normalizeSnapshot(raw: any): WcsMapSnapshot {
  return {
    site: normalizeSite(raw?.site ?? {}),
    version: normalizeMapVersion(raw?.version ?? {}),
    areas: Array.isArray(raw?.areas) ? raw.areas.map(normalizeArea) : [],
    sub_maps: Array.isArray(raw?.sub_maps) ? raw.sub_maps.map(normalizeSubMap) : [],
    nodes: Array.isArray(raw?.nodes) ? raw.nodes.map(normalizeNode) : [],
    edges: Array.isArray(raw?.edges) ? raw.edges.map(normalizeEdge) : [],
    stations: Array.isArray(raw?.stations) ? raw.stations.map(normalizeStation) : [],
    topology_links: Array.isArray(raw?.topology_links) ? raw.topology_links.map(normalizeTopologyLink) : [],
    traffic_zones: Array.isArray(raw?.traffic_zones) ? raw.traffic_zones.map(normalizeTrafficZone) : [],
    bindings: Array.isArray(raw?.bindings) ? raw.bindings.map(normalizeBinding) : [],
    access_points: Array.isArray(raw?.access_points) ? raw.access_points.map(normalizeAccessPoint) : [],
  };
}
