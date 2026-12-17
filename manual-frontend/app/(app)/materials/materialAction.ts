'use server';

import { api } from '@/app/(app)/actions/api';
import { MaterialGrade, MaterialGradeFormData } from '@/types/material-grade';
import {
    Material,
    MaterialFormData,
    MaterialSpecificationFormData,
} from '@/types/material';
import { cookies } from 'next/headers';

export async function getCurrentUserPermissions(): Promise<string[]> {
    try {
        const response: any = await api('/authorization/me', {
            method: 'GET',
            headers: { 'Content-Type': 'application/json' },
            next: { revalidate: 0 },
        });
        const permissions: string[] = response?.data?.permissions || response?.elements?.permissions || [];
        return permissions;
    } catch {
        return [];
    }
}

// ==========================================
// 1. MATERIAL GRADES (VẬT LIỆU)
// ==========================================

export async function getMaterialGrades(params?: { search?: string; page?: number; limit?: number }) {
    try {
        const query = new URLSearchParams();
        if (params?.search) query.set('search', params.search);
        if (params?.page != null) query.set('page', String(params.page));
        if (params?.limit != null) query.set('limit', String(params.limit));

        const url = query.toString() ? `/material-grades?${query.toString()}` : '/material-grades';
        const res: any = await api(url, {
            method: 'GET',
            headers: { 'Content-Type': 'application/json' },
            next: { revalidate: 0, tags: ['material-grades'] },
        });

        const items: MaterialGrade[] = Array.isArray(res?.data)
            ? res.data
            : res?.data?.items || res?.elements || [];

        return { success: true, data: items, meta: res?.meta };
    } catch (error: any) {
        if (error?.digest?.startsWith('NEXT_REDIRECT')) throw error;
        return { success: false, error: error.message || 'Không thể tải danh sách vật liệu' };
    }
}

export async function getMaterialGradeById(id: string) {
    try {
        const res: any = await api(`/material-grades/${id}`, {
            method: 'GET',
            headers: { 'Content-Type': 'application/json' },
        });
        return { success: true, data: res?.data || res?.elements };
    } catch (error: any) {
        if (error?.digest?.startsWith('NEXT_REDIRECT')) throw error;
        return { success: false, error: error.message || 'Không thể tải chi tiết vật liệu' };
    }
}

export async function createMaterialGrade(data: MaterialGradeFormData) {
    try {
        const res: any = await api('/material-grades', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data),
        });
        return { success: true, data: res?.data || res?.elements, message: res?.message || 'Tạo vật liệu thành công' };
    } catch (error: any) {
        if (error?.digest?.startsWith('NEXT_REDIRECT')) throw error;
        return { success: false, error: error.message || 'Không thể tạo vật liệu' };
    }
}

