"use client";

import { useState } from "react";
import { Material, MaterialTableProps } from "@/types/material";
import CustomTable from "@/components/ui/CustomTable";
import { getMaterialColumns, ChildMaterialSpecsTable } from "./MaterialColumn";
import { Space, ConfigProvider, Select } from "antd";
import SeachComponent from "@/components/ui/SeachComponent";
import ModalAddMaterial from "./ModalAddMaterial";
import ModalConfirmDelete from "@/components/ui/ModalConfirmDelete";
import { useRouter } from "next/navigation";
import { deleteMaterial, getMaterials } from "../materialAction";
import ModalThemeProvider from "@/components/ui/ModalThemeProvider";
import { useToast } from "@/components/ui/Toast";
import ActionIcon from "@/components/ui/ActionIcon";
import { useTableQuery } from "@/hook/useTableQuery";

export default function MaterialTable({
    materialGrades = [],
    userPermissions = []
}: MaterialTableProps) {
    const [expandedRowKeys, setExpandedRowKeys] = useState<React.Key[]>([]);
    const [modalOpen, setModalOpen] = useState(false);
    const [editingRecord, setEditingRecord] = useState<Material | null>(null);

    const { data: rawData, total, refetch, onPageChange, onSearchChange, setParams, params } = useTableQuery<
        Material,
        { material_grade_id?: string }
    >({
        queryKey: 'materials',
        fetchFn: getMaterials,
        initialParams: { limit: 20, material_grade_id: undefined }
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
    const canCreate = normalizedPerms.includes('material:create') || normalizedPerms.length === 0;
    const canUpdate = normalizedPerms.includes('material:update') || normalizedPerms.length === 0;
    const canDelete = normalizedPerms.includes('material:delete') || normalizedPerms.length === 0;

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
            showError("Bạn không có quyền thêm mới quy cách tấm tôn");
            return;
        }
        setEditingRecord(null);
        setModalOpen(true);
    };

    const handleEditClick = (record: Material) => {
        if (!canUpdate) {
            showError("Bạn không có quyền chỉnh sửa quy cách tấm tôn");
            return;
        }
        setEditingRecord(record);
        setModalOpen(true);
    };

    const handleDeleteClick = (id: string) => {
        if (!canDelete) {
            showError("Bạn không có quyền xóa quy cách tấm tôn");
            return;
        }
        openConfirmModal(
            "Xác nhận xóa vật tư",
            "Bạn có chắc chắn muốn xóa vật tư này? Thao tác này sẽ xóa đồng thời các quy cách độ dày chưa sử dụng.",
            async () => {
                try {
                    const res = await deleteMaterial(id);
                    if (res.success) {
                        showSuccess("Xóa vật tư thành công");
                        refetch();
                        router.refresh();
                    } else {
                        showError(res.error || "Không thể xóa vật tư");
                    }
                } catch {
                    showError("Có lỗi xảy ra trong quá trình xóa");
                } finally {
                    closeConfirmModal();
                }
            }
        );
    };

    const handleGradeFilterChange = (gradeId?: string) => {
        setParams((prev) => ({
            ...prev,
            material_grade_id: !gradeId || gradeId === "all" ? undefined : gradeId,
            page: 1,
        }));
    };

    return (
        <ModalThemeProvider>
            <div className="flex flex-col h-full min-h-0">
                {/* Header thanh công cụ theo thiết kế */}
                <div className="flex justify-between items-center shrink-0">
                    <div className="min-w-0 flex-1 mr-2">
                        <h2 className="text-[#373838] font-roboto font-medium leading-none tracking-normal lg:text-[16px] text-[14px] truncate">
                            Quản lý vật tư
                        </h2>
                    </div>

                    <ConfigProvider
                        theme={{
                            components: {
                                Select: {
                                    colorBorder: '#DADBDD',
                                    hoverBorderColor: '#DADBDD',
                                    activeBorderColor: '#DADBDD',
                                    activeOutlineColor: 'transparent',
                                    borderRadius: 8,
                                },
                            },
                        }}
                    >
                        <Space style={{ gap: 15 }}>
                            {/* Ô tìm kiếm */}
                            <SeachComponent
                                value={params.search}
                                onValueChange={onSearchChange}
                            />

                            {/* Dropdown lọc Vật liệu */}
                            <Select
                                placeholder="Vật liệu"
                                // allowClear
                                value={params.material_grade_id || undefined}
                                onChange={handleGradeFilterChange}
                                className="!w-[160px] !h-[40px]"
                                style={{ height: '40px', fontSize: '16px' }}
                                options={[
                                    { label: "Tất cả", value: "all" },
                                    ...materialGrades.map((g) => ({
                                        label: g.code,
                                        value: g.id,
                                    })),
                                ]}
                                suffixIcon={<img src="/icon.svg/dow.svg" alt="down" />}
                            />

                            {/* Nút thêm mới vật tư (+) */}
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

                {/* Bảng danh sách vật tư */}
                <div className="flex-1 min-h-0">
                    <CustomTable
                        dataTable={rawData}
                        columns={getMaterialColumns(handleEditClick, handleDeleteClick, { canUpdate, canDelete })}
                        keyIndex="id"
                        pagination={{
                            current: params.page,
                            pageSize: params.limit,
                            total,
                            onChange: onPageChange,
                        }}
                        expandable={{
                            expandedRowKeys,
                            onExpandedRowsChange: (keys) => setExpandedRowKeys(keys as React.Key[]),
                            expandRowByClick: false,
                            rowExpandable: (record: Material) => !!record.specifications && record.specifications.length > 0,
                            expandIcon: ({ expanded, onExpand, record, expandable }) => {
                                if (!expandable) return <span style={{ width: 18, display: 'inline-block' }} />;
                                return expanded ? (
                                    <img
                                        src="/icon.svg/minus-square.svg"
                                        alt="Thu gọn"
                                        className="w-[18px] h-[18px] cursor-pointer inline-block select-none hover:opacity-80 transition-opacity"
                                        onClick={(e) => onExpand(record, e)}
                                    />
                                ) : (
                                    <img
                                        src="/icon.svg/add-square.svg"
                                        alt="Mở rộng"
                                        className="w-[18px] h-[18px] cursor-pointer inline-block select-none hover:opacity-80 transition-opacity"
                                        onClick={(e) => onExpand(record, e)}
                                    />
                                );
                            },
                            expandedRowRender: (record: Material) => (
                                <ChildMaterialSpecsTable
                                    specs={record.specifications}
                                    parentRecord={record}
                                    onViewDetail={handleEditClick}
                                    onDelete={handleDeleteClick}
                                />
                            ),
                            expandedRowClassName: () => "no-padding-expanded-row",
                        }}
                    />
                </div>

                <ModalAddMaterial
                    open={modalOpen}
                    onClose={() => {
                        setModalOpen(false);
                        setEditingRecord(null);
                    }}
                    onSuccess={refetch}
                    editingRecord={editingRecord}
                    materialGrades={materialGrades}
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
