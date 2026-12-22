export interface MaterialGrade {
    id: string;
    code: string;
    name?: string | null;
    description?: string | null;
    created_at?: string;
    updated_at?: string;
    created_by?: string | null;
    updated_by?: string | null;
    _count?: {
        materials: number;
    };
}

export interface MaterialGradeFormData {
    code: string;
    name?: string;
    description?: string;
}

export interface MaterialGradeTableProps {
    raw?: MaterialGrade[];
    userPermissions?: string[];
}

export interface ModalAddMaterialGradeProps {
    open: boolean;
    onClose: () => void;
    onSuccess: () => void;
    editingRecord?: MaterialGrade | null;
}
