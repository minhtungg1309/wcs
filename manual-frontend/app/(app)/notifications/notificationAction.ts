'use server';

import { api } from '@/app/(app)/actions/api';

export interface NotificationItem {
  id: string;
  user_id: string;
  warehouse_id?: string | null;
  title: string;
  content: string;
  type: 'INFO' | 'SUCCESS' | 'WARNING' | 'ERROR';
  category?: string;
  ref_type?: string | null;
  ref_id?: string | null;
  ref_code?: string | null;
  is_read: boolean;
  created_at: string;
  updated_at?: string;
}

export interface NotificationResponse {
  status: string;
  data: NotificationItem[];
  elements?: NotificationItem[];
  total: number;
  unread: number;
  limit: number;
  offset: number;
}

export async function getNotifications(params?: {
  is_read?: boolean;
  limit?: number;
  offset?: number;
  warehouse_id?: string;
}) {
  try {
    const query = new URLSearchParams();
    if (params?.is_read !== undefined) query.set('is_read', String(params.is_read));
    if (params?.limit != null) query.set('limit', String(params.limit));
    if (params?.offset != null) query.set('offset', String(params.offset));
    if (params?.warehouse_id) query.set('warehouse_id', params.warehouse_id);

    const url = query.toString() ? `/notifications?${query.toString()}` : `/notifications`;
    const res = await api<NotificationResponse>(url, {
      method: 'GET',
      headers: { 'Content-Type': 'application/json' },
      next: { revalidate: 0 },
    });

    return {
      success: true,
      data: res?.data || res?.elements || [],
      total: res?.total || 0,
      unread: res?.unread || 0,
    };
  } catch (err: any) {
    if (err?.digest?.startsWith('NEXT_REDIRECT')) throw err;
    return {
      success: false,
      data: [],
      total: 0,
      unread: 0,
      error: err?.message,
    };
  }
}

export async function getUnreadNotificationCount(warehouse_id?: string) {
  try {
    const url = warehouse_id
      ? `/notifications/unread-count?warehouse_id=${warehouse_id}`
      : `/notifications/unread-count`;
    const res = await api<{ status: string; count: number }>(url, {
      method: 'GET',
      headers: { 'Content-Type': 'application/json' },
      next: { revalidate: 0 },
    });
    return {
      success: true,
      count: Number(res?.count) || 0,
    };
  } catch (err: any) {
    if (err?.digest?.startsWith('NEXT_REDIRECT')) throw err;
    return { success: false, count: 0, error: err?.message };
  }
}

export async function markNotificationAsRead(id: string) {
  try {
    const res = await api<any>(`/notifications/${id}/read`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
    });
    return { success: true, data: res };
  } catch (err: any) {
    if (err?.digest?.startsWith('NEXT_REDIRECT')) throw err;
    return { success: false, error: err?.message };
  }
}

export async function markAllNotificationsAsRead(warehouse_id?: string) {
  try {
    const url = warehouse_id
      ? `/notifications/mark-all-read?warehouse_id=${warehouse_id}`
      : `/notifications/mark-all-read`;
    const res = await api<any>(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    return { success: true, data: res };
  } catch (err: any) {
    if (err?.digest?.startsWith('NEXT_REDIRECT')) throw err;
    return { success: false, error: err?.message };
  }
}

export async function deleteNotification(id: string) {
  try {
    const res = await api<any>(`/notifications/${id}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
    });
    return { success: true, data: res };
  } catch (err: any) {
    if (err?.digest?.startsWith('NEXT_REDIRECT')) throw err;
    return { success: false, error: err?.message };
  }
}

export async function syncAgingNotifications(warehouse_id?: string) {
  try {
    const url = warehouse_id
      ? `/notifications/sync-aging?warehouse_id=${warehouse_id}`
      : `/notifications/sync-aging`;
    const res = await api<any>(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    return { success: true, data: res };
  } catch (err: any) {
    if (err?.digest?.startsWith('NEXT_REDIRECT')) throw err;
    return { success: false, error: err?.message };
  }
}

