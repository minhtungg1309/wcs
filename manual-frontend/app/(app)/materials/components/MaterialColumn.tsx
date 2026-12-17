import React from "react";
import { Space, Tooltip, Table, ConfigProvider } from "antd";
import { Material, MaterialSpecification } from "@/types/material";
import type { ColumnsType } from "antd/es/table";
import ActionIcon from "@/components/ui/ActionIcon";

export const getMaterialColumns = (
    onEdit?: (material: Material) => void,
    onDelete?: (id: string) => void,
    permissions?: { canUpdate?: boolean; canDelete?: boolean }
): ColumnsType<Material> => [
        {
            title: 'STT',
            key: 'index',
            width: 70,
            className: 'stt-column',
            render: (_: any, __: any, index: number) => index + 1,
            align: 'center',
        },
        {
            title: 'Mã vật tư',
            dataIndex: 'code',
            key: 'code',
            width: 170,
            align: 'center',
            render: (code: string) => code || '',
        },
        {
            title: 'Mã vật liệu',
            dataIndex: 'material_grade',
            key: 'material_grade',
            width: 150,
            align: 'center',
            render: (grade: any) => grade?.code || '',
        },
        {
            title: 'Kích thước (mm)',
            key: 'dimensions',
            width: 170,
            align: 'center',
            render: (_: any, r: Material) => {
                const l = Number(r.length_mm);
                const w = Number(r.width_mm);
                if (!l && !w) return '';
                return `${l || 0} * ${w || 0}`;
            },
        },
        {
            title: 'Thời gian lưu kho tối đa (ngày)',
            dataIndex: 'storage_duration_days',
            key: 'storage_duration_days',
            width: 220,
            align: 'center',
            render: (days: number | null) => (days !== null && days !== undefined ? days : ''),
        },
        {
            title: 'Hành động',
            key: 'action',
            align: 'center',
            width: 120,
            render: (_: any, record: Material) => {
                const canUpdate = permissions?.canUpdate ?? true;
                const canDelete = permissions?.canDelete ?? true;

                return (
                    <Space size={6}>
                        {canUpdate ? (
                            <ActionIcon
                                type="edit"
                                width={20}
                                height={20}
                                title="Chỉnh sửa"
                                onClick={() => onEdit && onEdit(record)}
                            />
                        ) : (
                            <Tooltip title="Không có quyền sửa">
                                <span className="opacity-30 cursor-not-allowed">
                                    <ActionIcon type="edit" width={20} height={20} title="" />
                                </span>
                            </Tooltip>
                        )}
                        {canDelete ? (
                            <ActionIcon
                                type="delete-row"
                                width={20}
                                height={20}
                                title="Xóa"
                                onClick={() => onDelete && onDelete(record.id)}
                            />
                        ) : (
                            <Tooltip title="Không có quyền xóa">
                                <span className="opacity-30 cursor-not-allowed">
                                    <ActionIcon type="delete-row" width={20} height={20} title="" />
                                </span>
                            </Tooltip>
                        )}
                    </Space>
                );
            },
        },
    ];

interface ChildMaterialSpecsTableProps {
    specs?: MaterialSpecification[];
    parentRecord: Material;
    onViewDetail?: (record: Material) => void;
    onDelete?: (id: string) => void;
}

export const ChildMaterialSpecsTable: React.FC<ChildMaterialSpecsTableProps> = ({
    specs = [],
    parentRecord,
    onViewDetail,
    onDelete,
}) => {
    const gCode = parentRecord.material_grade?.code || "SHCP";

    const columns: ColumnsType<MaterialSpecification> = [
        {
            title: "STT",
            key: "stt",
            width: 70,
            align: "center",
            render: (_: any, __: any, index: number) => index + 1,
        },
        {
            title: "Tên vật tư",
            key: "spec_name",
            width: 330,
            align: "left",
            render: (_: any, spec: MaterialSpecification) => {
                const name = `Thép tấm ${Number(parentRecord.length_mm)}x${Number(parentRecord.width_mm)}x${spec.thickness_mm} mm - ${gCode}`;
                return <span className="text-[#373838] truncate">{name}</span>;
            },
        },
        {
            title: "Độ dày (mm)",
            dataIndex: "thickness_mm",
            key: "thickness_mm",
            width: 130,
            align: "center",
            render: (val: any) => Number(val) || 0,
        },
        {
            title: "Tỷ trọng/tấm (kg)",
            dataIndex: "weight_per_sheet_kg",
            key: "weight_per_sheet_kg",
            width: 160,
            align: "center",
            render: (val: any) => {
                const num = Number(val) || 0;
                return num.toLocaleString("en-US", {
                    minimumFractionDigits: 0,
                    maximumFractionDigits: 2,
                });
            },
        },
        {
            title: "Số lượng tấm tối đa/khay",
            dataIndex: "max_sheets_per_tray",
            key: "max_sheets_per_tray",
            width: 130,
            align: "center",
            render: (val: any) => (val !== null && val !== undefined ? val : "-"),
        },
        {
            title: "Ghi chú/Mô tả",
            dataIndex: "note",
            width: 190,
            key: "note",
            align: "left",
            render: (val: string) => val || "",
        },
        {
            title: "Hành động",
            key: "action",
            width: 120,
            align: "center",
            render: (_: any) => (
                <Space size={6}>
                    <ActionIcon
                        type="view"
                        width={20}
                        height={20}
                        title="Xem chi tiết"
                        onClick={() => onViewDetail && onViewDetail(parentRecord)}
                    />
                    <ActionIcon
                        type="delete-row"
                        width={20}
                        height={20}
                        title="Xóa"
                        onClick={() => onDelete && onDelete(parentRecord.id)}
                    />
                </Space>
            ),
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
                        headerSplitColor: "transparent",
                    },
                },
            }}
        >
            <div className="bg-[#F8FAFC] ">
                <Table
                    columns={columns}
                    dataSource={specs.map((item, idx) => ({
                        ...item,
                        key: item.id || `spec_${idx}`,
                    }))}
                    pagination={false}
                    size="small"
                    className="nested-child-table"
                />
            </div>
        </ConfigProvider>
    );
};
