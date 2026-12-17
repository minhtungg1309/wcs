export interface Region {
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

export interface RegionResponse {
    status?: string;
    elements?: Region[];
    data?: any;
    total?: number;
    page?: number;
    limit?: number;
}

export interface RegionTableProps {
    raw: Region[];
}

export interface ModalAddRegionProps {
    open: boolean;
    onClose: () => void;
    onSuccess?: () => void;
    editingRecord?: Region | null;
    existingRegions?: Region[];
}

export interface RegionInputData {
    code: string;
    name: string;
    description?: string;
    is_active: boolean;
}
