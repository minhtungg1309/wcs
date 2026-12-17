export interface Lot {
    id: string;
    code: string;
    warehouse_id: string;
    manufacturing_date?: string;
    expiry_date?: string;
    created_at?: string;
    updated_at?: string;
    created_by?: string;
}

export interface LotFormData {
    code: string;
    warehouse_id?: string;
    manufacturing_date?: string;
    expiry_date?: string;
    created_by?: string;
}

export interface LotTableProps {
    raw: Lot[];
    warehouseId: string;
    warehouseName?: string;
    warehouseOptions?: { label: string; value: string }[];
    warehouseMap?: Record<string, string>;
    accountMap?: Record<string, string>;
}
