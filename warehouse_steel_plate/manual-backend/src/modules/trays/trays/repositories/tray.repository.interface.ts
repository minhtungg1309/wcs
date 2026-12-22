import type {
  TrayRecord,
  TrayTypeRecord,
  WarehouseRecord,
  LocationRecord,
  MaterialSpecificationRecord,
  MaterialRecord,
  MaterialGradeRecord,
  SheetRemnantRecord,
  TrayStockTransactionRecord,
} from '../../../../shared/types/persistence-records.js';

export const TRAY_REPOSITORY = Symbol('TRAY_REPOSITORY');

export interface TraySpecificationDetail extends MaterialSpecificationRecord {
  material: MaterialRecord & {
    material_grade: MaterialGradeRecord;
  };
}

export interface TrayWithDetails extends TrayRecord {
  tray_type?: TrayTypeRecord;
  warehouse?: WarehouseRecord;
  location?: (LocationRecord & { zone?: any }) | null;
  handoff_location?: Pick<LocationRecord, 'id' | 'code' | 'tower_id'> | null;
  material_specification?: TraySpecificationDetail;
  sheet_remnants?: SheetRemnantRecord[];
  stock_transactions?: TrayStockTransactionRecord[];
}

export interface TrayFilter {
  search?: string;
  warehouse_id?: string;
  tray_type_id?: string;
  material_specification_id?: string;
  status?: string;
  is_empty?: boolean;
  in_storage?: boolean;
}

export interface TrayWrite {
  tray_code: string;
  tray_type_id: string;
  warehouse_id: string;
  location_id?: string | null;
  material_specification_id: string;
  status?: string;
  total_sheets?: number;
  current_weight_kg?: number;
  created_by?: string | null;
  updated_by?: string | null;
}

export interface InventoryReportFilter {
  search?: string;
  warehouse_id?: string;
  material_grade_id?: string;
  material_id?: string;
  in_storage?: boolean;
}

export interface InventoryPositionItem {
  tray_id: string;
  tray_code: string;
  tower_name: string;
  tower_code: string | null;
  level_number: number | null;
  location_code: string;
  location_scope: string | null;
  status: string;
  is_reserved: boolean;
  quantity: number;
  weight_kg: number;
  unit: string;
}

export interface InventoryReportItem {
  material_specification_id: string;
  material_id: string;
  material_code: string;
  material_name: string;
  material_grade_code: string;
  material_grade_name: string | null;
  width_mm: number;
  length_mm: number;
  thickness_mm: number;
  specification: string;
  unit: string;
  total_positions: number;
  total_inventory: number;
  total_weight_kg: number;
  positions: InventoryPositionItem[];
}

export interface InventoryTransactionFilter {
  search?: string;
  warehouse_id?: string;
  material_id?: string;
  transaction_type?: string;
  start_date?: string;
  end_date?: string;
}

export interface InventoryTransactionItem {
  id: string;
  material_id: string;
  material_code: string;
  material_name: string;
  material_grade_code: string;
  specification: string;
  tray_id: string;
  tray_code: string;
  quantity: number;
  delta_sheets: number;
  rack_name: string;
  location: string;
  transaction_type: string;
  job_code: string | null;
  note: string | null;
  created_by: string | null;
  created_at: Date | null;
}

export interface TrayRepository {
  findMatching(
    filter: TrayFilter,
    skip?: number,
    limit?: number,
  ): Promise<TrayWithDetails[]>;
  countMatching(filter: TrayFilter): Promise<number>;
  findInventoryReport(
    filter: InventoryReportFilter,
    skip: number,
    limit: number,
  ): Promise<{ items: InventoryReportItem[]; total: number }>;
  findInventoryTransactions(
    filter: InventoryTransactionFilter,
    skip: number,
    limit: number,
  ): Promise<{ items: InventoryTransactionItem[]; total: number }>;
  findById(id: string): Promise<TrayWithDetails | null>;
  findByCode(trayCode: string): Promise<TrayRecord | null>;
  create(
    data: TrayWrite,
    initialTransaction?: {
      heat_number?: string;
      bundle_code?: string;
      note?: string;
    },
  ): Promise<TrayWithDetails>;
  update(id: string, data: Partial<TrayWrite>): Promise<TrayWithDetails>;
  delete(id: string): Promise<TrayRecord>;

  // Validation helpers
  countActiveRemnantsOnTray(trayId: string): Promise<number>;
  setLocationOccupied(locationId: string, isOccupied: boolean): Promise<void>;
}
