export type WcsSiteEnvironment = 'SIMULATION' | 'PRODUCTION';
export type WcsSiteMode = 'SIMULATION' | 'AUTO' | 'MAINTENANCE';
export type WcsAreaType =
  | 'DIRECT_STORAGE'
  | 'SHUTTLE_GRID'
  | 'FREE_SPACE'
  | 'CONVEYOR_NETWORK'
  | 'HYBRID';
export type WcsDispatchOwner = 'WCS' | 'VENDOR';
export type WcsMapVersionStatus = 'DRAFT' | 'PUBLISHED' | 'RETIRED';
export type WcsCoordinateSystem =
  | 'SLOT_ADDRESS'
  | 'LINEAR_1D'
  | 'GRID_MM'
  | 'CONTINUOUS_MM';
export type WcsLocationType = 'STORAGE' | 'BUFFER' | 'HANDOFF' | 'FLOOR';
export type WcsBindingType =
  | 'DIRECT_ADDRESS'
  | 'GRAPH_NODE'
  | 'STATION'
  | 'LANE_SLOT';

export interface WcsSite {
  id: string;
  external_site_id?: string | null;
  site_code: string;
  name: string;
  environment: WcsSiteEnvironment;
  mode: WcsSiteMode;
  status: string;
  created_at?: string;
  updated_at?: string;
}

export interface WcsOperationalArea {
  id: string;
  site_id: string;
  code: string;
  name: string;
  area_type: WcsAreaType;
  dispatch_owner: WcsDispatchOwner;
  workflow_strategy?: string | null;
  attributes?: Record<string, any> | null;
  created_at?: string;
}

export interface WcsMapVersion {
  id: string;
  site_id: string;
  revision: number;
  catalog_revision: number;
  status: WcsMapVersionStatus;
  published_at?: string | null;
  created_at?: string;
}

export interface WcsSubMap {
  id: string;
  site_id: string;
  area_id: string;
  map_version_id: string;
  code: string;
  floor_no: number;
  coordinate_system: WcsCoordinateSystem;
  width_mm: number;
  height_mm: number;
  origin_x_mm: number;
  origin_y_mm: number;
  background_url?: string | null;
  attributes?: Record<string, any> | null;
  is_active: boolean;
  created_at?: string;
}

export interface WcsNode {
  id: string;
  sub_map_id: string;
  code: string;
  x: number;
  y: number;
  z: number;
  heading_deg: number;
  point_type: string;
  required_capabilities?: string[];
  attributes?: Record<string, any> | null;
  is_enabled: boolean;
}

export interface WcsEdge {
  id: string;
  sub_map_id: string;
  from_node_id: string;
  to_node_id: string;
  edge_type: string;
  distance_mm: number;
  cost_weight: number;
  max_velocity_mms?: number | null;
  limit_weight_kg?: number | null;
  required_capabilities?: string[];
  control_points?: any;
  attributes?: Record<string, any> | null;
  is_enabled: boolean;
}

export interface WcsStation {
  id: string;
  site_id: string;
  area_id: string;
  map_version_id: string;
  sub_map_id?: string | null;
  node_id?: string | null;
  code: string;
  station_type: string;
  carry_mode: string;
  capacity: number;
  attributes?: Record<string, any> | null;
  status: string;
}

export interface WcsTopologyLink {
  id: string;
  map_version_id: string;
  from_station_id: string;
  to_station_id: string;
  link_type: string;
  required_capabilities?: string[];
  travel_cost_ms: number;
  bidirectional: boolean;
  attributes?: Record<string, any> | null;
  is_enabled: boolean;
}

export interface WcsTrafficZone {
  id: string;
  map_version_id: string;
  sub_map_id?: string | null;
  code: string;
  zone_type: string;
  max_devices: number;
  node_codes?: string[];
  geometry?: any;
  is_locked: boolean;
}

export interface WcsLocationBinding {
  id: string;
  site_id: string;
  map_version_id: string;
  catalog_id?: string | null;
  external_location_id?: string | null;
  location_code: string;
  location_type: WcsLocationType;
  binding_type: WcsBindingType;
  physical_slot_ref: string;
  area_id: string;
  lane_code?: string | null;
  depth_index: number;
  device_address?: Record<string, any> | null;
  max_weight_kg?: number | null;
  is_enabled: boolean;
  updated_at?: string;
}

