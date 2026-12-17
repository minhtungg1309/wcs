'use client';

import React, { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { logoutAction } from '@/app/(app)/actions/authAction';

/** The only page a user with a pending password change may open. */
export const PASSWORD_CHANGE_PATH = '/infoUser';

interface PasswordChangeGateProps {
    children?: React.ReactNode;
}

/**
 * Shown instead of the normal shell while the account must change its
 * password. The backend rejects every other API with 403 in this state, so the
 * header, sidebar and realtime connection are left out, and any other route is
 * sent back to the profile page where the password can be changed.
 */
export default function PasswordChangeGate({ children }: PasswordChangeGateProps) {
    const pathname = usePathname();
    const router = useRouter();
    const [loggingOut, setLoggingOut] = useState(false);
    const onPasswordPage = pathname === PASSWORD_CHANGE_PATH;

    useEffect(() => {
        if (!onPasswordPage) router.replace(PASSWORD_CHANGE_PATH);
    }, [onPasswordPage, router]);

    const handleLogout = async () => {
        setLoggingOut(true);
        try {
            await logoutAction();
        } finally {
            setLoggingOut(false);
        }
    };

    return (
        <div style={{ minHeight: '100vh', background: '#f1f5f9', display: 'flex', flexDirection: 'column' }}>
            <div
                role="alert"
                style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    padding: '12px 20px',
                    background: '#fff7e6',
                    borderBottom: '1px solid #ffd591',
                    color: '#ad4e00',
                    fontWeight: 500,
                }}
            >
                <span>
                    Tài khoản của bạn đang dùng mật khẩu tạm thời. Vui lòng đổi mật khẩu để tiếp tục sử dụng hệ thống.
                </span>
                <button
                    type="button"
                    onClick={handleLogout}
                    disabled={loggingOut}
                    style={{
                        border: '1px solid #ad4e00',
                        background: 'transparent',
                        color: '#ad4e00',
                        borderRadius: 6,
                        padding: '4px 12px',
                        cursor: loggingOut ? 'wait' : 'pointer',
                        whiteSpace: 'nowrap',
                    }}
                >
                    Đăng xuất
                </button>
            </div>
            <main style={{ flex: 1, padding: 20, display: 'flex', flexDirection: 'column' }}>
                {onPasswordPage ? children : null}
            </main>
        </div>
    );
}
