import { Space } from "antd";
import type { ColumnsType } from "antd/es/table";
import ActionIcon from "@/components/ui/ActionIcon";

export interface PermissionItem {
    id: string;
    code: string;
    resource_id: string;
    action_id: string;
    resource?: { id: string; name: string; code: string };
    action?: { id: string; name: string; code: string };
    [key: string]: any;
}

export const getColumns = (
    onEdit?: (record: PermissionItem) => void,
    onDelete?: (id: string) => void
): ColumnsType<PermissionItem> => [
        {
            title: "STT",
            key: "index",
            width: 70,
            className: "stt-column",
            render: (_: any, __: any, index: number) => index + 1,
            align: "center",
        },
        {
            title: "Mã quyền",
            dataIndex: "code",
            key: "code",
            width: 250,
            align: "center",
            render: (code: string) => (
                <span>
                    {code}
                </span>
            ),
        },
        {
            title: "Tài nguyên",
            width: 250,
            dataIndex: "resource",
            key: "resource",
            align: "center",
            render: (_: any, record: PermissionItem) => (
                <div>
                    <span>
                        {record.resource?.name || record.resource_id}
                    </span>
                    {record.resource?.code && (
                        <span >
                            ({record.resource.code})
                        </span>
                    )}
                </div>
            ),
        },
        {
            title: "Thao tác",
            width: 250,
            dataIndex: "action",
            key: "action",
            align: "center",
            render: (_: any, record: PermissionItem) => (
                <span>
                    {record.action?.name || record.action?.code || record.action_id}
                </span>
            ),
        },
        {
            title: "Hành động",
            key: "action",
            align: "center",
            width: 140,
            render: (_: any, record: PermissionItem) => (
                <Space size={6}>
                    <ActionIcon
                        type="edit"
                        width={20}
                        height={20}
                        title="Chỉnh sửa"
                        onClick={() => onEdit && onEdit(record)}
                    />
                    <ActionIcon
                        type="delete-row"
                        width={20}
                        height={20}
                        title="Xóa"
                        onClick={() => onDelete && onDelete(record.id as string)}
                    />
                </Space>
            ),
        },
    ];
