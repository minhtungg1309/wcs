"use client";

import { Input, Form } from "antd";
import BaseModal from "@/components/ui/BaseModal";
import ModalActionButtons from "@/components/ui/ModalActionButtons";
import FormItemController from "@/components/ui/CustomController";
import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { addRole, updateRole } from "../roleAction";
import { RoleAddParams } from "@/types/role";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import z from "zod";
import { useToast } from "@/components/ui/Toast";

const schema = z.object({
    code: z.string().trim().optional(),
    name: z.string().min(1, "Vui lòng nhập tên vai trò hợp lệ (không để trống)!").trim(),
    description: z.string().optional(),
});

interface ModalAddRoleProps {
    open: boolean;
    onClose: () => void;
    onSuccess?: () => void;
    roleOptions?: { label: string, value: string }[];
    editingRecord?: any;
}

export default function ModalAddRole({ open, onClose, onSuccess, roleOptions, editingRecord }: ModalAddRoleProps) {
    const isEditMode = !!editingRecord?.id;
    const [isSubmitting, setIsSubmitting] = useState(false);
    const { showSuccess, showError } = useToast();
    const router = useRouter();

    const { control, handleSubmit, reset, formState: { isDirty } } = useForm({
        resolver: zodResolver(schema),
        defaultValues: {
            code: "",
            name: "",
            description: "",
        }
    });

    useEffect(() => {
        if (open) {
            if (editingRecord) {
                reset({
                    code: editingRecord.code ?? "",
                    name: editingRecord.name ?? "",
                    description: editingRecord.description ?? "",
                });
            } else {
                reset({ code: "", name: "", description: "" });
            }
        } else {
            reset({ code: "", name: "", description: "" });
        }
    }, [open, editingRecord, reset]);

    const handleCancel = () => {
        reset();
        onClose();
    };

    const handleSubmitForm = async (data: any) => {
        setIsSubmitting(true);
        try {
            if (isEditMode) {
                // Edit mode
                const response = await updateRole(editingRecord.id, {
                    code: data.code?.trim() || undefined,
                    name: data.name,
                    description: data.description?.trim(),
                });

                if (response.success) {
                    showSuccess("Cập nhật vai trò thành công");
                    reset();
                    if (onSuccess) onSuccess();
                    onClose();
                    router.refresh();
                } else {
                    showError(response.error || "Có lỗi xảy ra khi cập nhật");
                }
            } else {
                // Add mode
                const newName = data.name;
                const newCode = data.code?.trim().toUpperCase();

                const isDuplicate = roleOptions?.some(opt =>
                    opt.value.trim().toLowerCase() === newName.toLowerCase()
                );

                if (isDuplicate) {
                    showError("Vai trò này đã tồn tại!");
                    setIsSubmitting(false);
                    return;
                }

                const payload: RoleAddParams = {
                    code: newCode || undefined,
                    name: newName,
                    description: data.description?.trim(),
                };

                const response = await addRole(payload);

                if (response.success) {
                    showSuccess("Thêm mới vai trò thành công");
                    reset();
                    if (onSuccess) onSuccess();
                    onClose();
                    router.refresh();
                } else {
                    showError(response.error || "Có lỗi xảy ra khi thêm mới");
                }
            }
        } catch (error) {
            console.error("Submission failed:", error);
        } finally {
            setIsSubmitting(false);
        }
    };

    const commonLabelCol = {
        md: { flex: '160px' },
        xs: { span: 24 },
        style: {
            height: 40,
            fontSize: 14,
            fontWeight: 400,
            textAlign: "left" as const,
            display: "flex",
            alignItems: "center",
            color: "#404040",
        }
    };

    const commonWrapperCol = {
        md: { flex: '1' },
        xs: { span: 24 },
        style: { paddingLeft: 0, maxWidth: '100%' }
    };

    return (
        <BaseModal
            title={isEditMode ? "Chỉnh sửa vai trò" : "Thêm mới vai trò"}
            open={open}
            onClose={handleCancel}
            width={800}
        >
            <div className="px-4 w-full flex items-center justify-center">
                <Form onFinish={handleSubmit(handleSubmitForm)} className="flex flex-col items-center justify-center w-full max-w-full md:w-[680px]">

                        <FormItemController
                            name="code"
                            label="Mã vai trò"
                            style={{ width: "100%", }}
                            control={control}
                            wrapperCol={commonWrapperCol}
                            labelCol={commonLabelCol}
                            render={(field) => (
                                <Input
                                    {...field}
                                    placeholder="Nhập mã vai trò (VD: ADMIN, MANAGER, OPERATOR)"
                                    className="w-full h-[40px] rounded-md p-2"
                                />
                            )}
                        />

                        <FormItemController
                            name="name"
                            label="Tên vai trò"
                            style={{ width: "100%", }}
                            control={control}
                            required
                            wrapperCol={commonWrapperCol}
                            labelCol={commonLabelCol}
                            render={(field) => (
                                <Input
                                    {...field}
                                    placeholder="Nhập tên vai trò (VD: Quản trị viên, Quản lý kho)"
                                    className="w-full h-[40px] rounded-md p-2"
                                />
                            )}
                        />

                        <FormItemController
                            name="description"
                            label="Mô tả"
                            style={{ width: "100%", marginBottom: 30 }}
                            control={control}
                            wrapperCol={commonWrapperCol}
                            labelCol={commonLabelCol}
                            render={(field) => (
                                <Input
                                    {...field}
                                    placeholder="Nhập mô tả"
                                    className="w-full h-[40px] rounded-md p-2"
                                />
                            )}
                        />

                        <ModalActionButtons
                            onClose={handleCancel}
                            isSubmitting={isSubmitting}
                            cancelText="Quay lại"
                            submitText="Lưu"
                        />
                    </Form>
                </div>
        </BaseModal>
    );
}
