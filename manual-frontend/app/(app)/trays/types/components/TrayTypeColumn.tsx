import { Space, Tooltip } from "antd";
import { TrayType } from "@/types/tray";
import type { ColumnsType } from "antd/es/table";
import ActionIcon from "@/components/ui/ActionIcon";

export const getTrayTypeColumns = (
    onEdit?: (trayType: TrayType) => void,
    onDelete?: (id: string) => void,
    permissions?: { canUpdate?: boolean; canDelete?: boolean }
): ColumnsType<TrayType> => [
    {
        title: 'STT',
        key: 'index',
        width: 70,
        className: 'stt-column',
        render: (_: any, __: any, index: number) => index + 1,
        align: 'center',
    },
    {
        title: 'Mã loại khay',
        dataIndex: 'code',
        key: 'code',
        width: 170,
        align: 'center',
        render: (code: string) => (
            <span>{code || '-'}</span>
        ),
    },
    {
        title: 'Tên loại khay',
        dataIndex: 'name',
        key: 'name',
        width: 250,
        align: 'center',
        render: (name: string) => name || '-',
    },
    {
        title: 'Kích thước khay (W × L mm)',
        key: 'dimensions',
        width: 220,
        align: 'center',
        render: (_: any, r: TrayType) => (
            <span>
                {Number(r.width_mm).toLocaleString()} × {Number(r.length_mm).toLocaleString()}
            </span>
        ),
    },
    {
        title: 'Tự trọng vỏ (kg)',
        dataIndex: 'tare_weight_kg',
        key: 'tare_weight_kg',
        width: 150,
        align: 'center',
        render: (val: any) => (
            <span>
                {val != null ? `${Number(val).toLocaleString()} kg` : '-'}
            </span>
        ),
    },
    {
        title: 'Tải trọng max (kg)',
        dataIndex: 'max_payload_kg',
        key: 'max_payload_kg',
        width: 160,
        align: 'center',
        render: (val: any) => (
            <span>
                {Number(val || 0).toLocaleString()} kg
            </span>
        ),
    },
    {
        title: 'Hành động',
        key: 'action',
        width: 110,
        align: 'center',
        render: (_: any, record: TrayType) => {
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
