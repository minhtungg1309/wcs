export interface ProductInventory {
    id: string;
    warehouse_id: string;
    product_code: string;
    product_id?: string;
    lot_number?: string;
    received_at?: string;
    pallet_in_asrs_qty: number;
    pallet_outside_asrs_qty: number;
    loose_outside_asrs_qty: number;
    total_qty: number;
    created_at?: string;
    updated_at?: string;
}

export interface ProductInventoryResponse {
    status?: number;
    message?: string;
    elements?: ProductInventory[];
    data?: ProductInventory;
    total?: number;
    page?: number;
    limit?: number;
}
