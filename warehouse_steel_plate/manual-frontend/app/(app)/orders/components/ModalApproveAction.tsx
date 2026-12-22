'use client';

import React, { useEffect, useState } from 'react';
import { Input } from 'antd';
import BaseModal from '@/components/ui/BaseModal';
import ModalActionButtons from '@/components/ui/ModalActionButtons';

interface ModalApproveActionProps {
  open: boolean;
  mode: 'approve' | 'reject';
  count?: number;
  orderCode?: string;
  loading?: boolean;
  onClose: () => void;
  onConfirm: (comment: string) => Promise<void> | void;
}

export default function ModalApproveAction({
  open,
  mode,
  count = 1,
  orderCode,
  loading = false,
  onClose,
  onConfirm,
}: ModalApproveActionProps) {
  const [comment, setComment] = useState('');

  useEffect(() => {
    if (open) setComment('');
  }, [open]);

  const isReject = mode === 'reject';
  const title = isReject
    ? count > 1
      ? `Trả lại ${count} phiếu đã chọn`
      : `Trả lại phiếu ${orderCode || ''}`
    : count > 1
      ? `Phê duyệt ${count} phiếu đã chọn`
      : `Phê duyệt phiếu ${orderCode || ''}`;

  return (
    <BaseModal title={title} open={open} onClose={onClose} width={520}>
      <div className="flex flex-col gap-4 pt-2">
        <div className="text-sm text-gray-600">
          {isReject
            ? 'Vui lòng nhập lý do trả lại để người lập phiếu nắm rõ và chỉnh sửa.'
            : 'Bạn có thể nhập thêm ghi chú phê duyệt (không bắt buộc).'}
        </div>

        <Input.TextArea
          rows={4}
          placeholder={
            isReject ? 'Nhập lý do trả lại phiếu...' : 'Nhập ghi chú phê duyệt...'
          }
          value={comment}
          onChange={(e) => setComment(e.target.value)}
        />

        <ModalActionButtons
          onClose={onClose}
          onSubmit={() => onConfirm(comment.trim())}
          isSubmitting={loading}
          disabledSubmit={isReject && !comment.trim()}
          cancelText="Hủy"
          submitText={isReject ? 'Xác nhận trả lại' : 'Xác nhận duyệt'}
        />
      </div>
    </BaseModal>
  );
}
