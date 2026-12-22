'use server';

import { api } from '@/app/(app)/actions/api';
import type { OrderType, WorkflowStepSettingItem } from '@/types/order';

function buildScopeQuery(params?: { warehouse_id?: string; order_type?: OrderType }) {
  const query = new URLSearchParams();
  if (params?.warehouse_id) query.set('warehouse_id', params.warehouse_id);
  if (params?.order_type) query.set('order_type', params.order_type);
  const qs = query.toString();
  return qs ? `?${qs}` : '';
}

function unwrapArray<T>(res: any): T[] {
  const raw = res?.data ?? res?.elements ?? res;
  return Array.isArray(raw) ? raw : [];
}

export async function getDefaultWorkflowSteps(params?: {
  warehouse_id?: string;
  order_type?: OrderType;
}) {
  try {
    const res: any = await api(`/workflow-step-settings${buildScopeQuery(params)}`, {
      method: 'GET',
      headers: { 'Content-Type': 'application/json' },
      next: { revalidate: 0 },
    });
    return { success: true, data: unwrapArray<WorkflowStepSettingItem>(res) };
  } catch (error: any) {
    if (error?.digest?.startsWith('NEXT_REDIRECT')) throw error;
    return {
      success: false,
      error: error?.message || 'Không thể tải cấu hình luồng duyệt mặc định',
    };
  }
}

export async function saveDefaultWorkflowSteps(payload: {
  warehouse_id?: string;
  order_type?: OrderType;
  steps: Array<{ account_id: string; step_order?: number; description?: string }>;
}) {
  try {
    const res: any = await api('/workflow-step-settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return {
      success: true,
      data: unwrapArray<WorkflowStepSettingItem>(res),
      message: 'Lưu cấu hình luồng duyệt mặc định thành công',
    };
  } catch (error: any) {
    if (error?.digest?.startsWith('NEXT_REDIRECT')) throw error;
    return {
      success: false,
      error: error?.message || 'Không thể lưu cấu hình luồng duyệt',
    };
  }
}

export async function deleteDefaultWorkflowStep(id: string) {
  try {
    const res: any = await api(`/workflow-step-settings/${id}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
    });
    return {
      success: true,
      data: unwrapArray<WorkflowStepSettingItem>(res),
      message: 'Đã xóa bước duyệt',
    };
  } catch (error: any) {
    if (error?.digest?.startsWith('NEXT_REDIRECT')) throw error;
    return { success: false, error: error?.message || 'Không thể xóa bước duyệt' };
  }
}
