"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { InputNumber, Radio, Select, Switch } from "antd";
import BaseModal from "@/components/ui/BaseModal";
import ModalActionButtons from "@/components/ui/ModalActionButtons";
import { useToast } from "@/components/ui/Toast";
import { prepareTrayMovement } from "../../trays/trayAction";
import { getOrders } from "../../orders/orderAction";
import type { OrderRecord } from "@/types/order";
import {
    getOutboundMaterials, recommendOutbound, startOutboundBatch,
    type OutboundCandidateItem, type OutboundMaterial, type OutboundRecommendation, type OutboundRecommendationMode,
} from "../jobAction";

interface Props {
    open: boolean;
    warehouseId: string;
    onClose: () => void;
    onSuccess: () => void;
}

const MODE_LABELS: Record<OutboundRecommendationMode, string> = {
    FEWEST: "Xuất vừa đủ (Lấy ít khay nhất)",
    CONSOLIDATE: "Gom khay lẻ (Giải phóng vị trí kho)",
};

export default function OutboundRecommendationModal({ open, warehouseId, onClose, onSuccess }: Props) {
    const [isDesignated, setIsDesignated] = useState(false);
    const [materialId, setMaterialId] = useState<string>();
    const [quantity, setQuantity] = useState<number | null>(null);
    const [mode, setMode] = useState<OutboundRecommendationMode>("FEWEST");
    const [materials, setMaterials] = useState<OutboundMaterial[]>([]);
    const [materialError, setMaterialError] = useState<string>();
    const [loadingMaterials, setLoadingMaterials] = useState(true);
    const [result, setResult] = useState<{ key: string; data?: OutboundRecommendation; error?: string }>();
    const [revision, setRevision] = useState(0);
    const [saving, setSaving] = useState(false);
    const [approvedOrders, setApprovedOrders] = useState<OrderRecord[]>([]);
    const [loadingOrders, setLoadingOrders] = useState(false);
    const [selectedOrderId, setSelectedOrderId] = useState<string | undefined>(undefined);
    const [selectedOrderItemId, setSelectedOrderItemId] = useState<string | undefined>(undefined);

    const selectedOrder = useMemo(
        () => approvedOrders.find((o) => o.id === selectedOrderId) || null,
        [approvedOrders, selectedOrderId],
    );

    // State cho popup "Thông tin vị trí lưu trữ trên bản đồ"
    const [detailOpen, setDetailOpen] = useState(false);
    const [draftMode, setDraftMode] = useState<OutboundRecommendationMode>("FEWEST");
    const [confirmedAutoSelection, setConfirmedAutoSelection] = useState(false);

    // State cho chế độ CHỈ ĐỊNH VỊ TRÍ LẤY HÀNG
    const [designatedIds, setDesignatedIds] = useState<string[]>([]);
    const [draftDesignatedIds, setDraftDesignatedIds] = useState<string[]>([]);

    const request = useRef<{ key: string; id: string } | null>(null);
    const { showSuccess, showError } = useToast();

    const activeMode = detailOpen && !isDesignated ? draftMode : mode;
    const validQuantity = quantity !== null && Number.isInteger(quantity) && quantity > 0 && quantity <= 2147483647;
    const key = materialId && validQuantity ? JSON.stringify([warehouseId, materialId, quantity, activeMode, revision]) : "";
    const currentResult = key && result?.key === key ? result : undefined;
    const loadingSuggest = Boolean(key && !currentResult);
    const plan = currentResult?.data;

    const allCandidates: OutboundCandidateItem[] = useMemo(() => {
        if (!plan) return [];
        if (Array.isArray(plan.candidates)) return plan.candidates;
        return plan.items.map((item) => ({
            ...item,
            tower_id: null,
            tower_code: null,
            slot_depth: 1 as const,
            selectable: true,
            unavailable_reason: null,
            requires_tray_id: null,
        }));
    }, [plan]);

    const candidateById = useMemo(
        () => new Map(allCandidates.map((item) => [item.id, item])),
        [allCandidates],
    );

    const recommendedIdSet = useMemo(
        () => new Set((plan?.items ?? []).map((item) => item.id)),
        [plan],
    );

    const selectableCandidates = useMemo(
        () => allCandidates.filter((item) => item.selectable),
        [allCandidates],
    );

    // Giữ lại các ID hợp lệ theo danh sách mới nhất từ server
    const validDesignatedTrays = useMemo(
        () => designatedIds
            .map((id) => candidateById.get(id))
            .filter((item): item is OutboundCandidateItem => Boolean(item && item.selectable)),
        [designatedIds, candidateById],
    );

    const validDraftDesignatedTrays = useMemo(
        () => draftDesignatedIds
            .map((id) => candidateById.get(id))
            .filter((item): item is OutboundCandidateItem => Boolean(item && item.selectable)),
        [draftDesignatedIds, candidateById],
    );

    const designatedTotalSheets = useMemo(
        () => validDesignatedTrays.reduce((sum, item) => sum + item.sheets, 0),
        [validDesignatedTrays],
    );

    const draftDesignatedTotalSheets = useMemo(
        () => validDraftDesignatedTrays.reduce((sum, item) => sum + item.sheets, 0),
        [validDraftDesignatedTrays],
    );

    const unavailableReasons = useMemo(() => {
        const reasons = [
            plan?.reserved_sheets ? `${plan.reserved_sheets} tấm trên khay đã được giữ cho lệnh khác.` : "",
            plan?.busy_port_sheets ? `${plan.busy_port_sheets} tấm trên khay phải chờ cổng xuất.` : "",
        ].filter(Boolean);

        const coveredReasons = new Set<string>();
        if (plan?.reserved_sheets) coveredReasons.add("Đang được giữ cho lệnh khác");
        if (plan?.busy_port_sheets) coveredReasons.add("Cổng xuất đang bận");

        const seen = new Set<string>();
        for (const candidate of allCandidates) {
            const reason = candidate.unavailable_reason?.trim();
            if (!candidate.selectable && reason && !coveredReasons.has(reason) && !seen.has(reason)) {
                seen.add(reason);
                reasons.push(reason);
            }
        }
        return reasons;
    }, [plan, allCandidates]);

    const selectedMaterialLabel = useMemo(() => {
        const found = materials.find((item) => item.id === materialId);
        if (!found) return "";
        const { material, thickness_mm } = found;
        return `${material.code} · ${material.name} · ${material.width_mm} × ${material.length_mm} × ${thickness_mm} mm${material.material_grade ? ` · ${material.material_grade.code}` : ""}`;
    }, [materials, materialId]);

    const popupItems = useMemo(() => {
        if (!plan) return [];
        if (isDesignated) return allCandidates;
        return plan.items.map((item) => candidateById.get(item.id) ?? {
            ...item,
            tower_id: null,
            tower_code: null,
            slot_depth: 1 as const,
            selectable: true,
            unavailable_reason: null,
            requires_tray_id: null,
        });
    }, [plan, isDesignated, allCandidates, candidateById]);

    const groupedByModule = useMemo(() => {
        if (!popupItems.length) return [];
        const groups = new Map<string, OutboundCandidateItem[]>();
        for (const item of popupItems) {
            const groupKey = item.tower_name || "Mặt sàn";
            const list = groups.get(groupKey) ?? [];
            list.push(item);
            groups.set(groupKey, list);
        }
        return [...groups.entries()];
    }, [popupItems]);

    useEffect(() => {
        if (!open) return;
        let active = true;
        void getOutboundMaterials(warehouseId).then((response) => {
            if (!active) return;
            setMaterials(response.data ?? []);
            setMaterialError(response.error);
            setLoadingMaterials(false);
        });
        return () => { active = false; };
    }, [open, warehouseId]);

    useEffect(() => {
        if (!open || !key || !materialId || quantity === null) return;
        let active = true;
        const timer = setTimeout(async () => {
            const response = await recommendOutbound(warehouseId, {
                material_specification_id: materialId, quantity, mode: activeMode,
            });
            if (active) setResult({ key, ...response });
        }, 300);
        return () => {
            active = false;
            clearTimeout(timer);
        };
    }, [open, key, materialId, quantity, activeMode, warehouseId]);

    const handleToggleDesignated = (checked: boolean) => {
        setIsDesignated(checked);
        setDesignatedIds([]);
        setDraftDesignatedIds([]);
        setConfirmedAutoSelection(false);
        setDetailOpen(false);
        request.current = null;
    };

    const toggleDraftTray = (item: OutboundCandidateItem) => {
        if (!item.selectable) return;
        setDraftDesignatedIds((prev) => {
            const next = new Set(prev);
            if (next.has(item.id)) {
                next.delete(item.id);
                // Nếu bỏ chọn khay chắn ở ô ngoài thì tự bỏ chọn khay ô sâu phụ thuộc nó
                for (const other of allCandidates) {
                    if (other.requires_tray_id === item.id) {
                        next.delete(other.id);
                    }
                }
            } else {
                next.add(item.id);
                // Nếu chọn khay ô sâu không có buffer, tự động chọn kèm khay chắn cùng quy cách ở ô ngoài
                if (item.requires_tray_id) {
                    const required = candidateById.get(item.requires_tray_id);
                    if (required?.selectable) {
                        next.add(required.id);
                    }
                }
            }
            return [...next];
        });
    };

    const removeDesignatedTray = (id: string) => {
        setDesignatedIds((prev) => {
            const next = new Set(prev);
            next.delete(id);
            for (const other of allCandidates) {
                if (other.requires_tray_id === id) {
                    next.delete(other.id);
                }
            }
            return [...next];
        });
    };

    const openDetailModal = () => {
        setDraftMode(mode);
        setDraftDesignatedIds(validDesignatedTrays.map((item) => item.id));
        setDetailOpen(true);
    };

    const closeDetailModal = () => {
        setDetailOpen(false);
        setDraftMode(mode);
    };

    const confirmDetailModal = () => {
        if (isDesignated) {
            setDesignatedIds(validDraftDesignatedTrays.map((item) => item.id));
        } else {
            setMode(draftMode);
            setConfirmedAutoSelection(true);
        }
        setDetailOpen(false);
    };

    useEffect(() => {
        if (!open || !warehouseId) return;
        let active = true;
        setLoadingOrders(true);
        getOrders({
            warehouse_id: warehouseId,
            type: "OUTBOUND",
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
    }, [open, warehouseId]);

    const applyOrderItem = (item?: NonNullable<OrderRecord["items"]>[number]) => {
        if (!item) return;
        setSelectedOrderItemId(item.id);
        setMaterialId(item.material_specification_id);
        const remaining = Math.max(1, item.quantity_sheets - item.executed_sheets);
        setQuantity(remaining);
        setDesignatedIds([]);
        setDraftDesignatedIds([]);
        setConfirmedAutoSelection(false);
    };

    const handleSelectOrder = (orderId?: string) => {
        setSelectedOrderId(orderId);
        if (!orderId) {
            setSelectedOrderItemId(undefined);
            return;
        }
        const found = approvedOrders.find((o) => o.id === orderId);
        const items = found?.items || [];
        const nextItem =
            items.find((it) => it.executed_sheets < it.quantity_sheets) || items[0];
        applyOrderItem(nextItem);
    };

    const canSubmitAuto = !isDesignated && Boolean(plan?.items.length);
    const canSubmitDesignated = isDesignated && validDesignatedTrays.length > 0;
    const submitKey = isDesignated
        ? JSON.stringify([key, "DESIGNATED", validDesignatedTrays.map((item) => item.id)])
        : key;

    const submit = async () => {
        if (!materialId || quantity === null || saving) return;
        if (!canSubmitAuto && !canSubmitDesignated) return;

        const trayIds = isDesignated
            ? validDesignatedTrays.map((item) => item.id)
            : plan!.items.map((item) => item.id);
        const totalSheets = isDesignated ? designatedTotalSheets : plan!.total_sheets;

        setSaving(true);
        try {
            if (request.current?.key !== submitKey) {
                const prepared = await prepareTrayMovement(warehouseId, false);
                if (!prepared.requestId) {
                    showError(prepared.error || "Không thể khởi tạo yêu cầu xuất");
                    return;
                }
                request.current = { key: submitKey, id: prepared.requestId };
            }
            const response = await startOutboundBatch(warehouseId, {
                request_id: request.current.id,
                material_specification_id: materialId,
                quantity,
                mode,
                total_sheets: totalSheets,
                tray_ids: trayIds,
                is_designated: isDesignated || undefined,
                order_id: selectedOrderId || undefined,
            });
            if (response.success) {
                showSuccess(response.message || "Đã tạo lệnh xuất");
                onSuccess();
            } else {
                showError(response.error || "Không thể tạo lệnh xuất");
                setRevision((previous) => previous + 1);
            }
        } finally {
            setSaving(false);
        }
    };

    const autoNotEnoughTitle = !isDesignated && plan && !plan.items.length
        ? plan.stored_sheets === 0
            ? "Quy cách này hiện không có tấm nào trên ô lưu trữ."
            : plan.stored_sheets === undefined
                ? `Có thể xuất ngay ${plan.available_sheets}/${plan.requested_sheets} tấm.`
                : `Còn ${plan.stored_sheets} tấm trên kệ · có thể xuất ngay ${plan.available_sheets}/${plan.requested_sheets} tấm.`
        : null;

    const designatedNoStockTitle = isDesignated && plan && selectableCandidates.length === 0
        ? plan.stored_sheets === 0
            ? "Quy cách này hiện không có tấm nào trên ô lưu trữ."
            : `Còn ${plan.stored_sheets ?? 0} tấm trên kệ nhưng hiện chưa có khay khả dụng để xuất.`
        : null;

    const activeErrorBanner = currentResult?.error || autoNotEnoughTitle || designatedNoStockTitle;

    return (
        <>
            <BaseModal title="Tạo lệnh xuất kho" open={open} onClose={() => !saving && onClose()} width={860}>
                <form
                    className="flex flex-col items-center justify-center w-full max-w-full md:w-[700px] mx-auto py-2"
                    onSubmit={(event) => {
                        event.preventDefault();
                        void submit();
                    }}
                >
                    {/* 0. Chọn phiếu xuất đã duyệt (Tùy chọn) */}
                    <div className="w-full flex flex-col md:flex-row md:items-start mb-5">
                        <label htmlFor="outbound-order" className="md:w-[190px] text-[14px] text-[#404040] md:pt-2 mb-2 md:mb-0">
                            Phiếu xuất đã duyệt
                        </label>
                        <div className="flex-1 min-w-0 flex flex-col gap-2">
                            <Select
                                id="outbound-order"
                                allowClear
                                showSearch
                                optionFilterProp="label"
                                loading={loadingOrders}
                                disabled={saving}
                                placeholder="Chọn phiếu xuất đã duyệt (tự điền quy cách & số tấm) hoặc bỏ trống"
                                value={selectedOrderId}
                                onChange={handleSelectOrder}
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
                            {selectedOrder && (selectedOrder.items?.length ?? 0) > 1 && (
                                <Select
                                    disabled={saving}
                                    placeholder="Chọn dòng vật tư trong phiếu"
                                    value={selectedOrderItemId}
                                    onChange={(itemId) => {
                                        const found = (selectedOrder.items || []).find((i) => i.id === itemId);
                                        applyOrderItem(found);
                                    }}
                                    options={(selectedOrder.items || []).map((it) => {
                                        const mat = it.material_specification?.material;
                                        const name = mat
                                            ? `${mat.code} · ${it.material_specification?.thickness_mm}mm`
                                            : it.material_specification_id;
                                        return {
                                            value: it.id,
                                            label: `${name} — Đã xuất ${it.executed_sheets}/${it.quantity_sheets} tấm`,
                                        };
                                    })}
                                />
                            )}
                        </div>
                    </div>

                    {/* 1. Chọn quy cách thép */}
                    <div className="w-full flex flex-col md:flex-row md:items-center mb-5">
                        <label htmlFor="outbound-material" className="md:w-[190px] text-[14px] text-[#404040] mb-2 md:mb-0">
                            Quy cách thép <span className="text-[#ff4d4f]">*</span>
                        </label>
                        <div className="flex-1 min-w-0">
                            <Select
                                id="outbound-material"
                                aria-label="Quy cách thép"
                                showSearch
                                optionFilterProp="label"
                                loading={loadingMaterials}
                                disabled={saving}
                                placeholder="Chọn vật tư và quy cách cần xuất kho"
                                value={materialId}
                                onChange={(val) => {
                                    setMaterialId(val);
                                    setDesignatedIds([]);
                                    setDraftDesignatedIds([]);
                                    setConfirmedAutoSelection(false);
                                }}
                                className="w-full rounded-md"
                                style={{ height: "40px" }}
                                suffixIcon={<img src="/icon.svg/dow.svg" alt="down" />}
                                options={materials.map(({ id, material, thickness_mm }) => ({
                                    value: id,
                                    label: `${material.code} · ${material.name} · ${material.width_mm} × ${material.length_mm} × ${thickness_mm} mm${material.material_grade ? ` · ${material.material_grade.code}` : ""}`,
                                }))}
                            />
                            {materialError && (
                                <div className="mt-1.5 text-[13px] text-red-500 font-medium">{materialError}</div>
                            )}
                        </div>
                    </div>

                    {/* 2. Chọn vị trí chỉ định (Switch giống hệt Bình Cơ) */}
                    <div className="w-full flex flex-col md:flex-row md:items-center mb-5">
                        <div className="md:w-[190px] text-[14px] text-[#404040] mb-2 md:mb-0">
                            Chọn vị trí chỉ định
                        </div>
                        <div className="flex-1 flex items-center gap-3 h-[40px]">
                            <Switch
                                aria-label="Chọn vị trí chỉ định"
                                checked={isDesignated}
                                disabled={saving}
                                style={{ backgroundColor: isDesignated ? "#076EB8" : undefined }}
                                className={isDesignated ? "!bg-[#076EB8] hover:!bg-[#055691]" : "!bg-gray-300 hover:!bg-gray-400"}
                                onChange={handleToggleDesignated}
                            />
                            <span className="text-[14px] text-[#545454]">
                                {isDesignated ? "Chỉ định vị trí lấy hàng" : "Ưu tiên tự động phân bổ vị trí"}
                            </span>
                        </div>
                    </div>

                    {/* 3. Số tấm cần xuất + card trạng thái */}
                    <div className="w-full flex flex-col md:flex-row md:items-start mb-6">
                        <label htmlFor="outbound-quantity" className="md:w-[190px] text-[14px] text-[#404040] md:pt-2 mb-2 md:mb-0">
                            Số tấm cần xuất <span className="text-[#ff4d4f]">*</span>
                        </label>
                        <div className="flex-1 min-w-0 flex flex-col gap-2">
                            <InputNumber
                                id="outbound-quantity"
                                aria-label="Số tấm cần xuất"
                                placeholder="Nhập số tấm cần xuất"
                                className="!w-full !h-[40px] flex items-center rounded-md"
                                min={1}
                                max={2147483647}
                                precision={0}
                                status={activeErrorBanner ? "error" : undefined}
                                value={quantity}
                                onChange={(val) => {
                                    setQuantity(val);
                                    setConfirmedAutoSelection(false);
                                }}
                                disabled={saving}
                            />

                            {plan && (
                                <div className="flex items-center justify-between text-xs text-gray-500 px-0.5 flex-wrap gap-1">
                                    <span>
                                        Tồn kho khả dụng:{" "}
                                        <strong className="text-blue-600 font-semibold">{plan.available_sheets}</strong>
                                        {plan.stored_sheets !== undefined && plan.stored_sheets !== plan.available_sheets && (
                                            <span className="text-gray-400"> / {plan.stored_sheets} tấm trên kệ</span>
                                        )}
                                    </span>
                                    {!isDesignated && plan.items.length > 0 && (
                                        <span className="text-gray-500">
                                            Lấy <strong className="text-emerald-700">{plan.total_sheets}</strong> tấm
                                            {plan.excess_sheets > 0 ? ` · Dư ${plan.excess_sheets} tấm` : ""}
                                        </span>
                                    )}
                                    {isDesignated && validDesignatedTrays.length > 0 && (
                                        <span className="text-gray-500">
                                            Đã chọn <strong className="text-emerald-700">{designatedTotalSheets}</strong> tấm
                                            {quantity !== null && designatedTotalSheets > quantity
                                                ? ` · Dư ${designatedTotalSheets - quantity} tấm`
                                                : quantity !== null && designatedTotalSheets < quantity
                                                    ? ` · Thiếu ${quantity - designatedTotalSheets} tấm`
                                                    : ""}
                                        </span>
                                    )}
                                </div>
                            )}

                            {/* Đang kiểm tra */}
                            {loadingSuggest && (
                                <div role="status" className="flex items-center gap-2 text-xs text-blue-600 animate-pulse py-1">
                                    <div className="w-3.5 h-3.5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
                                    <span>
                                        {isDesignated
                                            ? "Đang kiểm tra vị trí trong kho..."
                                            : "Đang kiểm tra vị trí vật tư đề xuất trong kho..."}
                                    </span>
                                </div>
                            )}

                            {/* Lỗi / Không đủ hàng */}
                            {!loadingSuggest && activeErrorBanner && (
                                <div className="flex flex-col gap-1 px-0.5">
                                    <div className="flex items-center justify-between gap-2">
                                        <div className="flex items-center gap-1.5 text-[13px] text-red-500 font-medium">
                                            <svg className="w-3.5 h-3.5 flex-shrink-0 text-red-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                                            </svg>
                                            <span>{activeErrorBanner}</span>
                                        </div>
                                        <button
                                            type="button"
                                            disabled={saving}
                                            onClick={() => setRevision((previous) => previous + 1)}
                                            className="shrink-0 text-xs font-medium text-[#076EB8] hover:underline cursor-pointer"
                                        >
                                            Kiểm tra lại gợi ý
                                        </button>
                                    </div>
                                    {unavailableReasons.length > 0 && (
                                        <div className="text-xs text-amber-700 pl-5">
                                            {unavailableReasons.join(" ")}
                                        </div>
                                    )}
                                    {!isDesignated && (
                                        <div className="flex items-center gap-1.5 text-xs text-gray-500 pl-5">
                                            <span>Chế độ đề xuất:</span>
                                            <span className="font-semibold text-gray-700">{MODE_LABELS[mode]}</span>
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* Card xanh lá — CHẾ ĐỘ TỰ ĐỘNG */}
                            {!isDesignated && !loadingSuggest && !activeErrorBanner && !!plan?.items.length && (
                                <section
                                    aria-label="Danh sách khay đề xuất"
                                    className="flex flex-col gap-2.5 bg-emerald-50/80 border border-emerald-200 rounded-lg p-3 mt-1 shadow-sm transition-all"
                                >
                                    <div className="flex items-center justify-between gap-2 flex-wrap">
                                        <div className="flex items-center gap-2 text-xs text-emerald-800 font-medium">
                                            <span className="relative flex h-2.5 w-2.5">
                                                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                                                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500" />
                                            </span>
                                            <span>Có vị trí đề xuất khả dụng</span>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={openDetailModal}
                                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white text-xs font-semibold rounded-md shadow transition-all cursor-pointer"
                                        >
                                            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                                            </svg>
                                            Xem chi tiết vật tư trong kho
                                        </button>
                                    </div>

                                    <div className="flex items-center gap-2 pt-2 border-t border-emerald-200/70 text-xs justify-between flex-wrap">
                                        <div className="flex items-center gap-2 flex-wrap">
                                            <span className="text-gray-700 font-medium shrink-0">Chế độ đề xuất đang chọn:</span>
                                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-semibold border bg-white text-blue-700 border-blue-200">
                                                <span className="w-2 h-2 rounded-full bg-blue-600" />
                                                {MODE_LABELS[mode]}
                                            </span>
                                        </div>
                                    </div>

                                    {confirmedAutoSelection && (
                                        <div className="flex items-center gap-2 pt-2 border-t border-emerald-200/70 text-xs flex-wrap">
                                            <span className="text-gray-700 font-medium shrink-0">Vị trí lấy:</span>
                                            <div className="flex items-center gap-1.5 flex-wrap">
                                                {plan.items.map((item) => (
                                                    <span
                                                        key={item.id}
                                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 text-xs font-medium whitespace-nowrap"
                                                    >
                                                        {item.location_code} ({item.tray_code})
                                                    </span>
                                                ))}
                                            </div>
                                        </div>
                                    )}
                                </section>
                            )}

                            {/* Card xanh lá — CHẾ ĐỘ CHỈ ĐỊNH VỊ TRÍ (giống hệt Bình Cơ dòng 1086-1168) */}
                            {isDesignated && !loadingSuggest && !activeErrorBanner && selectableCandidates.length > 0 && (
                                <section
                                    aria-label="Vị trí chỉ định lấy hàng"
                                    className="flex flex-col gap-2.5 bg-emerald-50/80 border border-emerald-200 rounded-lg p-3 mt-1 shadow-sm transition-all"
                                >
                                    <div className="flex items-center justify-between gap-2 flex-wrap">
                                        <div className="flex items-center gap-2 text-xs text-emerald-800 font-medium">
                                            <span className="relative flex h-2.5 w-2.5">
                                                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                                                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500" />
                                            </span>
                                            <span>Có vị trí khả dụng</span>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={openDetailModal}
                                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white text-xs font-semibold rounded-md shadow transition-all cursor-pointer"
                                        >
                                            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                                            </svg>
                                            Xem chi tiết vật tư trong kho
                                        </button>
                                    </div>

                                    <div className="flex items-center gap-2 pt-2 border-t border-emerald-200/70 text-xs justify-between flex-wrap">
                                        <div className="flex items-center gap-2 min-w-0 flex-1 flex-wrap">
                                            <span className="text-gray-700 font-medium shrink-0">Vị trí lấy:</span>
                                            {validDesignatedTrays.length > 0 ? (
                                                <div className="flex items-center gap-1.5 flex-wrap">
                                                    {validDesignatedTrays.map((item) => (
                                                        <span
                                                            key={item.id}
                                                            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 text-xs font-medium whitespace-nowrap"
                                                        >
                                                            <span>{item.location_code} ({item.tray_code})</span>
                                                            <button
                                                                type="button"
                                                                onClick={() => removeDesignatedTray(item.id)}
                                                                className="text-gray-400 hover:text-red-500 font-bold text-sm leading-none cursor-pointer"
                                                                title="Bỏ chọn"
                                                            >
                                                                ×
                                                            </button>
                                                        </span>
                                                    ))}
                                                </div>
                                            ) : (
                                                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-medium border bg-amber-50 text-amber-700 border-amber-200">
                                                    Chưa chọn vị trí (bấm &quot;Xem chi tiết&quot; để chọn)
                                                </span>
                                            )}
                                        </div>
                                        {validDesignatedTrays.length > 0 && (
                                            <button
                                                type="button"
                                                onClick={openDetailModal}
                                                className="text-xs text-emerald-700 hover:text-emerald-900 underline font-medium cursor-pointer shrink-0"
                                            >
                                                Đổi vị trí
                                            </button>
                                        )}
                                    </div>
                                </section>
                            )}
                        </div>
                    </div>

                    <ModalActionButtons
                        onClose={onClose}
                        isSubmitting={saving}
                        disabledSubmit={loadingSuggest || (!canSubmitAuto && !canSubmitDesignated)}
                        cancelText="Quay lại"
                        submitText="Bắt đầu xuất"
                    />
                </form>
            </BaseModal>

            {/* Popup Thông tin vị trí lưu trữ trên bản đồ (dùng chung cho cả Tự động & Chỉ định, giống CheckNode) */}
            <BaseModal
                title="Thông tin vị trí lưu trữ trên bản đồ"
                open={detailOpen}
                onClose={closeDetailModal}
                width={1060}
            >
                <div className="flex flex-col w-full gap-4">
                    {/* Thanh header xanh dương */}
                    <div className="w-full bg-blue-50/80 border border-blue-200 rounded-lg px-4 py-3 flex flex-col gap-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-xs text-gray-600 font-medium">Vật tư:</span>
                                <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold bg-blue-100 text-blue-800 border border-blue-300">
                                    {selectedMaterialLabel || "—"}
                                </span>
                                {quantity !== null && (
                                    <>
                                        <span className="text-xs text-gray-600 font-medium ml-1">SL cần xuất:</span>
                                        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-bold bg-purple-100 text-purple-800 border border-purple-300">
                                            {quantity}
                                        </span>
                                    </>
                                )}
                            </div>
                            <div className="flex items-center gap-2 text-xs">
                                {plan && plan.items.length > 0 && (
                                    <span className="text-emerald-700 font-bold flex items-center gap-1.5 bg-emerald-100 px-2.5 py-0.5 rounded-full border border-emerald-300">
                                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping" />
                                        {plan.items.length} vị trí đề xuất
                                    </span>
                                )}
                                <span className="text-gray-600 font-medium">
                                    Tìm thấy {popupItems.length} vị trí
                                </span>
                            </div>
                        </div>

                        {/* Chỉ hiện Radio Chế độ đề xuất khi ở chế độ TỰ ĐỘNG */}
                        {!isDesignated && (
                            <div className="flex items-center gap-3 pt-2 border-t border-blue-200/60 flex-wrap">
                                <span className="text-xs text-gray-700 font-semibold">Chế độ đề xuất:</span>
                                <Radio.Group
                                    value={draftMode}
                                    disabled={saving}
                                    onChange={(event) => setDraftMode(event.target.value)}
                                    className="flex items-center gap-4 text-xs"
                                >
                                    <Radio value="FEWEST" className="text-xs text-gray-800 font-medium">
                                        Xuất vừa đủ (Lấy ít khay nhất)
                                    </Radio>
                                    <Radio value="CONSOLIDATE" className="text-xs text-gray-800 font-medium">
                                        Gom khay lẻ (Giải phóng vị trí kho)
                                    </Radio>
                                </Radio.Group>
                            </div>
                        )}
                    </div>

                    {/* Lưới thẻ vị trí theo từng Module */}
                    {loadingSuggest ? (
                        <div className="flex items-center justify-center gap-2 py-12 text-sm text-blue-600">
                            <div className="w-4 h-4 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
                            <span>Đang tải danh sách vị trí...</span>
                        </div>
                    ) : groupedByModule.length > 0 ? (
                        <div className="flex flex-col gap-4 max-h-[430px] overflow-y-auto pr-1">
                            {groupedByModule.map(([moduleName, items]) => (
                                <div key={moduleName} className="bg-white border border-gray-200 rounded-xl p-4 shadow-xs">
                                    <div className="font-bold text-[15px] text-[#262626] pb-2 mb-3.5 border-b border-gray-400">
                                        {moduleName}
                                    </div>
                                    <div className="flex flex-wrap gap-3">
                                        {items.map((item) => {
                                            const isSelected = isDesignated
                                                ? draftDesignatedIds.includes(item.id)
                                                : true;
                                            const isRecommended = recommendedIdSet.has(item.id);
                                            const disabledCard = isDesignated && !item.selectable;

                                            const cardStyle = disabledCard
                                                ? "border border-gray-200 bg-gray-100/80 opacity-65 cursor-not-allowed"
                                                : isRecommended
                                                    ? isSelected
                                                        ? "border-2 border-emerald-500 ring-2 ring-emerald-400/60 ring-offset-1 bg-gradient-to-br from-[#ecfdf5] to-[#bbf7d0]/80 shadow-[0_0_14px_rgba(16,185,129,0.3)]"
                                                        : "border-2 border-emerald-400 bg-gradient-to-br from-[#ecfdf5] to-[#d1fae5]/80 shadow-[0_0_12px_rgba(16,185,129,0.2)] hover:border-emerald-500 hover:-translate-y-0.5"
                                                    : isSelected
                                                        ? "border-2 border-orange-500 ring-2 ring-orange-400/60 ring-offset-1 bg-gradient-to-br from-[#FFF6F0] to-[#FFE8D6] shadow-[0_0_14px_rgba(249,115,22,0.3)]"
                                                        : "border border-[#FFB380] bg-gradient-to-br from-[#FFF6F0] to-[#FFE8D6] shadow-[0_0_8px_rgba(249,115,22,0.08)] hover:border-orange-400 hover:shadow-[0_4px_12px_rgba(249,115,22,0.2)] hover:-translate-y-0.5";

                                            return (
                                                <div
                                                    key={item.id}
                                                    role={isDesignated ? "button" : undefined}
                                                    tabIndex={isDesignated && item.selectable ? 0 : undefined}
                                                    aria-pressed={isDesignated ? isSelected : undefined}
                                                    aria-disabled={disabledCard || undefined}
                                                    onClick={() => {
                                                        if (isDesignated && item.selectable) {
                                                            toggleDraftTray(item);
                                                        }
                                                    }}
                                                    onKeyDown={(event) => {
                                                        if (isDesignated && item.selectable && (event.key === "Enter" || event.key === " ")) {
                                                            event.preventDefault();
                                                            toggleDraftTray(item);
                                                        }
                                                    }}
                                                    className={`w-full sm:w-[192px] min-h-[146px] flex flex-col justify-between p-2.5 rounded-[10px] transition-all duration-150 ${
                                                        isDesignated && item.selectable ? "cursor-pointer" : isDesignated ? "" : "cursor-default"
                                                    } ${cardStyle}`}
                                                >
                                                    {/* Top row */}
                                                    <div className="flex items-center justify-between mb-1 h-[20px]">
                                                        {disabledCard ? (
                                                            <span className="px-2 py-0.5 rounded text-[10px] font-semibold text-amber-800 bg-amber-100 border border-amber-200 truncate max-w-[140px]">
                                                                {item.unavailable_reason || "Không khả dụng"}
                                                            </span>
                                                        ) : isSelected ? (
                                                            <span className={`px-2 py-0.5 rounded text-[10.5px] font-bold text-white shadow-xs ${
                                                                isRecommended ? "bg-emerald-600" : "bg-orange-600"
                                                            }`}>
                                                                ✓ Đã chọn
                                                            </span>
                                                        ) : isRecommended ? (
                                                            <span className="px-2 py-0.5 rounded text-[10.5px] font-bold text-white bg-emerald-600 shadow-xs">
                                                                ★ Đề xuất
                                                            </span>
                                                        ) : (
                                                            <span className="w-1" />
                                                        )}
                                                        <span className={`w-2.5 h-2.5 rounded-full ${
                                                            disabledCard ? "bg-gray-400" : isRecommended ? "bg-emerald-500" : "bg-orange-500"
                                                        }`} />
                                                    </div>

                                                    {/* Tên vị trí */}
                                                    <div className="text-center font-bold text-[13px] text-[#1f2937] my-1 truncate">
                                                        Tên vị trí: {item.location_code}
                                                    </div>

                                                    {/* Chi tiết khay */}
                                                    <div className="flex flex-col gap-0.5 text-[11.5px] text-gray-700 leading-snug px-0.5">
                                                        <span className="truncate">Khay: <strong>{item.tray_code}</strong></span>
                                                        <span>SL: <strong>{item.sheets}</strong> tấm</span>
                                                        <span className="truncate">Cổng: {item.port_code ?? "Nhận tại ô"}</span>
                                                    </div>

                                                    {/* Footer */}
                                                    <div className={`mt-2 pt-1.5 border-t text-center text-[11px] font-bold ${
                                                        disabledCard
                                                            ? "border-gray-200 text-gray-500"
                                                            : isRecommended
                                                                ? "border-emerald-300/80 text-emerald-700"
                                                                : "border-[#FFD5B8] text-orange-600"
                                                    }`}>
                                                        {disabledCard
                                                            ? "Không thể xuất"
                                                            : isRecommended
                                                                ? "★ Vị trí đề xuất"
                                                                : "Đã có vật tư"}
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            ))}
                        </div>
                    ) : (
                        <div className="py-10 text-center text-sm text-gray-500">
                            {activeErrorBanner || "Không có vị trí khả dụng."}
                        </div>
                    )}

                    {/* Footer Đã chọn + chips + Hủy / Xác nhận chọn */}
                    <div className="flex flex-wrap items-center gap-3 pt-3 border-t border-gray-200">
                        <div className="flex items-center gap-2 shrink-0">
                            <span className="text-sm font-medium text-gray-700">Đã chọn:</span>
                            <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                                {isDesignated ? validDraftDesignatedTrays.length : (plan?.items.length ?? 0)} vị trí
                            </span>
                            {isDesignated && validDraftDesignatedTrays.length > 0 && (
                                <span className="text-xs text-gray-500">
                                    ({draftDesignatedTotalSheets} tấm)
                                </span>
                            )}
                        </div>
                        <div className="flex-1 min-w-[180px] border border-gray-200 rounded-lg px-2.5 py-1.5 flex items-center gap-1.5 overflow-x-auto bg-white min-h-[38px]">
                            {(isDesignated ? validDraftDesignatedTrays : (plan?.items ?? [])).length > 0 ? (
                                (isDesignated ? validDraftDesignatedTrays : (plan?.items ?? [])).map((item) => (
                                    <span
                                        key={item.id}
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 text-xs font-medium whitespace-nowrap shrink-0"
                                    >
                                        <span>{item.location_code}</span>
                                        {isDesignated && (
                                            <button
                                                type="button"
                                                onClick={() => toggleDraftTray(item as OutboundCandidateItem)}
                                                className="text-gray-400 hover:text-red-500 font-bold text-sm leading-none cursor-pointer"
                                                title="Bỏ chọn"
                                            >
                                                ×
                                            </button>
                                        )}
                                    </span>
                                ))
                            ) : (
                                <span className="text-xs text-gray-400">
                                    {isDesignated
                                        ? "Chưa có vị trí nào được chọn (Click trên sơ đồ để chọn)"
                                        : "Chưa có vị trí đề xuất"}
                                </span>
                            )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0 ml-auto">
                            <button
                                type="button"
                                onClick={closeDetailModal}
                                className="px-5 py-1.5 rounded-full border border-gray-300 text-sm text-gray-600 hover:bg-gray-50 cursor-pointer"
                            >
                                Hủy
                            </button>
                            <button
                                type="button"
                                disabled={
                                    loadingSuggest ||
                                    (isDesignated ? validDraftDesignatedTrays.length === 0 : !plan?.items.length)
                                }
                                onClick={confirmDetailModal}
                                className="px-5 py-1.5 rounded-full bg-[#076EB8] hover:bg-[#055691] disabled:opacity-50 text-white text-sm font-medium cursor-pointer"
                            >
                                Xác nhận chọn ({isDesignated ? validDraftDesignatedTrays.length : (plan?.items.length ?? 0)})
                            </button>
                        </div>
                    </div>
                </div>
            </BaseModal>
        </>
    );
}
