'use server';

import { api } from '@/app/(app)/actions/api';

export async function getSystemPermissions(params?: { page?: number; limit?: number; search?: string }) {
    try {
        const query = new URLSearchParams();
        if (params?.page) query.append('page', params.page.toString());
        if (params?.limit) query.append('limit', params.limit.toString());
        if (params?.search) query.append('search', params.search);

        const data = await api<any>(`permissions?${query.toString()}`, {
            method: 'GET',
            headers: { 'Content-Type': 'application/json' },
            next: { revalidate: 0 },
        });

        return {
            success: true,
            data: data?.data?.elements || data?.data?.items || data?.data || data?.elements || data || [],
            total: data?.data?.total || data?.total || 0,
        };
    } catch (error: any) {
        return {
            success: false,
            error: error?.message || 'Lỗi khi tải danh sách quyền',
        };
    }
}

export async function addSystemPermission(body: { code: string; resource_id: string; action_id: string }) {
    try {
        const data = await api<any>(`permissions`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });

        return {
            success: true,
            data,
        };
    } catch (error: any) {
        return {
            success: false,
            error: error?.message || 'Lỗi khi tạo quyền',
        };
    }
}

export async function updateSystemPermission(id: string, body: { code?: string; resource_id?: string; action_id?: string }) {
    try {
        const data = await api<any>(`permissions/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });

        return {
            success: true,
            data,
        };
    } catch (error: any) {
        return {
            success: false,
            error: error?.message || 'Lỗi khi cập nhật quyền',
        };
    }
}

export async function deleteSystemPermission(id: string) {
    try {
        const data = await api<any>(`permissions/${id}`, {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
        });

        return {
            success: true,
            data,
        };
    } catch (error: any) {
        return {
            success: false,
            error: error?.message || 'Lỗi khi xóa quyền',
        };
    }
}

export async function getAllResources() {
    try {
        const data = await api<any>(`resources?limit=1000`, {
            method: 'GET',
            headers: { 'Content-Type': 'application/json' },
            next: { revalidate: 0 },
        });

        return {
            success: true,
            data: data?.data?.elements || data?.data?.items || data?.data || data?.elements || data || [],
        };
    } catch (error: any) {
        return {
            success: false,
            error: error?.message || 'Lỗi khi tải danh sách tài nguyên',
        };
    }
}

export async function getAllActions() {
    try {
        const data = await api<any>(`actions?limit=1000`, {
            method: 'GET',
            headers: { 'Content-Type': 'application/json' },
            next: { revalidate: 0 },
        });

        return {
            success: true,
            data: data?.data?.elements || data?.data?.items || data?.data || data?.elements || data || [],
        };
    } catch (error: any) {
        return {
            success: false,
            error: error?.message || 'Lỗi khi tải danh sách thao tác',
        };
    }
}
