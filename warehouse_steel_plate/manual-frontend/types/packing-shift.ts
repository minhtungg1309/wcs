export interface PackingShift {
    id: string;
    code: string;
    name: string;
    description?: string | null;
    is_active?: boolean;
    created_at?: string;
    updated_at?: string;
    created_by?: string | null;
    updated_by?: string | null;
}

export interface PackingShiftResponse {
    status?: string;
    elements?: PackingShift[];
    data?: any;
    total?: number;
    page?: number;
    limit?: number;
}

export interface PackingShiftTableProps {
    raw: PackingShift[];
}

export interface ModalAddPackingShiftProps {
    open: boolean;
    onClose: () => void;
    onSuccess?: () => void;
    editingRecord?: PackingShift | null;
    existingShifts?: PackingShift[];
}

export interface PackingShiftInputData {
    code?: string;
    name: string;
    description?: string;
    is_active?: boolean;
}
