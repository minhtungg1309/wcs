"use client";

import { useEffect, useState } from "react";
import { Form, Input, Select } from "antd";
import { useForm } from "react-hook-form";
import z from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import BaseModal from "@/components/ui/BaseModal";
import ModalActionButtons from "@/components/ui/ModalActionButtons";
import FormItemController from "@/components/ui/CustomController";
import { addSystemPermission, updateSystemPermission } from "../permissionsAction";
import { useToast } from "@/components/ui/Toast";

const schema = z.object({
    resource_id: z.string().trim().min(1, "Tài nguyên không được để trống"),
    action_id: z.string().trim().min(1, "Thao tác không được để trống"),
    code: z.string().trim().min(1, "Mã quyền không được để trống"),
});

type FormValues = z.infer<typeof schema>;

interface ModalAddPermissionProps {
    open: boolean;
    onClose: () => void;
    onSuccess?: () => void;
    resourceOptions?: { label: string; value: string; code: string; name: string }[];
    actionOptions?: { label: string; value: string; code: string; name: string }[];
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

export default function ModalAddPermission({
    open,
    onClose,
    onSuccess,
    resourceOptions = [],
    actionOptions = [],
    editingRecord,
}: ModalAddPermissionProps) {
    const [isSubmitting, setIsSubmitting] = useState(false);
    const { showSuccess, showError } = useToast();

    const {
        control,
        handleSubmit,
        reset,
        setValue,
        watch,
        formState: { isDirty },
    } = useForm<FormValues>({
        resolver: zodResolver(schema),
        mode: "onChange",
        defaultValues: {
            resource_id: "",
            action_id: "",
            code: "",
        },
    });

    const watchResource = watch("resource_id");
    const watchAction = watch("action_id");

    useEffect(() => {
        if (!editingRecord && watchResource && watchAction) {
            const resItem = resourceOptions.find((r) => r.value === watchResource);
            const actItem = actionOptions.find((a) => a.value === watchAction);
            if (resItem && actItem) {
                const resCode = (resItem.code || resItem.name || "").toUpperCase().trim().replace(/\s+/g, "_");
                const actCode = (actItem.code || actItem.name || "").toUpperCase().trim().replace(/\s+/g, "_");
                setValue("code", `${resCode}:${actCode}`, { shouldValidate: true, shouldDirty: true });
            }
        }
    }, [watchResource, watchAction, editingRecord, resourceOptions, actionOptions, setValue]);

    useEffect(() => {
        if (editingRecord && open) {
            reset({
                resource_id: editingRecord.resource_id ?? "",
                action_id: editingRecord.action_id ?? "",
                code: editingRecord.code ?? "",
            });
        } else if (!open) {
            reset({ resource_id: "", action_id: "", code: "" });
        }
    }, [editingRecord, open, reset]);

    const handleSubmitForm = async (values: FormValues) => {
        setIsSubmitting(true);
        try {
            const payload = {
                resource_id: values.resource_id,
                action_id: values.action_id,
                code: values.code.trim(),
            };

            let res;
            if (editingRecord?.id) {
                res = await updateSystemPermission(editingRecord.id, payload);
            } else {
                res = await addSystemPermission(payload);
            }

            if (res.success) {
                showSuccess(editingRecord ? "Cập nhật quyền thành công" : "Thêm quyền thành công");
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
            title={editingRecord?.id ? "Chỉnh sửa quyền" : "Thêm mới quyền"}
            open={open}
            onClose={onClose}
            width={1000}
        >
            <Form
                onFinish={handleSubmit(handleSubmitForm)}
                className="flex flex-col items-center justify-center w-full max-w-full md:w-[720px]"
            >
                <FormItemController
                    name="resource_id"
                    label="Tài nguyên"
                    style={{ width: "100%", marginBottom: 20 }}
                    control={control}
                    required
                    wrapperCol={commonWrapperCol}
                    labelCol={commonLabelCol}
                    render={(field) => (
                        <Select
                            {...field}
                            value={field.value || undefined}
                            style={{ height: 40 }}
                            placeholder="Chọn tài nguyên"
                            showSearch
                            optionFilterProp="label"
                            options={resourceOptions}
                            className="w-full rounded-md"
                            suffixIcon={<img src="/icon.svg/dow.svg" alt="down" />}
                            onChange={(val) => {
                                field.onChange(val);
                            }}
                        />
                    )}
                />

                <FormItemController
                    name="action_id"
                    label="Thao tác"
                    style={{ width: "100%", marginBottom: 20 }}
                    control={control}
                    required
                    wrapperCol={commonWrapperCol}
                    labelCol={commonLabelCol}
                    render={(field) => (
                        <Select
                            {...field}
                            value={field.value || undefined}
                            style={{ height: 40 }}
                            placeholder="Chọn thao tác"
                            showSearch
                            optionFilterProp="label"
                            options={actionOptions}
                            className="w-full rounded-md"
                            suffixIcon={<img src="/icon.svg/dow.svg" alt="down" />}
                            onChange={(val) => {
                                field.onChange(val);
                            }}
                        />
                    )}
                />

                <FormItemController
                    name="code"
                    label="Mã quyền"
                    style={{ width: "100%", marginBottom: 20 }}
                    control={control}
                    required
                    wrapperCol={commonWrapperCol}
                    labelCol={commonLabelCol}
                    render={(field) => (
                        <Input
                            {...field}
                            aria-label="Mã quyền"
                            className="w-full h-[40px] rounded-md p-2"
                            placeholder="Ví dụ: MATERIAL:READ"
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
