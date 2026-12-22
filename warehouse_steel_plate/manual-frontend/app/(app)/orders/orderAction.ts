'use server';

import { api } from '@/app/(app)/actions/api';
import type {
  CreateOrderPayload,
  OrderComment,
  OrderRecord,
  OrderTimelineResponse,
  OrderWorkflowStep,
  PaginatedOrdersResult,
  QueryOrdersParams,
  UpdateOrderPayload,
} from '@/types/order';

function buildQuery(params?: QueryOrdersParams): string {
  if (!params) return '';
  const query = new URLSearchParams();
  if (params.page != null) query.set('page', String(params.page));
  if (params.limit != null) query.set('limit', String(params.limit));
  if (params.warehouse_id) query.set('warehouse_id', params.warehouse_id);
  if (params.type) query.set('type', params.type);
  if (params.outbound_type) query.set('outbound_type', params.outbound_type);
  if (params.approval_status) query.set('approval_status', params.approval_status);
  if (params.status) query.set('status', params.status);
  if (params.search?.trim()) query.set('search', params.search.trim());
  if (params.start_date) query.set('start_date', params.start_date);
  if (params.end_date) query.set('end_date', params.end_date);
  const qs = query.toString();
  return qs ? `?${qs}` : '';
}

function unwrapData<T>(res: any): T {
  return (res?.data ?? res?.elements ?? res) as T;
}

export async function getOrders(params?: QueryOrdersParams) {
  try {
    const res: any = await api(`/orders${buildQuery(params)}`, {
      method: 'GET',
      headers: { 'Content-Type': 'application/json' },
      next: { revalidate: 0 },
    });
    return { success: true, data: unwrapData<PaginatedOrdersResult>(res) };
  } catch (error: any) {
    if (error?.digest?.startsWith('NEXT_REDIRECT')) throw error;
    return { success: false, error: error?.message || 'Không thể tải danh sách phiếu' };
  }
}

export async function getMyOrders(params?: QueryOrdersParams) {
  try {
    const res: any = await api(`/orders/my-orders${buildQuery(params)}`, {
      method: 'GET',
      headers: { 'Content-Type': 'application/json' },
      next: { revalidate: 0 },
    });
    return { success: true, data: unwrapData<PaginatedOrdersResult>(res) };
  } catch (error: any) {
    if (error?.digest?.startsWith('NEXT_REDIRECT')) throw error;
    return { success: false, error: error?.message || 'Không thể tải danh sách phiếu cần duyệt' };
  }
}

export async function getOrderById(id: string) {
  try {
    const res: any = await api(`/orders/${id}`, {
      method: 'GET',
      headers: { 'Content-Type': 'application/json' },
      next: { revalidate: 0 },
    });
    return { success: true, data: unwrapData<OrderRecord>(res) };
  } catch (error: any) {
    if (error?.digest?.startsWith('NEXT_REDIRECT')) throw error;
    return { success: false, error: error?.message || 'Không thể tải chi tiết phiếu' };
  }
}

export async function createOrder(payload: CreateOrderPayload) {
  try {
    const res: any = await api('/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return {
      success: true,
      data: unwrapData<OrderRecord>(res),
      message: payload.is_approval
        ? 'Tạo phiếu và gửi duyệt thành công'
        : 'Tạo phiếu nháp thành công',
    };
  } catch (error: any) {
    if (error?.digest?.startsWith('NEXT_REDIRECT')) throw error;
    return { success: false, error: error?.message || 'Không thể tạo phiếu' };
  }
}

export async function updateOrder(id: string, payload: UpdateOrderPayload) {
  try {
    const res: any = await api(`/orders/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return {
      success: true,
      data: unwrapData<OrderRecord>(res),
      message: payload.is_approval
        ? 'Cập nhật và gửi duyệt phiếu thành công'
        : 'Cập nhật phiếu thành công',
    };
  } catch (error: any) {
    if (error?.digest?.startsWith('NEXT_REDIRECT')) throw error;
    return { success: false, error: error?.message || 'Không thể cập nhật phiếu' };
  }
}

export async function deleteOrder(id: string) {
  try {
    const res: any = await api(`/orders/${id}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
    });
    return { success: true, data: unwrapData(res), message: 'Đã xóa phiếu' };
  } catch (error: any) {
    if (error?.digest?.startsWith('NEXT_REDIRECT')) throw error;
    return { success: false, error: error?.message || 'Không thể xóa phiếu' };
  }
}

export async function approveOrderStep(payload: {
  order_id: string;
  status: 0 | 1;
  comment?: string;
}) {
  try {
    const res: any = await api('/orders/approve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return {
      success: true,
      data: unwrapData<OrderRecord>(res),
      message: payload.status === 1 ? 'Phê duyệt phiếu thành công' : 'Đã trả lại phiếu',
    };
  } catch (error: any) {
    if (error?.digest?.startsWith('NEXT_REDIRECT')) throw error;
    return { success: false, error: error?.message || 'Không thể xử lý phê duyệt' };
  }
}

export async function approveBulkOrders(payload: {
  order_ids: string[];
  status: 0 | 1;
  comment?: string;
}) {
  try {
    const res: any = await api('/orders/approve-bulk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const result = unwrapData<{
      total: number;
      succeeded: number;
      failed: number;
      results: Array<{ order_id: string; success: boolean; error?: string }>;
    }>(res);
    return {
      success: true,
      data: result,
      message: `Đã xử lý ${result.succeeded}/${result.total} phiếu`,
    };
  } catch (error: any) {
    if (error?.digest?.startsWith('NEXT_REDIRECT')) throw error;
    return { success: false, error: error?.message || 'Không thể duyệt hàng loạt' };
  }
}

export async function getOrderTimeline(orderId: string) {
  try {
    const res: any = await api(`/orders/${orderId}/timeline`, {
      method: 'GET',
      headers: { 'Content-Type': 'application/json' },
      next: { revalidate: 0 },
    });
    return { success: true, data: unwrapData<OrderTimelineResponse>(res) };
  } catch (error: any) {
    if (error?.digest?.startsWith('NEXT_REDIRECT')) throw error;
    return { success: false, error: error?.message || 'Không thể tải tiến trình duyệt' };
  }
}

export async function getOrderWorkflowSteps(orderId: string) {
  try {
    const res: any = await api(`/orders/${orderId}/workflow-steps`, {
      method: 'GET',
      headers: { 'Content-Type': 'application/json' },
      next: { revalidate: 0 },
    });
    return { success: true, data: unwrapData<OrderWorkflowStep[]>(res) };
  } catch (error: any) {
    if (error?.digest?.startsWith('NEXT_REDIRECT')) throw error;
    return { success: false, error: error?.message || 'Không thể tải bước duyệt' };
  }
}

export async function addOrderComment(orderId: string, content: string) {
  try {
    const res: any = await api(`/orders/${orderId}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content }),
    });
    return { success: true, data: unwrapData<OrderComment>(res) };
  } catch (error: any) {
    if (error?.digest?.startsWith('NEXT_REDIRECT')) throw error;
    return { success: false, error: error?.message || 'Không thể gửi bình luận' };
  }
}
