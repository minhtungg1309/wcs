import { Space, Button, Tooltip } from "antd";
import Image from "next/image";
import { Role } from "@/types/role";
import type { ColumnsType } from "antd/es/table";
import ActionIcon from "@/components/ui/ActionIcon";

export const getColumns = (
    onDelete?: (id: string) => void,
    onEdit?: (role: Role) => void,
    onPermission?: (role: Role) => void
): ColumnsType<Role> => [
        {
            title: 'STT',
            key: 'index',
            width: 80,
            render: (_: any, __: any, index: number) => index + 1,
            align: 'center',
        },
        {
            title: 'Mã vai trò',
            dataIndex: 'code',
            key: 'code',
            width: 220,
            render: (text: string) => {
                if (!text) return '';
                const isAdmin = text.toLowerCase().includes('admin');
                return (
                    <div style={{ display: 'flex', justifyContent: 'center' }}>
                        <span style={{
                            color: isAdmin ? '#1849D6' : '#148634',
                            backgroundColor: isAdmin ? '#D2DDFF' : '#DBFFE5',
                            padding: '5px 10px',
                            borderRadius: '20px',
                            fontSize: '14px',
                            fontWeight: 500,
                            fontFamily: 'roboto',
                            lineHeight: '100%',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            height: '26px'
                        }}>
                            {text}
                        </span>
                    </div>
                );
            },
            align: 'center',
        },
        {
            title: 'Tên vai trò',
            dataIndex: 'name',
            key: 'name',
            width: 380,
            render: (text: string) => text || '',
            align: 'center',
        },
        {
            title: 'Mô tả',
            dataIndex: 'description',
            key: 'description',
            width: 450,
            align: 'center',
            render: (text: string) => text || '',
        },
        {
            title: 'Hành động',
            key: 'action',
            width: 140,
            render: (_: any, record: Role) => (
                <Space size={6}>
                    <ActionIcon
                        type="edit"
                        width={20}
                        height={20}
                        onClick={() => onEdit && onEdit(record)}
                    />
                    <ActionIcon
                        type="permission"
                        width={20}
                        height={20}
                        onClick={() => onPermission && onPermission(record)}
                    />
                    <ActionIcon
                        type="delete-row"
                        width={20}
                        height={20}
                        onClick={() => onDelete && onDelete(record.id as string)}
                    />
                </Space>
            ),
            align: 'center',
        },
    ];
