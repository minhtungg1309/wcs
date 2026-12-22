import { Space, Tooltip } from "antd";
import { Tray } from "@/types/tray";
import type { ColumnsType } from "antd/es/table";
import ActionIcon from "@/components/ui/ActionIcon";

const STATUS_LABELS: Record<string, { label: string; color: string; bg: string }> = {
    IDLE: { label: 'Sẵn sàng (IDLE)', color: '#148634', bg: '#DBFFE5' },
    IN_TRANSIT: { label: 'Đang di chuyển', color: '#1849D6', bg: '#D2DDFF' },
    LOCKED: { label: 'Đang khóa', color: '#cf1322', bg: '#fff1f0' },
    COMPLETED: { label: 'Đã xuất kho', color: '#595959', bg: '#F0F0F0' },
};

export const getTrayColumns = (
    onEdit?: (tray: Tray) => void,
    onDelete?: (id: string) => void,
    permissions?: { canUpdate?: boolean; canDelete?: boolean; canReadLocation?: boolean },
    onMove?: (tray: Tray) => void,
    pagination?: { page: number; limit: number }
): ColumnsType<Tray> => [
        {
            title: 'STT',
            key: 'index',
            width: 70,
            className: 'stt-column',
            render: (_: any, __: any, index: number) =>
                ((pagination?.page ?? 1) - 1) * (pagination?.limit ?? 20) + index + 1,
            align: 'center',
        },
        {
            title: 'Mã khay / Pallet',
            dataIndex: 'tray_code',
            key: 'tray_code',
            width: 160,
            align: 'center',
            render: (code: string) => (
                <span>{code || '-'}</span>
            ),
        },
        {
            title: 'Kho trực thuộc',
            dataIndex: 'warehouse',
            key: 'warehouse',
            width: 160,
            align: 'center',
            render: (w: any) => (
                <span>
                    {w?.name || w?.code || '-'}
                </span>
            ),
        },
        {
            title: 'Loại khay',
            dataIndex: 'tray_type',
            key: 'tray_type',
            width: 150,
            align: 'center',
            render: (type: any) => (
                <span >
                    {type?.code || '-'}
                </span>
            ),
        },
        {
            title: 'Vật tư quy cách lưu trữ',
            key: 'material',
            width: 250,
            align: 'center',
            render: (_: any, r: Tray) => {
                const spec = r.material_specification;
                if (!spec) return <span>Trống</span>;
                return (

                    <span>{spec.material?.name || spec.material?.code}</span>
                );
            },
        },
        {
            title: 'Số tấm',
            dataIndex: 'total_sheets',
            key: 'total_sheets',
            width: 100,
            align: 'center',
            render: (sheets: number) => (
                <span >
                    {Number(sheets || 0)}
                </span>
            ),
        },
        // {
        //     title: 'Trọng lượng tôn (kg)',
        //     dataIndex: 'gross_weight_kg',
        //     key: 'gross_weight_kg',
        //     width: 170,
        //     align: 'center',
        //     render: (val: any) => (
        //         <span>
        //             {Number(val || 0).toLocaleString()} kg
        //         </span>
        //     ),
        // },
        {
            title: 'Trạng thái',
            dataIndex: 'status',
            key: 'status',
            width: 140,
            align: 'center',
            render: (st: string) => {
                const cfg = STATUS_LABELS[st] || { label: st || '-', color: '#148634', bg: '#DBFFE5' };
                return (
                    <span style={{
                        color: cfg.color,
                        backgroundColor: cfg.bg,
                        padding: '4px 10px',
                        borderRadius: '20px',
                        fontSize: '13px',
                        fontWeight: 500,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        height: '24px'
                    }}>
                        {cfg.label}
                    </span>
                );
            },
        },
        // {
        //     title: 'Vị trí',
        //     key: 'location',
        //     width: 140,
        //     align: 'center',
        //     render: (_, tray) => tray.location?.code ?? '-',
        // },
        {
            title: 'Hành động',
            key: 'action',
            width: 110,
            align: 'center',
            render: (_: any, record: Tray) => {
                const canUpdate = permissions?.canUpdate ?? true;
                const canDelete = permissions?.canDelete ?? true;

                return (
                    <Space size={6}>
                        {onEdit && (canUpdate ? (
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
                        ))}
                        {onDelete && (canDelete ? (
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
                        ))}
                    </Space>
                );
            },
        },
    ];
