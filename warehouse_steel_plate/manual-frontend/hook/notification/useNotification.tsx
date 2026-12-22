    "use client"
import { useEffect, useRef } from 'react';
import { notification } from 'antd';
import {
    CheckCircleFilled,
    CloseCircleFilled,
    ExclamationCircleFilled,
    InfoCircleFilled,
} from '@ant-design/icons';
import { useNotificationStyles } from './notification.styles';

const DEFAULT_NOTIFICATION_CONFIG = {
    top: 80,
};

export function useAppNotification() {
    const { styles } = useNotificationStyles();
    const [api, contextHolder] = notification.useNotification(DEFAULT_NOTIFICATION_CONFIG);

    const activeCountRef = useRef(0);
    const timerRef = useRef<NodeJS.Timeout | null>(null);
    const listenerAttachedRef = useRef(false);

    const cleanupListener = () => {
        if (listenerAttachedRef.current) {
            document.removeEventListener('click', handleGlobalClick, { capture: true });
            listenerAttachedRef.current = false;
        }
        if (timerRef.current) {
            clearTimeout(timerRef.current);
            timerRef.current = null;
        }
    };

    const handleGlobalClick = () => {
        api.destroy();
        activeCountRef.current = 0;
        cleanupListener();
    };

    const attachListener = () => {
        if (!listenerAttachedRef.current) {
            if (timerRef.current) clearTimeout(timerRef.current);
            // Trì hoãn 100ms để click hiện tại (kích hoạt mở thông báo) không tự tắt thông báo ngay lập tức
            timerRef.current = setTimeout(() => {
                if (activeCountRef.current > 0 && !listenerAttachedRef.current) {
                    document.addEventListener('click', handleGlobalClick, { capture: true });
                    listenerAttachedRef.current = true;
                }
            }, 100);
        }
    };

    useEffect(() => {
        return () => {
            cleanupListener();
        };
    }, []);

    const open = (
        type: 'success' | 'error' | 'warning' | 'info',
        message: React.ReactNode
    ) => {
        activeCountRef.current += 1;
        attachListener();

        const icons = {
            success: <CheckCircleFilled className={styles.icon} style={{ color: '#52c41a' }} />,
            error: <CloseCircleFilled className={styles.icon} style={{ color: '#ff4d4f' }} />,
            warning: <ExclamationCircleFilled className={styles.icon} style={{ color: '#faad14' }} />,
            info: <InfoCircleFilled className={styles.icon} style={{ color: '#1677ff' }} />,
        };

        const key = `notify_${Date.now()}_${Math.random()}`;

        api.open({
            key,
            description: (
                <div className={styles.content}>
                    {icons[type]}
                    <span style={{ flex: 1 }}>{message}</span>
                </div>
            ),
            duration: 2.0,
            className: `custom-notice ${styles.base} ${styles[type]} ${styles.wrapper}`,
            placement: 'topRight',
            closable: false,
            onClick: () => {
                api.destroy(key);
            },
            onClose: () => {
                activeCountRef.current = Math.max(0, activeCountRef.current - 1);
                if (activeCountRef.current === 0) {
                    cleanupListener();
                }
            },
        });
    };

    return {
        contextHolder,
        success: (msg: React.ReactNode) => open('success', msg),
        error: (msg: React.ReactNode) => open('error', msg),
        warning: (msg: React.ReactNode) => open('warning', msg),
        info: (msg: React.ReactNode) => open('info', msg),
        showSuccess: (msg: React.ReactNode) => open('success', msg),
        showError: (msg: React.ReactNode) => open('error', msg),
        showWarning: (msg: React.ReactNode) => open('warning', msg),
        showInfo: (msg: React.ReactNode) => open('info', msg),
    };
}
