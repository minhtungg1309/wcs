"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import FormItemController from "@/components/ui/CustomController";
import BaseModal from "@/components/ui/BaseModal";
import ModalActionButtons from "@/components/ui/ModalActionButtons";
import { Button, Form, Input, Select, Spin, Tag } from "antd";
import { useForm } from "react-hook-form";
import z from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { useToast } from "@/components/ui/Toast";
import type { Tray } from "@/types/tray";
import {
    getWarehouseTowers,
    suggestInboundJob,
    suggestOutboundJob,
    type InboundSuggestion,
    type MovementStepPreview,
    type OutboundSuggestion,
    type TrayJob,
    type WarehouseTowerOption,
} from "../jobAction";
import { confirmTrayMovement, getTrays, prepareTrayMovement, setInboundHandoff } from "../../trays/trayAction";
import { getOrders } from "../../orders/orderAction";
import type { OrderRecord } from "@/types/order";
import OutboundRecommendationModal from "./OutboundRecommendationModal";

const schema = z.object({
    code: z.string().trim().optional(),
    tray_id: z.string().min(1, "Vui lòng chọn khay"),
    location_id: z.string().optional(),
});

type FormSchema = z.infer<typeof schema>;

interface ModalCreateJobProps {
    open: boolean;
    warehouseId: string;
    jobType: TrayJob["job_type"];
    onClose: () => void;
    onSuccess: () => void;
}

const STEP_LABELS: Record<MovementStepPreview["kind"], { label: string; color: string }> = {
    PUSH_BACK: { label: "Đẩy vào ô 2", color: "gold" },
    INBOUND: { label: "Nhập kho", color: "blue" },
    OUTBOUND: { label: "Đưa ra cổng xuất", color: "green" },
    PULL_FORWARD: { label: "Móc kéo lên ô 1", color: "cyan" },
    RESHUFFLE: { label: "Chuyển qua Buffer", color: "orange" },
};

export default function ModalCreateJob(props: ModalCreateJobProps) {
    if (props.jobType === "OUTBOUND") {
        return <OutboundRecommendationModal {...props} />;
    }
    return <SingleTrayJobModal {...props} />;
}

