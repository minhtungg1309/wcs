"use client";

import { Select, Form, Checkbox } from "antd";
import BaseModal from "@/components/ui/BaseModal";
import ModalActionButtons from "@/components/ui/ModalActionButtons";
import FormItemController from "@/components/ui/CustomController";
import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { getWarehouses, updateAccountWarehouses } from "../accountAction";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import z from "zod";
import { useToast } from "@/components/ui/Toast";

const schema = z.object({
    warehouse_ids: z.array(z.string()).optional().default([]),
    is_all_warehouses: z.boolean().optional().default(false),
});

const EMPTY_FORM = { warehouse_ids: [] as string[], is_all_warehouses: false };

interface ModalConfigWarehouseProps {
    open: boolean;
    onClose: () => void;
    record?: any;
    onSuccess?: () => void;
}

export default function ModalConfigWarehouse({ open, onClose, record, onSuccess }: ModalConfigWarehouseProps) {
    const [warehouses, setWarehouses] = useState<{ label: string; value: string }[]>([]);
    const [loading, setLoading] = useState(false);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const { showSuccess, showError } = useToast();
    const router = useRouter();

    const { control, handleSubmit, reset, formState: { isDirty } } = useForm({
        resolver: zodResolver(schema),
        defaultValues: EMPTY_FORM,
    });
    const isAllWarehouses = useWatch({ control, name: "is_all_warehouses" });

    useEffect(() => {
        if (open) {
            const fetchWarehouses = async () => {
                setLoading(true);
                try {
                    const res: any = await getWarehouses();
                    const list = Array.isArray(res)
                        ? res
                        : (res?.elements || res?.rows || res?.data || []);
                    const options = list.map((w: any) => ({
                        label: w.name,
                        value: w.id,
                    }));
                    setWarehouses(options);
                } catch (err) {
                    console.error("Failed to load warehouses", err);
                } finally {
                    setLoading(false);
                }
            };
            fetchWarehouses();

            if (record) {
                reset({
                    warehouse_ids: record.warehouse_ids || [],
                    is_all_warehouses: record.is_all_warehouses === true,
                });
            } else {
                reset(EMPTY_FORM);
            }
        } else {
            reset(EMPTY_FORM);
        }
    }, [open, record, reset]);

    const handleCancel = () => {
        reset();
        onClose();
    };

    const handleSubmitForm = async (data: any) => {
        if (!record?.id) return;
        setIsSubmitting(true);
        try {
            const response = await updateAccountWarehouses(
                record.id,
                data.warehouse_ids || [],
                data.is_all_warehouses === true,
            );

            if (response.success) {
                showSuccess("Cấu hình kho sử dụng thành công");
                setTimeout(() => {
                    onClose();
                    onSuccess?.();
                    router.refresh();
                }, 800);
            } else {
                showError(response.error || "Có lỗi xảy ra khi cập nhật kho");
            }
        } catch (error) {
            console.error("Submission failed:", error);
        } finally {
            setIsSubmitting(false);
        }
    };

    const commonLabelCol = {
        md: { flex: '110px' },
        xs: { span: 24 },
        style: {
            height: 40,
            fontSize: 14,
            fontWeight: 500,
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
            title="Cấu hình kho sử dụng"
            open={open}
            onClose={handleCancel}
            width={800}
        >
            <div className="w-full  flex flex-col items-center">
                <Form onFinish={handleSubmit(handleSubmitForm)} className="w-full max-w-full md:w-[630px] flex flex-col items-center">


                    <FormItemController
                        name="warehouse_ids"
                        label="Kho"
                        style={{ width: '100%' }}
                        control={control}
                        wrapperCol={commonWrapperCol}
                        labelCol={commonLabelCol}
                        render={(field) => (
                            <Select
                                value={field.value || []}
                                onChange={(val) => field.onChange(val ?? [])}
                                onBlur={field.onBlur}
                                mode="multiple"
                                disabled={isAllWarehouses}
                                placeholder={isAllWarehouses ? "Đang cho phép tất cả kho" : "Chọn kho"}
                                loading={loading}
                                suffixIcon={<img src="/icon.svg/dow.svg" alt="down" />}
                                className="w-full rounded-md moi"
                                options={warehouses}
                                style={{ fontSize: 14, color: '#545454', height: 40 }}
                            />
                        )}
                    />
                    <FormItemController
                        name="is_all_warehouses"
                        label=" "
                        style={{ marginBottom: 0, width: '100%' }}
                        control={control}
                        wrapperCol={commonWrapperCol}
                        labelCol={commonLabelCol}
                        render={(field) => (
                            <Checkbox
                                checked={field.value === true}
                                onChange={(e) => field.onChange(e.target.checked)}
                            >
                                Tất cả kho (kể cả kho tạo sau này)
                            </Checkbox>
                        )}
                    />
                    <ModalActionButtons
                        onClose={handleCancel}
                        isSubmitting={isSubmitting}
                        cancelText="Hủy"
                        submitText="Lưu"
                    />
                </Form>
            </div>
        </BaseModal>
    );
}
