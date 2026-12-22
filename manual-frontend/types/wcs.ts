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
  area_id?: string | null;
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
  area_id?: string | null;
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
  control_points?: any;
  attributes?: Record<string, any> | null;
  is_enabled?: boolean;
}

export interface WcsLayoutStationInput {
  code: string;
  area_id?: string;
  node_code?: string;
  station_type: string;
  carry_mode?: string;
  capacity?: number;
  attributes?: Record<string, any> | null;
  status?: string;
}

export interface WcsLayoutAccessPointInput {
  access_node_code?: string;
  station_code?: string;
  operation?: string;
  approach_dir?: number;
  device_class?: string | null;
  required_capabilities?: string[];
  priority?: number;
  is_enabled?: boolean;
}

export interface WcsLayoutBindingInput {
  location_code: string;
  area_id?: string;
  location_type: WcsLocationType;
  binding_type: WcsBindingType;
  physical_slot_ref: string;
  access_node_code?: string;
  station_code?: string;
  access_points?: WcsLayoutAccessPointInput[];
  lane_code?: string | null;
  depth_index?: number;
  device_address?: Record<string, any> | null;
  max_weight_kg?: number | null;
  is_enabled?: boolean;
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

export type WcsTrafficZoneType =
  | 'CAPACITY_LIMIT'
  | 'SAFETY_INTERLOCK'
  | 'EXCLUSIVE'
  | 'NO_ENTRY';

export interface WcsUpsertTrafficZoneInput {
  sub_map_id?: string | null;
  code: string;
  zone_type: WcsTrafficZoneType | string;
  max_devices?: number;
  node_codes: string[];
  geometry?: any;
  is_locked?: boolean;
}

// --- Devices, Runtime & Execution ---

export interface WcsDevice {
  id: string;
  site_id: string;
  area_id: string;
  sn: string;
  name: string;
  device_class: string;
  control_mode: string;
  connect_type: string;
  vendor: string;
  model: string;
  transport: string;
  driver: string;
  endpoint?: string | null;
  mode: string;
  capabilities: string[];
  max_weight_kg?: number | null;
  config?: Record<string, any> | null;
  is_enabled: boolean;
}

export interface WcsDeviceRuntime {
  device_id: string;
  online_state: string;
  op_state: string;
  current_sub_map_id?: string | null;
  current_node_id?: string | null;
  current_station_id?: string | null;
  x: number;
  y: number;
  z: number;
  heading_deg: number;
  battery_pct: number;
  has_load: boolean;
  error_code?: string | null;
  raw_state?: Record<string, any> | null;
  last_heartbeat_at?: string;
  updated_at?: string;
}

export interface WcsDeviceWithRuntime {
  device: WcsDevice;
  runtime?: WcsDeviceRuntime | null;
}

export interface WcsLoadUnitRuntime {
  site_id: string;
  load_unit_code: string;
  load_unit_type: string;
  holder_type: 'LOCATION' | 'DEVICE' | 'STATION' | 'UNKNOWN';
  physical_slot_ref?: string | null;
  external_location_id?: string | null;
  location_code?: string | null;
  device_id?: string | null;
  station_id?: string | null;
  active_job_id?: string | null;
  updated_at?: string;
}

export interface WcsExecutionJob {
  id: string;
  site_id: string;
  external_job_id: string;
  external_execution_id: string;
  execution_attempt: number;
  environment: string;
  planning_mode: string;
  operation_type: string;
  map_version_id: string;
  last_sequence: number;
  load_unit_code: string;
  load_unit_type: string;
  from_location_ref: string;
  to_location_ref: string;
  workflow_code: string;
  status: string;
  error_code?: string | null;
  error_message?: string | null;
  created_at: string;
  updated_at: string;
  finished_at?: string | null;
}

export interface WcsExecutionMovement {
  id: string;
  job_id: string;
  external_movement_id: string;
  movement_no: number;
  movement_type: string;
  load_unit_code: string;
  from_binding_id: string;
  to_binding_id: string;
  assigned_device_id?: string | null;
  status: string;
  picked_at?: string | null;
  placed_at?: string | null;
}

export interface WcsHardwareCommand {
  id: string;
  job_id: string;
  movement_id: string;
  device_id: string;
  idempotency_key: string;
  action_type: string;
  target_slot_ref: string;
  target_address?: Record<string, any> | null;
  timeout_ms: number;
  status: string;
  error_code?: string | null;
  error_message?: string | null;
  sent_at: string;
  acked_at?: string | null;
  finished_at?: string | null;
}

export interface WcsOutboxEvent {
  id: string;
  execution_id: string;
  sequence: number;
  event_type: string;
  envelope?: Record<string, any> | null;
  created_at: string;
}

export interface WcsExecutionDetail {
  job: WcsExecutionJob;
  movements: WcsExecutionMovement[];
  steps?: WcsExecutionStep[];
  commands: WcsHardwareCommand[];
  events: WcsOutboxEvent[];
}

export interface WcsSiteRuntimeSnapshot {
  site_id: string;
  devices: WcsDeviceWithRuntime[];
  load_units: WcsLoadUnitRuntime[];
  recent_jobs: WcsExecutionJob[];
}

export interface WcsMovementPlanInput {
  movement_id?: string;
  type?: string;
  load_unit_code?: string;
  from_location_id: string;
  to_location_id: string;
}

export interface WcsCreateExecutionInput {
  job_id?: string;
  execution_id?: string;
  environment?: string;
  planning_mode?: 'GOAL_BASED' | 'EXPLICIT_PLAN';
  operation_type?: 'INBOUND' | 'OUTBOUND' | 'RELOCATE' | 'TRANSFER' | 'RETURN';
  map_version_id?: string;
  load_unit_code: string;
  load_unit_type?: string;
  from_location_id?: string;
  to_location_id?: string;
  workflow_code?: string;
  movements?: WcsMovementPlanInput[];
}

export interface WcsUpsertDeviceInput {
  area_id: string;
  sn: string;
  name: string;
  device_class: 'CARRIER' | 'LIFTER' | 'CONVEYOR' | 'STATION_IO' | 'SUB_GATEWAY';
  control_mode?: 'DIRECT' | 'FLEET_PROXY';
  connect_type?: 'CLIENT' | 'SERVER' | 'BROKER' | 'LOCAL';
  vendor?: string;
  model?: string;
  transport?: 'SIM' | 'TCP' | 'MQTT' | 'MODBUS_TCP' | 'S7' | 'OPC_UA' | 'HTTP';
  driver?: string;
  endpoint?: string | null;
  mode?: 'SIM' | 'REAL';
  capabilities?: string[];
  max_weight_kg?: number | null;
  config?: Record<string, any> | null;
  is_enabled?: boolean;
}

// --- Workflows & Execution Steps ---

export type WcsStepActionType =
  | 'MOVE'
  | 'PICK'
  | 'PLACE'
  | 'WAIT_SIGNAL'
  | 'LOCK_RESOURCE'
  | 'RELEASE_RESOURCE'
  | 'STATION_IO';

export type WcsStepStatus = 'PENDING' | 'RUNNING' | 'DONE' | 'FAILED' | 'SKIPPED';
export type WcsOnFailPolicy = 'FAIL' | 'RETRY' | 'SKIP';

export interface WcsWorkflowDefinition {
  id: string;
  site_id: string;
  code: string;
  version: string;
  name: string;
  description: string;
  operation_type: string;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface WcsWorkflowStep {
  id: string;
  workflow_id: string;
  step_no: number;
  step_code: string;
  name: string;
  action_type: WcsStepActionType;
  device_class: string;
  target_source: 'FROM' | 'TO' | 'CUSTOM';
  timeout_ms: number;
  retry_max: number;
  on_fail: WcsOnFailPolicy;
  params?: Record<string, any> | null;
}

export interface WcsWorkflowWithSteps {
  workflow: WcsWorkflowDefinition;
  steps: WcsWorkflowStep[];
}

export interface WcsUpsertWorkflowStepInput {
  step_no?: number;
  step_code: string;
  name: string;
  action_type: WcsStepActionType;
  device_class?: string;
  target_source?: 'FROM' | 'TO' | 'CUSTOM';
  timeout_ms?: number;
  retry_max?: number;
  on_fail?: WcsOnFailPolicy;
  params?: Record<string, any> | null;
}

export interface WcsUpsertWorkflowInput {
  code: string;
  version?: string;
  name: string;
  description?: string;
  operation_type?: string;
  is_active?: boolean;
  steps: WcsUpsertWorkflowStepInput[];
}

export interface WcsExecutionStep {
  id: string;
  job_id: string;
  movement_id: string;
  workflow_id?: string | null;
  step_no: number;
  step_code: string;
  name: string;
  action_type: WcsStepActionType;
  device_id?: string | null;
  command_id?: string | null;
  status: WcsStepStatus;
  attempt: number;
  max_attempts: number;
  error_message?: string | null;
  started_at?: string | null;
  finished_at?: string | null;
  created_at?: string;
}
