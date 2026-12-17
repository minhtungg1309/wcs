import React, { useEffect, useState } from 'react';
import { Table, Checkbox, Spin } from 'antd';
import BaseModal from "@/components/ui/BaseModal";
import ModalActionButtons from "@/components/ui/ModalActionButtons";
import type { ColumnsType } from 'antd/es/table';
import { DownOutlined, RightOutlined } from '@ant-design/icons';
import { getRolePermissionMatrix, syncRolePermissions } from '../roleAction';
import { OverlayScrollbarsComponent } from "overlayscrollbars-react";
import { useToast } from "@/components/ui/Toast";

interface PermissionDetail {
    permissionId: string;
    is_selected: boolean;
}

interface PermissionMatrixNode {
    menu_id: string;
    menuName: string;
    level: number;
    permissions: Record<string, PermissionDetail>;
    children?: PermissionMatrixNode[];
}


interface ModalPermissionMatrixProps {
    open: boolean;
    roleId?: string;
    onClose: () => void;
}

const PERMISSION_COLUMNS = [
    { key: 'CREATE', label: 'Thêm' },
    { key: 'DELETE', label: 'Xóa' },
    { key: 'UPDATE', label: 'Sửa' },
    { key: 'READ', label: 'Xem', altKey: 'VIEW' },
    { key: 'APPROVE', label: 'Duyệt', altKey: 'CONFIRM', extraKeys: ['AUDIT', 'APPROVAL'] },
    { key: 'IMPORT', label: 'Import' },
    { key: 'EXPORT', label: 'Export' },
];

