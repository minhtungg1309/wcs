"use server";

import { api } from "@/app/(app)/actions/api";
import { revalidateTag } from "next/cache";

// isRedirectError check removed in favor of digest check to resolve lint issues
export interface WareHouseProps {
  name: string;
  code: string;
  number_tower?: number;
  total_position?: number;
  warehouse_type: "AUTOMATED" | "MANUAL";
  map_source?: "WMS" | "WCS";
  wcs_site_id?: string;
}
export interface TowerProps {
  name: string;
  code: string;
  warehouse_id: string;
  tower_order: number;
  id: string;
  status?: string;
  max_capacity_kg?: number | null;
  isNew?: boolean;
  isModified?: boolean;
}
export interface NodeBulkProps {
  items: {
    node_id: string;
    qrcode?: string;
  }[];
  directions: [];
  updated_by?: string;
}
export interface NodeProps {
  code: string;
  name: string;
  qrcode?: string;
  directions: [];
}

// ==========================================
// 1. QUẢN LÝ KHO (WAREHOUSE)
// ==========================================

export async function getWarehouse(params?: any) {
  try {
    const query = new URLSearchParams();

    if (params?.search) query.set("search", params.search);
    if (params?.limit != null) query.set("limit", String(params.limit));
    if (params?.page != null) query.set("page", String(params.page));

    const url = query.toString()
      ? `/warehouse?${query.toString()}`
      : "/warehouse";

    const data = await api(url, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
      },
      next: {
        tags: ["warehouse"],
        revalidate: 0,
      },
    });

    return data;
  } catch (error: any) {
    if (error?.digest?.startsWith("NEXT_REDIRECT")) throw error;

    return {
      success: false,
      error: error?.message || "Failed to get warehouse",
    };
  }
}
// ==========================================
// 2. CHI TIẾT KHO
// ==========================================

export async function getWarehouseById(id: string) {
  try {
    const data = await api(`/warehouse/${id}`, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
      },
      next: {
        tags: ["warehouse"],
        revalidate: 0,
      },
    });

    return data;
  } catch (error: any) {
    if (error?.digest?.startsWith("NEXT_REDIRECT")) throw error;

    return error?.message || "Failed to get warehouse by id";
  }
}

export async function createWarehouse(body: WareHouseProps) {
  try {
    const data = await api(`/warehouse`, {
      method: "POST",
      body: JSON.stringify(body),
      headers: {
        "Content-Type": "application/json",
      },
    });

    revalidateTag("warehouse", "max");
    return data;
  } catch (error: any) {
    if (error?.digest?.startsWith("NEXT_REDIRECT")) throw error;

    return error?.message || "Failed to create warehouse";
  }
}
export async function updateWarehouse(id: string, body: WareHouseProps) {
  try {
    const data = await api(`/warehouse/${id}`, {
      method: "PUT",
      body: JSON.stringify(body),
      headers: {
        "Content-Type": "application/json",
      },
    });

    revalidateTag("warehouse", "max");
    return data;
  } catch (error: any) {
    if (error?.digest?.startsWith("NEXT_REDIRECT")) throw error;

    return error?.message || "Failed to update warehouse";
  }
}
// ==========================================
// 3. QUẢN LÝ MODULE KHO (TOWER)
// ==========================================

export async function getTower(id: string) {
  try {
    const data = await api(`/warehouse/${id}/tower`, {
      method: "GET",
      next: {
        tags: ["tower"],
        revalidate: 0,
      },
    });

    return data;
  } catch (error: any) {
    if (error?.digest?.startsWith("NEXT_REDIRECT")) throw error;

    return error?.message || "Failed to get warehouse";
  }
}
// ==========================================
// 4. QUẢN LÝ TẦNG KHO (TOWER FLOOR / WAREHOUSE FLOOR)
// ==========================================

export async function getZone(id: string) {
  try {
    const query = new URLSearchParams();
    const url = query.toString()
      ? `/warehouse/${id}/zone?${query.toString()}`
      : `/warehouse/${id}/zone`;
    const data = await api(url, {
      method: "GET",
      next: {
        tags: ["zone"],
        revalidate: 0,
      },
    });

    return data;
  } catch (error: any) {
    if (error?.digest?.startsWith("NEXT_REDIRECT")) throw error;

    return error?.message || "Failed to get warehouse";
  }
}
// ==========================================
// 6. QUẢN LÝ VỊ TRÍ (NODES / CELLS)
// ==========================================

