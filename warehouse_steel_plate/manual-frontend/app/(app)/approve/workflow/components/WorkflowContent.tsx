"use client";

import React, { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import { ConfigProvider, Input, Select, Spin } from "antd";
import { DeleteOutlined, TeamOutlined } from "@ant-design/icons";
import { OverlayScrollbarsComponent } from "overlayscrollbars-react";
import ModalActionButtons from "@/components/ui/ModalActionButtons";
import ModalThemeProvider from "@/components/ui/ModalThemeProvider";
import ModalConfirmDelete from "@/components/ui/ModalConfirmDelete";
import { useNotify } from "@/hook/notification/NotificationProvider";
import {
  getAccount,
  getCurrentAccountProfile,
} from "@/app/(app)/system/accounts/accountAction";
import { getWarehouse } from "@/app/(app)/(warehouse)/warehouse/warehouseAcction";
import type { OrderType, WorkflowStepSettingItem } from "@/types/order";
import {
  deleteDefaultWorkflowStep,
  getDefaultWorkflowSteps,
  saveDefaultWorkflowSteps,
} from "../workflowAction";

interface AccountOption {
  id: string;
  code?: string;
  username: string;
  name?: string | null;
  email?: string | null;
}

interface WarehouseOption {
  id: string;
  code: string;
  name: string;
}

interface StepRow {
  key: string;
  id?: string;
  step_order: number;
  account_id: string;
  name: string;
  email: string;
  description: string;
  isCurrentUser?: boolean;
}

function unwrapList<T>(res: any): T[] {
  if (!res) return [];
  if (Array.isArray(res)) return res;
  if (Array.isArray(res.data)) return res.data;
  if (Array.isArray(res.data?.items)) return res.data.items;
  if (Array.isArray(res.data?.elements)) return res.data.elements;
  if (Array.isArray(res.elements)) return res.elements;
  return [];
}

export default function WorkflowContent() {
  const { success: notifySuccess, error: notifyError } = useNotify();

  const [warehouseId, setWarehouseId] = useState<string | undefined>(undefined);
  const [orderType, setOrderType] = useState<OrderType | undefined>(undefined);

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<StepRow | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const [steps, setSteps] = useState<StepRow[]>([]);
  const [accounts, setAccounts] = useState<AccountOption[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseOption[]>([]);

  const reindex = (list: StepRow[]): StepRow[] =>
    list.map((row, idx) => ({ ...row, step_order: idx + 1 }));

  const mapItemsToRows = useCallback(
    (items: WorkflowStepSettingItem[], accList: AccountOption[]): StepRow[] =>
      [...items]
        .sort((a, b) => a.step_order - b.step_order)
        .map((item, idx) => {
          const accId = item.account_id || item.account?.id || "";
          const foundAcc = accList.find((a) => a.id === accId);
          return {
            key: item.id || `step-${idx}-${Date.now()}`,
            id: item.id,
            step_order: idx + 1,
            account_id: accId,
            name: item.account?.name || foundAcc?.name || foundAcc?.username || "",
            email: item.account?.email || foundAcc?.email || "",
            description: item.description || "",
          };
        }),
    [],
  );

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [workflowRes, accRes, whRes, profileRes]: any = await Promise.all([
        getDefaultWorkflowSteps({ warehouse_id: warehouseId, order_type: orderType }),
        getAccount({ limit: 1000, page: 1 }),
        getWarehouse({ limit: 200, page: 1 }),
        getCurrentAccountProfile(),
      ]);

      const accList = unwrapList<AccountOption>(accRes);
      setAccounts(accList);
      setWarehouses(unwrapList<WarehouseOption>(whRes));

      const profile = profileRes?.data || profileRes?.elements || profileRes;
      const currentUserRow: StepRow = {
        key: "current-user-creator",
        step_order: 1,
        account_id: profile?.id || "",
        name: profile?.name || profile?.username || "Người lập phiếu (đang đăng nhập)",
        email: profile?.email || "",
        description: "Người lập phiếu",
        isCurrentUser: true,
      };

      if (!workflowRes.success) {
        notifyError(workflowRes.error || "Không thể tải cấu hình luồng duyệt");
        setSteps([currentUserRow]);
        return;
      }

      const mappedApprovers = mapItemsToRows(workflowRes.data || [], accList).filter(
        (r) => !currentUserRow.account_id || r.account_id !== currentUserRow.account_id,
      );

      setSteps(
        reindex([
          currentUserRow,
          ...(mappedApprovers.length > 0
            ? mappedApprovers
            : [
                {
                  key: `init-approver-${Date.now()}`,
                  step_order: 2,
                  account_id: "",
                  name: "",
                  email: "",
                  description: "Người phê duyệt",
                },
              ]),
        ]),
      );
    } finally {
      setLoading(false);
    }
  }, [warehouseId, orderType, mapItemsToRows, notifyError]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleSelectAccount = (index: number, accountId: string) => {
    const acc = accounts.find((a) => a.id === accountId);
    setSteps((prev) =>
      prev.map((row, idx) =>
        idx === index
          ? {
              ...row,
              account_id: accountId,
              name: acc?.name || acc?.username || "",
              email: acc?.email || "",
            }
          : row,
      ),
    );
  };

  const handleInsertAfter = (index: number) => {
    setSteps((prev) => {
      const next = [...prev];
      next.splice(index + 1, 0, {
        key: `step-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        step_order: index + 2,
        account_id: "",
        name: "",
        email: "",
        description: "",
      });
      return reindex(next);
    });
  };

  const handleAddStepAtBottom = () => {
    setSteps((prev) =>
      reindex([
        ...prev,
        {
          key: `step-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          step_order: prev.length + 1,
          account_id: "",
          name: "",
          email: "",
          description: "",
        },
      ]),
    );
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    if (!deleteTarget.id) {
      setSteps((prev) => reindex(prev.filter((r) => r.key !== deleteTarget.key)));
      setDeleteTarget(null);
      return;
    }

    setIsDeleting(true);
    try {
      const res = await deleteDefaultWorkflowStep(deleteTarget.id);
      if (res.success) {
        notifySuccess(res.message || "Xóa bước duyệt thành công!");
        setSteps(mapItemsToRows(res.data || [], accounts));
        setDeleteTarget(null);
      } else {
        notifyError(res.error || "Không thể xóa bước duyệt!");
      }
    } finally {
      setIsDeleting(false);
    }
  };

  const handleConfirm = async () => {
    const approverSteps = steps.filter((s) => !s.isCurrentUser);
    if (approverSteps.length < 1) {
      notifyError("Vui lòng thêm tối thiểu 1 người phê duyệt sau người lập phiếu!");
      return;
    }
    if (approverSteps.some((s) => !s.account_id)) {
      notifyError("Vui lòng chọn đầy đủ người ký duyệt cho tất cả các bước!");
      return;
    }

    setSubmitting(true);
    try {
      const res = await saveDefaultWorkflowSteps({
        warehouse_id: warehouseId,
        order_type: orderType,
        steps: approverSteps.map((s, idx) => ({
          account_id: s.account_id,
          step_order: idx + 1,
          description: s.description.trim() || undefined,
        })),
      });
      if (res.success) {
        notifySuccess(res.message || "Lưu cấu hình luồng duyệt mặc định thành công!");
        await fetchData();
      } else {
        notifyError(res.error || "Lưu cấu hình luồng duyệt thất bại!");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const selectedAccountIds = steps.map((s) => s.account_id).filter(Boolean);

  const accountOptions = accounts.map((acc) => ({
    value: acc.id,
    label: acc.name
      ? `${acc.name}${acc.code ? ` (${acc.code})` : ""}`
      : acc.username || acc.id,
  }));

  return (
    <ModalThemeProvider>
      <div className="flex flex-col h-full min-h-0 bg-white font-roboto">
        {/* Top Header */}
        <div className="flex flex-wrap flex-row justify-between items-center shrink-0 gap-3">
          <div className="min-w-0 flex-1 mr-2">
            <h2 className="text-[#373838] font-medium leading-[100%] lg:text-[18px] pt-[10px] text-[14px] truncate m-0">
              Cấu hình luồng duyệt mặc định
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-[10px] shrink-0">
            <Select
              allowClear
              placeholder="Tất cả kho (chung)"
              style={{ width: 190, height: 36 }}
              value={warehouseId}
              onChange={(val) => setWarehouseId(val)}
              options={warehouses.map((w) => ({
                value: w.id,
                label: `${w.name} (${w.code})`,
              }))}
            />
            <Select
              allowClear
              placeholder="Loại phiếu: Chung"
              style={{ width: 160, height: 36 }}
              value={orderType}
              onChange={(val) => setOrderType(val)}
              options={[
                { value: "INBOUND", label: "Phiếu nhập kho" },
                { value: "OUTBOUND", label: "Phiếu xuất kho" },
              ]}
            />
            <ModalActionButtons
              onSubmit={handleConfirm}
              isSubmitting={submitting}
              submitText="Xác nhận"
              className="!mt-0 md:!mt-0"
            />
          </div>
        </div>

        <div className="w-[calc(100%+30px)] -ml-[15px] h-[1px] bg-gray-200 mb-[10px] mt-[10px] shrink-0" />

        {/* Main Body */}
        <div className="flex-1 min-h-0">
          <OverlayScrollbarsComponent
            defer
            options={{
              scrollbars: { autoHide: "leave", autoHideDelay: 500 },
            }}
            className="h-full w-full"
            style={{ height: "100%" }}
          >
            <div className="border border-[#E5E7EB] rounded-[10px] bg-white p-3 flex flex-col gap-3">
              {/* Section Header */}
              <div className="flex flex-col gap-3">
                <div className="flex items-center gap-2">
                  <TeamOutlined className="text-[#4B5563] text-[16px]" />
                  <span className="text-[14px] font-normal text-[#484848]">
                    Danh sách người ký duyệt
                  </span>
                  <span className="inline-flex items-center justify-center min-w-[22px] h-[22px] px-1.5 rounded-full bg-[#F1F5F9] text-[#475569] text-[12px] font-semibold">
                    {steps.length}
                  </span>
                </div>

                {/* Info Banner */}
                <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-[8px] bg-[#EBF2FF] border border-[#BFDBFE] text-[#1E40AF] text-[13px]">
                  <Image
                    src="/icon.svg/hoithi.svg"
                    alt="info"
                    width={18}
                    height={18}
                    className="shrink-0"
                  />
                  <span className="text-[#076EB8]">
                    Thời gian ký duyệt sẽ được áp dụng theo cấu hình của hệ thống. Người ký sẽ ký theo thứ tự.
                  </span>
                </div>
              </div>

              {/* Step Rows */}
              {loading ? (
                <div className="flex items-center justify-center py-16">
                  <Spin size="large" />
                </div>
              ) : (
                <ConfigProvider
                  theme={{
                    token: {
                      colorTextDisabled: "#4B5563",
                      colorBgContainerDisabled: "#F8FAFC",
                    },
                  }}
                >
                  <div className="flex flex-col gap-3">
                    {steps.map((step, index) => (
                      <div key={step.key} className="flex items-center gap-3 w-full">
                        {/* Order Circle */}
                        <div
                          title={`Bước ${step.step_order}`}
                          className="w-7 h-7 rounded-full bg-[#076EB8] text-white text-[13px] font-semibold flex items-center justify-center shrink-0 shadow-xs"
                        >
                          {step.step_order}
                        </div>

                        {/* Step Card */}
                        <div className="flex-1 border border-[#E5E7EB] rounded-[10px] bg-white p-1.5 flex flex-wrap lg:flex-nowrap items-center gap-2.5 shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
                          {/* Người duyệt */}
                          <div className="w-full lg:flex-1">
                            <Select
                              showSearch
                              disabled={Boolean(step.isCurrentUser)}
                              value={step.account_id || undefined}
                              placeholder="Chọn người ký duyệt"
                              optionFilterProp="label"
                              onChange={(val) => handleSelectAccount(index, val)}
                              options={(
                                step.account_id &&
                                !accountOptions.some(
                                  (o) => String(o.value) === String(step.account_id),
                                )
                                  ? [
                                      {
                                        value: step.account_id,
                                        label: step.name || step.account_id,
                                      },
                                      ...accountOptions,
                                    ]
                                  : accountOptions
                              ).map((opt) => ({
                                ...opt,
                                disabled:
                                  selectedAccountIds.some(
                                    (id) => String(id) === String(opt.value),
                                  ) && String(opt.value) !== String(step.account_id),
                              }))}
                              style={{ height: 40 }}
                              className="w-full !h-[40px] !rounded-[8px]"
                            />
                          </div>

                          {/* Email */}
                          <div className="w-full sm:w-[calc(50%-6px)] lg:flex-1 min-w-0">
                            <Input
                              value={step.email}
                              disabled
                              placeholder="Email"
                              className="!rounded-[8px] !h-[40px] !text-[14px] !border-[#DADBDD]"
                            />
                          </div>

                          {/* Vai trò / Mô tả */}
                          <div className="w-full sm:w-[calc(100%-70px)] lg:w-[24%] min-w-0">
                            <Input
                              value={step.description}
                              disabled={Boolean(step.isCurrentUser)}
                              placeholder={index === 0 ? "Người lập phiếu" : "Vai trò / cấp duyệt"}
                              onChange={(e) => {
                                const val = e.target.value;
                                setSteps((prev) =>
                                  prev.map((row, idx) =>
                                    idx === index ? { ...row, description: val } : row,
                                  ),
                                );
                              }}
                              className="!rounded-[8px] !h-[40px] !text-[14px] !border-[#DADBDD]"
                            />
                          </div>

                          {/* Actions: Delete & Add below */}
                          <div className="flex items-center gap-1.5 shrink-0 ml-auto">
                            <button
                              type="button"
                              disabled={Boolean(step.isCurrentUser)}
                              onClick={() => !step.isCurrentUser && setDeleteTarget(step)}
                              title={step.isCurrentUser ? "Không thể xóa người lập phiếu" : "Xóa bước này"}
                              className={`w-10 h-10 rounded-[6px] border border-[#FECACA] bg-[#FEF2F2] text-[#EF4444] flex items-center justify-center transition-colors ${
                                step.isCurrentUser
                                  ? "opacity-40 cursor-not-allowed"
                                  : "hover:bg-[#FEE2E2] cursor-pointer"
                              }`}
                            >
                              <DeleteOutlined className="text-[18px]" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleInsertAfter(index)}
                              title="Thêm bước bên dưới"
                              className="w-[40px] h-[40px] flex items-center justify-center hover:opacity-80 transition-opacity cursor-pointer shrink-0"
                            >
                              <Image
                                src="/icon.svg/create.svg"
                                alt="Thêm bước bên dưới"
                                width={40}
                                height={40}
                              />
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}

                    {/* Add Step Button */}
                    <div className="flex justify-between w-[200px]">
                      <button
                        type="button"
                        onClick={handleAddStepAtBottom}
                        className="w-full py-2.5 rounded-[8px] border border-dashed border-[#076EB8] hover:bg-[#F8FAFC] text-[#076EB8] text-[13px] font-medium flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                      >
                        <Image
                          src="/icon.svg/addcolum.svg"
                          alt="add"
                          width={13}
                          height={13}
                          className="shrink-0"
                        />
                        <span>Thêm người ký duyệt</span>
                      </button>
                    </div>
                  </div>
                </ConfigProvider>
              )}
            </div>
          </OverlayScrollbarsComponent>
        </div>

        <ModalConfirmDelete
          open={Boolean(deleteTarget)}
          onClose={() => !isDeleting && setDeleteTarget(null)}
          onConfirm={handleConfirmDelete}
          loading={isDeleting}
          title="Xác nhận xóa"
          content={`Bạn có chắc chắn muốn xóa người ký duyệt${deleteTarget?.name ? ` "${deleteTarget.name}"` : ` bước ${deleteTarget?.step_order ?? ""}`} khỏi luồng duyệt mặc định không?`}
        />
      </div>
    </ModalThemeProvider>
  );
}
