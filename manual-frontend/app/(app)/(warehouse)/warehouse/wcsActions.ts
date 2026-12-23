'use server';

import { revalidateTag } from 'next/cache';
import {
  wcsFetch,
  normalizeSite,
  normalizeArea,
  normalizeMapVersion,
  normalizeSubMap,
  normalizeTopologyLink,
  normalizeTrafficZone,
  normalizeSnapshot,
} from '@/lib/wcsFetch';
import type {
  WcsSite,
  WcsOperationalArea,
  WcsMapVersion,
  WcsSubMap,
  WcsTopologyLink,
  WcsTrafficZone,
  WcsMapSnapshot,
  WcsValidationReport,
  WcsExportLocationsResult,
  WcsUpsertSiteInput,
  WcsUpsertAreaInput,
  WcsUpsertSubMapInput,
  WcsSaveSubMapLayoutInput,
  WcsUpsertTopologyLinkInput,
  WcsUpsertTrafficZoneInput,
  WcsSiteRuntimeSnapshot,
  WcsCreateExecutionInput,
  WcsExecutionDetail,
  WcsExecutionJob,
  WcsDeviceWithRuntime,
  WcsUpsertDeviceInput,
  WcsWorkflowWithSteps,
  WcsUpsertWorkflowInput,
} from '@/types/wcs';

export type ActionResult<T> = { ok: true; data: T } | { ok: false; error: string; data?: any };

// ==========================================
// 1. SITES
// ==========================================

export async function listWcsSites(): Promise<ActionResult<WcsSite[]>> {
  try {
    const res = await wcsFetch<{ sites?: any[] }>('/sites', { method: 'GET' });
    const list = Array.isArray(res?.sites) ? res.sites.map(normalizeSite) : [];
    return { ok: true, data: list };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Không thể tải danh sách kho WCS.' };
  }
}

