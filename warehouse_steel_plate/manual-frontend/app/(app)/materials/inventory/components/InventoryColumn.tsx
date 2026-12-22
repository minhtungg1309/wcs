import React from "react";
import type { ColumnsType } from "antd/es/table";
import { Table, ConfigProvider } from "antd";
import type { InventoryPositionItem, InventoryReportItem } from "../inventoryAction";

export const getInventoryColumns = (
    pagination?: { page: number; limit: number },
): ColumnsType<InventoryReportItem> => [
    {
        title: "STT",
        key: "stt",
        width: 80,
        align: "center",
        render: (_: unknown, __: InventoryReportItem, index: number) =>
            ((pagination?.page ?? 1) - 1) * (pagination?.limit ?? 20) + index + 1,
    },
    {
        title: "Mác thép",
        dataIndex: "material_grade_code",
        key: "material_grade_code",
        width: 160,
        align: "center",
        render: (val: string) =>
            val ? (
                <span className="inline-flex items-center justify-center px-3 py-1 rounded-full text-[13px] font-medium bg-[#E6F8EB] text-[#28A745] min-w-[60px]">
                    {val}
                </span>
            ) : (
                "-"
            ),
    },
    {
        title: "Mã vật tư",
        dataIndex: "material_code",
        key: "material_code",
        width: 180,
        align: "center",
        render: (text: string) => text || "-",
    },
    {
        title: "Quy cách",
        dataIndex: "specification",
        key: "specification",
        width: 180,
        align: "center",
        render: (text: string) => <span className="font-normal text-[#373838]">{text || "-"}</span>,
    },
    {
        title: "Tên vật tư",
        dataIndex: "material_name",
        key: "material_name",
        width: 320,
        render: (text: string) => <span className="font-normal text-[#373838]">{text || "-"}</span>,
    },
    {
        title: "Đơn vị tính",
        dataIndex: "unit",
        key: "unit",
        width: 120,
        align: "center",
        render: (text: string) => text || "Tấm",
    },
    {
        title: "Số vị trí lưu kho",
        dataIndex: "total_positions",
        key: "total_positions",
        width: 150,
        align: "center",
        render: (val: number) => val ?? 0,
    },
    {
        title: "Tổng tồn kho",
        dataIndex: "total_inventory",
        key: "total_inventory",
        width: 120,
        align: "center",
        render: (val: number) => val ?? 0,
    },
];

interface ChildPositionsTableProps {
    positions?: InventoryPositionItem[];
}

export const ChildPositionsTable: React.FC<ChildPositionsTableProps> = ({ positions = [] }) => {
    const columns: ColumnsType<InventoryPositionItem> = [
        {
            title: "STT",
            key: "stt",
            width: 80,
            align: "center",
            render: (_: unknown, __: InventoryPositionItem, index: number) => index + 1,
        },
        {
            title: "Mã khay",
            dataIndex: "tray_code",
            key: "tray_code",
            width: 180,
            align: "center",
        },
        {
            title: "Kệ lưu trữ",
            dataIndex: "tower_name",
            key: "tower_name",
            width: 220,
            align: "center",
        },
        {
            title: "Tầng",
            dataIndex: "level_number",
            key: "level_number",
            width: 130,
            align: "center",
            render: (val: number | null) => (val != null ? val : "-"),
        },
        {
            title: "Vị trí lưu",
            dataIndex: "location_code",
            key: "location_code",
            width: 180,
            align: "center",
            render: (val: string) => val || "Ngoài kho",
        },
        {
            title: "Số lượng tồn tại vị trí",
            dataIndex: "quantity",
            key: "quantity",
            width: 200,
            align: "center",
        },
        {
            title: "Đơn vị",
            dataIndex: "unit",
            key: "unit",
            width: 100,
            align: "center",
            render: (val: string) => val || "Tấm",
        },
    ];

    return (
        <ConfigProvider
            theme={{
                components: {
                    Table: {
                        headerBg: "#EEF4FF",
                        headerColor: "#1890FF",
                        rowHoverBg: "#F5F8FF",
                        headerBorderRadius: 0,
                    },
                },
            }}
        >
            <div className="bg-[#F8FAFC]">
                <Table
                    columns={columns}
                    dataSource={positions.map((item) => ({ ...item, key: item.tray_id }))}
                    pagination={false}
                    size="small"
                    className="nested-child-table"
                />
            </div>
        </ConfigProvider>
    );
};
