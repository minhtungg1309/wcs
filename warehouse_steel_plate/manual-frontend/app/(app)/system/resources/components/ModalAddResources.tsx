"use client";

import { Input, Form } from "antd";
import BaseModal from "@/components/ui/BaseModal";
import ModalActionButtons from "@/components/ui/ModalActionButtons";
import { useState, useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import FormItemController from "@/components/ui/CustomController";
import { addResource, updateResource } from "../resourcesAction";
import { useToast } from "@/components/ui/Toast";

const schema = z.object({
    name: z.string().min(1, "Vui lòng nhập tên resource"),
    code: z.string().min(1, "Vui lòng nhập mã resource"),
    description: z.string().optional(),
});

type FormValues = z.infer<typeof schema>;

interface ModalAddResourcesProps {
    open: boolean;
    onClose: () => void;
    onSuccess?: () => void;
    onRefresh?: () => void;
    initialData?: any;
}

export default function ModalAddResources({ open, onClose, onSuccess, onRefresh, initialData }: ModalAddResourcesProps) {
    const [loading, setLoading] = useState(false);
    const { showSuccess, showError } = useToast();

    const isEdit = !!initialData;

    const { control, handleSubmit, reset, formState: { errors } } = useForm<FormValues>({
        resolver: zodResolver(schema),
        defaultValues: {
            name: "",
            code: "",
            description: "",
        }
    });

    useEffect(() => {
        if (open) {
            if (initialData) {
                reset({
                    name: initialData.name || "",
                    code: initialData.code || "",
                    description: initialData.description || "",
                });
            } else {
                reset({
                    name: "",
                    code: "",
                    description: "",
                });
            }
        }
    }, [open, reset, initialData]);

    const onSubmit = async (values: FormValues) => {
        setLoading(true);
        try {
            const res = isEdit
                ? await updateResource(initialData.id, values)
                : await addResource(values);

            if (res.success) {
                showSuccess(isEdit ? "Cập nhật resource thành công" : "Thêm mới resource thành công");
                if (onRefresh) onRefresh();
                if (onSuccess) onSuccess();
                onClose();
            } else {
                showError("Resources này đã tồn tại");
            }
        } catch (error: any) {
            showError("Có lỗi xảy ra, vui lòng thử lại");
            console.error(error);
        } finally {
            setLoading(false);
        }
    };

    const commonLabelCol = {
        md: { flex: '200px' },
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
        md: { flex: 'auto' },
        xs: { span: 24 },
        style: { paddingLeft: 0, maxWidth: '100%' }
    };

    return (
        <BaseModal
            title={isEdit ? "Chỉnh sửa Resource" : "Thêm mới Resource"}
            open={open}
            onClose={onClose}
            width={900}
        >
            <Form
                onFinish={handleSubmit(onSubmit)}
                className="flex flex-col items-center justify-center w-full max-w-full md:w-[720px]"
            >
                <FormItemController
                    control={control}
                    name="name"
                    label="Resource"
                    required
                    style={{ width: "100%", marginBottom: 20 }}
                    labelCol={commonLabelCol}
                    wrapperCol={commonWrapperCol}
                    render={(field) => (
                        <Input
                            {...field}
                            placeholder="Nhập Resource"
                            className="w-full h-[40px] rounded-md p-2"
                        />
                    )}
                />

                {!isEdit && (
                    <FormItemController
                        control={control}
                        name="code"
                        label="Code"
                        required
                        style={{ width: "100%", marginBottom: 20 }}
                        labelCol={commonLabelCol}
                        wrapperCol={commonWrapperCol}
                        render={(field) => (
                            <Input
                                {...field}
                                placeholder="Nhập Code"
                                className="w-full h-[40px] rounded-md p-2"
                            />
                        )}
                    />
                )}

                <FormItemController
                    control={control}
                    name="description"
                    label="Mô tả"
                    style={{ width: "100%", marginBottom: 20 }}
                    labelCol={commonLabelCol}
                    wrapperCol={{
                        md: { flex: '0 0 520px' },
                        xs: { span: 24 },
                        style: { paddingLeft: 0, maxWidth: '100%' }
                    }}
                    render={(field) => (
                        <Input
                            {...field}
                            placeholder="Nhập mô tả"
                            className="w-full h-[40px] rounded-md p-2"
                        />
                    )}
                />

                <ModalActionButtons
                    onClose={onClose}
                    isSubmitting={loading}
                    cancelText="Quay lại"
                    submitText="Lưu"
                />
            </Form>
        </BaseModal>
    );
}
