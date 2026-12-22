'use server';

import { randomUUID } from 'node:crypto';
import { api } from '@/app/(app)/actions/api';
import {
    Tray,
    TrayFormData,
    TrayType,
    TrayTypeFormData,
    TrayMovementInput,
} from '@/types/tray';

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
// 1. TRAY TYPES (LOẠI KHAY)
// ==========================================

export async function getTrayTypes(params?: { search?: string; page?: number; limit?: number }) {
    try {
        const query = new URLSearchParams();
        if (params?.search) query.set('search', params.search);
        if (params?.page != null) query.set('page', String(params.page));
        if (params?.limit != null) query.set('limit', String(params.limit));

        const url = query.toString() ? `/tray-types?${query.toString()}` : '/tray-types';
        const res: any = await api(url, {
            method: 'GET',
            headers: { 'Content-Type': 'application/json' },
            next: { revalidate: 0, tags: ['tray-types'] },
        });

        const items: TrayType[] = Array.isArray(res?.data)
            ? res.data
            : res?.data?.items || res?.elements || [];

        const total = res?.meta?.total ?? res?.total ?? items.length;
        return { success: true, data: items, total, meta: res?.meta };
    } catch (error: any) {
        if (error?.digest?.startsWith('NEXT_REDIRECT')) throw error;
        return { success: false, error: error.message || 'Không thể tải danh sách loại khay' };
    }
}

export async function getTrayTypeById(id: string) {
    try {
        const res: any = await api(`/tray-types/${id}`, {
            method: 'GET',
            headers: { 'Content-Type': 'application/json' },
        });
        return { success: true, data: res?.data || res?.elements };
    } catch (error: any) {
        if (error?.digest?.startsWith('NEXT_REDIRECT')) throw error;
        return { success: false, error: error.message || 'Không thể tải chi tiết loại khay' };
    }
}

export async function createTrayType(data: TrayTypeFormData) {
    try {
        const res: any = await api('/tray-types', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data),
        });
        return { success: true, data: res?.data || res?.elements, message: res?.message || 'Tạo loại khay thành công' };
    } catch (error: any) {
        if (error?.digest?.startsWith('NEXT_REDIRECT')) throw error;
        return { success: false, error: error.message || 'Không thể tạo loại khay' };
    }
}

export async function updateTrayType(id: string, data: Partial<TrayTypeFormData>) {
    try {
        const res: any = await api(`/tray-types/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data),
        });
        return { success: true, data: res?.data || res?.elements, message: res?.message || 'Cập nhật loại khay thành công' };
    } catch (error: any) {
        if (error?.digest?.startsWith('NEXT_REDIRECT')) throw error;
        return { success: false, error: error.message || 'Không thể cập nhật loại khay' };
    }
}

export async function deleteTrayType(id: string) {
    try {
        const res: any = await api(`/tray-types/${id}`, {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
        });
        return { success: true, message: res?.message || 'Đã xóa loại khay' };
    } catch (error: any) {
        if (error?.digest?.startsWith('NEXT_REDIRECT')) throw error;
        return { success: false, error: error.message || 'Không thể xóa loại khay' };
    }
}

// ==========================================
// 2. TRAYS (KHAY CHỨA VẬT LÝ)
// ==========================================

export async function getTrays(params?: {
    search?: string;
    warehouse_id?: string;
    tray_type_id?: string;
    status?: string;
    is_empty?: boolean;
    in_storage?: boolean;
    page?: number;
    limit?: number;
}) {
    try {
        const query = new URLSearchParams();
        if (params?.search) query.set('search', params.search);
        if (params?.warehouse_id) query.set('warehouse_id', params.warehouse_id);
        if (params?.tray_type_id) query.set('tray_type_id', params.tray_type_id);
        if (params?.status) query.set('status', params.status);
        if (params?.is_empty !== undefined) query.set('is_empty', String(params.is_empty));
        if (params?.in_storage !== undefined) query.set('in_storage', String(params.in_storage));
        if (params?.page != null) query.set('page', String(params.page));
        if (params?.limit != null) query.set('limit', String(params.limit));

        const url = query.toString() ? `/trays?${query.toString()}` : '/trays';
        const res: any = await api(url, {
            method: 'GET',
            headers: { 'Content-Type': 'application/json' },
            cache: 'no-store',
        });

        const items: Tray[] = Array.isArray(res?.data)
            ? res.data
            : res?.data?.items || res?.elements || [];

        const total = res?.meta?.total ?? res?.total ?? items.length;
        return { success: true, data: items, total, meta: res?.meta };
    } catch (error: any) {
        if (error?.digest?.startsWith('NEXT_REDIRECT')) throw error;
        return { success: false, error: error.message || 'Không thể tải danh sách khay' };
    }
}

export async function getTrayById(id: string) {
    try {
        const res: any = await api(`/trays/${id}`, {
            method: 'GET',
            headers: { 'Content-Type': 'application/json' },
        });
        return { success: true, data: res?.data || res?.elements };
    } catch (error: any) {
        if (error?.digest?.startsWith('NEXT_REDIRECT')) throw error;
        return { success: false, error: error.message || 'Không thể tải thông tin khay' };
    }
}

export async function createTray(data: TrayFormData) {
    try {
        const res: any = await api('/trays', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data),
        });
        return { success: true, data: res?.data || res?.elements, message: res?.message || 'Tạo khay mới thành công' };
    } catch (error: any) {
        if (error?.digest?.startsWith('NEXT_REDIRECT')) throw error;
        return { success: false, error: error.message || 'Không thể tạo khay' };
    }
}

export async function updateTray(id: string, data: Partial<TrayFormData>) {
    try {
        const res: any = await api(`/trays/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data),
        });
        return { success: true, data: res?.data || res?.elements, message: res?.message || 'Cập nhật khay thành công' };
    } catch (error: any) {
        if (error?.digest?.startsWith('NEXT_REDIRECT')) throw error;
        return { success: false, error: error.message || 'Không thể cập nhật khay' };
    }
}

