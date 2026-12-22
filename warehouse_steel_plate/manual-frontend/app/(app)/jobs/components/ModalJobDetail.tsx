"use client";

import BaseModal from "@/components/ui/BaseModal";
import Image from "next/image";
import { useEffect, useState } from "react";
import { Button, Popconfirm, Spin, Tag } from "antd";
import { useToast } from "@/components/ui/Toast";
import { confirmTrayMovement } from "../../trays/trayAction";
import { cancelJob, getJobById, markOutboundAtPort, type TrayJob } from "../jobAction";

const STATUS_BADGE: Record<string, { label: string; bg: string; color: string }> = {
    COMPLETED: { label: "Hoàn tất", bg: "#E6F4EA", color: "#137333" },
    PENDING: { label: "Chờ xử lý", bg: "#FEF7E0", color: "#B06000" },
    RUNNING: { label: "Đang thực hiện", bg: "#E8F0FE", color: "#1967D2" },
    FAILED: { label: "Thất bại", bg: "#FCE8E6", color: "#C5221F" },
    CANCELLED: { label: "Đã hủy", bg: "#FCE8E6", color: "#C5221F" },
};

const TRAY_STATUS_LABELS: Record<string, string> = {
    IDLE: "Sẵn sàng",
    IN_TRANSIT: "Đang di chuyển",
    LOCKED: "Đang khóa",
    COMPLETED: "Đã xuất kho",
};

const STEP_LABELS: Record<string, { label: string; color: string }> = {
    PUSH_BACK: { label: "Đẩy vào ô 2", color: "gold" },
    INBOUND: { label: "Nhập kho", color: "blue" },
    OUTBOUND: { label: "Ra cổng xuất", color: "green" },
    PULL_FORWARD: { label: "Móc kéo lên ô 1", color: "cyan" },
    RESHUFFLE: { label: "Chuyển qua Buffer", color: "orange" },
};

interface ModalJobDetailProps {
    open: boolean;
    job: TrayJob | null;
    warehouseId: string;
    canComplete: boolean;
    canCancel: boolean;
    onArrived: () => void;
    onCompleted: () => void;
    onClose: () => void;
}

