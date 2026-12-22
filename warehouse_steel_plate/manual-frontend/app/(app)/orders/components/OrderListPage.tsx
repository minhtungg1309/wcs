"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Image from "next/image";
import { Button, DatePicker, Input, Space } from "antd";
import type { ColumnsType } from "antd/es/table";
import CustomTable from "@/components/ui/CustomTable";
import ModalThemeProvider from "@/components/ui/ModalThemeProvider";
import ModalConfirmDelete from "@/components/ui/ModalConfirmDelete";
import { useNotify } from "@/hook/notification/NotificationProvider";
import type {
  OrderApprovalStatus,
  OrderExecutionStatus,
  OrderRecord,
  OrderType,
} from "@/types/order";
import { deleteOrder, getOrders } from "../orderAction";
import ModalOrderForm from "./ModalOrderForm";
import ModalTimeline from "./ModalTimeline";
import {
  ApprovalStatusTag,
  ExecutionStatusTag,
  formatDateOnly,
} from "./OrderStatusTag";

const { RangePicker } = DatePicker;

const EDITABLE_STATUSES = new Set<OrderApprovalStatus>([
  "DRAFT",
  "PENDING",
  "REJECTED",
]);

function getCookie(name: string): string {
  if (typeof document === "undefined") return "";
  const match = document.cookie
    .split("; ")
    .find((row) => row.startsWith(`${name}=`));
  return match ? decodeURIComponent(match.split("=").slice(1).join("=")) : "";
}

const FilterHeaderIcon = ({ filtered }: { filtered?: boolean }) => (
  <Image
    src="/icon.svg/seachheader.svg"
    alt="Lọc"
    width={16}
    height={16}
    style={{
      width: "16px",
      height: "16px",
      opacity: filtered ? 1 : 0.85,
      filter: filtered ? "drop-shadow(0 0 2px rgba(255,255,255,0.8))" : "none",
      display: "inline-block",
      verticalAlign: "middle",
    }}
  />
);

