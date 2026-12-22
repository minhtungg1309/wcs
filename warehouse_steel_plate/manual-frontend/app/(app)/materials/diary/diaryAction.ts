'use server';

import { api } from '@/app/(app)/actions/api';
import { cookies } from 'next/headers';

export interface DiaryItem {
    id: string;
    stt?: number;
    material_id: string;
    material_code: string;
    material_name: string;
    material_grade_code: string;
    specification: string;
    tray_id: string;
    tray_code: string;
    quantity: number;
    delta_sheets: number;
    rack_name: string;
    location: string;
    transaction_type: string;
    job_code: string | null;
    note: string | null;
    created_by: string | null;
    created_at: string | null;
}

export interface DiaryQueryParams {
    search?: string;
    warehouse_id?: string;
    material_id?: string;
    transaction_type?: string;
    start_date?: string;
    end_date?: string;
    page?: number;
    limit?: number;
}

export async function getDiary(params?: DiaryQueryParams) {
    try {
        const query = new URLSearchParams();
        const cookieStore = await cookies();
        const cookieWarehouseId =
            cookieStore.get('selectedWarehouseId')?.value ||
            cookieStore.get('warehouse_id')?.value ||
            cookieStore.get('warehouseId')?.value;

        if (params?.search?.trim()) query.set('search', params.search.trim());
        if (params?.material_id) query.set('material_id', params.material_id);
        if (params?.transaction_type) query.set('transaction_type', params.transaction_type);
        if (params?.start_date) query.set('start_date', params.start_date);
        if (params?.end_date) query.set('end_date', params.end_date);
        if (params?.page != null) query.set('page', String(params.page));
        if (params?.limit != null) query.set('limit', String(params.limit));

        const finalWarehouseId = params?.warehouse_id || cookieWarehouseId;
        if (finalWarehouseId) query.set('warehouse_id', finalWarehouseId);

        const url = query.toString()
            ? `/trays/inventory-transactions?${query.toString()}`
            : '/trays/inventory-transactions';

        const res: any = await api(url, {
            method: 'GET',
            headers: { 'Content-Type': 'application/json' },
            cache: 'no-store',
        });

        const items: DiaryItem[] = Array.isArray(res?.data)
            ? res.data
            : res?.elements || [];
        const total = res?.meta?.total ?? res?.total ?? items.length;

        return { success: true, data: items, total, meta: res?.meta };
    } catch (error: any) {
        if (error?.digest?.startsWith('NEXT_REDIRECT')) throw error;
        return {
            success: false,
            data: [] as DiaryItem[],
            total: 0,
            error: error?.message || 'Không thể tải nhật ký biến động vật tư',
        };
    }
}
