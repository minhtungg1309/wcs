"use client";

import React from "react";
import { useNotify } from "@/hook/notification/NotificationProvider";

/**
 * useToast - Hook dùng chung cho toàn bộ ứng dụng,
 * chuyển tiếp sang hệ thống thông báo chuẩn tại @/hook/notification/NotificationProvider
 */
export function useToast() {
    const notify = useNotify();

    return {
        showSuccess: (msg: React.ReactNode) => notify.success(msg),
        showError: (msg: React.ReactNode) => notify.error(msg),
        showWarning: (msg: React.ReactNode) => notify.warning(msg),
        showInfo: (msg: React.ReactNode) => notify.info(msg),
        success: (msg: React.ReactNode) => notify.success(msg),
        error: (msg: React.ReactNode) => notify.error(msg),
        warning: (msg: React.ReactNode) => notify.warning(msg),
        info: (msg: React.ReactNode) => notify.info(msg),
    };
}
