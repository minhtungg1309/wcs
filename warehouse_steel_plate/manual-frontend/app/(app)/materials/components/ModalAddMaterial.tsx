"use client";

import React, { useState, useEffect, useMemo } from "react";
import { Input, Select, Switch, Button, Checkbox, Tooltip } from "antd";
import Image from "next/image";
import { OverlayScrollbarsComponent } from "overlayscrollbars-react";
import BaseModal from "@/components/ui/BaseModal";
import ModalActionButtons from "@/components/ui/ModalActionButtons";
import ModalThemeProvider from "@/components/ui/ModalThemeProvider";
import { Material, MaterialSpecification } from "@/types/material";
import { MaterialGrade } from "@/types/material-grade";
import { useToast } from "@/components/ui/Toast";
import { createMaterial, updateMaterial } from "../materialAction";
import { useRouter } from "next/navigation";
import * as z from "zod";

interface ModalAddMaterialProps {
    open: boolean;
    onClose: () => void;
    onSuccess?: () => void;
    editingRecord?: Material | null;
    materialGrades?: MaterialGrade[];
}

const CustomNumberInput = ({
    value,
    onChange,
    placeholder,
    className,
    disabled,
    step = 0.1,
    isError = false,
}: {
    value?: any;
    onChange?: (val: string) => void;
    placeholder?: string;
    className?: string;
    disabled?: boolean;
    step?: number;
    isError?: boolean;
}) => {
    const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        // Automatically convert comma to dot for Vietnamese locale typing (e.g. 1,2 -> 1.2)
        const val = e.target.value.replace(/,/g, ".");
        if (val === "" || /^[0-9]*\.?[0-9]*$/.test(val)) {
            onChange?.(val);
        }
    };

    const handleIncrease = () => {
        if (disabled) return;
        const current = parseFloat(String(value)) || 0;
        const s = step || 0.1;
        const next = parseFloat((current + s).toFixed(4));
        onChange?.(String(next));
    };

    const handleDecrease = () => {
        if (disabled) return;
        const current = parseFloat(String(value)) || 0;
        const s = step || 0.1;
        if (current > s) {
            const next = parseFloat((current - s).toFixed(4));
            onChange?.(String(next));
        } else if (current > 0) {
            onChange?.("0");
        }
    };

    return (
        <div
            className={`flex w-full rounded-md border ${isError
                ? "!border-red-500 hover:!border-red-500 focus-within:!border-red-500"
                : "border-[#d9d9d9] hover:border-[#d9d9d9] focus-within:border-[#d9d9d9]"
                } transition-all overflow-hidden ${disabled ? "bg-[#f5f5f5] cursor-not-allowed" : "bg-white"} ${className || "h-[35px]"}`}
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
                    className={`flex-1 flex items-center justify-center min-h-0 overflow-hidden border-b border-[#d9d9d9] ${disabled ? "cursor-not-allowed opacity-50" : "hover:bg-gray-100 cursor-pointer"
                        } transition-colors`}
                    onClick={handleIncrease}
                >
                    <img src="/icon.svg/up.svg" alt="Tăng" className="w-[7px] h-[7px] shrink-0 opacity-70 select-none" />
                </div>
                <div
                    className={`flex-1 flex items-center justify-center min-h-0 overflow-hidden ${disabled ? "cursor-not-allowed opacity-50" : "hover:bg-gray-100 cursor-pointer"
                        } transition-colors`}
                    onClick={handleDecrease}
                >
                    <img src="/icon.svg/down.svg" alt="Giảm" className="w-[7px] h-[7px] shrink-0 opacity-70 select-none" />
                </div>
            </div>
        </div>
    );
};

const CustomSelect = (props: any) => {
    return (
        <Select
            {...props}
            suffixIcon={props.value ? null : props.suffixIcon}
        />
    );
};

export interface SpecRowItem {
    id: string;
    specification: string;    // Độ dày (mm)
    name: string;             // Tên vật tư (tự sinh)
    weight: string;           // Tỷ trọng/tấm (kg) - nhập tự do
    maxSheetsPerTray: string; // Số lượng tấm/khay
    note?: string;            // Ghi chú/Mô tả
    selected?: boolean;
}

