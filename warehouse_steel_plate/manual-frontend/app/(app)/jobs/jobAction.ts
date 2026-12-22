"use server";

import { cookies } from "next/headers";
import { api } from "@/app/(app)/actions/api";

async function getActiveWarehouseId(overrideWarehouseId?: string): Promise<string> {
    if (overrideWarehouseId) return overrideWarehouseId;
    const cookieStore = await cookies();
    return cookieStore.get("selectedWarehouseId")?.value || "";
}

export async function getJobs(params: {
    warehouse_id?: string;
    job_type?: TrayJob["job_type"];
    search?: string;
    page?: number;
    limit?: number;
}) {
    const warehouseId = await getActiveWarehouseId(params.warehouse_id);
    if (!warehouseId) return { data: [], total: 0 };

    const query = new URLSearchParams({
        search: params.search ?? "",
        page: String(params.page ?? 1),
        limit: String(params.limit ?? 20),
    });
    if (params.job_type) query.set("job_type", params.job_type);

    return api<{ data: TrayJob[]; total: number }>(
        `/warehouse/${encodeURIComponent(warehouseId)}/jobs?${query}`,
        { cache: "no-store" },
    );
}

export async function getJobById(id: string, warehouseIdOverride?: string) {
    try {
        const warehouseId = await getActiveWarehouseId(warehouseIdOverride);
        if (!warehouseId) return { success: false, error: "Chưa chọn kho" };

        const res: any = await api(`/warehouse/${encodeURIComponent(warehouseId)}/jobs/${id}`, {
            method: "GET",
            cache: "no-store",
        });
        return { success: true, data: res?.data || res };
    } catch (error: any) {
        return { success: false, error: error.message || "Không thể lấy chi tiết job" };
    }
}

export async function cancelJob(id: string, warehouseIdOverride?: string) {
    try {
        const warehouseId = await getActiveWarehouseId(warehouseIdOverride);
        if (!warehouseId) return { success: false, error: "Chưa chọn kho" };

        const res: any = await api(`/warehouse/${encodeURIComponent(warehouseId)}/jobs/${id}/cancel`, {
            method: "POST",
        });
        return { success: true, data: res?.data || res, message: res?.message || "Hủy job thành công" };
    } catch (error: any) {
        return { success: false, error: error.message || "Hủy job thất bại" };
    }
}

export async function markOutboundAtPort(warehouseId: string, jobId: string) {
    try {
        const res = await api<{ message?: string }>(
            `/warehouse/${encodeURIComponent(warehouseId)}/jobs/${encodeURIComponent(jobId)}/outbound-at-port`,
            { method: "POST" },
        );
        return { success: true, message: res.message };
    } catch (error: any) {
        if (error?.digest?.startsWith("NEXT_REDIRECT")) throw error;
        return { success: false, error: error.message || "Không thể ghi nhận khay tới cổng" };
    }
}

export interface MovementStepPreview {
    kind: "PUSH_BACK" | "INBOUND" | "OUTBOUND" | "PULL_FORWARD" | "RESHUFFLE";
    tray_id: string;
    tray_code: string;
    from_location_id: string | null;
    from_location_code: string | null;
    to_location_id: string | null;
    to_location_code: string | null;
}

export interface InboundSuggestion {
    tray_id: string;
    tray_code: string;
    from_location_id: string;
    from_location_code: string;
    location_id: string;
    location_code: string;
    tower_id: string;
    tower_code: string;
    tower_name?: string;
    level_number: number;
    side_code: string;
    reason_code: string;
    reason_text: string;
    steps: MovementStepPreview[];
}

export interface OutboundSuggestion {
    tray_id: string;
    tray_code: string;
    location_id: string;
    location_code: string;
    to_location_id?: string | null;
    to_location_code?: string | null;
    tower_code: string | null;
    level_number: number | null;
    side_code: string | null;
    slot_depth?: 1 | 2 | null;
    is_blocked: boolean;
    can_execute: boolean;
    blocking_tray_code: string | null;
    reshuffle_target_code: string | null;
    reason_text: string;
    steps: MovementStepPreview[];
}

export type OutboundRecommendationMode = "FEWEST" | "CONSOLIDATE";

export interface OutboundRecommendationInput {
    material_specification_id: string;
    quantity: number;
    mode: OutboundRecommendationMode;
}

export interface OutboundCandidateItem {
    id: string;
    tray_code: string;
    sheets: number;
    tower_id: string | null;
    tower_code: string | null;
    tower_name: string;
    location_code: string;
    port_code: string | null;
    slot_depth: 1 | 2;
    selectable: boolean;
    unavailable_reason: string | null;
    requires_tray_id: string | null;
}

export interface OutboundRecommendation {
    requested_sheets: number;
    stored_sheets?: number;
    reserved_sheets?: number;
    busy_port_sheets?: number;
    available_sheets: number;
    total_sheets: number;
    excess_sheets: number;
    items: {
        id: string;
        tray_code: string;
        sheets: number;
        tower_name: string;
        location_code: string;
        port_code: string | null;
    }[];
    candidates?: OutboundCandidateItem[];
}

export interface OutboundMaterial {
    id: string;
    thickness_mm: string | number;
    material: {
        code: string;
        name: string;
        width_mm: string | number;
        length_mm: string | number;
        material_grade: { code: string } | null;
    };
}

