import { Space } from "antd";
import type { ColumnsType } from "antd/es/table";
import ActionIcon from "@/components/ui/ActionIcon";

export interface ActionItem {
    id: string;
    code: string;
    name: string;
    description?: string;
    [key: string]: any;
}

export const getColumns = (
    onEdit?: (record: ActionItem) => void,
    onDelete?: (id: string) => void
): ColumnsType<ActionItem> => [
        {
            title: "STT",
            key: "index",
            width: 70,
            className: "stt-column",
            render: (_: any, __: any, index: number) => index + 1,
            align: "center",
        },
        {
            title: "Mã thao tác",
            dataIndex: "code",
            key: "code",
            width: 250,
            align: "center",
            render: (code: string) => (
                <span >
                    {code}
                </span>
            ),
        },
        {
            title: "Tên thao tác",
            dataIndex: "name",
            key: "name",
            align: "center",
            render: (name: string) => name || "",
        },
        {
            title: "Hành động",
            key: "action",
            align: "center",
            width: 140,
            render: (_: any, record: ActionItem) => (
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
