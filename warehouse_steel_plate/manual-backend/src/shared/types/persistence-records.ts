// Plain data contracts for repository boundaries. No ORM dependency.
export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue | undefined };
export interface DecimalValue {
  toString(): string;
  toJSON(): string;
}

export type AccountRecord = {
  name: string | null;
  id: string;
  code: string;
  username: string;
  email: string;
  password: string;
  avatar: string | null;
  is_active: boolean;
  must_change_password: boolean;
  created_at: Date;
  updated_at: Date;
  created_by: string | null;
  is_deleted: boolean;
  updated_by: string | null;
  is_all_warehouses: boolean;
};

export type RoleRecord = {
  name: string;
  id: string;
  code: string | null;
  created_at: Date;
  updated_at: Date;
  created_by: string | null;
  updated_by: string | null;
  description: string | null;
};

export type AccountRoleRecord = {
  id: string;
  created_at: Date;
  created_by: string | null;
  account_id: string;
  role_id: string;
};

export type AccountWarehouseRecord = {
  id: string;
  account_id: string;
  warehouse_id: string;
  created_at: Date;
  created_by: string | null;
};

export type ResourceRecord = {
  name: string;
  id: string;
  code: string;
  created_at: Date;
  updated_at: Date;
  created_by: string | null;
  updated_by: string | null;
  description: string | null;
};

export type ActionRecord = {
  name: string;
  id: string;
  code: string;
  created_at: Date;
  updated_at: Date;
  created_by: string | null;
  updated_by: string | null;
};

export type PermissionRecord = {
  id: string;
  code: string;
  created_at: Date;
  updated_at: Date;
  created_by: string | null;
  updated_by: string | null;
  resource_id: string;
  action_id: string;
};

export type RolePermissionRecord = {
  id: string;
  created_at: Date;
  created_by: string | null;
  role_id: string;
  permission_id: string;
};

export type MenuRecord = {
  name: string;
  id: string;
  code: string;
  created_at: Date;
  updated_at: Date;
  created_by: string | null;
  updated_by: string | null;
  icon: string | null;
  parent_id: string | null;
  path: string | null;
  level: number | null;
  order_number: number | null;
};

export type MenuPermissionRecord = {
  id: string;
  created_at: Date;
  created_by: string | null;
  permission_id: string;
  menu_id: string;
};

export type WarehouseRecord = {
  name: string;
  id: string;
  code: string;
  created_at: Date | null;
  updated_at: Date | null;
  created_by: string | null;
  is_deleted: boolean;
  updated_by: string | null;
  warehouse_type: string;
  number_tower: number;
  total_position: number;
};

export type TowerRecord = {
  name: string;
  id: string;
  code: string;
  created_at: Date | null;
  updated_at: Date | null;
  created_by: string | null;
  is_deleted: boolean;
  updated_by: string | null;
  warehouse_id: string;
  status: string;
  tower_order: number | null;
  plc_ip_address: string | null;
  max_capacity_kg: DecimalValue | null;
};

export type ZoneTypeRecord = {
  name: string;
  id: string;
  code: string;
  created_at: Date | null;
  updated_at: Date | null;
  created_by: string | null;
  updated_by: string | null;
  image: string | null;
};

export type ZoneRecord = {
  warehouse_id: string;
  zone_scope: string;
  tower_id: string | null;
  name: string;
  id: string;
  code: string;
  created_at: Date | null;
  updated_at: Date | null;
  created_by: string | null;
  is_deleted: boolean;
  updated_by: string | null;
  description: string | null;
  zone_type_id: string;
};

export type DirectionGroupRecord = {
  name: string;
  id: string;
  code: string;
  created_at: Date | null;
  updated_at: Date | null;
  description: string | null;
  image: string | null;
  neighbor_mask: string | null;
};

export type NodeRecord = {
  warehouse_id: string;
  node_type: string;
  point_type: string | null;
  direction_group?: { neighbor_mask: string | null } | null;
  tower_id: string | null;
  side_code: string | null;
  level_number: number | null;
  name: string;
  id: string;
  code: string;
  created_at: Date | null;
  updated_at: Date | null;
  created_by: string | null;
  is_deleted: boolean;
  updated_by: string | null;
  direction_group_id: string | null;
  zone_id: string | null;
  qrcode: string | null;
  value: JsonValue;
  x: number;
  y: number;
  is_storage: boolean;
};

