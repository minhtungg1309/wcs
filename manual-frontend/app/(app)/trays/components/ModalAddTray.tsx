"use client";

import FormItemController from "@/components/ui/CustomController";
import BaseModal from "@/components/ui/BaseModal";
import ModalActionButtons from "@/components/ui/ModalActionButtons";
import { Form, Input, Select, Tooltip } from "antd";
import { useForm } from "react-hook-form";
import { useEffect, useMemo, useState } from "react";
import z from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { ModalAddTrayProps } from "@/types/tray";
import { createTray, updateTray } from "../trayAction";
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
    max,
    isError = false,
}: {
    value?: any;
    onChange?: (val: string) => void;
    placeholder?: string;
    className?: string;
    disabled?: boolean;
    step?: number;
    min?: number;
    max?: number;
    isError?: boolean;
}) => {
    const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const val = e.target.value;
        if (val === "" || /^[0-9]*$/.test(val)) {
            onChange?.(val);
        }
    };

    const handleIncrease = () => {
        if (disabled) return;
        const current = parseInt(String(value), 10) || 0;
        const next = current + (step || 1);
        if (max !== undefined && next > max) {
            onChange?.(String(max));
            return;
        }
        onChange?.(String(next));
    };

    const handleDecrease = () => {
        if (disabled) return;
        const current = parseInt(String(value), 10) || 0;
        const next = current - (step || 1);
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

const buildSchema = (materialSpecs: any[]) =>
    z
        .object({
            tray_code: z.string().trim().min(1, "Mã khay không được để trống"),
            tray_type_id: z.string().min(1, "Vui lòng chọn loại khay"),
            warehouse_id: z.string().min(1, "Vui lòng chọn kho"),
            material_specification_id: z.string().min(1, "Vui lòng chọn quy cách vật tư"),
            location_id: z.string().optional(),
            status: z.enum(["IDLE", "IN_TRANSIT", "LOCKED", "COMPLETED"]),
            total_sheets: z.union([z.string(), z.number(), z.undefined(), z.null()]),
        })
        .superRefine((data, ctx) => {
            const str = String(data.total_sheets ?? "").trim();
            if (str === "") {
                ctx.addIssue({
                    path: ["total_sheets"],
                    code: z.ZodIssueCode.custom,
                    message: "Số tấm không được để trống",
                });
                return;
            }
            const num = Number(str);
            if (isNaN(num) || !Number.isInteger(num)) {
                ctx.addIssue({
                    path: ["total_sheets"],
                    code: z.ZodIssueCode.custom,
                    message: "Số tấm phải là số nguyên",
                });
                return;
            }
            if (num <= 0) {
                ctx.addIssue({
                    path: ["total_sheets"],
                    code: z.ZodIssueCode.custom,
                    message: "Số tấm phải lớn hơn 0",
                });
                return;
            }
            const spec = materialSpecs.find((s: any) => s.id === data.material_specification_id);
            const maxSheets =
                spec?.max_sheets_per_tray != null ? Number(spec.max_sheets_per_tray) : null;
            if (maxSheets !== null && num > maxSheets) {
                ctx.addIssue({
                    path: ["total_sheets"],
                    code: z.ZodIssueCode.custom,
                    message: `Số tấm (${num}) vượt quá định mức tối đa của quy cách (${maxSheets} tấm/khay)`,
                });
            }
        });

type FormSchema = z.infer<ReturnType<typeof buildSchema>>;

export default function ModalAddTray({
    open,
    onClose,
    onSuccess,
    editingRecord,
    trayTypes = [],
    warehouses = [],
    materialSpecs = [],
}: ModalAddTrayProps) {
    const [isSubmitting, setIsSubmitting] = useState(false);
    const { showSuccess, showError } = useToast();
    const router = useRouter();

    const schema = useMemo(() => buildSchema(materialSpecs), [materialSpecs]);

    const {
        control,
        handleSubmit,
        reset,
        watch,
        trigger,
        formState: { isDirty, errors },
    } = useForm<any>({
        resolver: zodResolver(schema),
        mode: "onChange",
        defaultValues: {
            tray_code: "",
            tray_type_id: trayTypes[0]?.id || "",
            warehouse_id: warehouses[0]?.id || "",
            material_specification_id: materialSpecs[0]?.id || "",
            location_id: "",
            status: "IDLE",
            total_sheets: 1,
        },
    });

    const selectedSpecId = watch("material_specification_id");
    const selectedSpec = useMemo(
        () => materialSpecs.find((s: any) => s.id === selectedSpecId),
        [materialSpecs, selectedSpecId]
    );
    const selectedSpecMaxSheets =
        selectedSpec?.max_sheets_per_tray != null
            ? Number(selectedSpec.max_sheets_per_tray)
            : undefined;

    useEffect(() => {
        if (open) {
            void trigger("total_sheets");
        }
    }, [selectedSpecId, open, trigger]);

    const canSubmit = editingRecord?.id ? isDirty : true;

    useEffect(() => {
        if (editingRecord && open) {
            reset({
                tray_code: editingRecord.tray_code ?? "",
                tray_type_id: editingRecord.tray_type_id ?? (trayTypes[0]?.id || ""),
                warehouse_id: editingRecord.warehouse_id ?? (warehouses[0]?.id || ""),
                material_specification_id: editingRecord.material_specification_id ?? (materialSpecs[0]?.id || ""),
                location_id: editingRecord.location_id ?? "",
                status: editingRecord.status ?? "IDLE",
                total_sheets: Number(editingRecord.total_sheets || 0),
            });
        } else if (!open) {
            reset({
                tray_code: "",
                tray_type_id: trayTypes[0]?.id || "",
                warehouse_id: warehouses[0]?.id || "",
                material_specification_id: materialSpecs[0]?.id || "",
                location_id: "",
                status: "IDLE",
                total_sheets: 1,
            });
        }
    }, [editingRecord, open, reset, trayTypes, warehouses, materialSpecs]);

    const handleSubmitForm = async (values: FormSchema) => {
        setIsSubmitting(true);
        try {
            const payload: any = {
                ...values,
                tray_code: values.tray_code.trim().toUpperCase(),
                location_id: values.location_id?.trim() || undefined,
                total_sheets: Number(values.total_sheets),
            };
            console.log(payload)
            let response;
            if (editingRecord?.id) {
                response = await updateTray(editingRecord.id, payload);
                console.log(response)
            } else {
                response = await createTray(payload);
                console.log(response)
            }

            if (response.success) {
                showSuccess(
                    editingRecord?.id
                        ? "Cập nhật thông tin khay thành công"
                        : "Thêm mới khay thành công"
                );
                reset({
                    tray_code: "",
                    tray_type_id: trayTypes[0]?.id || "",
                    warehouse_id: warehouses[0]?.id || "",
                    material_specification_id: materialSpecs[0]?.id || "",
                    location_id: "",
                    status: "IDLE",
                    total_sheets: 1,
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
        md: { flex: "1 1 0" },
        xs: { span: 24 },
        style: { paddingLeft: 0, minWidth: 0, maxWidth: "100%" },
    };

    return (
        <BaseModal
            title={!!editingRecord?.id ? "Chỉnh sửa Pallet / Khay" : "Thêm mới Pallet / Khay"}
            open={open}
            onClose={onClose}
            width={1000}
        >
            <Form
                onFinish={handleSubmit(handleSubmitForm)}
                className="flex flex-col items-center justify-center w-full max-w-full md:w-[720px]"
            >
                {/* Mã khay / Pallet */}
                <FormItemController
                    name="tray_code"
                    label="Mã khay / Pallet"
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
                            aria-label="Mã khay"
                            className="w-full h-[40px] rounded-md p-2 uppercase font-mono"
                            placeholder="Nhập mã khay (VD: TRAY-A01-01)"
                        />
                    )}
                />

                {/* Loại khay */}
                <FormItemController
                    name="tray_type_id"
                    label="Loại khay"
                    style={{ width: "100%", marginBottom: 20 }}
                    control={control}
                    required
                    wrapperCol={commonWrapperCol}
                    labelCol={commonLabelCol}
                    render={(field) => (
                        <Select
                            {...field}
                            style={{ height: 40 }}
                            placeholder="Chọn loại khay"
                            className="w-full rounded-md"
                            suffixIcon={<img src="/icon.svg/dow.svg" alt="down" />}
                            options={trayTypes.map((t) => ({
                                label: `${t.code} - ${t.name}`,
                                value: t.id,
                            }))}
                        />
                    )}
                />

                {/* Kho trực thuộc */}
                <FormItemController
                    name="warehouse_id"
                    label="Kho trực thuộc"
                    style={{ width: "100%", marginBottom: 20 }}
                    control={control}
                    required
                    wrapperCol={commonWrapperCol}
                    labelCol={commonLabelCol}
                    render={(field) => (
                        <Select
                            {...field}
                            style={{ height: 40 }}
                            placeholder="Chọn kho trực thuộc"
                            className="w-full rounded-md"
                            suffixIcon={<img src="/icon.svg/dow.svg" alt="down" />}
                            options={warehouses.map((w) => ({
                                label: `${w.code} - ${w.name}`,
                                value: w.id,
                            }))}
                        />
                    )}
                />

                {/* Quy cách vật tư */}
                <FormItemController
                    name="material_specification_id"
                    label="Quy cách vật tư"
                    style={{ width: "100%", marginBottom: 20 }}
                    control={control}
                    required
                    wrapperCol={commonWrapperCol}
                    labelCol={commonLabelCol}
                    render={(field) => {
                        const specOptions = materialSpecs.map((s: any) => {
                            const text = `${s.material?.code || ""} (T${s.thickness_mm}mm${s.max_sheets_per_tray != null ? ` · tối đa ${s.max_sheets_per_tray} tấm/khay` : ""}) - ${s.material?.name || ""}`;
                            return {
                                label: text,
                                value: s.id,
                                title: text,
                            };
                        });
                        const selectedLabel = specOptions.find((o) => o.value === field.value)?.label;
                        return (
                            <Tooltip title={selectedLabel} placement="topLeft">
                                <div className="w-full min-w-0">
                                    <Select
                                        {...field}
                                        style={{ height: 40, width: "100%" }}
                                        showSearch
                                        filterOption={(input: string, option: any) =>
                                            (option?.label ?? "").toLowerCase().includes(input.toLowerCase())
                                        }
                                        placeholder="Chọn quy cách độ dày vật tư"
                                        className="w-full rounded-md [&_.ant-select-selection-item]:!block [&_.ant-select-selection-item]:truncate"
                                        suffixIcon={<img src="/icon.svg/dow.svg" alt="down" />}
                                        optionRender={(option) => (
                                            <div className="truncate" title={String(option.label ?? "")}>
                                                {option.label}
                                            </div>
                                        )}
                                        options={specOptions}
                                    />
                                </div>
                            </Tooltip>
                        );
                    }}
                />

                {/* Trạng thái vận hành */}
                <FormItemController
                    name="status"
                    label="Trạng thái vận hành"
                    style={{ width: "100%", marginBottom: 20 }}
                    control={control}
                    required
                    wrapperCol={commonWrapperCol}
                    labelCol={commonLabelCol}
                    render={(field) => (
                        <Select
                            {...field}
                            style={{ height: 40 }}
                            placeholder="Chọn trạng thái"
                            className="w-full rounded-md"
                            suffixIcon={<img src="/icon.svg/dow.svg" alt="down" />}
                            options={[
                                { label: "Sẵn sàng (IDLE)", value: "IDLE" },
                                { label: "Đang luân chuyển (IN_TRANSIT)", value: "IN_TRANSIT" },
                                { label: "Đang khóa (LOCKED)", value: "LOCKED" },
                      { label: "Đã xuất kho (COMPLETED)", value: "COMPLETED" },
                            ]}
                        />
                    )}
                />

                {/* Số tấm tôn trên khay */}
                <FormItemController
                    name="total_sheets"
                    label="Số tấm tôn trên khay"
                    style={{ width: "100%", marginBottom: 20 }}
                    control={control}
                    required
                    wrapperCol={commonWrapperCol}
                    labelCol={commonLabelCol}
                    render={(field) => (
                        <div className="flex flex-col gap-1 w-full">
                            <CustomNumberInput
                                value={field.value}
                                onChange={field.onChange}
                                min={1}
                                max={selectedSpecMaxSheets}
                                placeholder={
                                    selectedSpecMaxSheets !== undefined
                                        ? `1 - ${selectedSpecMaxSheets}`
                                        : "Nhập số tấm (>= 1)"
                                }
                                isError={!!errors.total_sheets}
                            />
                            {selectedSpecMaxSheets !== undefined && (
                                <span className="text-[12px] text-[#595959]">
                                    Định mức tối đa theo quy cách: <strong>{selectedSpecMaxSheets}</strong> tấm/khay
                                </span>
                            )}
                        </div>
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
