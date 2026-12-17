export interface BoxType {
    id: string;
    code: string;
    name: string;
    max_weight: number;
    description?: string;
    dimensions?: string;
    tare_weight?: number;
    material?: string;
    unit_of_measure_id?: string;
    unit_of_measure_name?: string;
    warehouse_id: string;
    is_deleted: boolean;
    created_at: string;
    updated_at: string;
    created_by?: string;
    updated_by?: string;
}

export interface BoxTypeResponse {
    success: boolean;
    elements?: BoxType[];
    rows?: BoxType[];
    data?: BoxType[];
}

export interface BoxTypeTableProps {
    raw: BoxType[];
    warehouseId: string;
}

export interface ModalAddBoxTypeProps {
    open: boolean;
    onClose: () => void;
    onSuccess?: () => void;
    editingRecord?: BoxType | null;
    warehouseId: string;
    existingBoxTypes?: BoxType[];
}

export interface BoxTypeFormData {
    code: string;
    name: string;
    max_weight: any;
    description?: string;
}

export interface BoxTypeInputData {
    code: string;
    name: string;
    max_weight: number;
    description?: string;
    dimensions?: string;
    tare_weight?: number;
    material?: string;
    unit_of_measure_id?: string;
}