const realNumberSchema = (fieldLabel: string) =>
    z.union([z.string(), z.number()]).superRefine((val, ctx) => {
        const str = String(val ?? "").trim();
        if (str === "") {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: `Vui lòng nhập ${fieldLabel.toLowerCase()}`,
            });
            return;
        }
        const num = parseFloat(str);
        if (isNaN(num)) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: `${fieldLabel} phải là số thực`,
            });
            return;
        }
        if (num <= 0) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: `${fieldLabel} phải lớn hơn 0`,
            });
        }
    });

const positiveIntSchema = (fieldLabel: string) =>
    z.union([z.string(), z.number()]).superRefine((val, ctx) => {
        const str = String(val ?? "").trim();
        if (str === "") {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: `Vui lòng nhập ${fieldLabel.toLowerCase()}`,
            });
            return;
        }
        const num = Number(str);
        if (isNaN(num) || !Number.isInteger(num)) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: `${fieldLabel} phải là số nguyên`,
            });
            return;
        }
        if (num <= 0) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: `${fieldLabel} phải lớn hơn 0`,
            });
        }
    });

const generalAddSchema = z.object({
    code: z.string().trim().min(1, "Vui lòng nhập mã vật tư"),
    material_grade_id: z.string().min(1, "Vui lòng chọn vật liệu"),
    storage_duration: realNumberSchema("Thời gian lưu kho"),
    length: realNumberSchema("Chiều dài"),
    width: realNumberSchema("Chiều rộng"),
});

const specRowItemSchema = z.object({
    specification: realNumberSchema("Độ dày"),
    name: z.string().trim().min(1, "Vui lòng nhập tên vật tư"),
    weight: realNumberSchema("Tỷ trọng/tấm"),
    maxSheetsPerTray: positiveIntSchema("Số lượng tấm/khay"),
});

