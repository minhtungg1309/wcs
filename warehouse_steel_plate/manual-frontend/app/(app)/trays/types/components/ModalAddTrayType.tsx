"use client";

import FormItemController from "@/components/ui/CustomController";
import BaseModal from "@/components/ui/BaseModal";
import ModalActionButtons from "@/components/ui/ModalActionButtons";
import { Form, Input } from "antd";
import { useForm } from "react-hook-form";
import { useEffect, useState } from "react";
import z from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { ModalAddTrayTypeProps } from "@/types/tray";
import { createTrayType, updateTrayType } from "../../trayAction";
import { useToast } from "@/components/ui/Toast";
import { useRouter } from "next/navigation";

const CustomNumberInput = ({
    value,
    onChange,
    placeholder,
    className,
    disabled,
    step = 1,
    min = 0,
    isError = false,
}: {
    value?: any;
    onChange?: (val: string) => void;
    placeholder?: string;
    className?: string;
    disabled?: boolean;
    step?: number;
    min?: number;
    isError?: boolean;
}) => {
    const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const val = e.target.value.replace(/,/g, ".");
        if (val === "" || /^[0-9]*\.?[0-9]*$/.test(val)) {
            onChange?.(val);
        }
    };

    const handleIncrease = () => {
        if (disabled) return;
        const current = parseFloat(String(value)) || 0;
        const s = step || 1;
        const next = parseFloat((current + s).toFixed(4));
        onChange?.(String(next));
    };

    const handleDecrease = () => {
        if (disabled) return;
        const current = parseFloat(String(value)) || 0;
        const s = step || 1;
        const next = parseFloat((current - s).toFixed(4));
        if (next >= min) {
            onChange?.(String(next));
        } else if (current > min) {
            onChange?.(String(min));
        }
    };

    return (
        <div
            className={`flex w-full rounded-md border ${isError
                ? "!border-red-500 hover:!border-red-500 focus-within:!border-red-500"
                : "border-[#d9d9d9] hover:border-[#d9d9d9] focus-within:border-[#d9d9d9]"
                } transition-all overflow-hidden ${disabled ? "bg-[#f5f5f5] cursor-not-allowed" : "bg-white"} ${className || "h-[40px]"}`}
        >
            <Input
                value={value ?? ""}
                onChange={handleInputChange}
                onKeyDown={(e) => {
                    if (e.key === "-") e.preventDefault();
                }}
                variant="borderless"
                placeholder={placeholder}
                disabled={disabled}
                className="w-full h-full px-2 shadow-none focus:shadow-none focus:border-none bg-transparent text-[13px] text-[#545454] disabled:!text-[#54545499] [&.ant-input-disabled]:!text-[#54545499] [&.ant-input-disabled]:!bg-transparent [&.ant-input-disabled]:!cursor-not-allowed [&::placeholder]:!text-[#54545499]"
            />
            <div className={`flex flex-col border-l ${isError ? "border-red-500" : "border-[#d9d9d9]"} w-[22px] shrink-0`}>
                <div
                    className={`flex-1 flex items-center justify-center min-h-0 overflow-hidden border-b border-[#d9d9d9] ${disabled ? "cursor-not-allowed opacity-50" : "hover:bg-gray-100 cursor-pointer"} transition-colors`}
                    onClick={handleIncrease}
                >
                    <img src="/icon.svg/up.svg" alt="Tăng" className="w-[7px] h-[7px] shrink-0 opacity-70 select-none" />
                </div>
                <div
                    className={`flex-1 flex items-center justify-center min-h-0 overflow-hidden ${disabled ? "cursor-not-allowed opacity-50" : "hover:bg-gray-100 cursor-pointer"} transition-colors`}
                    onClick={handleDecrease}
                >
                    <img src="/icon.svg/down.svg" alt="Giảm" className="w-[7px] h-[7px] shrink-0 opacity-70 select-none" />
                </div>
            </div>
        </div>
    );
};

const positiveNumberSchema = (requiredMsg: string, invalidMsg: string, positiveMsg: string) =>
    z.union([z.string(), z.number(), z.undefined(), z.null()]).superRefine((val, ctx) => {
        const str = String(val ?? "").trim();
        if (str === "") {
            ctx.addIssue({ code: z.ZodIssueCode.custom, message: requiredMsg });
            return;
        }
        const num = Number(str);
        if (isNaN(num)) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, message: invalidMsg });
            return;
        }
        if (num <= 0) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, message: positiveMsg });
        }
    });

const schema = z.object({
    code: z.string().trim().min(1, "Mã loại khay không được để trống"),
    name: z.string().trim().min(1, "Tên loại khay không được để trống"),
    width_mm: positiveNumberSchema("Chiều rộng không được để trống", "Chiều rộng phải là số", "Chiều rộng phải lớn hơn 0"),
    length_mm: positiveNumberSchema("Chiều dài không được để trống", "Chiều dài phải là số", "Chiều dài phải lớn hơn 0"),
    tare_weight_kg: z.union([z.string(), z.number(), z.undefined(), z.null()]).superRefine((val, ctx) => {
        const str = String(val ?? "").trim();
        if (str === "") return;
        const num = Number(str);
        if (isNaN(num)) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Tự trọng phải là số" });
            return;
        }
        if (num < 0) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Tự trọng phải >= 0" });
        }
    }).optional(),
    max_payload_kg: positiveNumberSchema("Tải trọng không được để trống", "Tải trọng phải là số", "Tải trọng phải lớn hơn 0"),
});

type FormSchema = z.infer<typeof schema>;

