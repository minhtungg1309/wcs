"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Image from "next/image";
import { Button, DatePicker, Input, Space } from "antd";
import type { ColumnsType } from "antd/es/table";
import CustomTable from "@/components/ui/CustomTable";
import ModalThemeProvider from "@/components/ui/ModalThemeProvider";
import ModalConfirmDelete from "@/components/ui/ModalConfirmDelete";
import { useNotify } from "@/hook/notification/NotificationProvider";
import type { OrderApprovalStatus, OrderRecord, OrderType } from "@/types/order";
import {
  approveBulkOrders,
  approveOrderStep,
  getMyOrders,
} from "@/app/(app)/orders/orderAction";
import ModalOrderForm from "@/app/(app)/orders/components/ModalOrderForm";
import ModalTimeline from "@/app/(app)/orders/components/ModalTimeline";
import {
  ApprovalStatusTag,
  formatDateOnly,
  getOrderTypeText,
} from "@/app/(app)/orders/components/OrderStatusTag";
import RefuseApprove from "./RefuseApprove";

const { RangePicker } = DatePicker;

type FilterCardKey = "ALL" | "PENDING" | "IN_PROGRESS" | "APPROVED" | "REJECTED";

function getCookie(name: string): string {
  if (typeof document === "undefined") return "";
  const match = document.cookie
    .split("; ")
    .find((row) => row.startsWith(`${name}=`));
  return match ? decodeURIComponent(match.split("=").slice(1).join("=")) : "";
}