export default function ModalJobDetail({
    open,
    job,
    warehouseId,
    canComplete,
    canCancel,
    onArrived,
    onCompleted,
    onClose,
}: ModalJobDetailProps) {
    const [detail, setDetail] = useState<TrayJob | null>(job);
    const [loadingDetail, setLoadingDetail] = useState(false);
    const [saving, setSaving] = useState(false);
    const { showSuccess, showError } = useToast();

    useEffect(() => {
        setDetail(job);
        if (!open || !job?.id || !warehouseId) return;

        let active = true;
        setLoadingDetail(true);
        getJobById(job.id, warehouseId)
            .then((res) => {
                if (active && res.success && res.data) {
                    setDetail(res.data as TrayJob);
                }
            })
            .finally(() => {
                if (active) setLoadingDetail(false);
            });

        return () => {
            active = false;
        };
    }, [open, job, warehouseId]);

    if (!job) return null;
    const data = detail ?? job;

    const isInbound = data.job_type === "INBOUND";
    const running = !isInbound && data.status === "RUNNING" && Boolean(data.outbound_steps?.length);
    const queued = !isInbound && data.status === "PENDING" && Boolean(data.outbound_batch_id);
    const portOccupied = Boolean(data.to_location?.is_occupied);
    const needsArrival = Boolean(data.to_location) && !portOccupied;
    const outboundSteps = data.outbound_steps ?? [];
    const outboundIndex = outboundSteps.findIndex((step) => step.kind === "OUTBOUND");
    const needsBufferReturn = outboundIndex >= 0 &&
        outboundSteps.slice(outboundIndex + 1).some((step) => step.kind === "RESHUFFLE");

    const formatDateTime = (value?: string | null) => {
        if (!value) return "-";
        const d = new Date(value);
        if (Number.isNaN(d.getTime())) return "-";
        return d.toLocaleString("vi-VN", {
            timeZone: "Asia/Ho_Chi_Minh",
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
            day: "2-digit",
            month: "2-digit",
            year: "numeric",
            hour12: false,
        });
    };

    const formatLocation = (loc?: { code?: string | null; name?: string | null } | null) => {
        if (!loc?.code) return "-";
        if (loc.name && loc.name.trim() && loc.name.trim() !== loc.code.trim()) {
            return `${loc.code} (${loc.name})`;
        }
        return loc.code;
    };

    const statusBadge = STATUS_BADGE[data.status] ?? {
        label: data.status,
        bg: "#F0F0F0",
        color: "#595959",
    };

    const storageLocation = isInbound ? data.to_location : data.from_location;
    const gateLocation = isInbound ? data.from_location : data.to_location;

    const spec = data.tray?.material_specification;
    const material = spec?.material;
    const outboundTxn = data.stock_transactions?.find((t) => t.txn_type === "OUTBOUND");
    const displaySheets =
        !isInbound && data.status === "COMPLETED" && outboundTxn
            ? Math.abs(outboundTxn.delta_sheets)
            : data.tray?.total_sheets;
    const displayWeight =
        !isInbound && data.status === "COMPLETED" && outboundTxn
            ? Math.abs(Number(outboundTxn.delta_weight_kg))
            : data.tray?.current_weight_kg != null
                ? Number(data.tray.current_weight_kg)
                : null;

    const recordArrival = async () => {
        if (saving) return;
        setSaving(true);
        try {
            const result = await markOutboundAtPort(warehouseId, data.id);
            if (result.success) {
                showSuccess(result.message || "Đã ghi nhận khay tới cổng xuất");
                setDetail((prev) =>
                    prev && prev.to_location
                        ? {
                            ...prev,
                            to_location: { ...prev.to_location, is_occupied: true },
                            tray: prev.tray ? { ...prev.tray, status: "IN_TRANSIT" } : prev.tray,
                        }
                        : prev,
                );
                onArrived();
            } else {
                showError(result.error || "Không thể ghi nhận khay tới cổng");
            }
        } finally {
            setSaving(false);
        }
    };

    const finish = async (cancel: boolean) => {
        if (!data.tray?.id || saving) return;
        setSaving(true);
        try {
            const result = cancel
                ? await cancelJob(data.id, warehouseId)
                : await confirmTrayMovement(warehouseId, data.tray.id, {
                    job_type: "OUTBOUND",
                    request_id: data.id,
                    location_id: data.from_location?.id,
                });
            if (result.success) {
                showSuccess(result.message || (cancel ? "Đã hủy lệnh xuất" : "Đã hoàn thành xuất kho"));
                onCompleted();
            } else {
                showError(result.error || "Không thể cập nhật job xuất");
            }
        } finally {
            setSaving(false);
        }
    };

    const startQueued = async () => {
        if (!data.tray?.id || saving) return;
        setSaving(true);
        try {
            const result = await confirmTrayMovement(warehouseId, data.tray.id, {
                job_type: "OUTBOUND", request_id: data.id,
            }, true);
            if (result.success) {
                showSuccess(result.message || "Đã bắt đầu lệnh xuất");
                onCompleted();
            } else {
                showError(result.error || "Không thể bắt đầu lệnh xuất");
            }
        } finally {
            setSaving(false);
        }
    };

    return (
        <BaseModal
            title={isInbound ? "Xem thông tin lệnh nhập kho" : "Xem thông tin lệnh xuất kho"}
            open={open}
            onClose={onClose}
            width={1000}
            bodyClassName="items-start"
        >
            <div className="flex flex-col w-full gap-[14px] max-h-[calc(100vh-150px)] overflow-y-auto pr-0.5">
                {queued && (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">
                        <span>Lệnh này sẽ chạy sau khi lệnh trước trong nhóm hoàn tất và cổng sẵn sàng.</span>
                        <div className="flex flex-wrap gap-2">
                            {canCancel && <Popconfirm title="Hủy lệnh đang chờ?" onConfirm={() => finish(true)}>
                                <Button danger disabled={saving}>Hủy job</Button>
                            </Popconfirm>}
                            {canComplete && <Button type="primary" loading={saving} onClick={startQueued}>
                                Bắt đầu xuất
                            </Button>}
                        </div>
                    </div>
                )}
                {/* Banner xác nhận cho lệnh xuất đang thực hiện */}
                {running && (
                    <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 p-3.5 bg-amber-50 border border-amber-200 rounded-[12px] text-amber-900 text-[13px]">
                        <span>
                            {needsArrival
                                ? `Lệnh xuất đang giữ cổng ${formatLocation(gateLocation)}. Khi khay ${data.tray?.tray_code ?? ""} đã tới cổng, hãy bấm ghi nhận.`
                                : `Khay ${data.tray?.tray_code ?? ""} đã tới cổng ${formatLocation(gateLocation)}. Lấy khay khỏi cổng${needsBufferReturn ? " và đưa khay chắn từ Buffer về ô ngoài" : ""} trước khi xác nhận hoàn thành.`}
                        </span>
                        <div className="flex items-center gap-2 shrink-0">
                            {canCancel && !portOccupied && (
                                <Popconfirm
                                    title="Các khay vẫn ở vị trí ban đầu và có thể giải phóng cổng?"
                                    onConfirm={() => finish(true)}
                                    okText="Hủy job"
                                    cancelText="Quay lại"
                                >
                                    <Button danger disabled={saving}>Hủy job</Button>
                                </Popconfirm>
                            )}
                            {canComplete && needsArrival && (
                                <Popconfirm
                                    title="Khay đã tới cổng xuất?"
                                    onConfirm={recordArrival}
                                    okText="Ghi nhận"
                                    cancelText="Chưa tới"
                                >
                                    <Button type="primary" loading={saving} className="!bg-[#076EB8]">
                                        Ghi nhận khay đã tới cổng
                                    </Button>
                                </Popconfirm>
                            )}
                            {canComplete && !needsArrival && (
                                <Popconfirm
                                    title={
                                        data.to_location
                                            ? "Đã lấy khay khỏi cổng và hoàn thành mọi bước di chuyển?"
                                            : "Đã lấy khay và hoàn thành mọi bước di chuyển?"
                                    }
                                    onConfirm={() => finish(false)}
                                    okText="Xác nhận"
                                    cancelText="Chưa xong"
                                >
                                    <Button type="primary" loading={saving} className="!bg-[#076EB8]">
                                        Xác nhận hoàn thành
                                    </Button>
                                </Popconfirm>
                            )}
                        </div>
                    </div>
                )}

                {/* 1. Short Card Info */}
                <div className="w-full flex flex-col rounded-[16px] overflow-hidden border border-[#EBF2FF]">
                    <div className="w-full bg-[#EBF2FF] px-4 py-3 flex items-center justify-between gap-3">
                        <span className="text-[#076EB8] font-medium text-[16px]">
                            {data.code || "-"}
                        </span>
                        <span
                            className="px-3 py-1 rounded-full text-[13px] font-medium shrink-0"
                            style={{ backgroundColor: statusBadge.bg, color: statusBadge.color }}
                        >
                            {statusBadge.label}
                        </span>
                    </div>

                    <div className="w-full bg-white px-3 py-3 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                            <div className="shrink-0">
                                <Image src="/icon.svg/qrcode.svg" alt="Mã khay" width={20} height={20} />
                            </div>
                            <div className="flex flex-col min-w-0">
                                <span className="text-[13px] text-[#545454]/60">Mã khay</span>
                                <span className="text-[14px] text-[#484848] font-medium truncate">
                                    {data.tray?.tray_code || "-"}
                                </span>
                            </div>
                        </div>

                        <div className="flex items-center gap-2.5 min-w-0">
                            <div className="shrink-0">
                                <Image src="/icon.svg/setting.svg" alt="Loại lệnh" width={20} height={20} />
                            </div>
                            <div className="flex flex-col min-w-0">
                                <span className="text-[13px] text-[#545454]/60">Loại lệnh</span>
                                <span className="text-[14px] text-[#484848] font-normal truncate">
                                    {isInbound ? "Nhập kho" : "Xuất kho"}
                                </span>
                            </div>
                        </div>

                        <div className="flex items-center gap-2.5 min-w-0">
                            <div className="shrink-0">
                                <Image src="/icon.svg/creator.svg" alt="Người tạo" width={20} height={20} />
                            </div>
                            <div className="flex flex-col min-w-0">
                                <span className="text-[13px] text-[#545454]/60">Người tạo</span>
                                <span className="text-[14px] text-[#484848] font-normal truncate">
                                    {data.created_by || "Hệ thống"}
                                </span>
                            </div>
                        </div>

                        <div className="flex items-center gap-2.5 min-w-0">
                            <div className="shrink-0">
                                <Image src="/icon.svg/calendar.svg" alt="Ngày tạo" width={20} height={20} />
                            </div>
                            <div className="flex flex-col min-w-0">
                                <span className="text-[13px] text-[#545454]/60">Ngày tạo</span>
                                <span className="text-[14px] text-[#484848] font-normal truncate" title={formatDateTime(data.created_at)}>
                                    {formatDateTime(data.created_at)}
                                </span>
                            </div>
                        </div>

                        <div className="flex items-center gap-2.5 min-w-0">
                            <div className="shrink-0">
                                <Image src="/icon.svg/clock.svg" alt="Thời gian hoàn thành" width={20} height={20} />
                            </div>
                            <div className="flex flex-col min-w-0">
                                <span className="text-[13px] text-[#545454]/60">Thời gian hoàn thành</span>
                                <span className="text-[14px] text-[#484848] font-normal truncate" title={formatDateTime(data.finished_at)}>
                                    {formatDateTime(data.finished_at)}
                                </span>
                            </div>
                        </div>
                    </div>
                </div>

                {/* 2. Thông tin khay & vật tư */}
                <div className="w-full flex flex-col p-3 md:p-4 bg-white border border-[#1890FF]/30 rounded-[12px]">
                    <div className="text-[#076EB8] text-[16px] font-medium pb-2 border-b border-[#E7ECFC] flex items-center justify-between">
                        <span>Thông tin khay hàng</span>
                        {loadingDetail && <Spin size="small" />}
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-12 gap-4 mt-3">
                        {/* Cột trái: Thông tin chung */}
                        <div className="md:col-span-5 flex flex-col gap-2.5">
                            <div className="text-[14px] text-[#484848] font-medium">
                                Thông tin chung
                            </div>
                            <div className="flex flex-col gap-2 pl-2">
                                <div className="flex items-center gap-2">
                                    <span className="text-[13px] text-[#545454]/60 min-w-[115px]">Loại khay</span>
                                    <span className="text-[14px] text-[#484848]">
                                        {data.tray?.tray_type?.name || data.tray?.tray_type?.code || "-"}
                                    </span>
                                </div>
                                <div className="flex items-center gap-2">
                                    <span className="text-[13px] text-[#545454]/60 min-w-[115px]">Mác thép</span>
                                    <span className="text-[14px] text-[#484848]">
                                        {material?.material_grade?.code || "-"}
                                    </span>
                                </div>
                                <div className="flex items-center gap-2">
                                    <span className="text-[13px] text-[#545454]/60 min-w-[115px]">Khối lượng</span>
                                    <span className="text-[14px] text-[#484848]">
                                        {displayWeight != null ? `${displayWeight.toLocaleString("vi-VN")} kg` : "-"}
                                        {data.tray?.status ? ` • ${TRAY_STATUS_LABELS[data.tray.status] ?? data.tray.status}` : ""}
                                    </span>
                                </div>
                            </div>
                        </div>

                        {/* Cột phải: Chi tiết vật tư tấm */}
                        <div className="md:col-span-7 flex flex-col gap-2.5 md:border-l md:border-gray-100 md:pl-4">
                            <div className="flex items-center justify-between">
                                <span className="text-[14px] text-[#484848] font-medium">
                                    Vật tư trên khay
                                </span>
                                {displaySheets != null && (
                                    <span className="text-[13px] text-[#545454]/60">
                                        {displaySheets} tấm
                                    </span>
                                )}
                            </div>

                            {material || spec ? (
                                <div className="flex items-start gap-3">
                                    <div className="w-8 h-8 rounded-[4px] bg-[#EBF2FF] shrink-0 flex items-center justify-center mt-0.5">
                                        <Image src="/icon.svg/box.svg" alt="Vật tư" width={18} height={18} />
                                    </div>
                                    <div className="flex-1 flex flex-col gap-1 min-w-0">
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="text-[14px] text-black/80 font-medium truncate">
                                                {material?.name || material?.code || "-"}
                                            </span>
                                            {displaySheets != null && (
                                                <span className="text-[14px] text-black/60 shrink-0 font-medium">
                                                    x{displaySheets} tấm
                                                </span>
                                            )}
                                        </div>
                                        <div className="text-[13px] text-black/60">
                                            {material?.code || "-"}
                                            {spec?.thickness_mm != null ? ` • Dày ${spec.thickness_mm} mm` : ""}
                                            {material?.width_mm && material?.length_mm
                                                ? ` • Khổ ${Number(material.width_mm)} × ${Number(material.length_mm)} mm`
                                                : ""}
                                        </div>
                                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-[#545454]/70 mt-0.5">
                                            {spec?.weight_per_sheet_kg != null && (
                                                <span>Trọng lượng/tấm: {Number(spec.weight_per_sheet_kg).toLocaleString("vi-VN")} kg</span>
                                            )}
                                            {spec?.max_sheets_per_tray != null && (
                                                <span>Định mức: tối đa {spec.max_sheets_per_tray} tấm/khay</span>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            ) : (
                                <div className="text-gray-400 text-sm py-3 italic">
                                    {loadingDetail ? "Đang tải thông tin vật tư..." : "Không có thông tin chi tiết vật tư."}
                                </div>
                            )}
                        </div>
                    </div>
                </div>

                {/* 3. Thông tin vị trí & Trình tự di chuyển */}
                <div className="w-full flex flex-col p-3 md:p-4 bg-white border border-[#1890FF]/30 rounded-[12px]">
                    <div className="text-[#076EB8] text-[16px] font-medium pb-2 border-b border-[#E7ECFC]">
                        Thông tin vị trí
                    </div>
                    <div className="flex flex-col gap-3 mt-3">
                        <div className="flex items-center gap-2.5">
                            <div className="shrink-0">
                                <Image src="/icon.svg/location.svg" alt="Vị trí lưu" width={20} height={20} />
                            </div>
                            <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-[14px] text-[#545454]/60 min-w-[130px]">Vị trí lưu</span>
                                <span className="text-[14px] text-[#484848] font-medium">
                                    {formatLocation(storageLocation)}
                                </span>
                            </div>
                        </div>

                        <div className="flex items-center gap-2.5">
                            <div className="shrink-0">
                                <Image src="/icon.svg/gate.svg" alt="Cổng" width={20} height={20} />
                            </div>
                            <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-[14px] text-[#545454]/60 min-w-[130px]">
                                    {isInbound ? "Cổng nhập kho" : "Cổng xuất kho"}
                                </span>
                                <span className="text-[14px] text-[#484848] font-medium">
                                    {formatLocation(gateLocation)}
                                </span>
                                {running && data.to_location && (
                                    <Tag color={portOccupied ? "orange" : "blue"} className="!m-0">
                                        {portOccupied ? "Khay đã tới cổng, chờ lấy" : "Đang giữ cổng để xuất"}
                                    </Tag>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Trình tự bước di chuyển (chỉ mở rộng khi đang giữ cổng hoặc có từ 2 bước trở lên) */}
                    {running && data.outbound_steps && data.outbound_steps.length > 0 && (
                        <div className="mt-3 pt-2.5 border-t border-[#E7ECFC] flex flex-col gap-1.5">
                            <span className="text-[13px] text-[#484848] font-medium">
                                Kế hoạch xuất đã giữ cổng ({data.outbound_steps.length} bước)
                            </span>
                            <div className="flex flex-col gap-1 text-[13px]">
                                {data.outbound_steps.map((step, index) => {
                                    const meta = STEP_LABELS[step.kind] ?? { label: step.kind, color: "default" };
                                    return (
                                        <div key={index} className="flex items-center gap-2 flex-wrap">
                                            <span className="font-medium text-[#545454]/70 min-w-[52px]">Bước {index + 1}:</span>
                                            <Tag color={meta.color} className="!m-0">{meta.label}</Tag>
                                            <span className="font-medium text-[#484848]">{step.tray_code}</span>
                                            <span className="text-[#545454]">
                                                {step.from_location_code || "Ngoài kho"} → {step.to_location_code || "Ngoài kho"}
                                            </span>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    )}

                    {!running && data.tray_movements && data.tray_movements.length > 1 && (
                        <div className="mt-3 pt-2.5 border-t border-[#E7ECFC] flex flex-col gap-1.5">
                            <span className="text-[13px] text-[#484848] font-medium">
                                Trình tự di chuyển ({data.tray_movements.length} bước)
                            </span>
                            <div className="flex flex-col gap-1 text-[13px]">
                                {data.tray_movements.map((mv, index) => (
                                    <div key={mv.id} className="flex items-center gap-2 flex-wrap">
                                        <span className="font-medium text-[#545454]/70 min-w-[52px]">Bước {index + 1}:</span>
                                        <span className="font-medium text-[#484848]">
                                            {mv.tray?.tray_code || data.tray?.tray_code || "-"}
                                        </span>
                                        <span className="text-[#545454]">
                                            {mv.from_location?.code || "Ngoài kho"} → {mv.to_location?.code || "Ngoài kho"}
                                        </span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </div>

                {/* Nút Đóng / Xác nhận chuẩn manual-snoul */}
                <div className="flex justify-center mt-1">
                    <Button
                        onClick={onClose}
                        className="!bg-[#076EB8] !text-white !border-none !rounded-[20px] !h-[36px] !px-8 !font-medium hover:!bg-[#065a96]"
                    >
                        Xác nhận
                    </Button>
                </div>
            </div>
        </BaseModal>
    );
}