export default function ModalAddTrayType({
    open,
    onClose,
    onSuccess,
    editingRecord,
}: ModalAddTrayTypeProps) {
    const [isSubmitting, setIsSubmitting] = useState(false);
    const { showSuccess, showError } = useToast();
    const router = useRouter();

    const {
        control,
        handleSubmit,
        reset,
        formState: { isDirty, errors },
    } = useForm<any>({
        resolver: zodResolver(schema),
        mode: "onChange",
        defaultValues: {
            code: "",
            name: "",
            width_mm: 1500,
            length_mm: 6000,
            tare_weight_kg: 450,
            max_payload_kg: 3000,
        },
    });

    const canSubmit = editingRecord?.id ? isDirty : true;

    useEffect(() => {
        if (editingRecord && open) {
            reset({
                code: editingRecord.code ?? "",
                name: editingRecord.name ?? "",
                width_mm: Number(editingRecord.width_mm || 1500),
                length_mm: Number(editingRecord.length_mm || 6000),
                tare_weight_kg: editingRecord.tare_weight_kg != null ? Number(editingRecord.tare_weight_kg) : 450,
                max_payload_kg: Number(editingRecord.max_payload_kg || 3000),
            });
        } else if (!open) {
            reset({
                code: "",
                name: "",
                width_mm: 1500,
                length_mm: 6000,
                tare_weight_kg: 450,
                max_payload_kg: 3000,
            });
        }
    }, [editingRecord, open, reset]);

    const handleSubmitForm = async (values: FormSchema) => {
        setIsSubmitting(true);
        try {
            const payload = {
                code: values.code.trim().toUpperCase(),
                name: values.name.trim(),
                width_mm: Number(values.width_mm),
                length_mm: Number(values.length_mm),
                tare_weight_kg: values.tare_weight_kg !== "" && values.tare_weight_kg != null ? Number(values.tare_weight_kg) : 0,
                max_payload_kg: Number(values.max_payload_kg),
            };

            let response;
            if (editingRecord?.id) {
                response = await updateTrayType(editingRecord.id, payload);
            } else {
                response = await createTrayType(payload);
            }

            if (response.success) {
                showSuccess(
                    editingRecord?.id
                        ? "Cập nhật loại khay thành công"
                        : "Thêm mới loại khay thành công"
                );
                reset({
                    code: "",
                    name: "",
                    width_mm: 1500,
                    length_mm: 6000,
                    tare_weight_kg: 450,
                    max_payload_kg: 3000,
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
            title={!!editingRecord?.id ? "Chỉnh sửa loại khay" : "Thêm mới loại khay"}
            open={open}
            onClose={onClose}
            width={1000}
        >
            <Form
                onFinish={handleSubmit(handleSubmitForm)}
                className="flex flex-col items-center justify-center w-full max-w-full md:w-[720px]"
            >
                {/* Mã loại khay */}
                <FormItemController
                    name="code"
                    label="Mã loại khay"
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
                            disabled={!!editingRecord?.id}
                            aria-label="Mã loại khay"
                            className="w-full h-[40px] rounded-md p-2 uppercase"
                            placeholder="Nhập mã loại khay (VD: STANDARD_1530)"
                        />
                    )}
                />

                {/* Tên loại khay */}
                <FormItemController
                    name="name"
                    label="Tên loại khay"
                    style={{ width: "100%", marginBottom: 20 }}
                    control={control}
                    required
                    wrapperCol={commonWrapperCol}
                    labelCol={commonLabelCol}
                    render={(field) => (
                        <Input
                            {...field}
                            aria-label="Tên loại khay"
                            className="w-full h-[40px] rounded-md p-2"
                            placeholder="Nhập tên loại khay (VD: Khay tiêu chuẩn 1.5m x 6m)"
                        />
                    )}
                />

                {/* Chiều rộng W (mm) */}
                <FormItemController
                    name="width_mm"
                    label="Chiều rộng W (mm)"
                    style={{ width: "100%", marginBottom: 20 }}
                    control={control}
                    required
                    wrapperCol={commonWrapperCol}
                    labelCol={commonLabelCol}
                    render={(field) => (
                        <CustomNumberInput
                            value={field.value}
                            onChange={field.onChange}
                            min={1}
                            placeholder="1500"
                            isError={!!errors.width_mm}
                        />
                    )}
                />

                {/* Chiều dài L (mm) */}
                <FormItemController
                    name="length_mm"
                    label="Chiều dài L (mm)"
                    style={{ width: "100%", marginBottom: 20 }}
                    control={control}
                    required
                    wrapperCol={commonWrapperCol}
                    labelCol={commonLabelCol}
                    render={(field) => (
                        <CustomNumberInput
                            value={field.value}
                            onChange={field.onChange}
                            min={1}
                            placeholder="6000"
                            isError={!!errors.length_mm}
                        />
                    )}
                />

                {/* Tự trọng vỏ khay (kg) */}
                <FormItemController
                    name="tare_weight_kg"
                    label="Tự trọng vỏ khay (kg)"
                    style={{ width: "100%", marginBottom: 20 }}
                    control={control}
                    wrapperCol={commonWrapperCol}
                    labelCol={commonLabelCol}
                    render={(field) => (
                        <CustomNumberInput
                            value={field.value}
                            onChange={field.onChange}
                            min={0}
                            placeholder="450"
                            isError={!!errors.tare_weight_kg}
                        />
                    )}
                />

                {/* Tải trọng max (kg) */}
                <FormItemController
                    name="max_payload_kg"
                    label="Tải trọng max (kg)"
                    style={{ width: "100%", marginBottom: 20 }}
                    control={control}
                    required
                    wrapperCol={commonWrapperCol}
                    labelCol={commonLabelCol}
                    render={(field) => (
                        <CustomNumberInput
                            value={field.value}
                            onChange={field.onChange}
                            min={1}
                            placeholder="3000"
                            isError={!!errors.max_payload_kg}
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
