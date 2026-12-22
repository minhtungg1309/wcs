import { Space, Tooltip, Tag } from "antd";
import { MaterialGrade } from "@/types/material-grade";
import type { ColumnsType } from "antd/es/table";
import ActionIcon from "@/components/ui/ActionIcon";

export const getMaterialGradeColumns = (
    onEdit?: (grade: MaterialGrade) => void,
    onDelete?: (id: string) => void,
    permissions?: { canUpdate?: boolean; canDelete?: boolean }
): ColumnsType<MaterialGrade> => [
        {
            title: 'STT',
            key: 'index',
            width: 70,
            className: 'stt-column',
            render: (_: any, __: any, index: number) => index + 1,
            align: 'center',
        },
        {
            title: 'Mã vật liệu',
            dataIndex: 'code',
            key: 'code',
            width: 180,
            align: 'center',
            render: (code: string) => code || '-',
        },
        {
            title: 'Tên vật liệu',
            dataIndex: 'name',
            key: 'name',
            width: 280,
            align: 'center',
            render: (name: string) => name || '-',
        },
        {
            title: 'Mô tả',
            dataIndex: 'description',
            width: 280,
            key: 'description',
            align: 'center',
            render: (desc: string) => desc || '-',
        },
        {
            title: 'Hành động',
            key: 'action',
            width: 110,
            align: 'center',
            render: (_: any, record: MaterialGrade) => {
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
