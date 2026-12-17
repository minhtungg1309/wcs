'use server';

import { api } from '@/app/(app)/actions/api';

export async function getActions(params?: { page?: number; limit?: number; search?: string }) {
    try {
        const data = await api<any>(`actions`, {
            method: 'GET',
            headers: { 'Content-Type': 'application/json' },
            next: { revalidate: 0 },
        });
        return data;
    } catch (error: any) {
        if (error?.digest?.startsWith('NEXT_REDIRECT')) throw error;
        throw error;
    }
}

export async function addAction(body: { code: string; name: string }) {
    try {
        const data = await api(`actions`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });
        return { success: true, data };
    } catch (error: any) {
        if (error?.digest?.startsWith('NEXT_REDIRECT')) throw error;
        return { success: false, error: error.message || 'Failed to add action' };
    }
}

export async function updateAction(id: string, body: { code?: string; name?: string }) {
    try {
        const data = await api(`actions/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });
        return { success: true, data };
    } catch (error: any) {
        if (error?.digest?.startsWith('NEXT_REDIRECT')) throw error;
        return { success: false, error: error.message || 'Failed to update action' };
    }
}

export async function deleteAction(id: string) {
    try {
        const data = await api(`actions/${id}`, {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
        });
        return { success: true, data };
    } catch (error: any) {
        if (error?.digest?.startsWith('NEXT_REDIRECT')) throw error;
        return { success: false, error: error.message || 'Failed to delete action' };
    }
}