export type LocationRecord = {
  warehouse_id: string;
  location_scope: string;
  tower_id: string | null;
  side_code: string | null;
  level_number: number | null;
  name: string | null;
  id: string;
  code: string;
  created_at: Date | null;
  updated_at: Date | null;
  created_by: string | null;
  is_deleted: boolean;
  updated_by: string | null;
  status: number;
  zone_id: string;
  qrcode: string | null;
  node_id: string;
  is_occupied: boolean;
  location_type: string;
};

export type JobRecord = {
  id: string;
  code: string;
  created_at: Date;
  updated_at: Date;
  created_by: string | null;
  updated_by: string | null;
  warehouse_id: string;
  status: string;
  job_type: string;
  from_location_id: string | null;
  to_location_id: string | null;
  finished_at: Date | null;
  tray_id: string | null;
};

export type NotificationRecord = {
  id: string;
  created_at: Date | null;
  updated_at: Date | null;
  warehouse_id: string | null;
  user_id: string;
  title: string;
  content: string;
  type: string;
  category: string | null;
  ref_type: string | null;
  ref_id: string | null;
  ref_code: string | null;
  is_read: boolean;
};

export type BufferAreaRecord = {
  id: string;
  warehouse_id: string;
  code: string;
  name: string;
  status: string;
  description: string | null;
  created_at: Date | null;
};

export type MaterialGradeRecord = {
  id: string;
  code: string;
  name: string | null;
  description: string | null;
  is_deleted: boolean;
  created_at: Date | null;
  updated_at: Date | null;
  created_by: string | null;
  updated_by: string | null;
};

export type MaterialRecord = {
  id: string;
  code: string;
  name: string;
  material_grade_id: string;
  width_mm: DecimalValue;
  length_mm: DecimalValue;
  storage_duration_days: number | null;
  is_frequently_used: boolean;
  description: string | null;
  is_deleted: boolean;
  created_at: Date | null;
  updated_at: Date | null;
  created_by: string | null;
  updated_by: string | null;
};

export type MaterialSpecificationRecord = {
  id: string;
  material_id: string;
  thickness_mm: DecimalValue;
  weight_per_sheet_kg: DecimalValue;
  max_sheets_per_tray: number | null;
  note: string | null;
  is_deleted: boolean;
  created_at: Date | null;
  updated_at: Date | null;
  created_by: string | null;
  updated_by: string | null;
};

export type TrayTypeRecord = {
  id: string;
  code: string;
  name: string;
  width_mm: DecimalValue;
  length_mm: DecimalValue;
  tare_weight_kg: DecimalValue;
  max_payload_kg: DecimalValue;
  created_at: Date | null;
  updated_at: Date | null;
};

export type TrayRecord = {
  id: string;
  tray_code: string;
  tray_type_id: string;
  warehouse_id: string;
  location_id: string | null;
  material_specification_id: string;
  status: string;
  total_sheets: number;
  current_weight_kg: DecimalValue;
  is_deleted: boolean;
  created_at: Date | null;
  updated_at: Date | null;
  created_by: string | null;
  updated_by: string | null;
};

export type SheetRemnantRecord = {
  id: string;
  tray_id: string;
  material_specification_id: string;
  source_job_id: string | null;
  remnant_code: string;
  width_mm: DecimalValue;
  length_mm: DecimalValue;
  estimated_weight_kg: DecimalValue | null;
  dxf_file_url: string | null;
  status: string;
  created_at: Date | null;
  created_by: string | null;
};

export type TrayMovementRecord = {
  id: string;
  tray_id: string;
  job_id: string | null;
  from_location_id: string | null;
  to_location_id: string | null;
  status: string;
  started_at: Date | null;
  completed_at: Date | null;
  created_at: Date | null;
  note: string | null;
};

export type TrayStockTransactionRecord = {
  id: string;
  tray_id: string;
  material_specification_id: string;
  txn_type: string;
  delta_sheets: number;
  delta_weight_kg: DecimalValue;
  job_id: string | null;
  note: string | null;
  created_by: string | null;
  created_at: Date | null;
  heat_number: string | null;
  bundle_code: string | null;
  production_order_code: string | null;
  manufacturing_date: Date | null;
  qr_payload: string | null;
};
