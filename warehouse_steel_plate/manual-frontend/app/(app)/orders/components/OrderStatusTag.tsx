"use client";

import React from "react";
import type {
  OrderApprovalStatus,
  OrderExecutionStatus,
  OrderType,
  OutboundType,
} from "@/types/order";

export function ApprovalStatusTag({
  status,
  pendingLabel = "Chờ bạn duyệt",
}: {
  status?: OrderApprovalStatus | string;
  pendingLabel?: string;
}) {
  if (!status) return <span>-</span>;
  const s = String(status).trim().toUpperCase();

  if (s === "DRAFT" || s === "PENDING") {
    return (
      <span className="inline-flex items-center justify-center px-3 py-1 rounded-full text-[13px] font-medium bg-[#F5F5F5] text-[#545454] border border-[#D9D9D9] min-w-[110px]">
        {s === "DRAFT" ? "Lưu nháp" : pendingLabel}
      </span>
    );
  }
  if (s === "IN_PROGRESS") {
    return (
      <span className="inline-flex items-center justify-center px-3 py-1 rounded-full text-[13px] font-medium bg-[#E6F4FF] text-[#076EB8] border border-[#B3D8FF]/60 min-w-[110px]">
        Đang xử lý
      </span>
    );
  }
  if (s === "REJECTED") {
    return (
      <span className="inline-flex items-center justify-center px-3 py-1 rounded-full text-[13px] font-medium bg-[#FFF1F0] text-[#FF4D4F] border border-[#FFA39E]/60 min-w-[110px]">
        Bị trả lại
      </span>
    );
  }
  if (s === "APPROVED" || s === "COMPLETED") {
    return (
      <span className="inline-flex items-center justify-center px-3 py-1 rounded-full text-[13px] font-medium bg-[#E6F8EB] text-[#28A745] border border-[#B7EB8F]/60 min-w-[110px]">
        Hoàn thành
      </span>
    );
  }
  return (
    <span className="inline-flex items-center justify-center px-3 py-1 rounded-full text-[13px] font-medium bg-[#F5F5F5] text-[#545454] min-w-[110px]">
      {status}
    </span>
  );
}

export function ExecutionStatusTag({
  status,
  orderType = "INBOUND",
}: {
  status?: OrderExecutionStatus | string;
  orderType?: OrderType;
}) {
  if (!status) return <span>-</span>;
  const s = String(status).trim().toUpperCase();
  const isOutbound = orderType === "OUTBOUND";

  if (s === "PENDING") {
    return (
      <span className="inline-flex items-center justify-center px-3 py-1 rounded-full text-[13px] font-medium bg-[#F5F5F5] text-[#545454] border border-[#D9D9D9] min-w-[110px]">
        {isOutbound ? "Chưa xuất kho" : "Chưa lưu kho"}
      </span>
    );
  }
  if (s === "IN_PROGRESS") {
    return (
      <span className="inline-flex items-center justify-center px-3 py-1 rounded-full text-[13px] font-medium bg-[#E6F4FF] text-[#076EB8] border border-[#B3D8FF]/60 min-w-[110px]">
        {isOutbound ? "Đang xuất kho" : "Đang lưu kho"}
      </span>
    );
  }
  if (s === "COMPLETED") {
    return (
      <span className="inline-flex items-center justify-center px-3 py-1 rounded-full text-[13px] font-medium bg-[#E6F8EB] text-[#28A745] border border-[#B7EB8F]/60 min-w-[110px]">
        {isOutbound ? "Đã xuất kho" : "Đã lưu kho"}
      </span>
    );
  }
  if (s === "CANCELLED") {
    return (
      <span className="inline-flex items-center justify-center px-3 py-1 rounded-full text-[13px] font-medium bg-[#FFF1F0] text-[#FF4D4F] border border-[#FFA39E]/60 min-w-[110px]">
        Đã hủy
      </span>
    );
  }
  return (
    <span className="inline-flex items-center justify-center px-3 py-1 rounded-full text-[13px] font-medium bg-[#F5F5F5] text-[#545454] min-w-[110px]">
      {status}
    </span>
  );
}

export function getOrderTypeText(
  type?: OrderType | string,
  outboundType?: OutboundType | null,
): string {
  if (type === "INBOUND") return "Phiếu nhập kho thép tấm";
  if (type === "OUTBOUND") {
    if (outboundType === "SALE_OUTBOUND") return "Phiếu xuất bán";
    if (outboundType === "ORDER_OUTBOUND") return "Phiếu xuất theo đơn hàng";
    if (outboundType === "REQUEST_OUTBOUND") return "Phiếu xuất theo yêu cầu";
    return "Phiếu xuất kho thép tấm";
  }
  return type || "-";
}

export function OrderTypeTag({
  type,
  outboundType,
}: {
  type: OrderType;
  outboundType?: OutboundType | null;
}) {
  return <span>{getOrderTypeText(type, outboundType)}</span>;
}

export function formatDateTime(value?: string | null): string {
  if (!value) return "-";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())} ${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}

export function formatDateOnly(value?: string | null): string {
  if (!value) return "-";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}
