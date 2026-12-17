"use client";

import { useState } from "react";
import { TrayType, TrayTypeTableProps } from "@/types/tray";
import CustomTable from "@/components/ui/CustomTable";
import { getTrayTypeColumns } from "./TrayTypeColumn";
import { Space, ConfigProvider } from "antd";
import SeachComponent from "@/components/ui/SeachComponent";
import ModalAddTrayType from "./ModalAddTrayType";
import ModalConfirmDelete from "@/components/ui/ModalConfirmDelete";
import { useRouter } from "next/navigation";
import { deleteTrayType, getTrayTypes } from "../../trayAction";
import ModalThemeProvider from "@/components/ui/ModalThemeProvider";
import { useToast } from "@/components/ui/Toast";
import ActionIcon from "@/components/ui/ActionIcon";
import { useTableQuery } from "@/hook/useTableQuery";

export default function TrayTypeTable({ userPermissions = [] }: TrayTypeTableProps) {
    const [selectedRowKeys, setSelectedRowKeys] = useState<React.Key[]>([]);
    const [modalOpen, setModalOpen] = useState(false);
    const [editingRecord, setEditingRecord] = useState<TrayType | null>(null);

    const { data: rawData, total, refetch, onPageChange, onSearchChange, params } = useTableQuery<TrayType>({
        queryKey: 'tray-types',
        fetchFn: getTrayTypes,
        initialParams: { limit: 20 }
    });

    const [confirmModal, setConfirmModal] = useState<{
        open: boolean;
        title: string;
        content: string;
        onConfirm: () => Promise<void> | void;
        onCancel?: () => void;
        loading: boolean;
    }>({
        open: false,
        title: 'Thông báo',
        content: '',
        onConfirm: () => { },
        loading: false
    });

    const router = useRouter();
    const { showSuccess, showError } = useToast();

    const normalizedPerms = (userPermissions || []).map((p) => p.toLowerCase().trim());
    const canCreate = normalizedPerms.includes('tray_type:create') || normalizedPerms.length === 0;
    const canUpdate = normalizedPerms.includes('tray_type:update') || normalizedPerms.length === 0;
    const canDelete = normalizedPerms.includes('tray_type:delete') || normalizedPerms.length === 0;

    const onSelectChange = (newSelectedRowKeys: React.Key[]) => {
        setSelectedRowKeys(newSelectedRowKeys);
    };

    const openConfirmModal = (title: string, content: string, onConfirm: () => Promise<void> | void) => {
        setConfirmModal({
            open: true,
            title,
            content,
            onConfirm,
            loading: false
        });
    };

    const closeConfirmModal = () => {
        setConfirmModal(prev => ({ ...prev, open: false }));
    };

    const handleConfirm = async () => {
        setConfirmModal(prev => ({ ...prev, loading: true }));
        await confirmModal.onConfirm();
        setConfirmModal(prev => ({ ...prev, loading: false }));
    };

    const handleAddClick = () => {
        if (!canCreate) {
            showError("Bạn không có quyền thêm mới loại khay");
            return;
        }
        setEditingRecord(null);
        setModalOpen(true);
    };

    const handleEditClick = (record: TrayType) => {
        if (!canUpdate) {
            showError("Bạn không có quyền chỉnh sửa loại khay");
            return;
        }
        setEditingRecord(record);
        setModalOpen(true);
    };

    const handleDeleteClick = (id: string) => {
        if (!canDelete) {
            showError("Bạn không có quyền xóa loại khay");
            return;
        }

        const item = rawData.find(t => t.id === id);
        const code = item?.code || 'loại khay này';

        openConfirmModal(
            'Thông báo',
            `Bạn có chắc chắn muốn xóa loại khay "${code}" không?`,
            async () => {
                try {
                    const res = await deleteTrayType(id);
                    if (res.success) {
                        showSuccess("Xóa loại khay thành công");
                        refetch();
                        router.refresh();
                    } else {
                        showError(res.error || "Không thể xóa loại khay");
                    }
                } catch {
                    showError("Có lỗi xảy ra khi xóa loại khay");
                } finally {
                    closeConfirmModal();
                }
            }
        );
    };

    const handleBatchDelete = () => {
        if (!canDelete) {
            showError("Bạn không có quyền xóa loại khay");
            return;
        }
        if (selectedRowKeys.length === 0) return;

        openConfirmModal(
            'Thông báo',
            `Bạn có chắc chắn muốn xóa ${selectedRowKeys.length} loại khay đã chọn không?`,
            async () => {
                try {
                    let count = 0;
                    for (const id of selectedRowKeys) {
                        const res = await deleteTrayType(String(id));
                        if (res.success) count++;
                    }
                    showSuccess(`Đã xóa thành công ${count}/${selectedRowKeys.length} loại khay`);
                    setSelectedRowKeys([]);
                    refetch();
                    router.refresh();
                } catch {
                    showError("Có lỗi xảy ra trong quá trình xóa");
                } finally {
                    closeConfirmModal();
                }
            }
        );
    };

    return (
        <ModalThemeProvider>
            <div className="flex flex-col h-full min-h-0">
                <div className="flex justify-between items-start shrink-0">
                    <div className="min-w-0 flex-1 mr-2">
                        <h2 className="text-[#373838] font-roboto font-medium leading-none tracking-normal lg:text-[16px] text-[14px] truncate">
                            Danh mục Loại khay (Tray Types)
                        </h2>
                        <p className="text-[#5F5D5D] !leading-none font-roboto font-normal leading-normal tracking-normal mt-[8px] lg:text-[14px] text-[12px] truncate">
                            Đã chọn: {selectedRowKeys.length} mục
                        </p>
                    </div>

                    <ConfigProvider
                        theme={{
                            components: {
                                Input: {
                                    colorBorder: '#DADBDD',
                                    hoverBorderColor: '#DADBDD',
                                    activeBorderColor: '#DADBDD',
                                    activeShadow: 'none',
                                }
                            }
                        }}
                    >
                        <Space style={{ gap: 15 }}>
                            <SeachComponent
                                placeholder="Tìm kiếm theo mã, tên loại khay..."
                                value={params.search}
                                onValueChange={onSearchChange}
                            />

                            <ActionIcon
                                type="delete"
                                width={40}
                                height={40}
                                onClick={handleBatchDelete}
                                disabled={selectedRowKeys.length === 0 || !canDelete}
                            />

                            <ActionIcon
                                type="create"
                                width={40}
                                height={40}
                                onClick={handleAddClick}
                                disabled={!canCreate}
                            />
                        </Space>
                    </ConfigProvider>
                </div>

                <div className="w-full h-[1px] bg-gray-200 mb-[10px] mt-[5px] shrink-0"></div>

                <div className="flex-1 min-h-0">
                    <CustomTable
                        dataTable={rawData}
                        columns={getTrayTypeColumns(handleEditClick, handleDeleteClick, { canUpdate, canDelete })}
                        keyIndex="id"
                        pagination={{
                            current: params.page,
                            pageSize: params.limit,
                            total,
                            onChange: onPageChange,
                        }}
                        rowSelection={{
                            selectedRowKeys,
                            onChange: onSelectChange,
                            columnWidth: 46,
                        }}
                    />
                </div>

                <ModalAddTrayType
                    open={modalOpen}
                    onClose={() => {
                        setModalOpen(false);
                        setEditingRecord(null);
                    }}
                    onSuccess={refetch}
                    editingRecord={editingRecord}
                />

                <ModalConfirmDelete
                    open={confirmModal.open}
                    onClose={closeConfirmModal}
                    onConfirm={handleConfirm}
                    title={confirmModal.title}
                    content={confirmModal.content}
                    loading={confirmModal.loading}
                />
            </div>
        </ModalThemeProvider>
    );
}
