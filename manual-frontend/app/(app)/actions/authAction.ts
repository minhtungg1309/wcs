'use server';


import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { serverFetch } from '@/lib/serverFetch';
import { clearSessionCookies, sessionCookieOptions } from '@/lib/sessionCookies';
import { LoginParams, LoginResponse } from '@/types/auth';

export async function loginAction(credentials: LoginParams) {
    try {
        const payload = {
            username: credentials.username,
            password: credentials.password
        };

        const data = await serverFetch<LoginResponse>('authorization', {
            method: 'POST',
            body: JSON.stringify(payload)
        });


        // Lấy token chuẩn từ cấu trúc LoginResponse mới
        const token = data?.elements?.token;

        if (token) {
            const cookieStore = await cookies();
            const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()) as { exp: number };
            const maxAge = Math.max(0, Math.floor(claims.exp - Date.now() / 1000));
            if (!Number.isFinite(maxAge) || maxAge <= 0) throw new Error('Invalid token expiration');

            cookieStore.set("accessToken", token, sessionCookieOptions(maxAge, true));

            const username = data?.elements?.account?.username || credentials.username;
            cookieStore.set("username", username, sessionCookieOptions(maxAge));

            // Lưu code tài khoản
            const accountCode = data?.elements?.account?.code || "";
            cookieStore.set("accountCode", accountCode, sessionCookieOptions(maxAge));

            // Lưu danh sách vai trò thực tế từ backend
            const roles = JSON.stringify(data?.elements?.account?.roles || []);
            cookieStore.set("userRoles", roles, sessionCookieOptions(maxAge));

            // Lưu accountId để lấy thông tin cá nhân chính xác
            const accountId = data?.elements?.account?.id || "";
            cookieStore.set("accountId", accountId, sessionCookieOptions(maxAge));

            // Lưu tên hiển thị (name) của tài khoản
            const accountName = data?.elements?.account?.name || "";
            if (accountName) {
                cookieStore.set("accountName", accountName, sessionCookieOptions(maxAge));
            }

            // Return only the fields needed by the login UI. The API adapter
            // exposes the token in several aliases, so do not spread `data`.
            return { success: true, data: { elements: { account: data.elements.account } } };
        }

        return { success: false, error: 'Đăng nhập thất bại. Không nhận được token.' };
    } catch (error: unknown) {
        console.error("Login action error:", error);

        // Trích xuất message lỗi từ backend (nếu có)
        const e = error as { message?: string; data?: { message?: string }; statusText?: string } | null;
        const errorMessage = e?.message || e?.data?.message || e?.statusText || 'Kết nối server thất bại :(( Vui lòng thử lại sau !';

        return {
            success: false,
            error: errorMessage
        };
    }
}

export async function logoutAction() {
    const cookieStore = await cookies();
    const accessToken = cookieStore.get('accessToken')?.value;
    // If revocation fails, report failure and retain the session so logout can be retried.
    if (accessToken) {
        try {
            await serverFetch('authorization/logout', { method: 'POST', headers: { Authorization: `Bearer ${accessToken}` }, cache: 'no-store' });
        } catch (error: unknown) {
            if (!(error && typeof error === 'object' && 'status' in error && error.status === 401)) throw error;
        }
    }
    await clearSessionCookies();

    redirect("/login");
}


// lưu id của warehouse vào cookie
export async function setWarehouseIdAction(warehouseId: string) {
    const cookieStore = await cookies();
    cookieStore.set("selectedWarehouseId", warehouseId, sessionCookieOptions(60 * 60 * 24 * 7));
}
