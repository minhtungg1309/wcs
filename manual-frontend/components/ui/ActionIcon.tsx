"use client";

import React from "react";
import Image from "next/image";
import { Tooltip } from "antd";

export type ActionIconType =
    | "create"
    | "delete"
    | "edit"
    | "delete-row"
    | "permission"
    | "action"
    | "config"
    | "reset-password"
    | "print"
    | "view"
    | "sync";

const ICON_CONFIG: Record<
    ActionIconType,
    {
        src: string;
        defaultWidth: number;
        defaultHeight: number;
        alt: string;
        defaultTitle: string;
    }
> = {
    create: {
        src: "/icon.svg/create.svg?v=2",
        defaultWidth: 40,
        defaultHeight: 40,
        alt: "Thêm",
        defaultTitle: "Thêm mới",
    },
    delete: {
        src: "/icon.svg/delete.svg?v=2",
        defaultWidth: 40,
        defaultHeight: 40,
        alt: "Xóa",
        defaultTitle: "Xóa các mục đã chọn",
    },
    edit: {
        src: "/icon.svg/edit.svg?v=2",
        defaultWidth: 18,
        defaultHeight: 18,
        alt: "Chỉnh sửa",
        defaultTitle: "Chỉnh sửa",
    },
    "delete-row": {
        src: "/icon.svg/deteleedit.svg?v=2",
        defaultWidth: 17.14,
        defaultHeight: 17.86,
        alt: "Xóa",
        defaultTitle: "Xóa",
    },
    permission: {
        src: "/icon.svg/action.svg?v=2",
        defaultWidth: 16.79,
        defaultHeight: 19.46,
        alt: "Phân quyền",
        defaultTitle: "Phân quyền",
    },
    action: {
        src: "/icon.svg/action.svg?v=2",
        defaultWidth: 16.79,
        defaultHeight: 19.46,
        alt: "Phân quyền",
        defaultTitle: "Phân quyền",
    },
    config: {
        src: "/icon.svg/Vector.svg?v=2",
        defaultWidth: 18.93,
        defaultHeight: 20,
        alt: "Cấu hình",
        defaultTitle: "Cấu hình kho sử dụng",
    },
    "reset-password": {
        src: "/icon.svg/resetbassword.svg?v=2",
        defaultWidth: 18.93,
        defaultHeight: 20,
        alt: "Reset mật khẩu",
        defaultTitle: "Reset mật khẩu",
    },
    print: {
        src: "/icon.svg/printer.svg?v=2",
        defaultWidth: 40,
        defaultHeight: 40,
        alt: "In",
        defaultTitle: "In",
    },
    view: {
        src: "/icon.svg/look.svg?v=2",
        defaultWidth: 18,
        defaultHeight: 18,
        alt: "Xem chi tiết",
        defaultTitle: "Xem chi tiết",
    },
    sync: {
        src: "/icon.svg/sync.svg?v=2",
        defaultWidth: 20,
        defaultHeight: 20,
        alt: "Đồng bộ",
        defaultTitle: "Đồng bộ",
    },
};

export interface ActionIconProps {
    type?: ActionIconType;
    src?: string;
    alt?: string;
    title?: string;
    width?: number;
    height?: number;
    onClick?: (e: React.MouseEvent) => void;
    className?: string;
    disabled?: boolean;
    style?: React.CSSProperties;
}

export default function ActionIcon({
    type,
    src,
    alt,
    title,
    width,
    height,
    onClick,
    className = "",
    disabled = false,
    style,
}: ActionIconProps) {
    const config = type ? ICON_CONFIG[type] : null;

    const iconSrc = src || config?.src || "/icon.svg/edit.svg";
    const iconWidth = width || config?.defaultWidth || 18;
    const iconHeight = height || config?.defaultHeight || 18;
    const iconAlt = alt || config?.alt || "Action icon";
    const tooltipTitle = title ?? config?.defaultTitle;

    const imgElement = (
        <Image
            src={iconSrc}
            alt={iconAlt}
            width={iconWidth}
            height={iconHeight}
            unoptimized
            onClick={disabled ? undefined : onClick}
            style={{
                width: `${iconWidth}px`,
                height: `${iconHeight}px`,
                flexShrink: 0,
                ...style,
            }}
            className={`transition-opacity ${
                disabled
                    ? "opacity-50 cursor-not-allowed pointer-events-none"
                    : "cursor-pointer hover:opacity-80"
            } ${className}`}
        />
    );

    if (tooltipTitle && !disabled) {
        return <Tooltip title={tooltipTitle}>{imgElement}</Tooltip>;
    }

    return imgElement;
}
