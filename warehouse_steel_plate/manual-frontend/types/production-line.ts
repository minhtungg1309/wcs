export interface ProductionLine {
    id: string;
    code: string;
    name: string;
    leader?: string;
    workshop_name?: string;
    description?: string;
    is_active: boolean;
    is_deleted?: boolean;
    created_at?: string;
    updated_at?: string;
    created_by?: string | null;
    updated_by?: string | null;
}

export interface ProductionLineResponse {
    status?: string;
    elements?: ProductionLine[];
    data?: any;
    total?: number;
    page?: number;
    limit?: number;
}

export interface ProductionLineTableProps {
    raw: ProductionLine[];
}

export interface ModalAddProductionLineProps {
    open: boolean;
    onClose: () => void;
    onSuccess?: () => void;
    editingRecord?: ProductionLine | null;
    existingLines?: ProductionLine[];
}

export interface ProductionLineInputData {
    code: string;
    name: string;
    leader?: string;
    workshop_name?: string;
    description?: string;
    is_active?: boolean;
}
