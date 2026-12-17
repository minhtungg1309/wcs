export interface PalletItem {
    id?: string;
    pallet_id?: string;
    product_code: string;
    product_id?: string;
    specification?: string;
    quantity: number;
    unit_of_measure?: string;
    lot_number?: string;
    received_at?: string;
    created_at?: string;
    updated_at?: string;
}

export interface Pallet {
    id: string;
    pallet_code: string;
    warehouse_id?: string;
    product_category_code?: string;
    product_category_id?: string;
    status: string;
    created_at?: string;
    updated_at?: string;
    created_by?: string;
    items?: PalletItem[];
    total_items?: number;
    total_quantity?: number;
}

export interface PalletResponse {
    elements?: Pallet[];
    total?: number;
    page?: number;
    limit?: number;
    status?: string;
    message?: string;
}

export interface PalletTableProps {
    raw: Pallet[];
    warehouseId: string;
    warehouseName?: string;
    warehouseMap?: Record<string, string>;
    accountMap?: Record<string, string>;
    userPermissions?: string[];
}

export interface ModalAddPalletProps {
    open: boolean;
    onClose: () => void;
    onSuccess?: () => void;
    editingRecord?: Pallet | null;
    warehouseId: string;
    warehouseName?: string;
    warehouseMap?: Record<string, string>;
    accountMap?: Record<string, string>;
    categoryMap?: Record<string, string>;
    readOnly?: boolean;
}

export interface PalletFormData {
    pallet_code: string;
    warehouse_id?: string;
    product_category_code?: string;
    product_category_id?: string;
    status?: string;
    items?: {
        product_code?: string;
        product_id?: string;
        specification?: string;
        quantity: number;
        unit_of_measure?: string;
        lot_number?: string;
        received_at?: string;
    }[];
    created_by?: string;
}
