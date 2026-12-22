export interface WcsMapSyncInfo {
  id: string;
  warehouse_id: string;
  wcs_site_id: string;
  synced_revision: number;
  status: "PENDING" | "SYNCING" | "SYNCED" | "CONFLICT" | "FAILED" | string;
  last_synced_at?: string | null;
  error_message?: string | null;
  conflict_details?: any;
}

export interface Warehouse {
  id: string;
  code: string;
  name: string;
  warehouse_type: "AUTOMATED" | "MANUAL";
  map_source?: "WMS" | "WCS";
  wcs_site_id?: string | null;
  map_revision?: number | null;
  wcs_map_sync?: WcsMapSyncInfo | null;
  total_position?: number;
  is_deleted?: boolean;
  created_at?: string;
  updated_at?: string;
  created_by?: string;
  updated_by?: string;
  number_tower?: number;
}

export interface WarehouseResponse {
  success: boolean;
  data: Warehouse[];
  error?: string;
}

export interface Tower {
  id: string;
  warehouse_id: string;
  code: string;
  name: string;
  status: "ACTIVE" | "INACTIVE" | "NEW" | string;
  created_at?: string;
  updated_at?: string;
  tower_order?: number;
  is_deleted?: boolean;
  created_by?: string;
  updated_by?: string;
  max_capacity_kg?: number | null;
}
