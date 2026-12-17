"use client";

import { useState } from "react";
import CustomTable from "@/components/ui/CustomTable";
import { getColumns, ActionItem } from "./ColumnTable";
import { Space, ConfigProvider } from "antd";
import SeachComponent from "@/components/ui/SeachComponent";
import ModalAddAction from "./ModalAddAction";
import { getActions, deleteAction } from "../actionsAction";
import ModalConfirmDelete from "@/components/ui/ModalConfirmDelete";
import { useToast } from "@/components/ui/Toast";
import { useTableQuery } from "@/hook/useTableQuery";
import ModalThemeProvider from "@/components/ui/ModalThemeProvider";
import ActionIcon from "@/components/ui/ActionIcon";

export default function ActionsTable() {
    const [selectedRowKeys, setSelectedRowKeys] = useState<React.Key[]>([]);
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [editingRecord, setEditingRecord] = useState<ActionItem | null>(null);
    const { showSuccess, showError } = useToast();

    const { data: rawData, total, refetch, onPageChange, onSearchChange, params } = useTableQuery<ActionItem>({
        queryKey: "system-actions",
        fetchFn: getActions,
        initialParams: { limit: 20 },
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
        title: "Thông báo",
        content: "",
        onConfirm: () => {},
        loading: false,
    });

    const openConfirmModal = (title: string, content: string, onConfirm: () => Promise<void> | void, onCancel?: () => void) => {
        setConfirmModal({
            open: true,
            title,
            content,
            onConfirm,
            onCancel,
            loading: false,
        });
    };

    const closeConfirmModal = () => {
        if (confirmModal.onCancel) {
            confirmModal.onCancel();
        }
        setConfirmModal((prev) => ({ ...prev, open: false }));
    };

    const handleConfirm = async () => {
        setConfirmModal((prev) => ({ ...prev, loading: true }));
        await confirmModal.onConfirm();
        setConfirmModal((prev) => ({ ...prev, loading: false }));
    };

    const handleEdit = (record: ActionItem) => {
        setEditingRecord(record);
        setIsModalOpen(true);
    };

    const onSelectChange = (newSelectedRowKeys: React.Key[]) => {
        setSelectedRowKeys(newSelectedRowKeys);
    };

    const handleDelete = (id: string) => {
        const item = rawData.find((a) => a.id === id);
        const name = item?.name || item?.code || "thao tác này";

        openConfirmModal(
            "Thông báo",
            `Bạn có chắc chắn muốn xóa "${name}" không?`,
            async () => {
                try {
                    const res = await deleteAction(id);
                    if (res.success) {
                        showSuccess("Xóa thao tác thành công");
                        refetch();
                        closeConfirmModal();
                    } else {
                        showError(res.error || "Có lỗi xảy ra khi xóa");
                    }
                } catch {
                    showError("Có lỗi xảy ra khi xóa");
                }
            }
        );
    };

    const handleBatchDelete = () => {
        if (selectedRowKeys.length === 0) return;

        openConfirmModal(
            "Thông báo",
            `Bạn có chắc chắn muốn xóa ${selectedRowKeys.length} thao tác đã chọn không?`,
            async () => {
                try {
                    await Promise.all(selectedRowKeys.map((id) => deleteAction(id as string)));
                    showSuccess(`Đã xóa thành công ${selectedRowKeys.length} thao tác`);
                    setSelectedRowKeys([]);
                    refetch();
                    closeConfirmModal();
                } catch {
                    showError("Có lỗi xảy ra khi xóa danh sách thao tác");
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
                            Quản lý thao tác (Actions)
                        </h2>
                        <p className="text-[#5F5D5D] !leading-none font-roboto font-regular leading-normal tracking-normal mt-[8px] lg:text-[14px] text-[12px] truncate ">
                            Đã chọn: {selectedRowKeys.length} mục
                        </p>
                    </div>
                    <ConfigProvider
                        theme={{
                            components: {
                                Input: {
                                    colorBorder: "#DADBDD",
                                    hoverBorderColor: "#DADBDD",
                                    activeBorderColor: "#DADBDD",
                                    activeShadow: "none",
                                },
                            },
                        }}
                    >
                        <Space style={{ gap: 15 }}>
                            <SeachComponent
                                value={params.search}
                                onValueChange={onSearchChange}
                            />
                            <ActionIcon
                                type="delete"
                                width={40}
                                height={40}
                                onClick={handleBatchDelete}
                                disabled={selectedRowKeys.length === 0}
                            />
                            <ActionIcon
                                type="create"
                                width={40}
                                height={40}
                                onClick={() => {
                                    setEditingRecord(null);
                                    setIsModalOpen(true);
                                }}
                            />
                        </Space>
                    </ConfigProvider>
                </div>

                <div className="w-full h-[1px] bg-gray-200 mb-[10px] mt-[5px] shrink-0"></div>
                <div className="flex-1 min-h-0">
                    <CustomTable
                        dataTable={rawData}
                        columns={getColumns(handleEdit, handleDelete)}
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

                <ModalAddAction
                    open={isModalOpen}
                    onClose={() => {
                        setIsModalOpen(false);
                        setEditingRecord(null);
                    }}
                    editingRecord={editingRecord || undefined}
                    onSuccess={refetch}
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
