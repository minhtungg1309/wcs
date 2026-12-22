export interface ProductItem {
    id: string;
    code: string;
    name: string;
    market_id?: string;
    market?: {
        id: string;
        code: string;
        name: string;
    };
    category_id: string;
    category?: {
        id: string;
        code: string;
        name: string;
    };
    box_type_id?: string;
    box_type?: {
        id: string;
        code?: string;
        name: string;
    };
    unit_of_measure_id: string;
    unit_of_measure?: {
        id: string;
        code: string;
        name: string;
    };
    warehouse_id?: string;
    description?: string;
    is_active: boolean;
    created_at?: string;
    updated_at?: string;
}

export interface ProductOption {
    label: string;
    value: string;
    code?: string;
    name?: string;
}

export interface ProductTableProps {
    warehouseId?: string;
    marketOptions: ProductOption[];
    categoryOptions: ProductOption[];
    boxTypeOptions: ProductOption[];
    uomOptions: ProductOption[];
    raw?: ProductItem[];
}

export interface ModalAddProductProps {
    open: boolean;
    onClose: () => void;
    onSuccess: () => void;
    warehouseId?: string;
    marketOptions: ProductOption[];
    categoryOptions: ProductOption[];
    boxTypeOptions: ProductOption[];
    uomOptions: ProductOption[];
    editingRecord?: ProductItem | null;
    existingProducts?: ProductItem[];
}

export interface CreateProductInput {
    code: string;
    name: string;
    market_id?: string;
    category_id: string;
    box_type_id?: string;
    unit_of_measure_id?: string;
    description?: string;
    is_active?: boolean;
}

export interface BulkCreateProductInput {
    products: CreateProductInput[];
}
