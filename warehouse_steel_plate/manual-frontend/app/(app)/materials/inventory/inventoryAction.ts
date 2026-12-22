'use server';

import { api } from '@/app/(app)/actions/api';
import { cookies } from 'next/headers';

export interface InventoryPositionItem {
    tray_id: string;
    tray_code: string;
    tower_name: string;
    tower_code: string | null;
    level_number: number | null;
    location_code: string;
    location_scope: string | null;
    status: string;
    is_reserved: boolean;
    quantity: number;
    weight_kg: number;
    unit: string;
}

export interface InventoryReportItem {
    material_specification_id: string;
    material_id: string;
    material_code: string;
    material_name: string;
    material_grade_code: string;
    material_grade_name: string | null;
    width_mm: number;
    length_mm: number;
    thickness_mm: number;
    specification: string;
    unit: string;
    total_positions: number;
    total_inventory: number;
    total_weight_kg: number;
    positions: InventoryPositionItem[];
}

export interface InventoryReportParams {
    page?: number;
    limit?: number;
    search?: string;
    warehouse_id?: string;
    material_grade_id?: string;
    material_id?: string;
    in_storage?: boolean;
}

export async function getInventoryReport(params?: InventoryReportParams) {
    try {
        const query = new URLSearchParams();
        const cookieStore = await cookies();
        const cookieWarehouseId =
            cookieStore.get('selectedWarehouseId')?.value ||
            cookieStore.get('warehouse_id')?.value ||
            cookieStore.get('warehouseId')?.value;

        if (params?.page != null) query.set('page', String(params.page));
        if (params?.limit != null) query.set('limit', String(params.limit));
        if (params?.search?.trim()) query.set('search', params.search.trim());
        if (params?.material_grade_id) query.set('material_grade_id', params.material_grade_id);
        if (params?.material_id) query.set('material_id', params.material_id);
        if (params?.in_storage !== undefined) query.set('in_storage', String(params.in_storage));

        const finalWarehouseId = params?.warehouse_id || cookieWarehouseId;
        if (finalWarehouseId) query.set('warehouse_id', finalWarehouseId);

        const url = query.toString()
            ? `/trays/inventory-report?${query.toString()}`
            : '/trays/inventory-report';

        const res: any = await api(url, {
            method: 'GET',
            headers: { 'Content-Type': 'application/json' },
            cache: 'no-store',
        });

        const items: InventoryReportItem[] = Array.isArray(res?.data)
            ? res.data
            : res?.elements || [];
        const total = res?.meta?.total ?? res?.total ?? items.length;

        return { success: true, data: items, total, meta: res?.meta };
    } catch (error: any) {
        if (error?.digest?.startsWith('NEXT_REDIRECT')) throw error;
        return {
            success: false,
            data: [] as InventoryReportItem[],
            total: 0,
            error: error?.message || 'Không thể tải báo cáo tồn kho vật tư',
        };
    }
}