export default function ApproveOrderTable() {
  const { success: showSuccess, error: showError } = useNotify();

  const [currentUserId, setCurrentUserId] = useState<string>("");
  const [activeCard, setActiveCard] = useState<FilterCardKey>("PENDING");

  const [loading, setLoading] = useState(true);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);

  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [startDate, setStartDate] = useState<string | undefined>(undefined);
  const [endDate, setEndDate] = useState<string | undefined>(undefined);

  const [summary, setSummary] = useState({
    total: 0,
    pending: 0,
    inprogress: 0,
    approved: 0,
    rejected: 0,
  });

  const [selectedRowKeys, setSelectedRowKeys] = useState<React.Key[]>([]);

  const [viewModal, setViewModal] = useState<{
    open: boolean;
    orderId: string | null;
    type: OrderType;
  }>({ open: false, orderId: null, type: "INBOUND" });
  const [timelineOrderId, setTimelineOrderId] = useState<string | null>(null);

  const [approveTarget, setApproveTarget] = useState<OrderRecord | null>(null);
  const [rejectTarget, setRejectTarget] = useState<OrderRecord | null>(null);
  const [isBatchApproveOpen, setIsBatchApproveOpen] = useState(false);
  const [submittingAction, setSubmittingAction] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    setCurrentUserId(getCookie("accountId"));
  }, []);

  const isMyTurnToApprove = useCallback(
    (record: OrderRecord) => {
      if (
        record.approval_status !== "PENDING" &&
        record.approval_status !== "IN_PROGRESS"
      ) {
        return false;
      }
      const activeStep = (record.workflow_steps || []).find((s) => s.status === 0);
      if (!activeStep) return false;
      if (!currentUserId) return activeCard === "PENDING";
      return String(activeStep.account_id) === String(currentUserId);
    },
    [currentUserId, activeCard],
  );

  const fetchSummary = useCallback(async () => {
    const base = {
      limit: 1,
      page: 1,
      search: debouncedSearch || undefined,
      start_date: startDate,
      end_date: endDate,
    };
    const [allRes, pendingRes, inProgRes, approvedRes, rejectedRes] =
      await Promise.all([
        getMyOrders(base),
        getMyOrders({ ...base, approval_status: "PENDING" }),
        getMyOrders({ ...base, approval_status: "IN_PROGRESS" }),
        getMyOrders({ ...base, approval_status: "APPROVED" }),
        getMyOrders({ ...base, approval_status: "REJECTED" }),
      ]);
    setSummary({
      total: allRes.data?.total ?? 0,
      pending: pendingRes.data?.total ?? 0,
      inprogress: inProgRes.data?.total ?? 0,
      approved: approvedRes.data?.total ?? 0,
      rejected: rejectedRes.data?.total ?? 0,
    });
  }, [debouncedSearch, startDate, endDate]);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getMyOrders({
        page,
        limit,
        approval_status:
          activeCard === "ALL" ? undefined : (activeCard as OrderApprovalStatus),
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
      setSelectedRowKeys([]);
    } finally {
      setLoading(false);
    }
  }, [page, limit, activeCard, debouncedSearch, startDate, endDate, showError]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  useEffect(() => {
    fetchSummary();
  }, [fetchSummary]);

  const handleCardFilter = (card: FilterCardKey) => {
    setActiveCard(card);
    setPage(1);
    setSelectedRowKeys([]);
  };

  const handleConfirmApprove = async () => {
    if (!approveTarget) return;
    setSubmittingAction(true);
    try {
      const res = await approveOrderStep({
        order_id: approveTarget.id,
        status: 1,
      });
      if (res.success) {
        showSuccess(res.message || "Phê duyệt phiếu thành công!");
        setApproveTarget(null);
        await Promise.all([fetchData(), fetchSummary()]);
      } else {
        showError(res.error || "Không thể phê duyệt phiếu");
      }
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleConfirmBatchApprove = async () => {
    if (selectedRowKeys.length === 0) return;
    setSubmittingAction(true);
    try {
      const res = await approveBulkOrders({
        order_ids: selectedRowKeys.map(String),
        status: 1,
      });
      if (res.success && res.data) {
        if (res.data.failed > 0) {
          showError(
            `Duyệt thành công ${res.data.succeeded}/${res.data.total} phiếu (${res.data.failed} phiếu lỗi)`,
          );
        } else {
          showSuccess(res.message || "Duyệt hàng loạt thành công!");
        }
        setIsBatchApproveOpen(false);
        await Promise.all([fetchData(), fetchSummary()]);
      } else {
        showError(res.error || "Không thể duyệt hàng loạt");
      }
    } finally {
      setSubmittingAction(false);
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
        title: "Chức năng",
        key: "action",
        width: 145,
        align: "center",
        render: (_: any, record: OrderRecord) => {
          const myTurn = isMyTurnToApprove(record);
          const isCreator =
            Boolean(currentUserId) &&
            String(record.created_by) === String(currentUserId);
          const canApprove = myTurn;
          const canReject = myTurn && !isCreator;

          return (
            <div className="flex items-center justify-center gap-2">
              <Image
                src="/icon.svg/fail.svg"
                alt="Từ chối"
                title={canReject ? "Từ chối" : "Không thể từ chối"}
                width={20}
                height={20}
                onClick={() => canReject && setRejectTarget(record)}
                className={`transition-all ${
                  canReject
                    ? "cursor-pointer hover:opacity-80 select-none"
                    : "opacity-25 cursor-not-allowed pointer-events-none select-none"
                }`}
              />
              <Image
                src="/icon.svg/succes.svg"
                alt="Phê duyệt"
                title={canApprove ? "Phê duyệt" : "Không thể phê duyệt"}
                width={20}
                height={20}
                onClick={() => canApprove && setApproveTarget(record)}
                className={`transition-all ${
                  canApprove
                    ? "cursor-pointer hover:opacity-80 select-none"
                    : "opacity-25 cursor-not-allowed pointer-events-none select-none"
                }`}
              />
              <Image
                src="/icon.svg/retweet.svg"
                alt="Xem luồng duyệt"
                title="Xem luồng duyệt"
                width={20}
                height={20}
                onClick={() => setTimelineOrderId(record.id)}
                className="cursor-pointer hover:opacity-80 transition-opacity"
              />
              <Image
                src="/icon.svg/look.svg"
                alt="Xem chi tiết"
                title="Xem chi tiết"
                width={20}
                height={20}
                onClick={() =>
                  setViewModal({ open: true, orderId: record.id, type: record.type })
                }
                className="cursor-pointer hover:opacity-80 transition-opacity"
              />
            </div>
          );
        },
      },
      {
        title: "Loại phiếu",
        dataIndex: "type",
        key: "type",
        width: 210,
        align: "left",
        render: (_: any, record: OrderRecord) =>
          getOrderTypeText(record.type, record.outbound_type),
      },
      {
        title: "Mã phiếu",
        dataIndex: "code",
        key: "code",
        width: 210,
        align: "left",
        render: (text: string) => text || "-",
      },
      {
        title: "Người tạo",
        key: "creator",
        width: 180,
        align: "left",
        render: (_: any, record: OrderRecord) =>
          record.creator?.name || record.creator?.username || "-",
      },
      {
        title: "Ngày tạo",
        dataIndex: "created_at",
        key: "created_at",
        width: 130,
        align: "center",
        render: (text: string) => formatDateOnly(text),
      },
      {
        title: "Trạng thái duyệt",
        dataIndex: "approval_status",
        key: "approval_status",
        width: 160,
        align: "center",
        render: (status: OrderApprovalStatus, record: OrderRecord) => (
          <ApprovalStatusTag
            status={isMyTurnToApprove(record) ? "PENDING" : status}
            pendingLabel="Chờ bạn duyệt"
          />
        ),
      },
    ],
    [page, limit, currentUserId, isMyTurnToApprove],
  );

  const rowSelection = {
    selectedRowKeys,
    onChange: (keys: React.Key[]) => setSelectedRowKeys(keys),
    getCheckboxProps: (record: OrderRecord) => ({
      disabled: !isMyTurnToApprove(record),
    }),
  };

  const summaryCards: Array<{
    key: FilterCardKey;
    label: string;
    count: number;
    icon: string;
  }> = [
    { key: "ALL", label: "Tất cả", count: summary.total, icon: "/icon.svg/all.svg" },
    { key: "PENDING", label: "Chờ duyệt", count: summary.pending, icon: "/icon.svg/choduyet.svg" },
    { key: "IN_PROGRESS", label: "Đang xử lý", count: summary.inprogress, icon: "/icon.svg/dangxuly.svg" },
    { key: "APPROVED", label: "Hoàn thành", count: summary.approved, icon: "/icon.svg/hoanthanh.svg" },
    { key: "REJECTED", label: "Trả lại", count: summary.rejected, icon: "/icon.svg/quaylai.svg" },
  ];

  return (
    <ModalThemeProvider>
      <div className="flex flex-col h-full min-h-0">
        {/* Control Bar */}
        <div className="flex flex-col md:flex-row justify-between md:items-center shrink-0 lg:gap-4 gap-0">
          <div className="min-w-0 flex-1 mr-2 flex items-center gap-3">
            <h2 className="text-[#373838] font-medium leading-[100%] lg:text-[18px] pt-[10px] text-[16px] truncate m-0">
              Phê duyệt phiếu nhập / xuất
            </h2>
            {selectedRowKeys.length > 0 && (
              <span className="text-[13px] text-[#076EB8] font-medium pt-[10px]">
                Đã chọn: {selectedRowKeys.length} mục
              </span>
            )}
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
              disabled={selectedRowKeys.length === 0}
              icon={
                <Image
                  src="/icon.svg/duyethangloat.svg"
                  alt="Duyệt hàng loạt"
                  width={20}
                  height={20}
                  className={
                    selectedRowKeys.length === 0 ? "opacity-40 grayscale" : ""
                  }
                />
              }
              onClick={() => setIsBatchApproveOpen(true)}
              className="w-full md:w-auto !h-[40px] px-[16px] rounded-[10px] flex items-center justify-center gap-[8px] !border-[#076EB8] !text-[#076EB8] !text-[15px] font-normal disabled:!border-[#DADBDD] disabled:!text-[#8C8C8C]"
            >
              Duyệt hàng loạt
            </Button>
          </Space>
        </div>

        <div className="w-[calc(100%+30px)] -ml-[15px] h-[1px] mt-[10px] bg-gray-200 mb-[7px] shrink-0" />

        {/* 5 Summary Filter Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 shrink-0 my-1">
          {summaryCards.map((card) => (
            <div
              key={card.key}
              onClick={() => handleCardFilter(card.key)}
              className={`bg-white p-2.5 rounded-[12px] border transition-all cursor-pointer flex items-center justify-between ${
                activeCard === card.key
                  ? "border-[#076EB8] ring-1 ring-[#076EB8]/20 bg-[#F0F7FF]"
                  : "border-gray-200 hover:border-blue-300"
              }`}
            >
              <div className="flex items-center gap-3">
                <Image
                  src={card.icon}
                  alt={card.label}
                  width={40}
                  height={40}
                  className="shrink-0"
                />
                <div className="flex flex-col">
                  <span className="text-[12px] text-gray-500 font-medium">
                    {card.label}
                  </span>
                  <span className="text-[16px] font-bold text-[#373838]">
                    {card.count}
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Main Table */}
        <div className="flex-1 min-h-0 mt-1">
          <CustomTable
            dataTable={orders}
            columns={columns}
            keyIndex="id"
            rowSelection={rowSelection}
            loading={loading}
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

        {/* Modal Xem luồng duyệt */}
        <ModalTimeline
          open={Boolean(timelineOrderId)}
          orderId={timelineOrderId}
          onClose={() => setTimelineOrderId(null)}
        />

        {/* Modal Xem chi tiết phiếu */}
        <ModalOrderForm
          open={viewModal.open}
          mode="view"
          orderType={viewModal.type}
          orderId={viewModal.orderId}
          onClose={() => setViewModal((prev) => ({ ...prev, open: false }))}
          onSuccess={() => {
            fetchData();
            fetchSummary();
          }}
        />

        {/* Modal Phê duyệt 1 phiếu */}
        <ModalConfirmDelete
          open={Boolean(approveTarget)}
          onClose={() => setApproveTarget(null)}
          onConfirm={handleConfirmApprove}
          title="Thông báo"
          content={`Bạn có chắc chắn muốn duyệt phiếu ${approveTarget?.code || ""} không?`}
          loading={submittingAction}
        />

        {/* Modal Từ chối 1 phiếu */}
        <RefuseApprove
          open={Boolean(rejectTarget)}
          record={rejectTarget}
          onClose={() => setRejectTarget(null)}
          onSuccess={() => {
            fetchData();
            fetchSummary();
          }}
        />

        {/* Modal Duyệt hàng loạt */}
        <ModalConfirmDelete
          open={isBatchApproveOpen}
          onClose={() => setIsBatchApproveOpen(false)}
          onConfirm={handleConfirmBatchApprove}
          title="Thông báo"
          content={
            <>
              Bạn có chắc chắn muốn duyệt{" "}
              <span className="font-semibold text-black">
                {selectedRowKeys.length}
              </span>{" "}
              phiếu đã chọn không?
            </>
          }
          loading={submittingAction}
        />
      </div>
    </ModalThemeProvider>
  );
}
