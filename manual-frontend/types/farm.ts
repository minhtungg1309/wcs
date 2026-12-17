export interface Farm {
    id: string;
    code: string;
    name: string;
    description?: string;
    is_active: boolean;
    is_deleted?: boolean;
    created_at?: string;
    updated_at?: string;
    created_by?: string;
    updated_by?: string;
}

export interface FarmResponse {
    status?: string;
    elements?: Farm[];
    data?: any;
    total?: number;
    page?: number;
    limit?: number;
}

export interface FarmTableProps {
    raw: Farm[];
}

export interface ModalAddFarmProps {
    open: boolean;
    onClose: () => void;
    onSuccess?: () => void;
    editingRecord?: Farm | null;
    existingFarms?: Farm[];
}

export interface FarmInputData {
    code: string;
    name: string;
    description?: string;
    is_active: boolean;
}