export default function ModalPermissionMatrix({ open, roleId, onClose }: ModalPermissionMatrixProps) {
    const [loading, setLoading] = useState(false);
    const [data, setData] = useState<PermissionMatrixNode[]>([]);
    const { showSuccess, showError } = useToast();

    // Quản lý state cho các permission đã chọn: compositeKey (menuId_permissionId) -> boolean
    const [selectedPermissions, setSelectedPermissions] = useState<Record<string, boolean>>({});
    const [collapsedParents, setCollapsedParents] = useState<Record<string, boolean>>({});

    const toggleParent = (menuId: string) => {
        setCollapsedParents(prev => ({
            ...prev,
            [menuId]: !prev[menuId]
        }));
    };

    const getVisibleData = (): any[] => {
        const flat: any[] = [];
        let parentIndex = 1;

        data.forEach(node => {
            const parentStt = `${parentIndex}`;
            const isCollapsed = !!collapsedParents[node.menu_id];

            flat.push({
                ...node,
                stt: parentStt,
                isCollapsed,
            });

            if (!isCollapsed && node.children && node.children.length > 0) {
                let childIndex = 1;
                node.children.forEach(child => {
                    flat.push({
                        ...child,
                        stt: `${parentStt}.${childIndex}`,
                    });
                    childIndex++;
                });
            }
            parentIndex++;
        });

        return flat;
    };

    useEffect(() => {
        if (open && roleId) {
            fetchPermissionMatrix(roleId);
        } else {
            setData([]);
            setSelectedPermissions({});
        }
    }, [open, roleId]);

    const fetchPermissionMatrix = async (id: string) => {
        setLoading(true);
        try {
            const res = await getRolePermissionMatrix(id);
            if (res.success) {
                const matrixData = (res.data as any)?.data || [];
                setData(matrixData);

                // Khởi tạo state ban đầu cho các checkbox
                const initialSelected: Record<string, boolean> = {};

                const traverse = (nodes: PermissionMatrixNode[]) => {
                    nodes.forEach(node => {
                        if (node.permissions) {
                            Object.values(node.permissions).forEach(perm => {
                                initialSelected[`${node.menu_id}_${perm.permissionId}`] = perm.is_selected;
                            });
                        }
                        if (node.children && node.children.length > 0) {
                            traverse(node.children);
                        }
                    });
                };

                traverse(matrixData);
                setSelectedPermissions(initialSelected);
            } else {
                showError(res.error || 'Lỗi khi tải dữ liệu phân quyền');
            }
        } catch (error) {
            showError('Có lỗi xảy ra khi tải dữ liệu');
        } finally {
            setLoading(false);
        }
    };

    const handleCheckboxChange = (compositeKey: string, checked: boolean) => {
        setSelectedPermissions(prev => ({
            ...prev,
            [compositeKey]: checked
        }));
    };

    const handleSelectAllRow = (record: PermissionMatrixNode, checked: boolean) => {
        const newSelected = { ...selectedPermissions };

        const traverseAndSelect = (node: PermissionMatrixNode) => {
            if (node.permissions) {
                Object.values(node.permissions).forEach(perm => {
                    newSelected[`${node.menu_id}_${perm.permissionId}`] = checked;
                });
            }
            if (node.children) {
                node.children.forEach(traverseAndSelect);
            }
        };

        traverseAndSelect(record);
        setSelectedPermissions(newSelected);
    };

    // Kiểm tra xem tất cả các permission của row (và children) đã được chọn chưa
    const isAllRowSelected = (record: PermissionMatrixNode): boolean => {
        let allSelected = true;
        let hasPermissions = false;

        const traverse = (node: PermissionMatrixNode) => {
            if (node.permissions) {
                const perms = Object.values(node.permissions);
                if (perms.length > 0) {
                    hasPermissions = true;
                    perms.forEach(perm => {
                        if (!selectedPermissions[`${node.menu_id}_${perm.permissionId}`]) {
                            allSelected = false;
                        }
                    });
                }
            }
            if (node.children) {
                node.children.forEach(traverse);
            }
        };

        traverse(record);
        return hasPermissions && allSelected;
    };

    const columns: ColumnsType<any> = [
        {
            title: 'STT',
            dataIndex: 'stt',
            key: 'stt',
            width: 70,
            align: 'center',
            render: (text: string, record: any) => {
                if (record.level === 0) {
                    return (
                        <span
                            className="cursor-pointer select-none font-bold text-[#484848]"
                            onClick={(e) => {
                                e.stopPropagation();
                                toggleParent(record.menu_id);
                            }}
                        >
                            {text}
                        </span>
                    );
                }
                return <span>{text}</span>;
            }
        },
        {
            title: 'Chức năng',
            dataIndex: 'menuName',
            key: 'menuName',
            width: 670,
            render: (text: string, record: any) => {
                if (record.level === 0) {
                    const isCollapsed = !!collapsedParents[record.menu_id];
                    return (
                        <span
                            className="flex items-center gap-2 font-medium text-[#484848] pl-2 cursor-pointer select-none"
                            onClick={(e) => {
                                e.stopPropagation();
                                toggleParent(record.menu_id);
                            }}
                        >
                            {isCollapsed ? (
                                <RightOutlined className="text-[#484848] text-[10px]" />
                            ) : (
                                <DownOutlined className="text-[#484848] text-[10px]" />
                            )}
                            {text}
                        </span>
                    );
                }
                return <span className="pl-8 text-gray-600">{text}</span>;
            }
        },
        {
            title: 'Tất cả',
            key: 'all',
            width: 80,
            align: 'center',
            render: (_, record) => {
                let hasAnyPermission = false;
                const checkHasPermission = (node: PermissionMatrixNode) => {
                    if (node.permissions && Object.keys(node.permissions).length > 0) {
                        hasAnyPermission = true;
                    }
                    if (node.children) {
                        node.children.forEach(checkHasPermission);
                    }
                };
                checkHasPermission(record);

                if (!hasAnyPermission) return null;

                return (
                    <Checkbox
                        checked={isAllRowSelected(record)}
                        onChange={(e) => handleSelectAllRow(record, e.target.checked)}
                    />
                );
            }
        },
        ...PERMISSION_COLUMNS.map(col => ({
            title: col.label,
            key: col.key,
            width: 80,
            align: 'center' as const,
            render: (_: any, record: any) => {
                if (record.level === 0) return null;
                const perm =
                    record.permissions?.[col.key] ||
                    record.permissions?.[col.key.toLowerCase()] ||
                    record.permissions?.[col.key.toUpperCase()] ||
                    (col.altKey ? (record.permissions?.[col.altKey] || record.permissions?.[col.altKey.toLowerCase()] || record.permissions?.[col.altKey.toUpperCase()]) : undefined) ||
                    ((col as any).extraKeys ? (col as any).extraKeys.map((k: string) => record.permissions?.[k] || record.permissions?.[k.toLowerCase()] || record.permissions?.[k.toUpperCase()]).find(Boolean) : undefined);
                if (!perm) return null;

                if ((col.key === 'READ' || col.altKey === 'VIEW') && record.children && record.children.length > 0) {
                    return null;
                }

                const compositeKey = `${record.menu_id}_${perm.permissionId}`;
                return (
                    <Checkbox
                        checked={!!selectedPermissions[compositeKey]}
                        onChange={(e) => handleCheckboxChange(compositeKey, e.target.checked)}
                    />
                );
            }
        }))
    ];

    const handleSubmit = async () => {
        if (!roleId) return;
        setLoading(true);
        try {
            // Chỉ lấy danh sách ID của các quyền đang được tích (is_selected: true)
            const permissionIds: string[] = [];

            Object.keys(selectedPermissions).forEach(compositeKey => {
                if (selectedPermissions[compositeKey]) {
                    const parts = compositeKey.split('_');
                    const permissionId = parts.pop();
                    if (permissionId) {
                        // Thêm vào danh sách và loại bỏ trùng lặp nếu có
                        if (!permissionIds.includes(permissionId)) {
                            permissionIds.push(permissionId);
                        }
                    }
                }
            });

            const res = await syncRolePermissions(roleId, permissionIds);

            if (res.success) {
                showSuccess('Đồng bộ quyền thành công');
                onClose();
            } else {
                showError(res.error || 'Đồng bộ quyền thất bại');
            }
        } catch (error) {
            showError('Có lỗi xảy ra khi đồng bộ quyền');
        } finally {
            setLoading(false);
        }
    };

    return (
        <BaseModal
            title="Phân quyền"
            open={open}
            onClose={onClose}
            width={1500}
            bodyClassName="items-start"
            styles={{
                container: { padding: "15px 20px 30px 20px ", overflowY: 'hidden' }
            }}
        >
            <div className="w-full">
                <Spin spinning={loading}>

                    <OverlayScrollbarsComponent
                        defer
                        options={{
                            scrollbars: {
                                autoHide: 'leave',
                                autoHideDelay: 500,
                            },
                        }}
                        className="permission-scroll-container"
                        style={{ maxHeight: 'calc(100vh - 400px)', width: '100%' }}
                    >
                        <Table
                            columns={columns}
                            dataSource={getVisibleData()}
                            rowKey="menu_id"
                            pagination={false}
                            bordered
                            sticky
                            size="small"
                            className="permission-table"
                            rowClassName={(record) => record.level === 0 ? 'parent-row' : ''}
                            childrenColumnName="non_existent_children"// bỏ dấu + dư thừa của ant
                            style={{ minWidth: 1420 }}
                        />
                    </OverlayScrollbarsComponent>

                    <ModalActionButtons
                        onClose={onClose}
                        onSubmit={handleSubmit}
                        isSubmitting={loading}
                        cancelText="Quay lại"
                        submitText="Xác nhận"
                    />
                </Spin>
            </div>
        </BaseModal>
    );
}