export default function OrderListPage({ orderType }: { orderType: OrderType }) {
  const { success: showSuccess, error: showError } = useNotify();
  const isInbound = orderType === "INBOUND";

  const [currentUserId, setCurrentUserId] = useState<string>("");
  const [selectedWarehouseId, setSelectedWarehouseId] = useState<string | undefined>(
    undefined,
  );

  const [loading, setLoading] = useState(true);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);

  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [startDate, setStartDate] = useState<string | undefined>(undefined);
  const [endDate, setEndDate] = useState<string | undefined>(undefined);
  const [approvalFilter, setApprovalFilter] = useState<
    OrderApprovalStatus | undefined
  >(undefined);
  const [statusFilter, setStatusFilter] = useState<
    OrderExecutionStatus | undefined
  >(undefined);

  const [formModal, setFormModal] = useState<{
    open: boolean;
    mode: "create" | "edit" | "view";
    orderId: string | null;
  }>({ open: false, mode: "create", orderId: null });

  const [timelineOrderId, setTimelineOrderId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<OrderRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    setCurrentUserId(getCookie("accountId"));
    const wh = getCookie("selectedWarehouseId");
    if (wh) setSelectedWarehouseId(wh);

    const handleWarehouseChange = (event: Event) => {
      const detail = (event as CustomEvent<{ warehouseId?: string }>).detail;
      if (detail?.warehouseId) {
        setSelectedWarehouseId(detail.warehouseId);
        setPage(1);
      }
    };
    window.addEventListener("warehouse_changed", handleWarehouseChange);
    return () => {
      window.removeEventListener("warehouse_changed", handleWarehouseChange);
    };
  }, []);

  const fetchOrders = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getOrders({
        page,
        limit,
        type: orderType,
        warehouse_id: selectedWarehouseId || undefined,
        approval_status: approvalFilter,
        status: statusFilter,
        search: debouncedSearch || undefined,
        start_date: startDate,
        end_date: endDate,
      });
      if (!res.success || !res.data) {
        showError(res.error || "Không thể tải danh sách phiếu");
        return;
      }
      setOrders(res.data.items || []);
      setTotal(res.data.total || 0);
    } finally {
      setLoading(false);
    }
  }, [
    page,
    limit,
    orderType,
    selectedWarehouseId,
    approvalFilter,
    statusFilter,
    debouncedSearch,
    startDate,
    endDate,
    showError,
  ]);

  useEffect(() => {
    fetchOrders();
  }, [fetchOrders]);

  const handleTableChange = (_pagination: any, filters: any) => {
    const nextApproval =
      filters?.approval_status && filters.approval_status.length > 0
        ? (String(filters.approval_status[0]) as OrderApprovalStatus)
        : undefined;
    const nextStatus =
      filters?.status && filters.status.length > 0
        ? (String(filters.status[0]) as OrderExecutionStatus)
        : undefined;
    setApprovalFilter(nextApproval);
    setStatusFilter(nextStatus);
    setPage(1);
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await deleteOrder(deleteTarget.id);
      if (!res.success) {
        showError(res.error || "Không thể xóa phiếu");
        return;
      }
      showSuccess(res.message || "Đã xóa phiếu");
      setDeleteTarget(null);
      fetchOrders();
    } finally {
      setDeleting(false);
    }
  };

  const columns: ColumnsType<OrderRecord> = useMemo(
    () => [
      {
        title: "STT",
        key: "stt",
        width: 60,
        align: "center",
        render: (_: any, __: any, index: number) =>
          String((page - 1) * limit + index + 1),
      },
      {
        title: "Mã phiếu",
        dataIndex: "code",
        key: "code",
        width: 220,
        align: "left",
        render: (text: string) => text || "-",
      },
      {
        title: "Người tạo",
        key: "creator",
        width: 170,
        align: "left",
        render: (_: any, record: OrderRecord) =>
          record.creator?.name || record.creator?.username || "-",
      },
      {
        title: "Ngày tạo",
        dataIndex: "created_at",
        key: "created_at",
        width: 125,
        align: "center",
        render: (text: string) => formatDateOnly(text),
      },
      {
        title: "Diễn giải",
        dataIndex: "description",
        key: "description",
        width: 240,
        align: "left",
        render: (text: string) => text || "-",
      },
      {
        title: "Trạng thái duyệt",
        dataIndex: "approval_status",
        key: "approval_status",
        width: 165,
        align: "center",
        filters: [
          { text: "Chờ gửi duyệt", value: "PENDING" },
          { text: "Đang xử lý", value: "IN_PROGRESS" },
          { text: "Hoàn thành", value: "APPROVED" },
          { text: "Bị trả lại", value: "REJECTED" },
        ],
        filterMultiple: false,
        filteredValue: approvalFilter ? [approvalFilter] : null,
        filterIcon: (filtered: boolean) => <FilterHeaderIcon filtered={filtered} />,
        render: (status: OrderApprovalStatus) => (
          <ApprovalStatusTag status={status} pendingLabel="Chờ gửi duyệt" />
        ),
      },
      {
        title: isInbound ? "Trạng thái lưu kho" : "Trạng thái xuất kho",
        dataIndex: "status",
        key: "status",
        width: 165,
        align: "center",
        filters: isInbound
          ? [
              { text: "Chưa lưu kho", value: "PENDING" },
              { text: "Đang lưu kho", value: "IN_PROGRESS" },
              { text: "Đã lưu kho", value: "COMPLETED" },
            ]
          : [
              { text: "Chưa xuất kho", value: "PENDING" },
              { text: "Đang xuất kho", value: "IN_PROGRESS" },
              { text: "Đã xuất kho", value: "COMPLETED" },
            ],
        filterMultiple: false,
        filteredValue: statusFilter ? [statusFilter] : null,
        filterIcon: (filtered: boolean) => <FilterHeaderIcon filtered={filtered} />,
        render: (status: OrderExecutionStatus) => (
          <ExecutionStatusTag status={status} orderType={orderType} />
        ),
      },
      {
        title: "Hành động",
        key: "action",
        width: 140,
        align: "center",
        render: (_: any, record: OrderRecord) => {
          const statusEditable = EDITABLE_STATUSES.has(record.approval_status);
          const isCreator =
            !currentUserId ||
            String(record.created_by) === String(currentUserId);
          const canEdit = statusEditable && isCreator;
          const canDelete = statusEditable && isCreator;

          return (
            <Space size={8}>
              <Image
                src="/icon.svg/look.svg"
                title="Xem chi tiết"
                alt="Xem chi tiết"
                width={20}
                height={20}
                style={{ width: "20px", height: "20px", flexShrink: 0 }}
                onClick={() =>
                  setFormModal({ open: true, mode: "view", orderId: record.id })
                }
                className="cursor-pointer transition-opacity hover:opacity-80"
              />

              <Image
                src="/icon.svg/edit.svg"
                title={
                  canEdit
                    ? "Chỉnh sửa"
                    : !isCreator
                      ? "Chỉ người tạo mới được chỉnh sửa"
                      : "Chỉ được sửa phiếu chưa duyệt hoặc bị trả lại"
                }
                alt="Chỉnh sửa"
                width={20}
                height={20}
                style={{ width: "20px", height: "20px", flexShrink: 0 }}
                onClick={() =>
                  canEdit &&
                  setFormModal({ open: true, mode: "edit", orderId: record.id })
                }
                className={
                  canEdit
                    ? "cursor-pointer transition-opacity hover:opacity-80"
                    : "opacity-35 cursor-not-allowed select-none"
                }
              />

              <Image
                src="/icon.svg/retweet.svg"
                title="Xem quá trình duyệt"
                alt="Xem quá trình duyệt"
                width={20}
                height={20}
                style={{ width: "20px", height: "20px", flexShrink: 0 }}
                onClick={() => setTimelineOrderId(record.id)}
                className="cursor-pointer transition-opacity hover:opacity-80"
              />

              <Image
                src="/icon.svg/deteleedit.svg"
                title={
                  canDelete
                    ? "Xóa"
                    : "Chỉ được xóa phiếu chưa duyệt hoặc bị trả lại"
                }
                alt="Xóa"
                width={20}
                height={20}
                style={{ width: "20px", height: "20px", flexShrink: 0 }}
                onClick={() => canDelete && setDeleteTarget(record)}
                className={
                  canDelete
                    ? "cursor-pointer transition-opacity hover:opacity-80"
                    : "opacity-35 cursor-not-allowed select-none"
                }
              />
            </Space>
          );
        },
      },
    ],
    [page, limit, approvalFilter, statusFilter, isInbound, orderType, currentUserId],
  );

  return (
    <ModalThemeProvider>
      <div className="flex flex-col h-full min-h-0">
        <div className="flex flex-col md:flex-row justify-between md:items-center shrink-0 lg:!gap-4 md:gap-0">
          <div className="min-w-0 flex-1 mr-2">
            <h2 className="text-[#373838] font-medium leading-[100%] lg:text-[18px] pt-[10px] text-[14px] truncate m-0">
              {isInbound ? "Quản lý phiếu nhập kho" : "Quản lý phiếu xuất kho"}
            </h2>
          </div>

          <Space
            className="flex-wrap pt-[10px] items-center w-full md:w-auto [&>.ant-space-item]:w-full md:[&>.ant-space-item]:w-auto"
            style={{ gap: "10px" }}
          >
            <Input
              placeholder="Nhập vào tìm kiếm"
              prefix={
                <Image
                  src="/icon.svg/seach1.svg"
                  alt="search"
                  width={18}
                  height={18}
                  className="mr-[8px]"
                />
              }
              className="rounded-[8px] placeholder:text-[#545454] w-full md:!w-[280px]"
              style={{ fontSize: "15px", height: "40px" }}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />

            <div className="flex justify-between items-center w-full md:w-[270px] h-[40px] border border-[#DADBDD] rounded-[8px] bg-white px-[12px]">
              <div className="flex-1 min-w-0">
                <RangePicker
                  variant="borderless"
                  allowClear
                  className="w-full !px-0"
                  format="DD/MM/YYYY"
                  placeholder={["Từ ngày", "Đến ngày"]}
                  separator={<span className="text-[#54545499] text-[16px]">⇀</span>}
                  suffixIcon={null}
                  onChange={(dates) => {
                    setStartDate(
                      dates && dates[0] ? dates[0].format("YYYY-MM-DD") : undefined,
                    );
                    setEndDate(
                      dates && dates[1] ? dates[1].format("YYYY-MM-DD") : undefined,
                    );
                    setPage(1);
                  }}
                />
              </div>
              <Image
                src="/icon.svg/date.svg"
                alt="date"
                width={16}
                height={16}
                className="shrink-0"
              />
            </div>

            <Button
              className="!h-[40px] !w-full md:!w-[152px] !px-[0px] rounded-[8px] flex items-center justify-center gap-[8px] !border-[#076EB8] !text-[#076EB8] !text-[15px]"
              icon={
                <Image
                  src="/icon.svg/add.svg"
                  alt="Tạo phiếu mới"
                  width={20}
                  height={20}
                />
              }
              onClick={() =>
                setFormModal({ open: true, mode: "create", orderId: null })
              }
            >
              Tạo phiếu mới
            </Button>
          </Space>
        </div>

        <div className="w-[calc(100%+30px)] -ml-[15px] h-[1px] mt-[10px] bg-gray-200 mb-[7px] shrink-0" />

        <div className="flex-1 min-h-0">
          <CustomTable
            dataTable={orders}
            columns={columns}
            keyIndex="id"
            loading={loading}
            onChange={handleTableChange}
            pagination={{
              current: page,
              pageSize: limit,
              total,
              onChange: (p: number, l: number) => {
                setPage(p);
                setLimit(l);
              },
            }}
          />
        </div>

        <ModalOrderForm
          open={formModal.open}
          mode={formModal.mode}
          orderType={orderType}
          orderId={formModal.orderId}
          onClose={() => setFormModal((prev) => ({ ...prev, open: false }))}
          onSuccess={fetchOrders}
        />

        <ModalTimeline
          open={Boolean(timelineOrderId)}
          orderId={timelineOrderId}
          onClose={() => setTimelineOrderId(null)}
        />

        <ModalConfirmDelete
          open={Boolean(deleteTarget)}
          loading={deleting}
          onClose={() => setDeleteTarget(null)}
          onConfirm={handleConfirmDelete}
          title="Xác nhận xóa"
          content={`Bạn có chắc chắn muốn xóa ${isInbound ? "phiếu nhập kho" : "phiếu xuất kho"} ${deleteTarget?.code || ""} không?`}
        />
      </div>
    </ModalThemeProvider>
  );
}
