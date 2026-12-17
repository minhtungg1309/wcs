import { MaterialGrade } from "./material-grade";

export interface MaterialSpecification {
    id: string;
    material_id: string;
    thickness_mm: number;
    weight_per_sheet_kg: number;
    max_sheets_per_tray?: number | null;
    note?: string | null;
    is_deleted?: boolean;
    created_at?: string;
    updated_at?: string;
}

export interface Material {
    id: string;
    code: string;
    name: string;
    material_grade_id: string;
    width_mm: number;
    length_mm: number;
    storage_duration_days?: number | null;
    is_frequently_used: boolean;
    description?: string | null;
    is_deleted?: boolean;
    created_at?: string;
    updated_at?: string;
    created_by?: string | null;
    updated_by?: string | null;
    material_grade?: MaterialGrade;
    specifications?: MaterialSpecification[];
    _count?: {
        specifications: number;
    };
}

export interface MaterialFormData {
    code: string;
    name: string;
    material_grade_id: string;
    width_mm: number;
    length_mm: number;
    storage_duration_days?: number | null;
    is_frequently_used?: boolean;
    description?: string | null;
    specifications?: {
        thickness_mm: number;
        weight_per_sheet_kg?: number;
        max_sheets_per_tray?: number;
        note?: string;
    }[];
}

export interface MaterialSpecificationFormData {
    thickness_mm: number;
    weight_per_sheet_kg?: number;
    max_sheets_per_tray?: number;
    note?: string;
}

export interface MaterialTableProps {
    raw?: Material[];
    materialGrades: MaterialGrade[];
    userPermissions?: string[];
}

export interface ModalAddMaterialProps {
    open: boolean;
    onClose: () => void;
    onSuccess: () => void;
    editingRecord?: Material | null;
    materialGrades: MaterialGrade[];
}

export interface ModalManageSpecsProps {
    open: boolean;
    onClose: () => void;
    onSuccess: () => void;
    material: Material | null;
    materialGrade?: MaterialGrade | null;
}