export async function getNode(id: string) {
  try {
    const query = new URLSearchParams();
    query.set("page", "1");
    query.set("pagesize", "2000");
    const url = query.toString()
      ? `/warehouse/${id}/nodes?${query.toString()}`
      : `/warehouse/${id}/nodes`;

    const data = await api(url, {
      method: "GET",
      next: {
        tags: ["node"],
        revalidate: 0,
      },
    });

    return data;
  } catch (error: any) {
    if (error?.digest?.startsWith("NEXT_REDIRECT")) throw error;

    return { error: error?.message || "Failed to get warehouse" };
  }
}
export async function getZoneType() {
  try {
    const data = await api(`/zone-type`, {
      method: "GET",
    });
    return data;
  } catch (error: any) {
    if (error?.digest?.startsWith("NEXT_REDIRECT")) throw error;

    return { error: error?.message || "Failed to get zoneType" };
  }
}

export async function updateTower(id: string, towers: TowerProps[]) {
  try {
    const data = await api(`/warehouse/${id}/tower/bulk`, {
      method: "PUT",
      body: JSON.stringify({ towers }),
      headers: {
        "Content-Type": "application/json",
      },
    });

    revalidateTag("tower", "max");
    return data;
  } catch (error: any) {
    if (error?.digest?.startsWith("NEXT_REDIRECT")) throw error;

    return { error: error?.message || "Failed to update tower" };
  }
}
export async function createTower(id: string, towers: TowerProps[]) {
  try {
    const data = await api(`/warehouse/${id}/tower/bulk`, {
      method: "POST",
      body: JSON.stringify({ towers }),
      headers: {
        "Content-Type": "application/json",
      },
    });

    revalidateTag("tower", "max");
    return data;
  } catch (error: any) {
    if (error?.digest?.startsWith("NEXT_REDIRECT")) throw error;

    return { error: error?.message || "Failed to create tower" };
  }
}
export async function updateNodeBulk(id: string, nodes: NodeBulkProps) {
  try {
    const data = await api(`/warehouse/${id}/nodes/bulk-qrcode-direction`, {
      method: "PUT",
      body: JSON.stringify(nodes),
      headers: {
        "Content-Type": "application/json",
      },
    });
    return data;
  } catch (error: any) {
    if (error?.digest?.startsWith("NEXT_REDIRECT")) throw error;
    console.log("error ", error);

    return { error: error?.message || "Failed to update node" };
  }
}
export async function updateNode(
  id: string,
  node_id: string,
  nodes: NodeProps,
) {
  try {
    const data = await api(`/warehouse/${id}/nodes/${node_id}`, {
      method: "PUT",
      body: JSON.stringify(nodes),
      headers: {
        "Content-Type": "application/json",
      },
    });

    return data;
  } catch (error: any) {
    if (error?.digest?.startsWith("NEXT_REDIRECT")) throw error;
    console.log("error ", error);

    return { error: error?.message || "Failed to update node" };
  }
}

// ==========================================
// 7. CÁC THAO TÁC XÓA (DELETE)
// ==========================================

export async function deleteWarehouse(id: string) {
  try {
    const data = await api(`/warehouse/${id}`, {
      method: "DELETE",
      headers: {
        "Content-Type": "application/json",
      },
    });
    revalidateTag("warehouse", "max");
    return data;
  } catch (error: any) {
    if (error?.digest?.startsWith("NEXT_REDIRECT")) throw error;
    return { error: error?.message || "Failed to delete warehouse" };
  }
}

export async function getLocations(
  warehouseId: string,
  params?: { page?: number; limit?: number },
) {
  try {
    const query = new URLSearchParams();
    if (params?.page) query.set("page", params.page.toString());
    if (params?.limit) query.set("limit", params.limit.toString());

    const url = query.toString()
      ? `/warehouse/${warehouseId}/locations?${query.toString()}`
      : `/warehouse/${warehouseId}/locations`;

    const data = await api(url, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
      },
    });
    return data;
  } catch (error: any) {
    if (error?.digest?.startsWith("NEXT_REDIRECT")) throw error;
    return { error: error?.message || "Failed to get locations" };
  }
}

export async function updateLocation(
  locationId: string,
  data: { name?: string; code?: string; qrcode?: string; status?: number; is_occupied?: boolean },
) {
  try {
    const res = await api(`/warehouse/locations/${locationId}`, {
      method: "PATCH",
      body: JSON.stringify(data),
      headers: {
        "Content-Type": "application/json",
      },
    });
    return res;
  } catch (error: any) {
    if (error?.digest?.startsWith("NEXT_REDIRECT")) throw error;
    return { error: error?.message || "Failed to update location" };
  }
}

