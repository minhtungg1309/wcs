export interface Warehouse {
  id: string;
  code: string;
  name: string;
  warehouse_type: "AUTOMATED" | "MANUAL";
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
  plc_ip_address?: string | null;
  max_capacity_kg?: number | null;
}
