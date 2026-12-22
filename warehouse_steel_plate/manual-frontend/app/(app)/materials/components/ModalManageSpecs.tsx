"use client";

import { useState } from "react";
import BaseModal from "@/components/ui/BaseModal";
import ModalActionButtons from "@/components/ui/ModalActionButtons";
import { Form, Input, InputNumber } from "antd";
import CustomTable from "@/components/ui/CustomTable";
import ActionIcon from "@/components/ui/ActionIcon";
import { ModalManageSpecsProps } from "@/types/material";
import { addMaterialSpecification, deleteMaterialSpecification } from "../materialAction";
import { useToast } from "@/components/ui/Toast";
import ModalConfirmDelete from "@/components/ui/ModalConfirmDelete";

export default function ModalManageSpecs({
    open,
    onClose,
    onSuccess,
    material,
    materialGrade,
}: ModalManageSpecsProps) {
    const [thickness, setThickness] = useState<number | null>(null);
    const [note, setNote] = useState("");
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [deleteModalOpen, setDeleteModalOpen] = useState(false);
    const [deletingSpecId, setDeletingSpecId] = useState<string | null>(null);
    const { showSuccess, showError } = useToast();

    if (!material) return null;

    const density = 7.85;
    const width = Number(material.width_mm || 0);
    const length = Number(material.length_mm || 0);

    const calculatedWeight = thickness
        ? ((thickness * width * length * density) / 1000000).toFixed(2)
        : null;

    const handleAddSpec = async () => {
        if (!thickness || thickness <= 0) {
            showError("Vui lòng nhập độ dày hợp lệ (> 0 mm)");
            return;
        }

        setIsSubmitting(true);
        try {
            const res = await addMaterialSpecification(material.id, {
                thickness_mm: thickness,
                note: note.trim() || undefined,
            });

            if (res.success) {
                showSuccess(`Đã thêm quy cách độ dày ${thickness}mm`);
                setThickness(null);
                setNote("");
                onSuccess();
            } else {
                showError(res.error || "Không thể thêm quy cách");
            }
        } catch {
            showError("Có lỗi xảy ra khi thêm quy cách");
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleDeleteClick = (specId: string) => {
        setDeletingSpecId(specId);
        setDeleteModalOpen(true);
    };

    const handleConfirmDelete = async () => {
        if (!deletingSpecId) return;
        try {
            const res = await deleteMaterialSpecification(material.id, deletingSpecId);
            if (res.success) {
                showSuccess("Đã xóa quy cách độ dày thành công");
                onSuccess();
            } else {
                showError(res.error || "Không thể xóa quy cách");
            }
        } catch {
            showError("Có lỗi xảy ra khi xóa quy cách");
        } finally {
            setDeleteModalOpen(false);
            setDeletingSpecId(null);
        }
    };

    const columns: any = [
        {
            title: 'STT',
            key: 'stt',
            width: 60,
            align: 'center',
            render: (_: any, __: any, idx: number) => idx + 1,
        },
        {
            title: 'Độ dày (T)',
            dataIndex: 'thickness_mm',
            key: 'thickness_mm',
            width: 130,
            align: 'center',
            render: (t: any) => (
                <span className="font-semibold text-blue-600 font-mono text-sm">
                    {t} mm
                </span>
            ),
        },
        {
            title: 'Trọng lượng chuẩn / tấm',
            key: 'weight',
            width: 180,
            align: 'center',
            render: (_: any, r: any) => {
                const wt = r.weight_kg_per_sheet || ((r.thickness_mm * width * length * density) / 1000000);
                return (
                    <span className="font-medium text-emerald-700">
                        {Number(wt).toFixed(2)} kg
                    </span>
                );
            },
        },
        {
            title: 'Ghi chú',
            dataIndex: 'note',
            key: 'note',
            align: 'center',
            render: (text: string) => text || '-',
        },
        {
            title: 'Hành động',
            key: 'action',
            width: 90,
            align: 'center',
            render: (_: any, r: any) => (
                <ActionIcon
                    type="delete-row"
                    title="Xóa quy cách"
                    onClick={() => handleDeleteClick(r.id)}
                />
            ),
        },
    ];

    return (
        <BaseModal
            open={open}
            onClose={onClose}
            title={`Cấu hình quy cách độ dày: ${material.code}`}
            width={760}
        >
            <div className="w-full flex flex-col space-y-4 pt-2">
                {/* Thông tin tấm tôn */}
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-sm flex flex-wrap gap-4 items-center justify-between">
                    <div>
                        <span className="text-gray-500">Kích thước: </span>
                        <strong className="text-gray-800">{width} × {length} mm</strong>
                    </div>
                    <div>
                        <span className="text-gray-500">Vật liệu: </span>
                        <strong className="text-blue-700">{materialGrade?.code || material.material_grade?.code || 'SS400'}</strong>
                    </div>
                </div>

                {/* Form thêm mới quy cách độ dày */}
                <div className="border border-dashed border-[#DADBDD] rounded-lg p-3 bg-white">
                    <p className="text-xs font-semibold text-gray-500 uppercase mb-2">Thêm mới độ dày</p>
                    <div className="flex flex-wrap items-center gap-3">
                        <InputNumber
                            min={0.1}
                            step={0.5}
                            precision={2}
                            placeholder="Độ dày (mm) *"
                            value={thickness}
                            onChange={(val) => setThickness(val)}
                            className="w-[140px] h-[38px] rounded-md flex items-center"
                        />
                        <Input
                            placeholder="Ghi chú (tùy chọn)..."
                            value={note}
                            onChange={(e) => setNote(e.target.value)}
                            className="flex-1 min-w-[180px] h-[38px] rounded-md"
                        />
                        {calculatedWeight && (
                            <span className="text-xs text-gray-500 bg-gray-100 px-2.5 py-2 rounded">
                                ≈ {calculatedWeight} kg/tấm
                            </span>
                        )}
                        <ActionIcon
                            type="create"
                            width={38}
                            height={38}
                            onClick={handleAddSpec}
                            title="Thêm độ dày"
                        />
                    </div>
                </div>

                {/* Danh sách độ dày hiện hành */}
                <div className="w-full">
                    <p className="text-xs font-semibold text-gray-500 uppercase mb-2">Danh sách độ dày đã thiết lập</p>
                    <CustomTable
                        dataTable={material.specifications || []}
                        columns={columns}
                        keyIndex="id"
                        pagination={false}
                    />
                </div>

                <div className="flex justify-end pt-2">
                    <ModalActionButtons
                        onClose={onClose}
                        isSubmitting={false}
                        cancelText="Đóng"
                        submitText=""
                    />
                </div>
            </div>

            <ModalConfirmDelete
                open={deleteModalOpen}
                onClose={() => setDeleteModalOpen(false)}
                onConfirm={handleConfirmDelete}
                title="Thông báo"
                content="Bạn có chắc chắn muốn xóa quy cách độ dày này?"
            />
        </BaseModal>
    );
}
