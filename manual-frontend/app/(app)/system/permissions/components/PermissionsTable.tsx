"use client";

import { useState } from "react";
import CustomTable from "@/components/ui/CustomTable";
import { getColumns, PermissionItem } from "./ColumnTable";
import { Space, ConfigProvider, Select } from "antd";
import SeachComponent from "@/components/ui/SeachComponent";
import ModalAddPermission from "./ModalAddPermission";
import { getSystemPermissions, deleteSystemPermission } from "../permissionsAction";
import ModalConfirmDelete from "@/components/ui/ModalConfirmDelete";
import { useToast } from "@/components/ui/Toast";
import { useTableQuery } from "@/hook/useTableQuery";
import ModalThemeProvider from "@/components/ui/ModalThemeProvider";
import ActionIcon from "@/components/ui/ActionIcon";

interface PermissionsTableProps {
    resourceOptions?: { label: string; value: string; code: string; name: string }[];
    actionOptions?: { label: string; value: string; code: string; name: string }[];
}

export default function PermissionsTable({
    resourceOptions = [],
    actionOptions = [],
}: PermissionsTableProps) {
    const [selectedRowKeys, setSelectedRowKeys] = useState<React.Key[]>([]);
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [editingRecord, setEditingRecord] = useState<PermissionItem | null>(null);
    const [selectedResourceFilter, setSelectedResourceFilter] = useState<string | undefined>(undefined);
    const { showSuccess, showError } = useToast();

    const { data: rawData, total, refetch, onPageChange, onSearchChange, params } = useTableQuery<PermissionItem>({
        queryKey: "system-permissions",
        fetchFn: getSystemPermissions,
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
        onConfirm: () => { },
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

    const handleEdit = (record: PermissionItem) => {
        setEditingRecord(record);
        setIsModalOpen(true);
    };

    const onSelectChange = (newSelectedRowKeys: React.Key[]) => {
        setSelectedRowKeys(newSelectedRowKeys);
    };

    const handleDelete = (id: string) => {
        const item = rawData.find((a) => a.id === id);
        const name = item?.code || "quyền này";

        openConfirmModal(
            "Thông báo",
            `Bạn có chắc chắn muốn xóa "${name}" không?`,
            async () => {
                try {
                    const res = await deleteSystemPermission(id);
                    if (res.success) {
                        showSuccess("Xóa quyền thành công");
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
            `Bạn có chắc chắn muốn xóa ${selectedRowKeys.length} quyền đã chọn không?`,
            async () => {
                try {
                    await Promise.all(selectedRowKeys.map((id) => deleteSystemPermission(id as string)));
                    showSuccess(`Đã xóa thành công ${selectedRowKeys.length} quyền`);
                    setSelectedRowKeys([]);
                    refetch();
                    closeConfirmModal();
                } catch {
                    showError("Có lỗi xảy ra khi xóa danh sách quyền");
                }
            }
        );
    };

    const filteredData = rawData.filter((item) => {
        const q = (params.search || "").toLowerCase();
        const matchesSearch =
            (item.code || "").toLowerCase().includes(q) ||
            (item.resource?.name || "").toLowerCase().includes(q) ||
            (item.action?.name || "").toLowerCase().includes(q);

        if (!selectedResourceFilter || selectedResourceFilter === "all") return matchesSearch;
        return matchesSearch && item.resource_id === selectedResourceFilter;
    });

    return (
        <ModalThemeProvider>
            <div className="flex flex-col h-full min-h-0">
                <div className="flex justify-between items-start shrink-0">
                    <div className="min-w-0 flex-1 mr-2">
                        <h2 className="text-[#373838] font-roboto font-medium leading-none tracking-normal lg:text-[16px] text-[14px] truncate">
                            Quản lý quyền hạn (Permissions)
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
                                Select: {
                                    colorBorder: "#DADBDD",
                                    hoverBorderColor: "#DADBDD",
                                    activeBorderColor: "#DADBDD",
                                },
                            },
                        }}
                    >
                        <Space style={{ gap: 15 }}>
                            <SeachComponent
                                value={params.search}
                                onValueChange={onSearchChange}
                            />
                            {/* <Select
                                placeholder="Tài nguyên"
                                suffixIcon={
                                    <svg width="17.33" height="8.6" viewBox="0 0 17.33 8.6" fill="none" xmlns="http://www.w3.org/2000/svg" style={{ color: "#bfbfbf" }}>
                                        <path d="M1 1L8.665 7L16.33 1" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                                    </svg>
                                }
                                className="lg:!w-[160px] !w-[110px] h-[40px] text-[16px] font-roboto font-normal !hidden !lg:block"
                                style={{ height: "40px", width: "160px", fontFamily: "Roboto", fontSize: "16px" }}
                                value={selectedResourceFilter}
                                onChange={(val) => setSelectedResourceFilter(val)}
                                options={[
                                    { label: "Tất cả tài nguyên", value: "all" },
                                    ...resourceOptions.map((r) => ({ label: r.name, value: r.value })),
                                ]}
                            /> */}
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
                        dataTable={filteredData}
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

                <ModalAddPermission
                    open={isModalOpen}
                    onClose={() => {
                        setIsModalOpen(false);
                        setEditingRecord(null);
                    }}
                    resourceOptions={resourceOptions}
                    actionOptions={actionOptions}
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
