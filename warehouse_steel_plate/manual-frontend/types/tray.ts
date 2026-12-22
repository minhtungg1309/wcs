import { MaterialSpecification } from "./material";

export interface TrayType {
    id: string;
    code: string;
    name: string;
    width_mm: number;
    length_mm: number;
    tare_weight_kg: number;
    max_payload_kg: number;
    description?: string | null;
    created_at?: string;
    updated_at?: string;
    _count?: {
        trays: number;
    };
}

export type TrayStatus = 'IDLE' | 'IN_TRANSIT' | 'LOCKED' | 'COMPLETED';

export interface Tray {
    id: string;
    tray_code: string;
    tray_type_id: string;
    warehouse_id: string;
    material_specification_id?: string | null;
    location_id?: string | null;
    handoff_location?: { id: string; code: string; tower_id: string | null } | null;
    status: TrayStatus;
    total_sheets: number;
    gross_weight_kg: number;
    tray_type?: TrayType;
    warehouse?: {
        id: string;
        name: string;
        code: string;
    };
    material_specification?: MaterialSpecification & {
        material?: {
            id: string;
            name: string;
            code: string;
            width_mm: number;
            length_mm: number;
            material_grade?: {
                code: string;
                name: string;
            };
        };
    };
    location?: {
        id: string;
        code: string;
        tower_id?: string | null;
    } | null;
    created_at?: string;
    updated_at?: string;
}

export interface TrayTypeFormData {
    code: string;
    name: string;
    width_mm: number;
    length_mm: number;
    tare_weight_kg?: number;
    max_payload_kg: number;
    description?: string;
}

export interface TrayFormData {
    tray_code: string;
    tray_type_id: string;
    warehouse_id: string;
    material_specification_id: string;
    location_id?: string;
    status?: TrayStatus;
    total_sheets?: number;
}

export interface TrayTableProps {
    raw?: Tray[];
    trayTypes?: TrayType[];
    warehouses?: any[];
    materialSpecs?: any[];
    userPermissions?: string[];
}

export interface ModalAddTrayProps {
    open: boolean;
    onClose: () => void;
    onSuccess: () => void;
    editingRecord?: Tray | null;
    trayTypes: TrayType[];
    warehouses?: any[];
    materialSpecs?: any[];
}

export interface TrayTypeTableProps {
    raw?: TrayType[];
    userPermissions?: string[];
}

export interface ModalAddTrayTypeProps {
    open: boolean;
    onClose: () => void;
    onSuccess: () => void;
    editingRecord?: TrayType | null;
}

export interface TrayMovementInput {
    request_id?: string;
    code?: string;
    job_type: 'INBOUND' | 'OUTBOUND';
    tower_id?: string;
    handoff_location_id?: string;
    location_id?: string;
    order_id?: string;
}