// Tower vertical maps use direct Tower ownership, without Tower_floor records.
async function towerMapRequest(id: string, suffix = '', body?: unknown) {
  try {
    return await api(`/warehouse/${id}/tower-map${suffix}`, {
      method: body === undefined ? 'GET' : 'PUT',
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (error: any) {
    if (error?.digest?.startsWith('NEXT_REDIRECT')) throw error;
    return { error: error?.message || 'Không thể lưu bản đồ tower.' };
  }
}
export async function getTowerMap(id: string) { return towerMapRequest(id); }
export async function saveElevationGrid(id: string, rows: number, columns: number, number_tower?: number) {
  return towerMapRequest(id, '/grid', { rows, columns, ...(number_tower !== undefined ? { number_tower } : {}) });
}
export async function saveTowerMap(id: string, towers: unknown[]) { return towerMapRequest(id, '/layout', { towers }); }
export async function saveTowerMapZones(id: string, zones: unknown[]) { return towerMapRequest(id, '/zones', { zones }); }
export async function saveTowerPosition(id: string, locationId: string, data: { name: string; qrcode?: string; side_code?: string; level_number?: number }) {
  return towerMapRequest(id, `/positions/${locationId}`, data);
}

export async function saveTowerNode(id: string, nodeId: string, data: {
  name?: string; qrcode?: string; value?: string; directions?: string[]; side_code?: string; level_number?: number;
}) { return towerMapRequest(id, `/nodes/${nodeId}`, data); }

// ==========================================
// WCS INTEGRATION (MAP SYNC FROM GO WCS)
// ==========================================

export async function listWcsIntegrationSites() {
  try {
    return await api(`/wcs-integration/sites`, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
      next: { revalidate: 0 },
    });
  } catch (error: any) {
    if (error?.digest?.startsWith("NEXT_REDIRECT")) throw error;
    return { error: error?.message || "Không thể tải danh sách Site WCS." };
  }
}

export async function linkWarehouseToWcs(warehouseId: string, wcsSiteId?: string) {
  try {
    const res = await api(`/wcs-integration/warehouses/${warehouseId}/link`, {
      method: "POST",
      body: JSON.stringify(wcsSiteId ? { wcs_site_id: wcsSiteId } : {}),
      headers: { "Content-Type": "application/json" },
    });
    revalidateTag("warehouse", "max");
    return res;
  } catch (error: any) {
    if (error?.digest?.startsWith("NEXT_REDIRECT")) throw error;
    return { error: error?.message || "Không thể liên kết Site WCS." };
  }
}

export async function getWarehouseWcsSyncStatus(warehouseId: string) {
  try {
    return await api(`/wcs-integration/warehouses/${warehouseId}/status`, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
      next: { revalidate: 0 },
    });
  } catch (error: any) {
    if (error?.digest?.startsWith("NEXT_REDIRECT")) throw error;
    return { error: error?.message || "Không thể kiểm tra trạng thái đồng bộ WCS." };
  }
}

export async function previewWarehouseWcsSync(warehouseId: string, wcsSiteId?: string) {
  try {
    const qs = wcsSiteId ? `?wcs_site_id=${encodeURIComponent(wcsSiteId)}` : "";
    return await api(`/wcs-integration/warehouses/${warehouseId}/preview${qs}`, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
      next: { revalidate: 0 },
    });
  } catch (error: any) {
    if (error?.digest?.startsWith("NEXT_REDIRECT")) throw error;
    return { error: error?.message || "Không thể xem trước thay đổi từ WCS." };
  }
}

export async function syncWarehouseFromWcs(warehouseId: string, wcsSiteId?: string) {
  try {
    const res = await api(`/wcs-integration/warehouses/${warehouseId}/sync`, {
      method: "POST",
      body: JSON.stringify(wcsSiteId ? { wcs_site_id: wcsSiteId } : {}),
      headers: { "Content-Type": "application/json" },
    });
    revalidateTag("warehouse", "max");
    return res;
  } catch (error: any) {
    if (error?.digest?.startsWith("NEXT_REDIRECT")) throw error;
    return { error: error?.message || "Đồng bộ bản đồ từ WCS thất bại." };
  }
}

export async function getWarehouseLocationsList(warehouseId: string) {
  try {
    return await api(`/warehouse/${warehouseId}/locations?page=1&limit=1000`, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
      next: { revalidate: 0 },
    });
  } catch (error: any) {
    if (error?.digest?.startsWith("NEXT_REDIRECT")) throw error;
    return { error: error?.message || "Không thể tải danh sách vị trí." };
  }
}

export async function getWarehouseLogicalMap(warehouseId: string) {
  try {
    return await api(`/warehouse/${warehouseId}/logical-map`, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
      next: { revalidate: 0 },
    });
  } catch (error: any) {
    if (error?.digest?.startsWith("NEXT_REDIRECT")) throw error;
    return { error: error?.message || "Không thể tải bản đồ nghiệp vụ." };
  }
}

export async function getWarehouseWcsRuntime(warehouseId: string) {
  try {
    return await api(`/wcs-integration/warehouses/${warehouseId}/runtime`, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
      next: { revalidate: 0 },
    });
  } catch (error: any) {
    if (error?.digest?.startsWith("NEXT_REDIRECT")) throw error;
    return { connected: false, error: error?.message || "Không thể tải trạng thái thiết bị WCS." };
  }
}