export default function ModalAddMaterial({
    open,
    onClose,
    onSuccess,
    editingRecord,
    materialGrades = [],
}: ModalAddMaterialProps) {
    const isEditMode = Boolean(editingRecord?.id);
    const [loading, setLoading] = useState(false);
    const { success: showSuccess, error: showError } = useToast();
    const router = useRouter();

    const [addForm, setAddForm] = useState({
        code: "",
        material_grade_id: "",
        is_frequently_used: true,
        storage_duration: "",
        length: "",
        width: "",
    });

    const [formErrors, setFormErrors] = useState<Record<string, string>>({});
    const [rowErrors, setRowErrors] = useState<Record<string, Record<string, string>>>({});

    const computeProductName = (
        form: typeof addForm,
        thickness: string,
        grades: MaterialGrade[]
    ) => {
        const selectedGrade = grades.find((g) => g.id === form.material_grade_id);
        const gradeCode = selectedGrade?.code || "";

        const lengthStr = form.length ? String(form.length).trim() : "";
        const widthStr = form.width ? String(form.width).trim() : "";
        const thickStr = thickness ? String(thickness).trim() : "";

        const dimParts = [lengthStr, widthStr].filter(Boolean);
        const dimStr = dimParts.length === 2 ? `${dimParts[0]}x${dimParts[1]}` : dimParts.join("x");
        const dimWithThick = thickStr ? (dimStr ? `${dimStr}x${thickStr} mm` : `${thickStr} mm`) : dimStr;

        const parts = ["Thép tấm", dimWithThick, gradeCode].filter(Boolean);
        return parts.join(" - ");
    };

    const createDefaultSpecRow = (): SpecRowItem => ({
        id: `spec-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
        specification: "",
        name: "",
        weight: "",
        maxSheetsPerTray: "1",
        note: "",
        selected: false,
    });

    const [specRows, setSpecRows] = useState<SpecRowItem[]>([createDefaultSpecRow()]);

    useEffect(() => {
        if (open) {
            if (editingRecord) {
                const initialForm = {
                    code: editingRecord.code || "",
                    material_grade_id: editingRecord.material_grade_id || "",
                    is_frequently_used: editingRecord.is_frequently_used ?? true,
                    storage_duration: String(editingRecord.storage_duration_days || ""),
                    length: String(editingRecord.length_mm || ""),
                    width: String(editingRecord.width_mm || ""),
                };
                setAddForm(initialForm);

                if (editingRecord.specifications && editingRecord.specifications.length > 0) {
                    setSpecRows(
                        editingRecord.specifications.map((s: MaterialSpecification, idx: number) => ({
                            id: s.id || `spec-${idx}`,
                            specification: String(s.thickness_mm ?? ""),
                            name: (s as any).name || computeProductName(initialForm, String(s.thickness_mm ?? ""), materialGrades),
                            weight: String(s.weight_per_sheet_kg ?? ""),
                            maxSheetsPerTray: String(s.max_sheets_per_tray ?? ""),
                            note: s.note || "",
                            selected: false,
                        }))
                    );
                } else {
                    setSpecRows([createDefaultSpecRow()]);
                }
            } else {
                const initialForm = {
                    code: "",
                    material_grade_id: materialGrades[0]?.id || "",
                    is_frequently_used: true,
                    storage_duration: "",
                    length: "",
                    width: "",
                };
                setAddForm(initialForm);
                setSpecRows([createDefaultSpecRow()]);
            }
            setFormErrors({});
            setRowErrors({});
        }
    }, [open, editingRecord, materialGrades]);

    const handleCancel = () => {
        setFormErrors({});
        setRowErrors({});
        onClose();
    };

    const handleGeneralFieldChange = (fieldName: string, value: any) => {
        const updatedForm = { ...addForm, [fieldName]: value };
        setAddForm(updatedForm);

        // Update auto-generated product names for all rows
        setSpecRows((prev) =>
            prev.map((r) => {
                const newName = computeProductName(updatedForm, r.specification, materialGrades);
                const updatedRow = { ...r, name: newName };

                if (rowErrors[r.id]?.name) {
                    const result = specRowItemSchema.safeParse(updatedRow);
                    if (result.success || !result.error.issues.some((i) => i.path[0] === "name")) {
                        setRowErrors((prevErr) => {
                            const rowErr = { ...(prevErr[r.id] || {}) };
                            delete rowErr.name;
                            if (Object.keys(rowErr).length === 0) {
                                const next = { ...prevErr };
                                delete next[r.id];
                                return next;
                            }
                            return { ...prevErr, [r.id]: rowErr };
                        });
                    }
                }
                return updatedRow;
            })
        );

        // Validate immediately with Zod
        const result = generalAddSchema.safeParse(updatedForm);
        if (result.success) {
            setFormErrors((prev) => {
                const next = { ...prev };
                delete next[fieldName];
                return next;
            });
        } else {
            const issue = result.error.issues.find((i) => i.path[0] === fieldName);
            setFormErrors((prev) => {
                const next = { ...prev };
                if (issue) {
                    next[fieldName] = issue.message;
                } else {
                    delete next[fieldName];
                }
                return next;
            });
        }
    };

    const handleRowChange = (id: string, field: keyof SpecRowItem, value: any) => {
        setSpecRows((prev) =>
            prev.map((r) => {
                if (r.id === id) {
                    const newSpec = field === "specification" ? value : r.specification;
                    const newName = computeProductName(addForm, newSpec, materialGrades);
                    const updated = { ...r, [field]: value, name: newName };

                    // Validate row immediately with Zod
                    const result = specRowItemSchema.safeParse(updated);
                    if (result.success) {
                        setRowErrors((prevErr) => {
                            const rowErr = { ...(prevErr[id] || {}) };
                            delete rowErr[field];
                            delete rowErr.name;
                            if (Object.keys(rowErr).length === 0) {
                                const next = { ...prevErr };
                                delete next[id];
                                return next;
                            }
                            return { ...prevErr, [id]: rowErr };
                        });
                    } else {
                        const issue = result.error.issues.find((i) => i.path[0] === field);
                        const nameIssue = result.error.issues.find((i) => i.path[0] === "name");
                        setRowErrors((prevErr) => {
                            const rowErr = { ...(prevErr[id] || {}) };
                            if (issue) {
                                rowErr[field] = issue.message;
                            } else {
                                delete rowErr[field];
                            }
                            if (nameIssue) {
                                rowErr.name = nameIssue.message;
                            } else {
                                delete rowErr.name;
                            }
                            return { ...prevErr, [id]: rowErr };
                        });
                    }
                    return updated;
                }
                return r;
            })
        );
    };

    const handleAddRow = () => {
        const newRow = createDefaultSpecRow();
        newRow.name = computeProductName(addForm, newRow.specification, materialGrades);
        setSpecRows((prev) => [...prev, newRow]);
    };

    const handleDeleteRow = (id: string) => {
        if (specRows.length <= 1) {
            setSpecRows([createDefaultSpecRow()]);
            setRowErrors({});
            return;
        }
        setSpecRows((prev) => prev.filter((r) => r.id !== id));
        setRowErrors((prev) => {
            const next = { ...prev };
            delete next[id];
            return next;
        });
    };

    const handleDeleteSelected = () => {
        const remaining = specRows.filter((r) => !r.selected);
        if (remaining.length === 0) {
            setSpecRows([createDefaultSpecRow()]);
            setRowErrors({});
        } else {
            setSpecRows(remaining);
            const remainingIds = new Set(remaining.map((r) => r.id));
            setRowErrors((prev) => {
                const next: Record<string, Record<string, string>> = {};
                for (const k of Object.keys(prev)) {
                    if (remainingIds.has(k)) {
                        next[k] = prev[k];
                    }
                }
                return next;
            });
        }
    };

    const handleSelectAll = (checked: boolean) => {
        setSpecRows((prev) => prev.map((r) => ({ ...r, selected: checked })));
    };

    const handleRowSelect = (id: string, checked: boolean) => {
        setSpecRows((prev) =>
            prev.map((r) => (r.id === id ? { ...r, selected: checked } : r))
        );
    };

    const isAllSelected = useMemo(
        () => specRows.length > 0 && specRows.every((r) => r.selected),
        [specRows]
    );

    const isIndeterminate = useMemo(
        () => specRows.some((r) => r.selected) && !specRows.every((r) => r.selected),
        [specRows]
    );

    const selectedCount = useMemo(
        () => specRows.filter((r) => r.selected).length,
        [specRows]
    );

    const handleSubmitAdd = async () => {
        // Full Zod validation on general form
        const generalValidation = generalAddSchema.safeParse(addForm);
        const newFormErrors: Record<string, string> = {};
        if (!generalValidation.success) {
            for (const issue of generalValidation.error.issues) {
                const pathKey = String(issue.path[0]);
                if (!newFormErrors[pathKey]) {
                    newFormErrors[pathKey] = issue.message;
                }
            }
            setFormErrors(newFormErrors);
        }

        // Full Zod validation on rows
        const newRowErrors: Record<string, Record<string, string>> = {};
        let hasRowError = false;

        if (specRows.length === 0) {
            showError("Vui lòng thêm ít nhất 1 dòng quy cách vật tư!");
            return;
        }

        for (let i = 0; i < specRows.length; i++) {
            const row = specRows[i];
            const rowValidation = specRowItemSchema.safeParse(row);
            if (!rowValidation.success) {
                hasRowError = true;
                const fieldErrs: Record<string, string> = {};
                for (const issue of rowValidation.error.issues) {
                    const fieldKey = String(issue.path[0]);
                    fieldErrs[fieldKey] = issue.message;
                }
                newRowErrors[row.id] = fieldErrs;
            }
        }
        setRowErrors(newRowErrors);

        if (!generalValidation.success || hasRowError) {
            showError("Vui lòng kiểm tra lại các trường thông tin có lỗi màu đỏ!");
            return;
        }

        setLoading(true);

        try {
            const firstRow = specRows[0];
            const mainName = firstRow.name.trim();

            const payload = {
                code: addForm.code.trim(),
                name: editingRecord?.name || mainName,
                material_grade_id: addForm.material_grade_id,
                width_mm: parseFloat(String(addForm.width)),
                length_mm: parseFloat(String(addForm.length)),
                storage_duration_days: parseFloat(String(addForm.storage_duration)),
                is_frequently_used: Boolean(addForm.is_frequently_used),
                specifications: specRows.map((item) => ({
                    thickness_mm: parseFloat(String(item.specification)),
                    weight_per_sheet_kg: parseFloat(String(item.weight)),
                    max_sheets_per_tray: parseInt(String(item.maxSheetsPerTray), 10),
                    ...(item.note?.trim() ? { note: item.note.trim() } : {}),
                })),
            };
            console.log(payload)
            if (isEditMode && editingRecord?.id) {
                const res = await updateMaterial(editingRecord.id, payload as any);
                console.log(res)
                if (res.success) {
                    showSuccess("Cập nhật quy cách vật tư thành công!");
                    handleCancel();
                    if (onSuccess) onSuccess();
                    router.refresh();
                } else {
                    showError(res.error || "Không thể cập nhật vật tư!");
                }
            } else {
                const res = await createMaterial(payload as any);
                console.log(res)
                if (res.success) {
                    showSuccess("Thêm mới quy cách vật tư thành công!");
                    handleCancel();
                    if (onSuccess) onSuccess();
                    router.refresh();
                } else {
                    showError(res.error || "Không thể thêm mới vật tư!");
                }
            }
        } catch (error: any) {
            showError(error?.message || "Lỗi hệ thống khi lưu thông tin vật tư!");
        } finally {
            setLoading(false);
        }
    };

    return (
        <BaseModal
            title={
                <div className="flex items-center gap-2">
                    <span className="text-[18px] font-medium text-[#373838]">
                        {isEditMode ? "Chỉnh sửa vật tư" : "Thêm mới vật tư"}
                    </span>
                </div>
            }
            open={open}
            onClose={handleCancel}
            width={1300}
        >
            <ModalThemeProvider>
                <div className="w-full flex flex-col">
                    <OverlayScrollbarsComponent
                        defer
                        options={{
                            scrollbars: {
                                autoHide: "leave",
                                autoHideDelay: 500,
                            },
                        }}
                        className="w-full pr-1"
                        style={{ maxHeight: "calc(85vh - 140px)" }}
                    >
                        <div className="flex flex-col gap-[15px] p-[2px]">
                            {/* Section 1: Thông tin chung */}
                            <div className="shadow-[0_0_0_0.5px_#1677FF] rounded-[10px] p-[15px]">
                                <div className="flex items-center gap-2 leading-none">
                                    <Image src="/icon.svg/note.svg" alt="note" width={16} height={16} />
                                    <span className="text-[#076EB8] text-[16px] font-regular">Thông tin chung</span>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 gap-y-4 [&_.ant-form-item]:!mb-0 mt-[15px]">
                                    {/* Row 1 - Col 1: Mã vật tư */}
                                    <div className="flex flex-col gap-1">
                                        <label className="text-[#373838] text-[14px] leading-normal">
                                            Mã vật tư <span className="text-red-500 hidden sm:inline">*</span>
                                        </label>
                                        <Input
                                            value={addForm.code}
                                            onChange={(e) => handleGeneralFieldChange("code", e.target.value)}
                                            placeholder="Nhập mã vật tư"
                                            className={`h-[35px] rounded-[8px] text-[13px] border-[#d9d9d9] focus:border-[#d9d9d9] focus:shadow-none hover:border-[#d9d9d9] ${formErrors.code ? "!border-red-500" : ""
                                                }`}
                                        />
                                        {formErrors.code && <span className="text-red-500 text-[11px]">{formErrors.code}</span>}
                                    </div>

                                    {/* Row 1 - Col 2: Vật liệu */}
                                    <div className="flex flex-col gap-1">
                                        <label className="text-[#373838] text-[14px] leading-normal">
                                            Vật liệu <span className="text-red-500 hidden sm:inline">*</span>
                                        </label>
                                        <CustomSelect
                                            value={addForm.material_grade_id || undefined}
                                            onChange={(val: string) => handleGeneralFieldChange("material_grade_id", val)}
                                            placeholder="Chọn vật liệu"
                                            options={materialGrades.map((g) => ({
                                                label: `${g.code} (${g.name || 'Tiêu chuẩn'})`,
                                                value: g.id,
                                            }))}
                                            showSearch
                                            filterOption={(input: string, option: any) =>
                                                (option?.label ?? "").toLowerCase().includes(input.toLowerCase())
                                            }
                                            suffixIcon={<img src="/icon.svg/dow.svg" alt="down" />}
                                            className={`h-[35px] [&_.ant-select-selector]:h-[35px] [&_.ant-select-selector]:rounded-[8px] ${formErrors.material_grade_id ? "[&_.ant-select-selector]:!border-red-500" : ""
                                                }`}
                                        />
                                        {formErrors.material_grade_id && (
                                            <span className="text-red-500 text-[11px]">{formErrors.material_grade_id}</span>
                                        )}
                                    </div>

                                    {/* Row 1 - Col 3: Sử dụng thường xuyên */}
                                    <div className="flex flex-col gap-1">
                                        <label className="text-[#373838] text-[14px] leading-normal">
                                            Sử dụng thường xuyên <span className="text-red-500 hidden sm:inline">*</span>
                                        </label>
                                        <div className="flex items-center h-[35px]">
                                            <Switch
                                                checked={addForm.is_frequently_used}
                                                onChange={(checked) => handleGeneralFieldChange("is_frequently_used", checked)}
                                                className={addForm.is_frequently_used ? "!bg-[#076EB8]" : ""}
                                                style={{ backgroundColor: addForm.is_frequently_used ? "#076EB8" : undefined }}
                                            />
                                        </div>
                                    </div>

                                    {/* Row 2 - Col 1: Thời gian lưu kho tối đa (ngày) */}
                                    <div className="flex flex-col gap-1">
                                        <label className="text-[#373838] text-[14px] leading-normal">
                                            Thời gian lưu kho tối đa (ngày) <span className="text-red-500 hidden sm:inline">*</span>
                                        </label>
                                        <CustomNumberInput
                                            value={addForm.storage_duration}
                                            onChange={(val) => handleGeneralFieldChange("storage_duration", val)}
                                            placeholder="Nhập thời gian lưu kho tối đa"
                                            className="!h-[35px] !rounded-[8px]"
                                            isError={!!formErrors.storage_duration}
                                        />
                                        {formErrors.storage_duration && (
                                            <span className="text-red-500 text-[11px]">{formErrors.storage_duration}</span>
                                        )}
                                    </div>

                                    {/* Row 2 - Col 2: Chiều dài (mm) */}
                                    <div className="flex flex-col gap-1">
                                        <label className="text-[#373838] text-[14px] leading-normal">
                                            Chiều dài (mm) <span className="text-red-500 hidden sm:inline">*</span>
                                        </label>
                                        <CustomNumberInput
                                            value={addForm.length}
                                            onChange={(val) => handleGeneralFieldChange("length", val)}
                                            placeholder="Nhập chiều dài"
                                            className="!h-[35px] !rounded-[8px]"
                                            isError={!!formErrors.length}
                                        />
                                        {formErrors.length && (
                                            <span className="text-red-500 text-[11px]">{formErrors.length}</span>
                                        )}
                                    </div>

                                    {/* Row 2 - Col 3: Chiều rộng (mm) */}
                                    <div className="flex flex-col gap-1">
                                        <label className="text-[#373838] text-[14px] leading-normal">
                                            Chiều rộng (mm) <span className="text-red-500 hidden sm:inline">*</span>
                                        </label>
                                        <CustomNumberInput
                                            value={addForm.width}
                                            onChange={(val) => handleGeneralFieldChange("width", val)}
                                            placeholder="Nhập chiều rộng"
                                            className="!h-[35px] !rounded-[8px]"
                                            isError={!!formErrors.width}
                                        />
                                        {formErrors.width && (
                                            <span className="text-red-500 text-[11px]">{formErrors.width}</span>
                                        )}
                                    </div>
                                </div>
                            </div>

                            {/* Section 2: Danh sách quy cách vật tư */}
                            <div className="shadow-[0_0_0_0.5px_#1677FF] rounded-[10px] p-[10px]">
                                <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 leading-none mb-[9px]">
                                    <div className="flex items-center gap-2 min-w-0">
                                        <Image src="/icon.svg/box.svg" alt="box" width={16} height={16} className="shrink-0" />
                                        <span className="text-[#076EB8] text-[15px] sm:text-[16px] font-regular truncate">Danh sách quy cách vật tư</span>
                                        <span className="text-[13px] text-[#5F5D5D] shrink-0">
                                            (<span className="hidden sm:inline">Tổng số quy cách:</span><span className="sm:hidden">Tổng:</span> <strong className="text-[#076EB8] font-semibold">{specRows.length}</strong>)
                                        </span>
                                    </div>
                                    <div className="flex items-center gap-2 shrink-0 ml-0">
                                        <Image
                                            src="/icon.svg/delete.svg"
                                            alt="Xóa dòng đã chọn"
                                            width={30}
                                            height={30}
                                            onClick={selectedCount > 0 ? handleDeleteSelected : undefined}
                                            className={`transition-all ${selectedCount === 0
                                                ? "opacity-40 cursor-not-allowed pointer-events-none select-none"
                                                : "cursor-pointer hover:opacity-80 select-none"
                                                }`}
                                        />
                                        <Button
                                            type="dashed"
                                            icon={<Image src="/icon.svg/addcolum.svg" alt="add" width={16} height={16} />}
                                            className="text-[#383838] flex items-center !text-[14px] !h-[30px] hover:!text-[#383838] hover:!border-[#1890FF] hover:!bg-transparent shadow-none"
                                            style={{ border: "0.5px dashed #1890FF" }}
                                            onClick={handleAddRow}
                                        >
                                            Thêm dòng
                                        </Button>
                                    </div>
                                </div>

                                <div className="w-full shadow-[0_0_0_0.2px_#1677FF] rounded-[10px] overflow-hidden">
                                    <OverlayScrollbarsComponent
                                        defer
                                        options={{
                                            overflow: {
                                                x: "scroll",
                                                y: "hidden",
                                            },
                                            scrollbars: {
                                                autoHide: "leave",
                                                autoHideDelay: 500,
                                                visibility: "auto",
                                            },
                                        }}
                                        className="w-full"
                                    >
                                        <div className="min-w-[1054px] w-full">
                                            {/* Header Table */}
                                            <div className="w-full bg-[#ebf2ff] border-b border-[#1677FF]/20">
                                                <table className="w-full table-fixed text-left border-collapse">
                                                    <colgroup>
                                                        <col className="w-[36px]" />
                                                        <col className="w-[36px]" />
                                                        <col className="w-[140px]" />
                                                        <col className="w-[280px]" />
                                                        <col className="w-[150px]" />
                                                        <col className="w-[160px]" />
                                                        <col className="w-[160px]" />
                                                        <col className="w-[70px]" />
                                                    </colgroup>
                                                    <thead>
                                                        <tr className="text-[#076EB8] font-medium text-[13px] h-[35px]">
                                                            <th className="text-center px-1">
                                                                <Checkbox
                                                                    checked={isAllSelected}
                                                                    indeterminate={isIndeterminate}
                                                                    onChange={(e) => handleSelectAll(e.target.checked)}
                                                                />
                                                            </th>
                                                            <th className="text-center px-1">TT</th>
                                                            <th className="px-2">Độ dày (mm) <span className="text-red-500 hidden sm:inline">*</span></th>
                                                            <th className="px-2">Tên vật tư <span className="text-red-500 hidden sm:inline">*</span></th>
                                                            <th className="px-2">Tỷ trọng/tấm (kg) <span className="text-red-500 hidden sm:inline">*</span></th>
                                                            <th className="px-2">Số lượng tấm/khay <span className="text-red-500 hidden sm:inline">*</span></th>
                                                            <th className="px-2">Ghi chú</th>
                                                            <th className="text-center px-2 whitespace-nowrap">Hành động</th>
                                                        </tr>
                                                    </thead>
                                                </table>
                                            </div>

                                            {/* Body Scrollable Table */}
                                            <OverlayScrollbarsComponent
                                                options={{
                                                    overflow: {
                                                        x: "hidden",
                                                        y: specRows.length > 3 ? "scroll" : "hidden",
                                                    },
                                                    scrollbars: {
                                                        autoHide: "leave",
                                                        autoHideDelay: 500,
                                                        visibility: specRows.length > 3 ? "auto" : "hidden",
                                                    },
                                                }}
                                                style={{ maxHeight: specRows.length > 3 ? "122px" : undefined }}
                                                className="w-full"
                                            >
                                                <table className="w-full table-fixed text-left border-collapse">
                                                    <colgroup>
                                                        <col className="w-[36px]" />
                                                        <col className="w-[36px]" />
                                                        <col className="w-[140px]" />
                                                        <col className="w-[280px]" />
                                                        <col className="w-[150px]" />
                                                        <col className="w-[160px]" />
                                                        <col className="w-[160px]" />
                                                        <col className="w-[70px]" />
                                                    </colgroup>
                                                    <tbody className="bg-white">
                                                        {specRows.map((row, index) => (
                                                            <tr
                                                                key={row.id}
                                                                className={`h-[38px] border-b border-[#f0f0f0] transition-colors ${row.selected ? "bg-blue-50/40" : "hover:bg-gray-50/80"
                                                                    }`}
                                                            >
                                                                <td className="text-center px-1 py-1">
                                                                    <Checkbox
                                                                        checked={row.selected}
                                                                        onChange={(e) => handleRowSelect(row.id, e.target.checked)}
                                                                    />
                                                                </td>
                                                                <td className="text-center text-[#373838] text-[13px] px-1 py-1">
                                                                    {index + 1}
                                                                </td>
                                                                <td className="px-2 py-1">
                                                                    <Tooltip title={rowErrors[row.id]?.specification} open={!!rowErrors[row.id]?.specification}>
                                                                        <div>
                                                                            <CustomNumberInput
                                                                                value={row.specification}
                                                                                onChange={(val) => handleRowChange(row.id, "specification", val)}
                                                                                placeholder="Nhập độ dày"
                                                                                className="!h-[28px]"
                                                                                isError={!!rowErrors[row.id]?.specification}
                                                                            />
                                                                        </div>
                                                                    </Tooltip>
                                                                </td>
                                                                <td className="px-2 py-1">
                                                                    <Tooltip title={rowErrors[row.id]?.name} open={!!rowErrors[row.id]?.name}>
                                                                        <div
                                                                            className={`h-[28px] w-full rounded-[6px] border bg-[#f5f5f5] cursor-not-allowed flex items-center px-2 overflow-hidden transition-all ${rowErrors[row.id]?.name ? "border-red-500" : "border-[#d9d9d9]"
                                                                                }`}
                                                                        >
                                                                            <OverlayScrollbarsComponent
                                                                                defer
                                                                                options={{
                                                                                    overflow: {
                                                                                        x: "scroll",
                                                                                        y: "hidden",
                                                                                    },
                                                                                    scrollbars: {
                                                                                        autoHide: "leave",
                                                                                        autoHideDelay: 200,
                                                                                    },
                                                                                }}
                                                                                className="w-full h-full"
                                                                            >
                                                                                <div className="whitespace-nowrap flex items-center h-full text-[13px] text-[#54545499]">
                                                                                    {row.name || <span className="text-[#54545499] opacity-60">Tên vật tư</span>}
                                                                                </div>
                                                                            </OverlayScrollbarsComponent>
                                                                        </div>
                                                                    </Tooltip>
                                                                </td>
                                                                <td className="px-2 py-1">
                                                                    <Tooltip title={rowErrors[row.id]?.weight} open={!!rowErrors[row.id]?.weight}>
                                                                        <div>
                                                                            <CustomNumberInput
                                                                                value={row.weight}
                                                                                onChange={(val) => handleRowChange(row.id, "weight", val)}
                                                                                placeholder="Nhập tỷ trọng"
                                                                                className="!h-[28px]"
                                                                                isError={!!rowErrors[row.id]?.weight}
                                                                            />
                                                                        </div>
                                                                    </Tooltip>
                                                                </td>
                                                                <td className="px-2 py-1">
                                                                    <Tooltip title={rowErrors[row.id]?.maxSheetsPerTray} open={!!rowErrors[row.id]?.maxSheetsPerTray}>
                                                                        <div>
                                                                            <CustomNumberInput
                                                                                value={row.maxSheetsPerTray}
                                                                                onChange={(val) => handleRowChange(row.id, "maxSheetsPerTray", val)}
                                                                                placeholder="Số lượng tấm/khay"
                                                                                className="!h-[28px]"
                                                                                step={1}
                                                                                isError={!!rowErrors[row.id]?.maxSheetsPerTray}
                                                                            />
                                                                        </div>
                                                                    </Tooltip>
                                                                </td>
                                                                <td className="px-2 py-1">
                                                                    <Input
                                                                        value={row.note || ""}
                                                                        onChange={(e) => handleRowChange(row.id, "note", e.target.value)}
                                                                        placeholder="Ghi chú cho dòng này..."
                                                                        className="h-[28px] rounded-[6px] text-[13px] border-[#d9d9d9] focus:border-[#d9d9d9] focus:shadow-none hover:border-[#d9d9d9]"
                                                                    />
                                                                </td>
                                                                <td className="text-center px-2 py-1">
                                                                    <Button
                                                                        type="text"
                                                                        icon={
                                                                            <Image
                                                                                src="/icon.svg/deteleedit.svg"
                                                                                alt="Xóa"
                                                                                width={18}
                                                                                height={18}
                                                                                className={specRows.length <= 1 ? "opacity-50" : ""}
                                                                            />
                                                                        }
                                                                        onClick={() => handleDeleteRow(row.id)}
                                                                        disabled={specRows.length <= 1}
                                                                        className="flex items-center justify-center w-[28px] h-[28px] mx-auto"
                                                                    />
                                                                </td>
                                                            </tr>
                                                        ))}
                                                    </tbody>
                                                </table>
                                            </OverlayScrollbarsComponent>
                                        </div>
                                    </OverlayScrollbarsComponent>
                                </div>
                            </div>
                        </div>
                    </OverlayScrollbarsComponent>

                    <div className="pt-3 w-full shrink-0">
                        <ModalActionButtons
                            onClose={handleCancel}
                            onSubmit={handleSubmitAdd}
                            isSubmitting={loading}
                            cancelText="Hủy"
                            submitText="Lưu"
                        />
                    </div>
                </div>
            </ModalThemeProvider>
        </BaseModal>
    );
}
