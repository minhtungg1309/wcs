'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Button, Input, Spin, Tag } from 'antd';
import { FiCheck, FiClock, FiSend, FiX } from 'react-icons/fi';
import { OverlayScrollbarsComponent } from 'overlayscrollbars-react';
import BaseModal from '@/components/ui/BaseModal';
import { useNotify } from '@/hook/notification/NotificationProvider';
import type { OrderTimelineResponse } from '@/types/order';
import { addOrderComment, getOrderTimeline } from '../orderAction';
import { ApprovalStatusTag, formatDateTime } from './OrderStatusTag';

interface ModalTimelineProps {
  open: boolean;
  onClose: () => void;
  orderId: string | null;
}

export default function ModalTimeline({ open, onClose, orderId }: ModalTimelineProps) {
  const { error: notifyError, success: notifySuccess } = useNotify();
  const [loading, setLoading] = useState(false);
  const [timeline, setTimeline] = useState<OrderTimelineResponse | null>(null);
  const [commentText, setCommentText] = useState('');
  const [sendingComment, setSendingComment] = useState(false);

  const loadTimeline = useCallback(async () => {
    if (!open || !orderId) {
      setTimeline(null);
      return;
    }
    setLoading(true);
    try {
      const res = await getOrderTimeline(orderId);
      if (!res.success || !res.data) {
        notifyError(res.error || 'Không thể tải tiến trình duyệt');
        return;
      }
      setTimeline(res.data);
    } finally {
      setLoading(false);
    }
  }, [open, orderId, notifyError]);

  useEffect(() => {
    loadTimeline();
  }, [loadTimeline]);

  const handleAddComment = async () => {
    if (!orderId || !commentText.trim()) return;
    setSendingComment(true);
    try {
      const res = await addOrderComment(orderId, commentText.trim());
      if (!res.success) {
        notifyError(res.error || 'Không thể gửi bình luận');
        return;
      }
      setCommentText('');
      notifySuccess('Đã thêm ghi chú');
      await loadTimeline();
    } finally {
      setSendingComment(false);
    }
  };

  const steps = timeline?.workflow_steps || [];
  const totalSteps = steps.length;
  const offsetPercent = totalSteps > 0 ? 100 / (2 * totalSteps) : 0;
  const lineTotalWidth = 100 - 2 * offsetPercent;
  const approvedCount = steps.filter((s) => s.status === 1).length;
  const activeWidth =
    totalSteps > 1
      ? (lineTotalWidth * Math.max(0, approvedCount - 1)) / (totalSteps - 1)
      : 0;

  return (
    <BaseModal
      title={
        timeline
          ? `Tiến trình phê duyệt — ${timeline.code}`
          : 'Xem thông tin luồng duyệt'
      }
      open={open}
      onClose={onClose}
      width={1020}
    >
      <div className="w-full flex flex-col min-h-[380px]">
        {loading ? (
          <div className="flex items-center justify-center py-20">
            <Spin size="large" />
          </div>
        ) : !timeline ? (
          <div className="text-center text-gray-400 py-16">
            Không có dữ liệu tiến trình duyệt
          </div>
        ) : (
          <OverlayScrollbarsComponent
            defer
            options={{ scrollbars: { autoHide: 'leave', autoHideDelay: 400 } }}
            className="w-full pr-1 max-h-[calc(82vh-110px)]"
          >
            <div className="flex flex-col gap-6 pb-2">
              {/* Header status */}
              <div className="flex flex-wrap items-center justify-between gap-2 bg-[#F5F7FA] px-4 py-3 rounded-lg">
                <div className="flex items-center gap-3 text-sm">
                  <span className="font-semibold text-[#2E2E2E]">{timeline.code}</span>
                  <ApprovalStatusTag status={timeline.approval_status} />
                </div>
                <span className="text-xs text-gray-500">
                  Ngày tạo: {formatDateTime(timeline.created_at)}
                </span>
              </div>

              {/* Section 1: Horizontal Stepper */}
              <div className="flex flex-col gap-4">
                <span className="text-[#076EB8] text-[15px] font-semibold">
                  Thông tin tiến trình phê duyệt
                </span>

                <div className="w-full overflow-x-auto pb-2">
                  <div
                    className="relative flex items-start justify-between pt-2"
                    style={{ minWidth: `${Math.max(totalSteps * 180, 520)}px` }}
                  >
                    {totalSteps > 1 && (
                      <>
                        <div
                          className="absolute top-[22px] h-[3px] bg-gray-200 z-0"
                          style={{
                            left: `${offsetPercent}%`,
                            width: `${lineTotalWidth}%`,
                          }}
                        />
                        <div
                          className="absolute top-[22px] h-[3px] bg-[#076EB8] z-0 transition-all"
                          style={{
                            left: `${offsetPercent}%`,
                            width: `${activeWidth}%`,
                          }}
                        />
                      </>
                    )}

                    {steps.map((step) => {
                      const isApproved = step.status === 1;
                      const isRejected = step.status === 2;
                      const circleClass = isApproved
                        ? 'bg-[#076EB8] text-white border-[#076EB8]'
                        : isRejected
                          ? 'bg-red-500 text-white border-red-500'
                          : 'bg-white text-gray-400 border-gray-300';

                      return (
                        <div
                          key={step.id}
                          className="relative z-10 flex-1 flex flex-col items-center text-center px-2"
                        >
                          <div
                            className={`w-8 h-8 rounded-full border-2 flex items-center justify-center font-semibold text-sm ${circleClass}`}
                          >
                            {isApproved ? (
                              <FiCheck size={16} />
                            ) : isRejected ? (
                              <FiX size={16} />
                            ) : (
                              <FiClock size={14} />
                            )}
                          </div>
                          <div className="mt-2 font-medium text-xs text-[#076EB8]">
                            Bước {step.step_order}
                            {step.description ? ` · ${step.description}` : ''}
                          </div>
                          <div className="mt-1 text-sm font-semibold text-[#2E2E2E]">
                            {step.account?.name || step.account?.username || '-'}
                          </div>
                          <div className="text-xs text-gray-500">
                            {step.account?.code || step.account?.email || ''}
                          </div>
                          <div className="mt-1">
                            {isApproved ? (
                              <Tag color="success" className="m-0 text-[11px]">
                                Đã duyệt · {formatDateTime(step.approved_at)}
                              </Tag>
                            ) : isRejected ? (
                              <Tag color="error" className="m-0 text-[11px]">
                                Trả lại · {formatDateTime(step.approved_at)}
                              </Tag>
                            ) : (
                              <Tag color="default" className="m-0 text-[11px]">
                                Chờ duyệt
                              </Tag>
                            )}
                          </div>
                          {step.comment && (
                            <div className="mt-1 text-xs text-gray-600 italic max-w-[200px]">
                              “{step.comment}”
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Section 2: Rejection History */}
              <div className="flex flex-col gap-2">
                <span className="text-[#076EB8] text-[15px] font-semibold">
                  Lịch sử trả lại ({timeline.rejection_history.length})
                </span>
                <div className="border border-gray-200 rounded-lg overflow-hidden">
                  <table className="w-full text-sm border-collapse">
                    <thead>
                      <tr className="bg-[#F5F7FA] text-[#484848] border-b border-gray-200">
                        <th className="py-2.5 px-3 text-center w-14">STT</th>
                        <th className="py-2.5 px-3 text-left">Người trả lại</th>
                        <th className="py-2.5 px-3 text-left w-44">Thời gian</th>
                        <th className="py-2.5 px-3 text-left">Lý do</th>
                      </tr>
                    </thead>
                    <tbody>
                      {timeline.rejection_history.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="py-6 text-center text-gray-400">
                            Chưa có lịch sử trả lại
                          </td>
                        </tr>
                      ) : (
                        timeline.rejection_history.map((item, idx) => (
                          <tr
                            key={item.id}
                            className="border-b border-gray-100 last:border-b-0"
                          >
                            <td className="py-2.5 px-3 text-center">{idx + 1}</td>
                            <td className="py-2.5 px-3 font-medium">
                              {item.account?.name || item.account?.username || '-'}
                            </td>
                            <td className="py-2.5 px-3 text-gray-500">
                              {formatDateTime(item.created_at)}
                            </td>
                            <td className="py-2.5 px-3 text-red-600">{item.content}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Section 3: Comments */}
              <div className="flex flex-col gap-3">
                <span className="text-[#076EB8] text-[15px] font-semibold">
                  Ghi chú & trao đổi ({timeline.comments.length})
                </span>

                <div className="flex gap-2">
                  <Input
                    placeholder="Nhập ghi chú / ý kiến cho phiếu này..."
                    value={commentText}
                    onChange={(e) => setCommentText(e.target.value)}
                    onPressEnter={handleAddComment}
                  />
                  <Button
                    type="primary"
                    icon={<FiSend />}
                    loading={sendingComment}
                    disabled={!commentText.trim()}
                    onClick={handleAddComment}
                    style={{ backgroundColor: '#076EB8' }}
                  >
                    Gửi
                  </Button>
                </div>

                {timeline.comments.length > 0 && (
                  <div className="flex flex-col gap-2">
                    {timeline.comments.map((c) => (
                      <div
                        key={c.id}
                        className="p-3 rounded-lg bg-gray-50 border border-gray-100 flex flex-col gap-1"
                      >
                        <div className="flex items-center justify-between text-xs">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-[#2E2E2E]">
                              {c.account?.name || c.account?.username || '-'}
                            </span>
                            {c.action === 'APPROVE' && (
                              <Tag color="success" className="m-0 text-[11px]">
                                Duyệt
                              </Tag>
                            )}
                            {c.action === 'REJECT' && (
                              <Tag color="error" className="m-0 text-[11px]">
                                Trả lại
                              </Tag>
                            )}
                          </div>
                          <span className="text-gray-400">
                            {formatDateTime(c.created_at)}
                          </span>
                        </div>
                        <div className="text-sm text-[#373838]">{c.content}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </OverlayScrollbarsComponent>
        )}
      </div>
    </BaseModal>
  );
}
