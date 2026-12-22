import { Tooltip, Space } from "antd";
import { ColumnTableProps } from "@/types/common";
import Image from "next/image";

export interface GetColumnsProps extends ColumnTableProps {
    router: any;
    onView?: (record: any) => void;
}
export const getColumns = ({ onDelete, onEdit, onView, router }: GetColumnsProps) => [
    {
        title: "STT",
        dataIndex: "stt",
        width: 71,
        key: "stt",
        className: "text-center",
        render: (_: any, record: any, index: number) => <span>{index + 1}</span>,
        onHeaderCell: () => ({
            style: {
                textAlign: "center",
            },
        }),
    },
    {
        title: "Tên kho",
        dataIndex: "name",
        className: "text-center",
        key: "name",
        width: 280,
        render: (text: string) => <span>{text || "-"}</span>,
        onHeaderCell: () => ({
            style: {
                textAlign: "center",
            },
        }),
    },
    {
        title: "Mã kho",
        dataIndex: "code",
        className: "text-center",
        key: "code",
        width: 220,
        render: (text: string) => <span>{text || "-"}</span>,
        onHeaderCell: () => ({
            style: {
                textAlign: "center",
            },
        }),
    },
    // {
    //     title: "Loại kho",
    //     dataIndex: "warehouse_type",
    //     className: "text-center",
    //     key: "warehouse_type",
    //     width: 160,
    //     render: (type: string, record: any) => {
    //         const raw = (type || record?.warehouse_type || record?.type || "").toUpperCase();
    //         const isManual = raw === "MANUAL" || raw.includes("THỦ CÔNG") || (record?.name || "").toLowerCase().includes("thủ công");
    //         const label = isManual ? "Kho thủ công" : "Kho tự động";
    //         const bgClass = isManual ? "bg-[#D2E9FF]" : "bg-[#D2FFDB]";
    //         const textClass = isManual ? "text-[#0661B7]" : "text-[#009130]";

    //         return (
    //             <div className="flex justify-center items-center">
    //                 <div className={`w-fit h-[26px] px-[12px] flex items-center justify-center ${bgClass} ${textClass} rounded-[20px] text-[12px] font-medium`}>
    //                     {label}
    //                 </div>
    //             </div>
    //         );
    //     },
    //     onHeaderCell: () => ({
    //         style: {
    //             textAlign: "center",
    //         },
    //     }),
    // },
    {
        title: "Nguồn bản đồ",
        dataIndex: "map_source",
        key: "map_source",
        width: 150,
        className: "text-center",
        render: (_: any, record: any) => {
            const isWcs = (record?.map_source || "WMS").toUpperCase() === "WCS";
            const rev = record?.map_revision ?? record?.wcs_map_sync?.synced_revision;
            return (
                <div className="flex justify-center items-center">
                    <span
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[12px] font-medium ${
                            isWcs
                                ? "bg-[#E6F4FF] text-[#0958D9] border border-[#91CAFF]"
                                : "bg-[#F5F5F5] text-[#595959] border border-[#D9D9D9]"
                        }`}
                    >
                        {isWcs ? `WCS${rev ? ` · v${rev}` : ""}` : "WMS (Thủ công)"}
                    </span>
                </div>
            );
        },
        onHeaderCell: () => ({
            style: {
                textAlign: "center",
            },
        }),
    },
    {
        title: "Số tháp",
        dataIndex: "number_tower",
        key: "number_tower",
        width: 110,
        className: "text-center",
        render: (val: any, record: any) => <span>{val ?? record?.towers?.length ?? 0}</span>,
        onHeaderCell: () => ({
            style: {
                textAlign: "center",
            },
        }),
    },
    {
        title: "Số vị trí chứa hàng",
        dataIndex: "total_position",
        key: "total_position",
        width: 220,
        className: "text-center",
        render: (_: any, record: any) => (
            <div className="flex justify-center items-center">
                {record.total_position ?? (record.row && record.column ? record.row * record.column : (record.total_positions ?? 0))}
            </div>
        ),
        onHeaderCell: () => ({
            style: {
                textAlign: "center",
            },
        }),
    },
    {
        title: "Chức năng",
        key: "action",
        align: "center",
        width: 160,
        onHeaderCell: () => ({
            style: {
                textAlign: "center",
            },
        }),
        render: (_: any, record: any) => (
            <Space size={6} className="justify-center">
                {/* <Tooltip title="Giám sát hoạt động">
                    <Image
                        src="/icon.svg/look.svg"
                        alt="Giám sát hoạt động"
                        width={20}
                        height={20}
                        style={{ width: '20px', height: '20px', flexShrink: 0 }}
                        onClick={() => {
                            const params = new URLSearchParams();
                            if (record.name) params.set('name', String(record.name));
                            if (record.row != null) params.set('rows', String(record.row));
                            if (record.column != null) params.set('columns', String(record.column));
                            if (record.number_tower != null) params.set('modules', String(record.number_tower));
                            if (record.number_floor != null) params.set('floors', String(record.number_floor));
                            params.set('warehouse_type', record.warehouse_type || 'AUTOMATED');
                            router.push(`/warehouse/${record.id}/view?${params.toString()}`);
                        }}
                        className="cursor-pointer hover:opacity-80 transition-opacity"
                    />
                </Tooltip> */}
                <Tooltip title="Cấu hình">
                    <Image
                        src="/icon.svg/pig.svg"
                        alt="Cấu hình"
                        width={18}
                        height={18}
                        style={{ width: '18px', height: '18px', flexShrink: 0 }}
                        onClick={() => {
                            const params = new URLSearchParams();
                            if (record.name) params.set('name', String(record.name));
                            if (record.row != null) params.set('rows', String(record.row));
                            if (record.column != null) params.set('columns', String(record.column));
                            if (record.number_tower != null) params.set('modules', String(record.number_tower));
                            if (record.number_floor != null) params.set('floors', String(record.number_floor));
                            params.set('warehouse_type', record.warehouse_type || 'AUTOMATED');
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
                        style={{ width: '20px', height: '20px', flexShrink: 0 }}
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
                        style={{ width: '20px', height: '20px', flexShrink: 0 }}
                        onClick={() => onDelete?.(record)}
                        className="cursor-pointer hover:opacity-80 transition-opacity"
                    />
                </Tooltip>
            </Space>
        ),
    },
];