export async function getOutboundMaterials(warehouseId: string) {
    try {
        const result = await api<{ data: OutboundMaterial[] }>(
            `/warehouse/${encodeURIComponent(warehouseId)}/jobs/outbound-materials`,
            { cache: "no-store" },
        );
        return { data: result.data };
    } catch (error) {
        return { error: error instanceof Error ? error.message : "Không thể tải quy cách thép" };
    }
}

export async function recommendOutbound(warehouseId: string, input: OutboundRecommendationInput) {
    try {
        return await api<{ data: OutboundRecommendation }>(
            `/warehouse/${encodeURIComponent(warehouseId)}/jobs/recommend-outbound`,
            { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input), cache: "no-store" },
        );
    } catch (error) {
        return { error: error instanceof Error ? error.message : "Không thể gợi ý khay xuất" };
    }
}

export async function startOutboundBatch(warehouseId: string, input: OutboundRecommendationInput & {
    request_id: string; tray_ids: string[]; total_sheets: number; is_designated?: boolean; order_id?: string;
}) {
    try {
        const result = await api<{ message: string }>(
            `/warehouse/${encodeURIComponent(warehouseId)}/jobs/outbound-batches`,
            { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) },
        );
        return { success: true, message: result.message };
    } catch (error) {
        return { success: false, error: error instanceof Error ? error.message : "Không thể tạo nhóm lệnh xuất" };
    }
}

export interface WarehouseTowerOption {
    id: string;
    code: string;
    name: string;
    status?: string;
}

export async function getWarehouseTowers(warehouseIdOverride?: string) {
    try {
        const warehouseId = await getActiveWarehouseId(warehouseIdOverride);
        if (!warehouseId) return { success: true, data: [] as WarehouseTowerOption[] };

        const res: any = await api(`/warehouse/${encodeURIComponent(warehouseId)}/tower`, {
            method: "GET",
            cache: "no-store",
        });
        const items: WarehouseTowerOption[] = Array.isArray(res?.data)
            ? res.data
            : Array.isArray(res?.elements)
                ? res.elements
                : [];
        return {
            success: true,
            data: items.filter((t) => t.status !== "INACTIVE"),
        };
    } catch (error: any) {
        return { success: false, data: [] as WarehouseTowerOption[], error: error.message || "Không thể tải danh sách tháp" };
    }
}

export async function suggestInboundJob(
    warehouseIdOverride: string,
    trayId: string
) {
    try {
        const warehouseId = await getActiveWarehouseId(warehouseIdOverride);
        if (!warehouseId) return { success: false, error: "Chưa chọn kho" };

        const res: any = await api(`/warehouse/${encodeURIComponent(warehouseId)}/jobs/suggest-inbound`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                tray_id: trayId,
            }),
            cache: "no-store",
        });
        return { success: true, data: (res?.data || res) as InboundSuggestion };
    } catch (error: any) {
        return { success: false, error: error.message || "Không tìm thấy vị trí lưu trữ phù hợp" };
    }
}

export async function suggestOutboundJob(
    warehouseIdOverride: string,
    payload: { tray_id: string; tower_id?: string }
) {
    try {
        const warehouseId = await getActiveWarehouseId(warehouseIdOverride);
        if (!warehouseId) return { success: false, error: "Chưa chọn kho" };

        const res: any = await api(`/warehouse/${encodeURIComponent(warehouseId)}/jobs/suggest-outbound`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
            cache: "no-store",
        });
        return { success: true, data: (res?.data || res) as OutboundSuggestion };
    } catch (error: any) {
        return { success: false, error: error.message || "Không tìm thấy khay phù hợp để xuất" };
    }
}

export interface TrayJob {
    outbound_batch_id?: string | null;
    outbound_batch_position?: number | null;
    id: string;
    warehouse_id?: string;
    order_id?: string | null;
    order?: {
        id: string;
        code: string;
        type: string;
        status: string;
        approval_status: string;
    } | null;
    code: string;
    job_type: "INBOUND" | "OUTBOUND";
    status: string;
    outbound_steps?: MovementStepPreview[] | null;
    tray?: {
        id?: string;
        tray_code: string;
        total_sheets?: number;
        current_weight_kg?: number | string;
        status?: string;
        tray_type?: { code: string; name: string } | null;
        material_specification?: {
            id: string;
            thickness_mm: number | string;
            weight_per_sheet_kg: number | string;
            max_sheets_per_tray?: number | null;
            material?: {
                code: string;
                name: string;
                width_mm: number | string;
                length_mm: number | string;
                material_grade?: { code: string; name?: string | null } | null;
            } | null;
        } | null;
    } | null;
    from_location?: { id?: string; code: string; name?: string } | null;
    to_location?: { id?: string; code: string; name?: string; is_occupied?: boolean } | null;
    tray_movements?: {
        id: string;
        status: string;
        created_at: string;
        completed_at?: string;
        tray?: { tray_code: string } | null;
        from_location?: { code: string; name?: string } | null;
        to_location?: { code: string; name?: string } | null;
    }[];
    stock_transactions?: {
        id: string;
        txn_type: string;
        delta_sheets: number;
        delta_weight_kg: number | string;
    }[];
    created_at: string;
    finished_at?: string;
    created_by?: string;
}
