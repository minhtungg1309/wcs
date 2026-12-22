"use client";

import { useEffect, useState } from "react";
import { Form, Input } from "antd";
import { useForm } from "react-hook-form";
import z from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import BaseModal from "@/components/ui/BaseModal";
import ModalActionButtons from "@/components/ui/ModalActionButtons";
import FormItemController from "@/components/ui/CustomController";
import { addAction, updateAction } from "../actionsAction";
import { useToast } from "@/components/ui/Toast";

const schema = z.object({
    code: z
        .string()
        .trim()
        .min(1, "Mã thao tác không được để trống")
        .regex(/^[a-zA-Z0-9_]+$/, "Mã thao tác chỉ gồm chữ cái, chữ số và dấu gạch dưới (_)"),
    name: z.string().trim().min(1, "Tên thao tác không được để trống"),
});

type FormValues = z.infer<typeof schema>;

interface ModalAddActionProps {
    open: boolean;
    onClose: () => void;
    onSuccess?: () => void;
    editingRecord?: any;
}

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

export default function ModalAddAction({
    open,
    onClose,
    onSuccess,
    editingRecord,
}: ModalAddActionProps) {
    const [isSubmitting, setIsSubmitting] = useState(false);
    const { showSuccess, showError } = useToast();

    const {
        control,
        handleSubmit,
        reset,
        formState: { isDirty },
    } = useForm<FormValues>({
        resolver: zodResolver(schema),
        mode: "onChange",
        defaultValues: {
            code: "",
            name: "",
        },
    });

    useEffect(() => {
        if (editingRecord && open) {
            reset({
                code: editingRecord.code ?? "",
                name: editingRecord.name ?? "",
            });
        } else if (!open) {
            reset({ code: "", name: "" });
        }
    }, [editingRecord, open, reset]);

    const handleSubmitForm = async (values: FormValues) => {
        setIsSubmitting(true);
        try {
            const payload = {
                code: values.code.trim().toUpperCase(),
                name: values.name.trim(),
            };

            let res;
            if (editingRecord?.id) {
                res = await updateAction(editingRecord.id, payload);
            } else {
                res = await addAction(payload);
            }

            if (res.success) {
                showSuccess(editingRecord ? "Cập nhật thao tác thành công" : "Thêm thao tác thành công");
                onSuccess?.();
                onClose();
            } else {
                showError(res.error || "Có lỗi xảy ra");
            }
        } catch {
            showError("Có lỗi xảy ra khi lưu");
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <BaseModal
            title={editingRecord?.id ? "Chỉnh sửa thao tác" : "Thêm mới thao tác"}
            open={open}
            onClose={onClose}
            width={900}
        >
            <Form
                onFinish={handleSubmit(handleSubmitForm)}
                className="flex flex-col items-center justify-center w-full max-w-full md:w-[720px]"
            >
                <FormItemController
                    name="code"
                    label="Mã thao tác"
                    style={{ width: "100%", marginBottom: 20 }}
                    control={control}
                    required
                    wrapperCol={commonWrapperCol}
                    labelCol={commonLabelCol}
                    render={(field) => (
                        <Input
                            {...field}
                            aria-label="Mã thao tác"
                            className="w-full h-[40px] rounded-md p-2"
                            placeholder="Ví dụ: READ, CREATE, UPDATE, DELETE"
                            disabled={!!editingRecord?.id}
                        />
                    )}
                />

                <FormItemController
                    name="name"
                    label="Tên thao tác"
                    style={{ width: "100%", marginBottom: 20 }}
                    control={control}
                    required
                    wrapperCol={commonWrapperCol}
                    labelCol={commonLabelCol}
                    render={(field) => (
                        <Input
                            {...field}
                            aria-label="Tên thao tác"
                            className="w-full h-[40px] rounded-md p-2"
                            placeholder="Ví dụ: Xem, Thêm mới, Chỉnh sửa, Xóa"
                        />
                    )}
                />

                <ModalActionButtons
                    onClose={onClose}
                    isSubmitting={isSubmitting}
                    cancelText="Quay lại"
                    submitText="Lưu"
                    disabledSubmit={!isDirty && !!editingRecord?.id}
                />
            </Form>
        </BaseModal>
    );
}