export async function deleteTray(id: string) {
    try {
        const res: any = await api(`/trays/${id}`, {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
        });
        return { success: true, message: res?.message || 'Đã xóa khay' };
    } catch (error: any) {
        if (error?.digest?.startsWith('NEXT_REDIRECT')) throw error;
        return { success: false, error: error.message || 'Không thể xóa khay' };
    }
}

// Master helpers
export async function getWarehouses() {
    try {
        const res: any = await api('/warehouse', {
            method: 'GET',
            headers: { 'Content-Type': 'application/json' },
        });
        const items = Array.isArray(res?.data) ? res.data : res?.data?.items || res?.elements || [];
        return { success: true, data: items };
    } catch (error: any) {
        if (error?.digest?.startsWith('NEXT_REDIRECT')) throw error;
        return { success: false, error: error.message || 'Không thể tải danh sách kho' };
    }
}

export async function getMaterialSpecificationsList() {
    try {
        const res: any = await api('/materials?limit=100', {
            method: 'GET',
            headers: { 'Content-Type': 'application/json' },
        });
        const materials = Array.isArray(res?.data) ? res.data : res?.data?.items || res?.elements || [];
        const specs: any[] = [];
        materials.forEach((m: any) => {
            if (m.specifications && Array.isArray(m.specifications)) {
                m.specifications.forEach((s: any) => {
                    specs.push({
                        ...s,
                        material: {
                            id: m.id,
                            code: m.code,
                            name: m.name,
                            material_grade: m.material_grade,
                        }
                    });
                });
            }
        });
        return { success: true, data: specs };
    } catch (error: any) {
        if (error?.digest?.startsWith('NEXT_REDIRECT')) throw error;
        return { success: false, error: error.message || 'Không thể tải danh sách quy cách' };
    }
}


export async function prepareTrayMovement(warehouseId: string, inbound: boolean) {
    try {
        const requestId = randomUUID();
        if (!inbound) return { success: true, requestId, data: [] };
        const res = await api(`/warehouse/${encodeURIComponent(warehouseId)}/locations`, {
            method: 'GET',
            next: { revalidate: 0 },
        }) as { data: { id: string; code: string; tower_id?: string | null; status: number; is_occupied: boolean; is_reserved: boolean }[] };
        const data = res.data.filter((slot) => slot.status === 1 && !slot.is_occupied && !slot.is_reserved);
        return { success: true, requestId, data };
    } catch (error: any) {
        if (error?.digest?.startsWith('NEXT_REDIRECT')) throw error;
        return { success: false, error: error.message || 'Không thể tải ô lưu trữ' };
    }
}

export async function setInboundHandoff(
    warehouseId: string,
    trayId: string,
    target: { towerId: string; portId: string } | null,
) {
    try {
        const path = `/warehouse/${encodeURIComponent(warehouseId)}/trays/${encodeURIComponent(trayId)}/movements/inbound-handoff`;
        const res = await api(target ? `${path}/${encodeURIComponent(target.towerId)}` : path, target ? {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ handoff_location_id: target.portId }),
        } : { method: 'DELETE' }) as { data?: Tray['handoff_location'] };
        if (target && !res.data) return { success: false, error: 'Không nhận được thông tin cổng nhập' };
        return { success: true, data: res.data ?? null };
    } catch (error: any) {
        if (error?.digest?.startsWith('NEXT_REDIRECT')) throw error;
        return { success: false, error: error.message || 'Không thể cập nhật cổng nhập' };
    }
}

export async function confirmTrayMovement(warehouseId: string, trayId: string, data: TrayMovementInput, startOutbound = false) {
    try {
        const payload = { ...data };
        const path = `/warehouse/${encodeURIComponent(warehouseId)}/trays/${encodeURIComponent(trayId)}/movements`;
        const body = startOutbound ? {
            request_id: payload.request_id, code: payload.code,
            tower_id: payload.tower_id, location_id: payload.location_id,
            ...(payload.order_id ? { order_id: payload.order_id } : {}),
        } : payload;
        const res = await api(startOutbound ? `${path}/start-outbound` : path, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        }) as { message?: string };
        return { success: true, message: res.message };
    } catch (error: any) {
        if (error?.digest?.startsWith('NEXT_REDIRECT')) throw error;
        return { success: false, error: error.message || 'Không thể xác nhận di chuyển khay' };
    }
}