export async function updateMaterialGrade(id: string, data: Partial<MaterialGradeFormData>) {
    try {
        const res: any = await api(`/material-grades/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data),
        });
        return { success: true, data: res?.data || res?.elements, message: res?.message || 'Cập nhật vật liệu thành công' };
    } catch (error: any) {
        if (error?.digest?.startsWith('NEXT_REDIRECT')) throw error;
        return { success: false, error: error.message || 'Không thể cập nhật vật liệu' };
    }
}

export async function deleteMaterialGrade(id: string) {
    try {
        const res: any = await api(`/material-grades/${id}`, {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
        });
        return { success: true, message: res?.message || 'Đã xóa vật liệu' };
    } catch (error: any) {
        if (error?.digest?.startsWith('NEXT_REDIRECT')) throw error;
        return { success: false, error: error.message || 'Không thể xóa vật liệu' };
    }
}

// ==========================================
// 2. MATERIALS & SPECIFICATIONS (VẬT TƯ & QUY CÁCH)
// ==========================================

export async function getMaterials(params?: { search?: string; material_grade_id?: string; is_frequently_used?: boolean; page?: number; limit?: number }) {
    try {
        const query = new URLSearchParams();
        if (params?.search) query.set('search', params.search);
        if (params?.material_grade_id) query.set('material_grade_id', params.material_grade_id);
        if (params?.is_frequently_used !== undefined) query.set('is_frequently_used', String(params.is_frequently_used));
        if (params?.page != null) query.set('page', String(params.page));
        if (params?.limit != null) query.set('limit', String(params.limit));

        const url = query.toString() ? `/materials?${query.toString()}` : '/materials';
        const res: any = await api(url, {
            method: 'GET',
            headers: { 'Content-Type': 'application/json' },
            next: { revalidate: 0, tags: ['materials'] },
        });

        const items: Material[] = Array.isArray(res?.data)
            ? res.data
            : res?.data?.items || res?.elements || [];

        return { success: true, data: items, meta: res?.meta };
    } catch (error: any) {
        if (error?.digest?.startsWith('NEXT_REDIRECT')) throw error;
        return { success: false, error: error.message || 'Không thể tải danh sách vật tư' };
    }
}

export async function getMaterialById(id: string) {
    try {
        const res: any = await api(`/materials/${id}`, {
            method: 'GET',
            headers: { 'Content-Type': 'application/json' },
        });
        return { success: true, data: res?.data || res?.elements };
    } catch (error: any) {
        if (error?.digest?.startsWith('NEXT_REDIRECT')) throw error;
        return { success: false, error: error.message || 'Không thể tải chi tiết vật tư' };
    }
}

export async function createMaterial(data: MaterialFormData) {
    try {
        const res: any = await api('/materials', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data),
        });
        return { success: true, data: res?.data || res?.elements, message: res?.message || 'Tạo vật tư thành công' };
    } catch (error: any) {
        if (error?.digest?.startsWith('NEXT_REDIRECT')) throw error;
        return { success: false, error: error.message || 'Không thể tạo vật tư' };
    }
}

export async function updateMaterial(id: string, data: Partial<MaterialFormData>) {
    try {
        const res: any = await api(`/materials/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data),
        });
        return { success: true, data: res?.data || res?.elements, message: res?.message || 'Cập nhật vật tư thành công' };
    } catch (error: any) {
        if (error?.digest?.startsWith('NEXT_REDIRECT')) throw error;
        return { success: false, error: error.message || 'Không thể cập nhật vật tư' };
    }
}

export async function deleteMaterial(id: string) {
    try {
        const res: any = await api(`/materials/${id}`, {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
        });
        return { success: true, message: res?.message || 'Đã xóa vật tư' };
    } catch (error: any) {
        if (error?.digest?.startsWith('NEXT_REDIRECT')) throw error;
        return { success: false, error: error.message || 'Không thể xóa vật tư' };
    }
}

// Sub-resource Specifications
export async function addMaterialSpecification(materialId: string, data: MaterialSpecificationFormData) {
    try {
        const res: any = await api(`/materials/${materialId}/specifications`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data),
        });
        return { success: true, data: res?.data || res?.elements, message: res?.message || 'Thêm quy cách thành công' };
    } catch (error: any) {
        if (error?.digest?.startsWith('NEXT_REDIRECT')) throw error;
        return { success: false, error: error.message || 'Không thể thêm quy cách' };
    }
}

export async function updateMaterialSpecification(materialId: string, specId: string, data: Partial<MaterialSpecificationFormData>) {
    try {
        const res: any = await api(`/materials/${materialId}/specifications/${specId}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data),
        });
        return { success: true, data: res?.data || res?.elements, message: res?.message || 'Cập nhật quy cách thành công' };
    } catch (error: any) {
        if (error?.digest?.startsWith('NEXT_REDIRECT')) throw error;
        return { success: false, error: error.message || 'Không thể cập nhật quy cách' };
    }
}

export async function deleteMaterialSpecification(materialId: string, specId: string) {
    try {
        const res: any = await api(`/materials/${materialId}/specifications/${specId}`, {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
        });
        return { success: true, message: res?.message || 'Đã xóa quy cách' };
    } catch (error: any) {
        if (error?.digest?.startsWith('NEXT_REDIRECT')) throw error;
        return { success: false, error: error.message || 'Không thể xóa quy cách' };
    }
}
