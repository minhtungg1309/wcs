export interface Market {
    id: string;
    code: string;
    name: string;
    description?: string;
    created_at?: string;
    updated_at?: string;
    is_deleted?: boolean;
    created_by?: string;
    updated_by?: string;
}

export interface MarketResponse {
    elements?: Market[];
    total?: number;
    page?: number;
    limit?: number;
}

export interface MarketTableProps {
    raw: Market[];
}

export interface ModalAddMarketProps {
    open: boolean;
    onClose: () => void;
    onSuccess?: () => void;
    editingRecord?: Market | null;
    existingMarkets?: Market[];
}

export interface MarketInputData {
    name: string;
    code?: string;
    description?: string;
}