export interface WcsBindingAccessPoint {
  id: string;
  binding_id: string;
  sub_map_id?: string | null;
  access_node_id?: string | null;
  station_id?: string | null;
  operation: string;
  approach_dir: number;
  device_class?: string | null;
  required_capabilities?: string[];
  priority: number;
  is_enabled: boolean;
}

export interface WcsMapSnapshot {
  site: WcsSite;
  version: WcsMapVersion;
  areas: WcsOperationalArea[];
  sub_maps: WcsSubMap[];
  nodes: WcsNode[];
  edges: WcsEdge[];
  stations: WcsStation[];
  topology_links: WcsTopologyLink[];
  traffic_zones: WcsTrafficZone[];
  bindings: WcsLocationBinding[];
  access_points: WcsBindingAccessPoint[];
}

export interface WcsValidationReport {
  ready: boolean;
  errors: string[];
  warnings: string[];
  summary: Record<string, number>;
}

export interface WcsExportLocationItem {
  location_code: string;
  location_type: WcsLocationType;
  binding_type: WcsBindingType;
  physical_slot_ref: string;
  lane_code?: string | null;
  depth_index: number;
  device_address?: Record<string, any> | null;
  is_enabled: boolean;
}

export interface WcsExportLocationsResult {
  site_code: string;
  map_revision: number;
  total: number;
  locations: WcsExportLocationItem[];
}

// --- Input Payloads (snake_case matching Go json tags) ---

export interface WcsUpsertSiteInput {
  external_site_id?: string | null;
  site_code: string;
  name: string;
  environment?: WcsSiteEnvironment;
  mode?: WcsSiteMode;
  status?: string;
}

export interface WcsUpsertAreaInput {
  code: string;
  name: string;
  area_type: WcsAreaType;
  dispatch_owner?: WcsDispatchOwner;
  workflow_strategy?: string | null;
  attributes?: Record<string, any> | null;
}

export interface WcsUpsertSubMapInput {
  area_id: string;
  code: string;
  floor_no?: number;
  coordinate_system?: WcsCoordinateSystem;
  width_mm?: number;
  height_mm?: number;
  origin_x_mm?: number;
  origin_y_mm?: number;
  background_url?: string | null;
  attributes?: Record<string, any> | null;
}

export interface WcsLayoutNodeInput {
  code: string;
  x: number;
  y: number;
  z: number;
  heading_deg?: number;
  point_type: string;
  required_capabilities?: string[];
  attributes?: Record<string, any> | null;
  is_enabled?: boolean;
}

export interface WcsLayoutEdgeInput {
  from_node_code: string;
  to_node_code: string;
  edge_type?: string;
  distance_mm?: number;
  cost_weight?: number;
  max_velocity_mms?: number | null;
  limit_weight_kg?: number | null;
  required_capabilities?: string[];
  attributes?: Record<string, any> | null;
}

export interface WcsLayoutStationInput {
  code: string;
  node_code?: string;
  station_type: string;
  carry_mode?: string;
  capacity?: number;
  attributes?: Record<string, any> | null;
}

export interface WcsLayoutBindingInput {
  location_code: string;
  location_type: WcsLocationType;
  binding_type: WcsBindingType;
  physical_slot_ref: string;
  access_node_code?: string;
  station_code?: string;
  lane_code?: string | null;
  depth_index?: number;
  device_address?: Record<string, any> | null;
  max_weight_kg?: number | null;
}

export interface WcsSaveSubMapLayoutInput {
  nodes: WcsLayoutNodeInput[];
  edges: WcsLayoutEdgeInput[];
  stations: WcsLayoutStationInput[];
  bindings: WcsLayoutBindingInput[];
}

export interface WcsUpsertTopologyLinkInput {
  from_station_id: string;
  to_station_id: string;
  link_type: string;
  travel_cost_ms?: number;
  bidirectional?: boolean;
}