function SingleTrayJobModal({
    open,
    warehouseId,
    jobType,
    onClose,
    onSuccess,
}: ModalCreateJobProps) {
    const inbound = jobType === "INBOUND";
    const { showSuccess, showError } = useToast();
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [savingHandoff, setSavingHandoff] = useState(false);
    const [loadingTrays, setLoadingTrays] = useState(false);
    const [loadingTowers, setLoadingTowers] = useState(false);
    const [loadingSuggest, setLoadingSuggest] = useState(false);
    const suggestSeqRef = useRef(0);
    const [requestId, setRequestId] = useState<string>();
    const [towers, setTowers] = useState<WarehouseTowerOption[]>([]);
    const [selectedTowerId, setSelectedTowerId] = useState<string | undefined>(undefined);
    const [trays, setTrays] = useState<Tray[]>([]);
    const [selectedTray, setSelectedTray] = useState<Tray | null>(null);
    const [approvedOrders, setApprovedOrders] = useState<OrderRecord[]>([]);
    const [loadingOrders, setLoadingOrders] = useState(false);
    const [selectedOrderId, setSelectedOrderId] = useState<string | undefined>(undefined);

    const selectedOrder = useMemo(
        () => approvedOrders.find((o) => o.id === selectedOrderId) || null,
        [approvedOrders, selectedOrderId],
    );

    // Inbound: auto-select by tower sequential storage policy
    const [inboundSuggestion, setInboundSuggestion] = useState<InboundSuggestion | null>(null);
    const [inboundSuggestError, setInboundSuggestError] = useState<string | null>(null);

    const [outboundSuggestion, setOutboundSuggestion] = useState<OutboundSuggestion | null>(null);
    const [outboundSuggestError, setOutboundSuggestError] = useState<string | null>(null);

    const {
        control,
        handleSubmit,
        setValue,
        watch,
        reset,
    } = useForm<FormSchema>({
        resolver: zodResolver(schema),
        mode: "onChange",
        defaultValues: {
            code: "",
            tray_id: "",
            location_id: "",
        },
    });

    const watchedTrayId = watch("tray_id");

    const visibleTrays = useMemo(() => {
        if (inbound || !selectedTowerId) return trays;
        return trays.filter((t) => t.location?.tower_id === selectedTowerId);
    }, [inbound, selectedTowerId, trays]);

    // Load danh sách phiếu đã duyệt (chưa hoàn thành) để gắn với lệnh (tùy chọn)
    useEffect(() => {
        if (!open || !warehouseId) return;
        let active = true;
        setLoadingOrders(true);
        getOrders({
            warehouse_id: warehouseId,
            type: jobType,
            approval_status: "APPROVED",
            limit: 100,
        })
            .then((res) => {
                if (!active) return;
                const list = (res.success && res.data?.items ? res.data.items : []).filter(
                    (o) => o.status !== "COMPLETED" && o.status !== "CANCELLED",
                );
                setApprovedOrders(list);
            })
            .finally(() => {
                if (active) setLoadingOrders(false);
            });
        return () => {
            active = false;
        };
    }, [open, warehouseId, jobType]);

    // Load danh sách khay phù hợp trong kho khi mở modal
    useEffect(() => {
        if (!open || !warehouseId) return;

        let active = true;
        const fetchTrays = async () => {
            setLoadingTrays(true);
            try {
                const res = await getTrays({
                    warehouse_id: warehouseId,
                    status: "IDLE",
                    in_storage: !inbound,
                    ...(inbound ? { is_empty: false } : {}),
                    limit: 500,
                });
                if (active) {
                    if (res.success && res.data) {
                        const filtered = res.data.filter((item) =>
                            inbound
                                ? !item.location_id && Number(item.total_sheets ?? 0) >= 1
                                : Boolean(item.location_id)
                        );
                        setTrays(filtered);
                    } else if (!res.success) {
                        showError(res.error || "Không thể tải danh sách khay");
                    }
                }
            } catch {
                if (active) showError("Không thể tải danh sách khay");
            } finally {
                if (active) setLoadingTrays(false);
            }
        };

        const fetchMovementRequest = async () => {
            try {
                const result = await prepareTrayMovement(warehouseId, false);
                if (active) {
                    if (result.success) {
                        if (result.requestId) setRequestId(result.requestId);
                    } else {
                        showError(result.error || "Không thể khởi tạo mã yêu cầu");
                    }
                }
            } catch {
                if (active) showError("Không thể khởi tạo mã yêu cầu");
            }
        };

        const fetchTowers = async () => {
            setLoadingTowers(true);
            try {
                const res = await getWarehouseTowers(warehouseId);
                if (active && res.success) {
                    setTowers(res.data ?? []);
                }
            } finally {
                if (active) setLoadingTowers(false);
            }
        };

        if (!inbound) fetchTowers();
        fetchTrays();
        fetchMovementRequest();

        return () => {
            active = false;
        };
    }, [open, warehouseId, inbound]);

    const handleTowerChange = (nextTowerId?: string) => {
        ++suggestSeqRef.current;
        setSelectedTowerId(nextTowerId);
        setLoadingSuggest(false);
        setSelectedTray(null);
        setOutboundSuggestion(null);
        setOutboundSuggestError(null);
        setValue("tray_id", "", { shouldValidate: true });
        setValue("location_id", "", { shouldValidate: true });
    };

    const refreshInboundSuggestion = async (trayId: string) => {
        const seq = ++suggestSeqRef.current;
        setInboundSuggestion(null);
        setInboundSuggestError(null);
        setLoadingSuggest(Boolean(trayId));
        if (!trayId) return;

        try {
            const res = await suggestInboundJob(warehouseId, trayId);
            if (suggestSeqRef.current !== seq) return;
            if (res.success && res.data) {
                setInboundSuggestion(res.data);
            } else {
                setInboundSuggestError(res.error || "Không tìm thấy vị trí lưu trữ phù hợp");
            }
        } finally {
            if (suggestSeqRef.current === seq) setLoadingSuggest(false);
        }
    };

    // Khi chọn khay nhập hoặc xuất
    const handleTrayChange = async (trayId: string) => {
        const seq = ++suggestSeqRef.current;
        setValue("tray_id", trayId, { shouldValidate: true });
        const found = visibleTrays.find((t) => t.id === trayId) || null;
        setSelectedTray(found);

        if (inbound) {
            setValue("location_id", "", { shouldValidate: true });
            await refreshInboundSuggestion(trayId);
        } else {
            setOutboundSuggestion(null);
            setOutboundSuggestError(null);
            setValue("location_id", found?.location_id || "", { shouldValidate: true });
            if (!trayId) {
                setLoadingSuggest(false);
                return;
            }

            setLoadingSuggest(true);
            try {
                const res = await suggestOutboundJob(warehouseId, {
                    tray_id: trayId,
                    tower_id: selectedTowerId,
                });
                if (suggestSeqRef.current !== seq) return;
                if (res.success && res.data) {
                    setOutboundSuggestion(res.data);
                } else {
                    setOutboundSuggestError(res.error || "Không thể lập kế hoạch xuất khay");
                }
            } finally {
                if (suggestSeqRef.current === seq) {
                    setLoadingSuggest(false);
                }
            }
        }
    };

    const updateHandoff = async (target: InboundSuggestion | null) => {
        if (!selectedTray || savingHandoff) return;
        setSavingHandoff(true);
        ++suggestSeqRef.current;
        setInboundSuggestion(null);
        setInboundSuggestError(null);
        try {
            const res = await setInboundHandoff(warehouseId, selectedTray.id, target ? {
                towerId: target.tower_id,
                portId: target.from_location_id,
            } : null);
            if (!res.success) {
                setInboundSuggestError(res.error || "Không thể cập nhật cổng nhập");
                return;
            }
            const updated = { ...selectedTray, handoff_location: res.data };
            setSelectedTray(updated);
            setTrays((items) => items.map((item) => item.id === updated.id ? updated : item));
            await refreshInboundSuggestion(updated.id);
        } finally {
            setLoadingSuggest(false);
            setSavingHandoff(false);
        }
    };

    const stagedAtSuggestedPort = Boolean(inboundSuggestion &&
        selectedTray?.handoff_location?.id === inboundSuggestion.from_location_id);

    const handleFormSubmit = async (values: FormSchema) => {
        if (!values.tray_id) {
            showError("Vui lòng chọn khay hợp lệ");
            return;
        }
        if (inbound && !stagedAtSuggestedPort) {
            showError("Vui lòng ghi nhận khay tại cổng nhập của tháp và kiểm tra ô đích");
            return;
        }
        if (!inbound && !outboundSuggestion?.can_execute) {
            showError(outboundSuggestion?.reason_text || "Vui lòng chọn khay có kế hoạch xuất hợp lệ");
            return;
        }

        setIsSubmitting(true);
        try {
            const res = await confirmTrayMovement(warehouseId, values.tray_id, {
                request_id: requestId,
                code: values.code?.trim() || undefined,
                job_type: jobType,
                tower_id: inbound ? undefined : selectedTowerId,
                handoff_location_id: inbound ? selectedTray?.handoff_location?.id : undefined,
                location_id: inbound ? undefined : values.location_id || undefined,
                order_id: selectedOrderId || undefined,
            }, !inbound);

            if (res.success) {
                showSuccess(res.message || "Tạo job thành công");
                handleClose();
                onSuccess();
            } else {
                showError(res.error || "Không thể tạo job");
                if (inbound) await refreshInboundSuggestion(values.tray_id);
            }
        } catch {
            showError("Có lỗi xảy ra khi tạo job");
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleClose = () => {
        if (savingHandoff) return;
        ++suggestSeqRef.current;
        setLoadingSuggest(false);
        reset({
            code: "",
            tray_id: "",
            location_id: "",
        });
        setSelectedTray(null);
        setSelectedOrderId(undefined);
        setApprovedOrders([]);
        setTowers([]);
        setSelectedTowerId(undefined);
        setTrays([]);
        setRequestId(undefined);
        setInboundSuggestion(null);
        setInboundSuggestError(null);
        setOutboundSuggestion(null);
        setOutboundSuggestError(null);
        onClose();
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

    const activeSteps = inbound
        ? inboundSuggestion?.steps ?? []
        : outboundSuggestion?.steps ?? [];
    const physicalSteps = activeSteps.filter((step) => inbound || step.kind !== "PULL_FORWARD");

    const submitBlocked =
        isSubmitting ||
        savingHandoff ||
        loadingSuggest ||
        !watchedTrayId ||
        (inbound && !stagedAtSuggestedPort) ||
        (!inbound && !outboundSuggestion?.can_execute);

    return (
        <BaseModal
            title={inbound ? "Thêm mới Job nhập khay" : "Thêm mới Job xuất khay"}
            open={open}
            onClose={handleClose}
            width={1000}
        >
            <Form
                onFinish={handleSubmit(handleFormSubmit)}
                className="flex flex-col items-center justify-center w-full max-w-full md:w-[720px] mx-auto py-2"
            >
                {/* Phiếu đã duyệt (Tùy chọn) */}
                <div className="w-full flex flex-col md:flex-row md:items-start mb-5">
                    <div className="md:w-[200px] text-[14px] text-[#404040] md:pt-2 mb-2 md:mb-0">
                        {inbound ? "Phiếu nhập đã duyệt" : "Phiếu xuất đã duyệt"}
                    </div>
                    <div className="flex-1 min-w-0 flex flex-col gap-2">
                        <Select
                            allowClear
                            showSearch
                            optionFilterProp="label"
                            loading={loadingOrders}
                            disabled={savingHandoff || isSubmitting}
                            placeholder="Chọn phiếu đã duyệt để gắn vào lệnh (hoặc bỏ trống chạy thủ công)"
                            value={selectedOrderId}
                            onChange={(val) => setSelectedOrderId(val)}
                            className="w-full rounded-md"
                            style={{ height: "40px" }}
                            suffixIcon={<img src="/icon.svg/dow.svg" alt="down" />}
                            options={approvedOrders.map((o) => {
                                const totalSheets = (o.items || []).reduce((s, i) => s + i.quantity_sheets, 0);
                                const doneSheets = (o.items || []).reduce((s, i) => s + i.executed_sheets, 0);
                                return {
                                    value: o.id,
                                    label: `${o.code} (${doneSheets}/${totalSheets} tấm)${o.description ? ` — ${o.description}` : ""}`,
                                };
                            })}
                        />
                        {selectedOrder && (selectedOrder.items?.length ?? 0) > 0 && (
                            <div className="rounded-lg bg-blue-50/70 border border-blue-200 px-3 py-2 text-xs text-slate-700 flex flex-col gap-1">
                                <div className="font-semibold text-[#076EB8]">
                                    Tiến độ phiếu {selectedOrder.code}:
                                </div>
                                {(selectedOrder.items || []).map((it) => {
                                    const mat = it.material_specification?.material;
                                    const label = mat
                                        ? `${mat.code} (${it.material_specification?.thickness_mm}mm)`
                                        : it.material_specification_id;
                                    return (
                                        <div key={it.id} className="flex items-center justify-between gap-2">
                                            <span className="truncate">{label}</span>
                                            <Tag color={it.executed_sheets >= it.quantity_sheets ? "green" : "blue"} className="m-0">
                                                {it.executed_sheets}/{it.quantity_sheets} tấm
                                            </Tag>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                </div>

                {/* Mã Job */}
                <FormItemController
                    name="code"
                    label="Mã Job (Tùy chọn)"
                    style={{ width: "100%", marginBottom: 20 }}
                    control={control}
                    wrapperCol={commonWrapperCol}
                    labelCol={commonLabelCol}
                    render={(field) => (
                        <Input
                            {...field}
                            aria-label="Mã Job"
                            className="w-full h-[40px] rounded-md p-2"
                            placeholder={
                                inbound
                                    ? "Để trống để tự sinh (VD: JOB-IN-261208-0001)"
                                    : "Để trống để tự sinh (VD: JOB-OUT-261208-0001)"
                            }
                        />
                    )}
                />
                {/* Chọn Tháp / Module (Tower) */}
                {!inbound && <div className="w-full flex flex-col md:flex-row md:items-center mb-5">
                    <div className="md:w-[200px] text-[14px] text-[#404040] mb-2 md:mb-0">
                        Tháp / Module (Tower)
                    </div>
                    <div className="flex-1">
                        <Select
                            aria-label="Chọn tháp"
                            placeholder="Tự động theo thứ tự tháp (hoặc chọn 1 tháp cụ thể)"
                            loading={loadingTowers}
                            value={selectedTowerId}
                            className="w-full rounded-md"
                            style={{ height: "40px" }}
                            suffixIcon={<img src="/icon.svg/dow.svg" alt="down" />}
                            options={towers.map((t) => ({
                                value: t.id,
                                label: `${t.name} (${t.code})`,
                            }))}
                            disabled={savingHandoff || isSubmitting}
                            onChange={handleTowerChange}
                        />
                    </div>
                </div>}

                <FormItemController
                    name="tray_id"
                    label={inbound ? "Khay chứa (Pallet)" : "Vị trí / khay cần xuất"}
                    style={{ width: "100%", marginBottom: 20 }}
                    control={control}
                    required
                    wrapperCol={commonWrapperCol}
                    labelCol={commonLabelCol}
                    render={(field) => (
                        <Select
                            {...field}
                            aria-label={inbound ? "Chọn khay" : "Chọn vị trí và khay cần xuất"}
                            placeholder={inbound ? "Chọn khay chứa" : "Chọn theo mã ô hoặc mã khay"}
                            loading={loadingTrays}
                            value={typeof field.value === "string" && field.value ? field.value : undefined}
                            notFoundContent="Không có khay sẵn sàng trong kho"
                            className="w-full rounded-md"
                            style={{ height: "40px" }}
                            showSearch
                            optionFilterProp="label"
                            suffixIcon={<img src="/icon.svg/dow.svg" alt="down" />}
                            options={visibleTrays.map((t) => ({
                                value: t.id,
                                label: `${t.tray_code} · ${t.location_id
                                    ? `Trong kho (${t.location?.code || "Ô chứa"})`
                                    : "Ngoài kho"
                                    } · ${t.total_sheets ?? 0} tấm`,
                            }))}
                            disabled={savingHandoff || isSubmitting}
                            onChange={handleTrayChange}
                        />
                    )}
                />

                {/* Khu vực đề xuất vị trí & kế hoạch thực thi (INBOUND) */}
                {inbound && (
                    <div className="w-full flex flex-col md:flex-row mb-5">
                        <div className="md:w-[200px] text-[14px] text-[#404040] pt-1 mb-2 md:mb-0">
                            Vị trí lưu trữ đích
                        </div>
                        <div className="flex-1 flex flex-col gap-2">
                            <div className="rounded-lg border border-[#d9d9d9] p-3 text-[13px]">
                                {loadingSuggest ? (
                                    <div className="flex items-center gap-2 text-[#595959]">
                                        <Spin size="small" />
                                        <span>Đang tính toán nhánh lưu trữ tối ưu...</span>
                                    </div>
                                ) : inboundSuggestError ? (
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <span className="text-[#cf1322] font-medium">{inboundSuggestError}</span>
                                        <Button type="link" disabled={savingHandoff || isSubmitting} onClick={() => void refreshInboundSuggestion(watchedTrayId)}>
                                            Kiểm tra lại
                                        </Button>
                                    </div>
                                ) : inboundSuggestion ? (
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                        <Input
                                            disabled
                                            aria-label="Cổng nhập đề xuất"
                                            className="w-full h-[36px] rounded-md"
                                            value={`Cổng vào: ${inboundSuggestion.from_location_code || "—"}`}
                                        />
                                        <Input
                                            disabled
                                            className="w-full h-[36px] rounded-md"
                                            value={`Đề xuất: ${inboundSuggestion.location_code}`}
                                        />
                                        <Input
                                            disabled
                                            aria-label="Module và tầng đề xuất"
                                            className="w-full h-[36px] rounded-md"
                                            value={`${inboundSuggestion.tower_name || inboundSuggestion.tower_code} · Tầng ${inboundSuggestion.level_number} · ${inboundSuggestion.side_code}`}
                                        />
                                        <Input
                                            disabled
                                            className="w-full h-[36px] rounded-md"
                                            value={inboundSuggestion.reason_text || ""}
                                        />
                                    </div>
                                ) : (
                                    <span className="text-[#8c8c8c]">
                                        Chọn khay để hệ thống chỉ định cổng nhập và ô lưu trữ.
                                    </span>
                                )}
                            </div>
                        </div>
                    </div>
                )}

                {/* Khu vực kế hoạch xuất khay (OUTBOUND) */}
                {!inbound && (
                    <div className="w-full flex flex-col md:flex-row mb-5">
                        <div className="md:w-[200px] text-[14px] text-[#404040] pt-1 mb-2 md:mb-0">
                            Kế hoạch xuất khay
                        </div>
                        <div className="flex-1 rounded-lg border border-[#D6E4F0] bg-[#F7FAFC] p-3 text-[13px]">
                            {loadingSuggest ? (
                                <div className="flex items-center gap-2 text-[#076EB8]">
                                    <Spin size="small" />
                                    <span>Đang kiểm tra vị trí khay và tính toán kéo dồn / đảo khay...</span>
                                </div>
                            ) : outboundSuggestError ? (
                                <div className="text-[#cf1322] font-medium">{outboundSuggestError}</div>
                            ) : outboundSuggestion ? (
                                <div className="flex flex-col gap-1.5">
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <Tag color={outboundSuggestion.can_execute ? "green" : "red"} className="!m-0 font-semibold">
                                            Khay: {outboundSuggestion.tray_code}
                                        </Tag>
                                        <Tag color="blue" className="!m-0">
                                            Vị trí: {outboundSuggestion.location_code}
                                            {outboundSuggestion.slot_depth === 1
                                                ? " (Ô 1)"
                                                : outboundSuggestion.slot_depth === 2
                                                    ? " (Ô 2)"
                                                    : ""}
                                        </Tag>
                                        {outboundSuggestion.to_location_code && (
                                            <Tag color="geekblue" className="!m-0">
                                                Cổng ra: {outboundSuggestion.to_location_code}
                                            </Tag>
                                        )}
                                        {outboundSuggestion.is_blocked && (
                                            <Tag color={outboundSuggestion.can_execute ? "orange" : "red"} className="!m-0">
                                                {outboundSuggestion.can_execute
                                                    ? `Tạm đưa ${outboundSuggestion.blocking_tray_code} xuống Buffer (${outboundSuggestion.reshuffle_target_code})`
                                                    : "Không thể xuất"}
                                            </Tag>
                                        )}
                                    </div>
                                    <div className={outboundSuggestion.can_execute ? "text-[#595959] text-[12px]" : "text-[#cf1322] text-[12px] font-medium"}>
                                        {outboundSuggestion.reason_text}
                                    </div>
                                </div>
                            ) : (
                                <span className="text-[#8c8c8c]">
                                    Chọn khay tại ô cần xuất để xem kế hoạch di chuyển.
                                </span>
                            )}
                        </div>
                    </div>
                )}

                {/* Hiển thị danh sách bước dịch chuyển dự kiến (Push-back / Pull-forward / Reshuffle) */}
                {activeSteps.length > 1 && (
                    <div className="w-full flex flex-col md:flex-row mb-5">
                        <div className="md:w-[200px] text-[14px] text-[#404040] pt-1 mb-2 md:mb-0">
                            Trình tự thực thi ({physicalSteps.length} bước)
                        </div>
                        <div className="flex-1 flex flex-col gap-1.5 rounded-lg border border-[#FFE58F] bg-[#FFFBE6] p-3 text-[12px]">
                            {activeSteps.map((step, idx) => {
                                const meta = STEP_LABELS[step.kind];
                                const simultaneous = !inbound && step.kind === "PULL_FORWARD";
                                const stepNumber = activeSteps.slice(0, idx + 1)
                                    .filter((item) => inbound || item.kind !== "PULL_FORWARD").length;
                                return (
                                    <div key={`${step.tray_id}-${idx}`} className="flex items-center gap-2 flex-wrap">
                                        <span className="font-semibold text-[#595959]">
                                            {simultaneous ? "Đồng thời với bước trước" : `Bước ${stepNumber}`}
                                        </span>
                                        <Tag color={meta.color} className="!m-0">{meta.label}</Tag>
                                        <span className="font-medium text-[#262626]">Khay {step.tray_code}</span>
                                        <span className="text-[#595959]">
                                            {step.from_location_code || "Ngoài kho"} → {step.to_location_code || "Xuất kho"}
                                        </span>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                )}

                {inbound && selectedTray && (
                    <div className="w-full flex flex-col md:flex-row md:items-center mb-5">
                        <div className="hidden md:block md:w-[200px]" />
                        <div className="flex-1 flex items-center gap-3 flex-wrap">
                            {selectedTray.handoff_location ? (
                                <>
                                    <Input
                                        disabled
                                        aria-label="Cổng đang giữ khay"
                                        className="flex-1 min-w-[180px] h-[32px] rounded-md"
                                        value={`Đang chờ tại cổng ${selectedTray.handoff_location.code}`}
                                    />
                                    <Button
                                        htmlType="button"
                                        loading={savingHandoff}
                                        disabled={isSubmitting}
                                        onClick={() => void updateHandoff(null)}
                                        className="!border-[#d9d9d9] !text-[#404040] hover:!bg-[#f5f5f5] hover:!border-[#d9d9d9] hover:!text-[#404040] active:!bg-[#ebebeb] active:!border-[#d9d9d9] active:!text-[#404040] focus:!border-[#d9d9d9] focus:!text-[#404040]"
                                    >
                                        Gỡ khay khỏi cổng
                                    </Button>
                                </>
                            ) : (
                                <Button
                                    htmlType="button"
                                    loading={savingHandoff}
                                    disabled={!inboundSuggestion || loadingSuggest || isSubmitting}
                                    onClick={() => void updateHandoff(inboundSuggestion)}
                                    className="!border-[#d9d9d9] !text-[#404040] hover:!bg-[#f5f5f5] hover:!border-[#d9d9d9] hover:!text-[#404040] active:!bg-[#ebebeb] active:!border-[#d9d9d9] active:!text-[#404040] focus:!border-[#d9d9d9] focus:!text-[#404040]"
                                >
                                    Ghi nhận đặt khay tại cổng
                                </Button>
                            )}
                        </div>
                    </div>
                )}


                {/* Nút hành động */}
                <ModalActionButtons
                    onClose={handleClose}
                    isSubmitting={isSubmitting}
                    disabledSubmit={submitBlocked}
                    cancelText="Quay lại"
                    submitText={inbound ? "Xác nhận nhập" : "Bắt đầu xuất"}
                />
            </Form>
        </BaseModal>
    );
}
