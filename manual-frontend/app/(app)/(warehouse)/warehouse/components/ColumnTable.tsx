import { Tooltip, Space, Tag } from "antd";
import { ColumnTableProps } from "@/types/common";
import Image from "next/image";
import type { WcsSite } from "@/types/wcs";

export interface GetColumnsProps extends ColumnTableProps {
    router: any;
    onView?: (record: WcsSite) => void;
}

const ENV_COLORS: Record<string, string> = {
    PRODUCTION: "green",
    SIMULATION: "blue",
};

const MODE_COLORS: Record<string, string> = {
    AUTO: "green",
    SIMULATION: "geekblue",
    MAINTENANCE: "orange",
};

export const getColumns = ({ onDelete, onEdit, router }: GetColumnsProps) => [
    {
        title: "STT",
        dataIndex: "stt",
        width: 71,
        key: "stt",
        className: "text-center",
        render: (_: any, _record: WcsSite, index: number) => <span>{index + 1}</span>,
        onHeaderCell: () => ({ style: { textAlign: "center" } }),
    },
    {
        title: "Tên kho (Site)",
        dataIndex: "name",
        className: "text-center",
        key: "name",
        width: 260,
        render: (text: string) => <span className="font-medium">{text || "-"}</span>,
        onHeaderCell: () => ({ style: { textAlign: "center" } }),
    },
    {
        title: "Mã kho",
        dataIndex: "site_code",
        className: "text-center",
        key: "site_code",
        width: 180,
        render: (text: string) => <span className="font-mono text-[#076EB8]">{text || "-"}</span>,
        onHeaderCell: () => ({ style: { textAlign: "center" } }),
    },
    {
        title: "Môi trường",
        dataIndex: "environment",
        key: "environment",
        width: 150,
        className: "text-center",
        render: (val: string) => (
            <Tag color={ENV_COLORS[val] || "default"} className="!m-0">
                {val || "SIMULATION"}
            </Tag>
        ),
        onHeaderCell: () => ({ style: { textAlign: "center" } }),
    },
    {
        title: "Chế độ",
        dataIndex: "mode",
        key: "mode",
        width: 150,
        className: "text-center",
        render: (val: string) => (
            <Tag color={MODE_COLORS[val] || "default"} className="!m-0">
                {val || "SIMULATION"}
            </Tag>
        ),
        onHeaderCell: () => ({ style: { textAlign: "center" } }),
    },
    {
        title: "Trạng thái",
        dataIndex: "status",
        key: "status",
        width: 130,
        className: "text-center",
        render: (val: string) => (
            <Tag color={val === "ACTIVE" ? "success" : "default"} className="!m-0">
                {val || "ACTIVE"}
            </Tag>
        ),
        onHeaderCell: () => ({ style: { textAlign: "center" } }),
    },
    {
        title: "Chức năng",
        key: "action",
        align: "center",
        width: 160,
        onHeaderCell: () => ({ style: { textAlign: "center" } }),
        render: (_: any, record: WcsSite) => (
            <Space size={10} className="justify-center">
                <Tooltip title="Giám sát & Giả lập chạy lệnh">
                    <Image
                        src="/icon.svg/look.svg"
                        alt="Giám sát"
                        width={20}
                        height={20}
                        style={{ width: "20px", height: "20px", flexShrink: 0 }}
                        onClick={() => router.push(`/warehouse/${record.id}/view`)}
                        className="cursor-pointer hover:opacity-80 transition-opacity"
                    />
                </Tooltip>
                <Tooltip title="Cấu hình bản đồ WCS">
                    <Image
                        src="/icon.svg/pig.svg"
                        alt="Cấu hình"
                        width={18}
                        height={18}
                        style={{ width: "18px", height: "18px", flexShrink: 0 }}
                        onClick={() => {
                            const params = new URLSearchParams();
                            if (record.name) params.set("name", record.name);
                            if (record.site_code) params.set("code", record.site_code);
                            router.push(`/warehouse/${record.id}?${params.toString()}`);
                        }}
                        className="cursor-pointer hover:opacity-80 transition-opacity"
                    />
                </Tooltip>
                <Tooltip title="Chỉnh sửa">
                    <Image
                        src="/icon.svg/edit.svg"
                        alt="Chỉnh sửa"
                        width={20}
                        height={20}
                        style={{ width: "20px", height: "20px", flexShrink: 0 }}
                        onClick={() => onEdit?.(record)}
                        className="cursor-pointer hover:opacity-80 transition-opacity"
                    />
                </Tooltip>
                <Tooltip title="Xóa">
                    <Image
                        src="/icon.svg/deteleedit.svg"
                        alt="Xóa"
                        width={20}
                        height={20}
                        style={{ width: "20px", height: "20px", flexShrink: 0 }}
                        onClick={() => onDelete?.(record)}
                        className="cursor-pointer hover:opacity-80 transition-opacity"
                    />
                </Tooltip>
            </Space>
        ),
    },
];