export async function upsertWcsSite(input: WcsUpsertSiteInput): Promise<ActionResult<WcsSite>> {
  try {
    const res = await wcsFetch<any>('/sites', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    revalidateTag('warehouse', 'max');
    return { ok: true, data: normalizeSite(res) };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Không thể lưu thông tin kho WCS.' };
  }
}

export async function deleteWcsSite(siteId: string): Promise<ActionResult<{ deleted: boolean }>> {
  try {
    const res = await wcsFetch<{ deleted: boolean }>(`/sites/${siteId}`, { method: 'DELETE' });
    revalidateTag('warehouse', 'max');
    return { ok: true, data: res || { deleted: true } };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Không thể xóa kho WCS.' };
  }
}

// ==========================================
// 2. OPERATIONAL AREAS
// ==========================================

export async function listWcsAreas(siteId: string): Promise<ActionResult<WcsOperationalArea[]>> {
  try {
    const res = await wcsFetch<{ areas?: any[] }>(`/sites/${siteId}/areas`, { method: 'GET' });
    const list = Array.isArray(res?.areas) ? res.areas.map(normalizeArea) : [];
    return { ok: true, data: list };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Không thể tải khu vực vận hành.' };
  }
}

export async function upsertWcsArea(
  siteId: string,
  input: WcsUpsertAreaInput,
): Promise<ActionResult<WcsOperationalArea>> {
  try {
    const res = await wcsFetch<any>(`/sites/${siteId}/areas`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
    return { ok: true, data: normalizeArea(res) };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Không thể lưu khu vực vận hành.' };
  }
}

export async function deleteWcsArea(
  siteId: string,
  areaId: string,
): Promise<ActionResult<{ deleted: boolean }>> {
  try {
    const res = await wcsFetch<{ deleted: boolean }>(`/sites/${siteId}/areas/${areaId}`, {
      method: 'DELETE',
    });
    return { ok: true, data: res || { deleted: true } };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Không thể xóa khu vực vận hành.' };
  }
}

// ==========================================
// 3. MAP VERSIONS, SNAPSHOT, VALIDATE, PUBLISH & SEED
// ==========================================

export async function listWcsMapVersions(siteId: string): Promise<ActionResult<WcsMapVersion[]>> {
  try {
    const res = await wcsFetch<{ versions?: any[] }>(`/sites/${siteId}/map-versions`, {
      method: 'GET',
    });
    const list = Array.isArray(res?.versions) ? res.versions.map(normalizeMapVersion) : [];
    return { ok: true, data: list };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Không thể tải danh sách phiên bản bản đồ.' };
  }
}

export async function createWcsDraftMapVersion(
  siteId: string,
  cloneFromVersionId?: string,
): Promise<ActionResult<WcsMapVersion>> {
  try {
    const res = await wcsFetch<any>(`/sites/${siteId}/map-versions`, {
      method: 'POST',
      ...(cloneFromVersionId
        ? { body: JSON.stringify({ clone_from_version_id: cloneFromVersionId }) }
        : {}),
    });
    return { ok: true, data: normalizeMapVersion(res) };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Không thể tạo phiên bản bản đồ nháp.' };
  }
}

export async function getWcsVersionSnapshot(versionId: string): Promise<ActionResult<WcsMapSnapshot>> {
  try {
    const res = await wcsFetch<any>(`/map-versions/${versionId}/snapshot`, { method: 'GET' });
    return { ok: true, data: normalizeSnapshot(res) };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Không thể tải snapshot bản đồ.' };
  }
}

export async function validateWcsMapVersion(
  versionId: string,
): Promise<ActionResult<WcsValidationReport>> {
  try {
    const res = await wcsFetch<WcsValidationReport>(`/map-versions/${versionId}/validate`, {
      method: 'POST',
    });
    return { ok: true, data: res };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Không thể kiểm tra phiên bản bản đồ.' };
  }
}

export async function publishWcsMapVersion(
  siteId: string,
  versionId: string,
): Promise<ActionResult<{ version: WcsMapVersion; validation: WcsValidationReport }>> {
  try {
    const res = await wcsFetch<{ version: any; validation: WcsValidationReport }>(
      `/sites/${siteId}/map-versions/${versionId}/publish`,
      { method: 'POST' },
    );
    return {
      ok: true,
      data: {
        version: normalizeMapVersion(res?.version),
        validation: res?.validation,
      },
    };
  } catch (err: any) {
    return {
      ok: false,
      error: err?.message || 'Không thể xuất bản bản đồ.',
      data: err?.data,
    };
  }
}

export async function seedWcsTowerM1(versionId: string): Promise<ActionResult<WcsMapSnapshot>> {
  try {
    const res = await wcsFetch<any>(`/map-versions/${versionId}/seed-tower-m1`, {
      method: 'POST',
    });
    return { ok: true, data: normalizeSnapshot(res) };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Không thể khởi tạo mẫu Tháp M1.' };
  }
}

// ==========================================
// 4. SUB-MAPS & FLOOR LAYOUT
// ==========================================

export async function upsertWcsSubMap(
  versionId: string,
  input: WcsUpsertSubMapInput,
): Promise<ActionResult<WcsSubMap>> {
  try {
    const res = await wcsFetch<any>(`/map-versions/${versionId}/sub-maps`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
    return { ok: true, data: normalizeSubMap(res) };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Không thể lưu lớp/tầng bản đồ.' };
  }
}

export async function deleteWcsSubMap(subMapId: string): Promise<ActionResult<{ deleted: boolean }>> {
  try {
    const res = await wcsFetch<{ deleted: boolean }>(`/sub-maps/${subMapId}`, {
      method: 'DELETE',
    });
    return { ok: true, data: res || { deleted: true } };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Không thể xóa lớp/tầng bản đồ.' };
  }
}

export async function saveWcsSubMapLayout(
  subMapId: string,
  input: WcsSaveSubMapLayoutInput,
): Promise<ActionResult<{ saved: boolean }>> {
  try {
    const res = await wcsFetch<{ saved: boolean }>(`/sub-maps/${subMapId}/layout`, {
      method: 'PUT',
      body: JSON.stringify(input),
    });
    return { ok: true, data: res || { saved: true } };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Không thể lưu layout tầng bản đồ.' };
  }
}

// ==========================================
// 5. TOPOLOGY LINKS
// ==========================================

export async function upsertWcsTopologyLink(
  versionId: string,
  input: WcsUpsertTopologyLinkInput,
): Promise<ActionResult<WcsTopologyLink>> {
  try {
    const res = await wcsFetch<any>(`/map-versions/${versionId}/topology-links`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
    return { ok: true, data: normalizeTopologyLink(res) };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Không thể lưu liên kết topology.' };
  }
}

export async function deleteWcsTopologyLink(
  linkId: string,
): Promise<ActionResult<{ deleted: boolean }>> {
  try {
    const res = await wcsFetch<{ deleted: boolean }>(`/topology-links/${linkId}`, {
      method: 'DELETE',
    });
    return { ok: true, data: res || { deleted: true } };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Không thể xóa liên kết topology.' };
  }
}

// ==========================================
// 5B. TRAFFIC ZONES (Capacity, Interlock, Exclusive, No-Entry)
// ==========================================

export async function listWcsTrafficZones(
  versionId: string,
): Promise<ActionResult<WcsTrafficZone[]>> {
  try {
    const res = await wcsFetch<{ traffic_zones?: any[] }>(
      `/map-versions/${versionId}/traffic-zones`,
      { method: 'GET' },
    );
    const list = Array.isArray(res?.traffic_zones)
      ? res.traffic_zones.map(normalizeTrafficZone)
      : [];
    return { ok: true, data: list };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Không thể tải danh sách vùng giao thông.' };
  }
}

export async function upsertWcsTrafficZone(
  versionId: string,
  input: WcsUpsertTrafficZoneInput,
): Promise<ActionResult<WcsTrafficZone>> {
  try {
    const res = await wcsFetch<any>(`/map-versions/${versionId}/traffic-zones`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
    return { ok: true, data: normalizeTrafficZone(res) };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Không thể lưu vùng giao thông.' };
  }
}

export async function deleteWcsTrafficZone(
  zoneId: string,
): Promise<ActionResult<{ deleted: boolean }>> {
  try {
    const res = await wcsFetch<{ deleted: boolean }>(`/traffic-zones/${zoneId}`, {
      method: 'DELETE',
    });
    return { ok: true, data: res || { deleted: true } };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Không thể xóa vùng giao thông.' };
  }
}

export async function setWcsTrafficZoneLock(
  zoneId: string,
  isLocked: boolean,
): Promise<ActionResult<WcsTrafficZone>> {
  try {
    const res = await wcsFetch<any>(`/traffic-zones/${zoneId}/lock`, {
      method: 'PATCH',
      body: JSON.stringify({ is_locked: isLocked }),
    });
    return { ok: true, data: normalizeTrafficZone(res) };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Không thể đổi trạng thái khóa vùng giao thông.' };
  }
}

// ==========================================
// 6. EXPORT LOCATIONS FOR WMS
// ==========================================

export async function exportWcsLocations(
  siteId: string,
  versionId?: string,
): Promise<ActionResult<WcsExportLocationsResult>> {
  try {
    const res = await wcsFetch<WcsExportLocationsResult>(`/sites/${siteId}/locations/export`, {
      method: 'GET',
      params: versionId ? { version_id: versionId } : undefined,
    });
    return { ok: true, data: res };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Không thể xuất danh mục vị trí cho WMS.' };
  }
}

// ==========================================
// 7. RUNTIME & EXECUTION SIMULATOR
// ==========================================

export async function getWcsSiteRuntime(
  siteId: string,
): Promise<ActionResult<WcsSiteRuntimeSnapshot>> {
  try {
    const res = await wcsFetch<WcsSiteRuntimeSnapshot>(`/sites/${siteId}/runtime`, {
      method: 'GET',
    });
    return { ok: true, data: res };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Không thể tải trạng thái runtime WCS.' };
  }
}

export async function createWcsExecution(
  siteId: string,
  input: WcsCreateExecutionInput,
): Promise<ActionResult<WcsExecutionDetail>> {
  try {
    const res = await wcsFetch<WcsExecutionDetail>(`/sites/${siteId}/executions`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
    return { ok: true, data: res };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Không thể tạo lệnh thực thi WCS.' };
  }
}

export async function getWcsExecutionDetail(
  executionId: string,
): Promise<ActionResult<WcsExecutionDetail>> {
  try {
    const res = await wcsFetch<WcsExecutionDetail>(`/executions/${executionId}`, {
      method: 'GET',
    });
    return { ok: true, data: res };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Không thể tải chi tiết lệnh thực thi.' };
  }
}

export async function cancelWcsExecution(
  executionId: string,
): Promise<ActionResult<WcsExecutionJob>> {
  try {
    const res = await wcsFetch<WcsExecutionJob>(`/executions/${executionId}/cancel`, {
      method: 'POST',
    });
    return { ok: true, data: res };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Không thể hủy lệnh thực thi.' };
  }
}

// ==========================================
// 8. DEVICES MANAGEMENT
// ==========================================

export async function listWcsDevices(
  siteId: string,
): Promise<ActionResult<WcsDeviceWithRuntime[]>> {
  try {
    const res = await wcsFetch<{ devices?: WcsDeviceWithRuntime[] }>(`/sites/${siteId}/devices`, {
      method: 'GET',
    });
    return { ok: true, data: Array.isArray(res?.devices) ? res.devices : [] };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Không thể tải danh sách thiết bị WCS.' };
  }
}

export async function upsertWcsDevice(
  siteId: string,
  input: WcsUpsertDeviceInput,
): Promise<ActionResult<WcsDeviceWithRuntime>> {
  try {
    const res = await wcsFetch<WcsDeviceWithRuntime>(`/sites/${siteId}/devices`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
    return { ok: true, data: res };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Không thể lưu thiết bị WCS.' };
  }
}

export async function deleteWcsDevice(
  siteId: string,
  deviceId: string,
): Promise<ActionResult<{ deleted: boolean }>> {
  try {
    const res = await wcsFetch<{ deleted: boolean }>(`/sites/${siteId}/devices/${deviceId}`, {
      method: 'DELETE',
    });
    return { ok: true, data: res || { deleted: true } };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Không thể xóa thiết bị WCS.' };
  }
}

export async function queryWcsDeviceState(
  siteId: string,
  deviceId: string,
): Promise<ActionResult<any>> {
  try {
    const res = await wcsFetch<any>(`/sites/${siteId}/devices/${deviceId}/state`, {
      method: 'GET',
    });
    return { ok: true, data: res };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Không thể truy vấn trạng thái thiết bị từ Gateway.' };
  }
}

export async function manualMoveWcsDevice(
  siteId: string,
  deviceId: string,
  input: { map_version_id?: string; target_node_id?: string; target_node_code?: string },
): Promise<ActionResult<{ command_id: string; device_sn: string; target_node_code: string; path_nodes: number; status: string }>> {
  try {
    const res = await wcsFetch<any>(`/sites/${siteId}/devices/${deviceId}/move`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
    return { ok: true, data: res };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Không thể gửi lệnh di chuyển thủ công tới thiết bị.' };
  }
}

// ==========================================
// 9. WORKFLOWS & EXECUTION STEPS
// ==========================================

export async function listWcsWorkflows(
  siteId: string,
): Promise<ActionResult<WcsWorkflowWithSteps[]>> {
  try {
    const res = await wcsFetch<{ workflows?: WcsWorkflowWithSteps[] }>(
      `/sites/${siteId}/workflows`,
      { method: 'GET' },
    );
    return { ok: true, data: Array.isArray(res?.workflows) ? res.workflows : [] };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Không thể tải danh sách kịch bản workflow.' };
  }
}

export async function upsertWcsWorkflow(
  siteId: string,
  input: WcsUpsertWorkflowInput,
): Promise<ActionResult<WcsWorkflowWithSteps>> {
  try {
    const res = await wcsFetch<WcsWorkflowWithSteps>(`/sites/${siteId}/workflows`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
    return { ok: true, data: res };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Không thể lưu kịch bản workflow.' };
  }
}

export async function seedWcsDefaultWorkflows(
  siteId: string,
): Promise<ActionResult<WcsWorkflowWithSteps[]>> {
  try {
    const res = await wcsFetch<{ workflows?: WcsWorkflowWithSteps[] }>(
      `/sites/${siteId}/workflows/seed-defaults`,
      { method: 'POST' },
    );
    return { ok: true, data: Array.isArray(res?.workflows) ? res.workflows : [] };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Không thể khởi tạo kịch bản mẫu.' };
  }
}

export async function deleteWcsWorkflow(
  siteId: string,
  workflowId: string,
): Promise<ActionResult<{ deleted: boolean }>> {
  try {
    const res = await wcsFetch<{ deleted: boolean }>(
      `/sites/${siteId}/workflows/${workflowId}`,
      { method: 'DELETE' },
    );
    return { ok: true, data: res || { deleted: true } };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Không thể xóa kịch bản workflow.' };
  }
}

export async function retryWcsExecutionStep(
  executionId: string,
  stepId: string,
): Promise<ActionResult<WcsExecutionDetail>> {
  try {
    const res = await wcsFetch<WcsExecutionDetail>(
      `/executions/${executionId}/steps/${stepId}/retry`,
      { method: 'POST' },
    );
    return { ok: true, data: res };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Không thể thử lại bước thực thi.' };
  }
}
