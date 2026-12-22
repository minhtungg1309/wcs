"use client";

import React, { useEffect, useState } from "react";
import { Input } from "antd";
import { InfoCircleOutlined } from "@ant-design/icons";
import BaseModal from "@/components/ui/BaseModal";
import ModalActionButtons from "@/components/ui/ModalActionButtons";
import { useNotify } from "@/hook/notification/NotificationProvider";
import type { OrderRecord } from "@/types/order";
import { approveOrderStep } from "@/app/(app)/orders/orderAction";

interface RefuseApproveProps {
  open: boolean;
  onClose: () => void;
  onSuccess?: () => void;
  record?: OrderRecord | null;
}

export default function RefuseApprove({
  open,
  onClose,
  onSuccess,
  record,
}: RefuseApproveProps) {
  const { success: showSuccess, error: showError } = useNotify();
  const [submitting, setSubmitting] = useState(false);
  const [comment, setComment] = useState("");
  const [formError, setFormError] = useState("");

  const orderId = record?.id || "";
  const orderCode = record?.code || "";

  useEffect(() => {
    if (open) {
      setComment("");
      setFormError("");
    }
  }, [open, record]);

  const handleCancel = () => {
    setComment("");
    setFormError("");
    onClose();
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();

    const trimmedComment = comment.trim();
    if (!trimmedComment) {
      setFormError("Vui lòng nhập lý do trả lại!");
      return;
    }

    if (!orderId) {
      showError("Không tìm thấy mã phiếu!");
      return;
    }

    setSubmitting(true);
    try {
      const res = await approveOrderStep({
        order_id: orderId,
        status: 0,
        comment: trimmedComment,
      });

      if (res.success) {
        showSuccess("Từ chối phiếu thành công!");
        handleCancel();
        onSuccess?.();
      } else {
        showError(res.error || "Có lỗi xảy ra khi từ chối phiếu");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <BaseModal
      title="Từ chối phiếu"
      open={open}
      onClose={handleCancel}
      width={720}
    >
      <div className="w-full flex flex-col items-center px-4 md:px-8 py-2">
        <form onSubmit={handleSubmit} className="w-full flex flex-col gap-5">
          {/* Hàng 1: Mã phiếu */}
          <div className="grid grid-cols-12 items-center gap-4">
            <label className="col-span-3 text-[14px] text-[#545454] font-medium text-right pr-2">
              Mã phiếu
            </label>
            <div className="col-span-9">
              <Input
                value={orderCode}
                disabled
                className="h-[40px] bg-[#f5f5f5] text-[14px] rounded-lg border-[#d9d9d9] !text-[#545454] disabled:!text-[#545454] disabled:!bg-[#f5f5f5]"
              />
            </div>
          </div>

          {/* Hàng 2: Lý do * */}
          <div className="grid grid-cols-12 items-start gap-4">
            <label className="col-span-3 text-[14px] text-[#545454] font-medium text-right pr-2 pt-2">
              Lý do <span className="text-red-500">*</span>
            </label>
            <div className="col-span-9 flex flex-col">
              <Input
                value={comment}
                onChange={(e) => {
                  setComment(e.target.value);
                  if (e.target.value.trim()) setFormError("");
                }}
                placeholder="Nhập lý do trả lại"
                className={`h-[40px] text-[14px] rounded-lg border-[#d9d9d9] ${
                  formError
                    ? "!border-red-500 hover:!border-red-500 focus:!border-red-500"
                    : ""
                }`}
              />
              {formError && (
                <span className="text-red-500 text-[12px] mt-1 font-normal">
                  {formError}
                </span>
              )}
            </div>
          </div>

          {/* Hàng 3: Khung lưu ý thông tin */}
          <div className="w-full flex items-center gap-3 p-3.5 rounded-lg bg-[#F0F7FF] border border-[#BAE0FF] text-[#076EB8] text-[13px] leading-relaxed my-1">
            <InfoCircleOutlined className="text-[16px] text-[#076EB8] shrink-0" />
            <span>
              Sau khi từ chối, phiếu sẽ được hoàn trả cho người tạo để cập nhật và gửi duyệt lại
            </span>
          </div>

          <ModalActionButtons
            onClose={handleCancel}
            onSubmit={handleSubmit}
            isSubmitting={submitting}
            cancelText="Hủy"
            submitText="Xác nhận"
          />
        </form>
      </div>
    </BaseModal>
  );
}
