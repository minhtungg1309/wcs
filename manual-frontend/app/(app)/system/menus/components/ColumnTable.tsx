import { Space, Tooltip } from "antd";
import Image from "next/image";
import DynamicIcon from "@/components/ui/DynamicIcon";
import type { ColumnsType } from "antd/es/table";

export const getColumns = (
    onEdit?: (record: any) => void,
    onDelete?: (id: string) => void
): ColumnsType<any> => [
        {
            title: "STT",
            dataIndex: "stt",
            key: "stt",
            width: 100,
            align: "center" as const,
        },
        {
            title: "Tên chức năng",
            dataIndex: "name",
            key: "name",
            width: 300,
            align: "left" as const,
            render: (text: string) => text || "",
            onHeaderCell: () => ({
                style: {
                    textAlign: 'center',
                }
            })
        },
        {
            title: "Icon",
            dataIndex: "icon",
            key: "icon",
            width: 150,
            className: "text-left",
            onHeaderCell: () => ({
                style: {
                    textAlign: 'center',
                },
            }),
        },
        {
            title: "Đường dẫn",
            dataIndex: "path",
            key: "path",
            width: 300,
            className: "text-left",
            render: (text: string) => text || "",
            onHeaderCell: () => ({  
                style: {
                    textAlign: 'center',
                },
            }),
        },
        {
            title: "Hành động",
            key: "action",
            width: 120,
            align: "center" as const,
            render: (_: any, record: any) => (
                <Space size={6}>
                    <Tooltip title="Chỉnh sửa">
                        <Image
                            src="/icon.svg/edit.svg"
                            alt="Chỉnh sửa"
                            width={20}
                            height={20}
                            onClick={() => onEdit && onEdit(record)}
                            className="cursor-pointer hover:opacity-80 transition-opacity"
                        />
                    </Tooltip>
                    <Tooltip title="Xóa">
                        <Image
                            src="/icon.svg/deteleedit.svg"
                            alt="Xóa"
                            width={20}
                            height={20}
                            onClick={() => onDelete && onDelete(record.id)}
                            className="cursor-pointer hover:opacity-80 transition-opacity"
                        />
                    </Tooltip>
                </Space>
            ),
        },
    ];
