"use client";

import FormItemController from "@/components/ui/CustomController";
import BaseModal from "@/components/ui/BaseModal";
import ModalActionButtons from "@/components/ui/ModalActionButtons";
import { Form, Input } from "antd";
import { useForm } from "react-hook-form";
import { useEffect, useState } from "react";
import z from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { ModalAddMaterialGradeProps } from "@/types/material-grade";
import { createMaterialGrade, updateMaterialGrade } from "../../materialAction";
import { useToast } from "@/components/ui/Toast";
import { useRouter } from "next/navigation";

const schema = z.object({
    code: z.string().trim().min(1, "Mã vật liệu không được để trống"),
    name: z.string().trim().min(1, "Tên vật liệu không được để trống"),
    description: z.string().trim().optional(),
});

type FormSchema = z.infer<typeof schema>;

export default function ModalAddMaterialGrade({
    open,
    onClose,
    onSuccess,
    editingRecord,
}: ModalAddMaterialGradeProps) {
    const [isSubmitting, setIsSubmitting] = useState(false);
    const { showSuccess, showError } = useToast();
    const router = useRouter();

    const {
        control,
        handleSubmit,
        reset,
        formState: { isDirty },
    } = useForm<any>({
        resolver: zodResolver(schema),
        mode: "onChange",
        defaultValues: {
            code: "",
            name: "",
            description: "",
        },
    });

    // Chỉ cho phép submit khi có thay đổi dữ liệu (nếu đang sửa) hoặc form hợp lệ (khi thêm mới)
    const canSubmit = editingRecord?.id ? isDirty : true;

    useEffect(() => {
        if (editingRecord && open) {
            reset({
                code: editingRecord.code ?? "",
                name: editingRecord.name ?? "",
                description: editingRecord.description ?? "",
            });
        } else if (!open) {
            reset({
                code: "",
                name: "",
                description: "",
            });
        }
    }, [editingRecord, open, reset]);

    const handleSubmitForm = async (values: FormSchema) => {
        setIsSubmitting(true);
        try {
            const payload = {
                code: values.code.trim().toUpperCase(),
                name: values.name.trim(),
                description: values.description?.trim() || undefined,
            };

            let response;
            if (editingRecord?.id) {
                response = await updateMaterialGrade(editingRecord.id, payload);
            } else {
                response = await createMaterialGrade(payload);
            }

            if (response.success) {
                showSuccess(
                    editingRecord?.id
                        ? "Cập nhật vật liệu thành công"
                        : "Thêm mới vật liệu thành công"
                );
                reset({
                    code: "",
                    name: "",
                    description: "",
                });
                onClose();
                onSuccess?.();
                router.refresh();
            } else {
                showError(
                    response.error ||
                    (editingRecord?.id
                        ? "Có lỗi xảy ra khi cập nhật"
                        : "Có lỗi xảy ra khi thêm mới")
                );
            }
        } catch (error: any) {
            console.error("Error:", error);
            showError("Đã xảy ra lỗi không xác định");
        } finally {
            setIsSubmitting(false);
        }
    };

    const commonLabelCol = {
        md: { flex: "200px" },
        xs: { span: 24 },
        style: {
            height: 40,
            fontSize: 14,
            fontWeight: 400,
            textAlign: "left" as const,
            display: "flex",
            alignItems: "center",
            color: "#404040",
        },
    };

    const commonWrapperCol = {
        md: { flex: "auto" },
        xs: { span: 24 },
        style: { paddingLeft: 0, maxWidth: "100%" },
    };

    return (
        <BaseModal
            title={!!editingRecord?.id ? "Chỉnh sửa vật liệu" : "Thêm mới vật liệu"}
            open={open}
            onClose={onClose}
            width={1000}
        >
            <Form
                onFinish={handleSubmit(handleSubmitForm)}
                className="flex flex-col items-center justify-center w-full max-w-full md:w-[720px]"
            >
                {/* Mã vật liệu */}
                <FormItemController
                    name="code"
                    label="Mã vật liệu"
                    style={{ width: "100%", marginBottom: 20 }}
                    control={control}
                    required
                    wrapperCol={commonWrapperCol}
                    labelCol={commonLabelCol}
                    render={(field) => (
                        <Input
                            {...field}
                            value={field.value}
                            onChange={(e) => field.onChange(e.target.value.toUpperCase())}
                            // disabled={!!editingRecord?.id}
                            aria-label="Mã vật liệu"
                            className="w-full h-[40px] rounded-md p-2 uppercase"
                            placeholder="Nhập mã vật liệu (VD: SAPH440 PO, SS400...)"
                        />
                    )}
                />

                {/* Tên vật liệu */}
                <FormItemController
                    name="name"
                    label="Tên vật liệu"
                    style={{ width: "100%", marginBottom: 20 }}
                    control={control}
                    required
                    wrapperCol={commonWrapperCol}
                    labelCol={commonLabelCol}
                    render={(field) => (
                        <Input
                            {...field}
                            aria-label="Tên vật liệu"
                            className="w-full h-[40px] rounded-md p-2"
                            placeholder="Nhập tên vật liệu"
                        />
                    )}
                />

                {/* Mô tả */}
                <FormItemController
                    name="description"
                    label="Mô tả"
                    style={{ width: "100%", marginBottom: 20 }}
                    control={control}
                    wrapperCol={commonWrapperCol}
                    labelCol={commonLabelCol}
                    render={(field) => (
                        <Input.TextArea
                            {...field}
                            rows={3}
                            aria-label="Mô tả"
                            className="w-full rounded-md p-2"
                            placeholder="Nhập mô tả vật liệu..."
                        />
                    )}
                />

                {/* Nút hành động */}
                <ModalActionButtons
                    onClose={onClose}
                    isSubmitting={isSubmitting}
                    disabledSubmit={editingRecord?.id ? !canSubmit : false}
                    cancelText="Quay lại"
                    submitText="Lưu"
                />
            </Form>
        </BaseModal>
    );
}
