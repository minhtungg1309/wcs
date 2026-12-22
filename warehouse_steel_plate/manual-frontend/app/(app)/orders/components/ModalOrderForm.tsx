'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Input, InputNumber, Select, Spin, Tag } from 'antd';
import { FiPlus, FiTrash2 } from 'react-icons/fi';
import { OverlayScrollbarsComponent } from 'overlayscrollbars-react';
import BaseModal from '@/components/ui/BaseModal';
import { useNotify } from '@/hook/notification/NotificationProvider';
import {
  getAccount,
  getCurrentAccountProfile,
} from '@/app/(app)/system/accounts/accountAction';
import { getWarehouse } from '@/app/(app)/(warehouse)/warehouse/warehouseAcction';
import { getMaterials } from '@/app/(app)/materials/materialAction';
import { getDefaultWorkflowSteps } from '@/app/(app)/approve/workflow/workflowAction';
import type { Material } from '@/types/material';
import type {
  CreateOrderPayload,
  OrderRecord,
  OrderType,
  OutboundType,
} from '@/types/order';
import { createOrder, getOrderById, updateOrder } from '../orderAction';
import { ApprovalStatusTag } from './OrderStatusTag';

interface WarehouseOption {
  id: string;
  code: string;
  name: string;
}

interface AccountOption {
  id: string;
  code: string;
  username: string;
  name?: string | null;
}

interface SpecOption {
  id: string;
  label: string;
  weightPerSheetKg: number;
}

interface ItemRow {
  key: string;
  material_specification_id: string;
  quantity_sheets: number;
  weight_kg?: number;
  heat_number: string;
  production_order_code: string;
  note: string;
}

interface StepRow {
  key: string;
  account_id: string;
  description: string;
  isCreatorStep?: boolean;
}

interface ModalOrderFormProps {
  open: boolean;
  mode: 'create' | 'edit' | 'view';
  orderType: OrderType;
  orderId?: string | null;
  onClose: () => void;
  onSuccess: () => void;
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

function createEmptyItem(): ItemRow {
  return {
    key: `item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    material_specification_id: '',
    quantity_sheets: 1,
    weight_kg: undefined,
    heat_number: '',
    production_order_code: '',
    note: '',
  };
}

export default function ModalOrderForm({
  open,
  mode,
  orderType,
  orderId,
  onClose,
  onSuccess,
}: ModalOrderFormProps) {
  const { success: notifySuccess, error: notifyError } = useNotify();
  const isView = mode === 'view';

  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState<'draft' | 'approve' | null>(null);

  const [currentUserId, setCurrentUserId] = useState<string>('');
  const [warehouses, setWarehouses] = useState<WarehouseOption[]>([]);
  const [accounts, setAccounts] = useState<AccountOption[]>([]);
  const [materials, setMaterials] = useState<Material[]>([]);

  const [detail, setDetail] = useState<OrderRecord | null>(null);
  const [warehouseId, setWarehouseId] = useState<string>('');
  const [code, setCode] = useState<string>('');
  const [outboundType, setOutboundType] = useState<OutboundType | undefined>(
    orderType === 'OUTBOUND' ? 'REQUEST_OUTBOUND' : undefined,
  );
  const [description, setDescription] = useState<string>('');
  const [items, setItems] = useState<ItemRow[]>([createEmptyItem()]);
  const [steps, setSteps] = useState<StepRow[]>([]);

  const specOptions = useMemo<SpecOption[]>(() => {
    const list: SpecOption[] = [];
    for (const mat of materials) {
      for (const spec of mat.specifications || []) {
        if (spec.is_deleted) continue;
        const grade = mat.material_grade?.code ? `[${mat.material_grade.code}] ` : '';
        list.push({
          id: spec.id,
          label: `${grade}${mat.code} — ${mat.name} (${mat.width_mm}x${mat.length_mm}x${spec.thickness_mm}mm)`,
          weightPerSheetKg: Number(spec.weight_per_sheet_kg || 0),
        });
      }
    }
    return list;
  }, [materials]);

  const specMap = useMemo(
    () => new Map(specOptions.map((s) => [s.id, s])),
    [specOptions],
  );

  const loadDefaultWorkflow = useCallback(
    async (whId?: string, creatorIdOverride?: string) => {
      const creatorId = creatorIdOverride ?? currentUserId;
      const creatorStep: StepRow = {
        key: 'wf-creator',
        account_id: creatorId,
        description: 'Người lập phiếu',
        isCreatorStep: true,
      };
      const candidates = [
        { warehouse_id: whId || undefined, order_type: orderType },
        { warehouse_id: whId || undefined },
        { order_type: orderType },
        {},
      ];
      for (const scope of candidates) {
        const res = await getDefaultWorkflowSteps(scope);
        if (res.success && res.data && res.data.length > 0) {
          const approvers = res.data
            .filter((s) => {
              const accId = s.account_id || s.account?.id || '';
              return !creatorId || accId !== creatorId;
            })
            .map((s, idx) => ({
              key: s.id || `wf-${idx}`,
              account_id: s.account_id || s.account?.id || '',
              description: s.description || '',
              isCreatorStep: false,
            }));
          setSteps([
            creatorStep,
            ...(approvers.length > 0
              ? approvers
              : [{ key: 'wf-2', account_id: '', description: 'Người phê duyệt' }]),
          ]);
          return;
        }
      }
      setSteps([
        creatorStep,
        { key: 'wf-2', account_id: '', description: 'Người phê duyệt' },
      ]);
    },
    [orderType, currentUserId],
  );

  useEffect(() => {
    if (!open) return;
    let active = true;

    const init = async () => {
      setLoading(true);
      try {
        const [whRes, accRes, matRes, profileRes]: any = await Promise.all([
          getWarehouse({ limit: 200, page: 1 }),
          getAccount({ limit: 500, page: 1 }),
          getMaterials({ limit: 500, page: 1 }),
          getCurrentAccountProfile(),
        ]);

        if (!active) return;
        const whList = unwrapList<WarehouseOption>(whRes);
        const profile = profileRes?.data || profileRes?.elements || profileRes;
        const loggedInId = profile?.id || '';
        setCurrentUserId(loggedInId);
        setWarehouses(whList);
        setAccounts(unwrapList<AccountOption>(accRes));
        setMaterials(unwrapList<Material>(matRes));

        if ((mode === 'edit' || mode === 'view') && orderId) {
          const orderRes = await getOrderById(orderId);
          if (!active) return;
          if (!orderRes.success || !orderRes.data) {
            notifyError(orderRes.error || 'Không thể tải thông tin phiếu');
            onClose();
            return;
          }
          const ord = orderRes.data;
          setDetail(ord);
          setWarehouseId(ord.warehouse_id);
          setCode(ord.code);
          setOutboundType(ord.outbound_type || undefined);
          setDescription(ord.description || '');
          setItems(
            (ord.items || []).length > 0
              ? (ord.items || []).map((it) => ({
                  key: it.id,
                  material_specification_id: it.material_specification_id,
                  quantity_sheets: it.quantity_sheets,
                  weight_kg:
                    it.weight_kg != null ? Number(it.weight_kg) : undefined,
                  heat_number: it.heat_number || '',
                  production_order_code: it.production_order_code || '',
                  note: it.note || '',
                }))
              : [createEmptyItem()],
          );
          setSteps(
            (ord.workflow_steps || []).map((st, idx) => ({
              key: st.id,
              account_id: st.account_id,
              description: st.description || '',
              isCreatorStep: idx === 0,
            })),
          );
        } else {
          const savedWhCookie =
            typeof document !== 'undefined'
              ? document.cookie
                  .split('; ')
                  .find((row) => row.startsWith('selectedWarehouseId='))
                  ?.split('=')[1]
              : undefined;
          const matchedCookieWh = savedWhCookie
            ? whList.find((w) => w.id === decodeURIComponent(savedWhCookie))?.id
            : undefined;
          const defaultWh = matchedCookieWh || whList[0]?.id || '';
          setDetail(null);
          setWarehouseId(defaultWh);
          setCode('');
          setOutboundType(orderType === 'OUTBOUND' ? 'REQUEST_OUTBOUND' : undefined);
          setDescription('');
          setItems([createEmptyItem()]);
          await loadDefaultWorkflow(defaultWh, loggedInId);
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    init();
    return () => {
      active = false;
    };
  }, [open, mode, orderId, orderType, loadDefaultWorkflow, notifyError, onClose]);

  const handleSubmit = async (isApproval: boolean) => {
    if (!warehouseId) {
      notifyError('Vui lòng chọn kho hàng');
      return;
    }
    const validItems = items.filter(
      (i) => i.material_specification_id && i.quantity_sheets > 0,
    );
    if (validItems.length === 0) {
      notifyError('Vui lòng thêm ít nhất 1 dòng vật tư thép tấm hợp lệ');
      return;
    }
    if (steps.length < 2 || steps.some((s) => !s.account_id)) {
      notifyError('Luồng duyệt cần tối thiểu 2 bước và phải chọn đủ tài khoản');
      return;
    }

    setSubmitting(isApproval ? 'approve' : 'draft');
    try {
      const mappedItems: CreateOrderPayload['items'] = validItems.map((i) => ({
        material_specification_id: i.material_specification_id,
        quantity_sheets: i.quantity_sheets,
        ...(i.weight_kg !== undefined ? { weight_kg: i.weight_kg } : {}),
        ...(i.heat_number.trim() ? { heat_number: i.heat_number.trim() } : {}),
        ...(i.production_order_code.trim()
          ? { production_order_code: i.production_order_code.trim() }
          : {}),
        ...(i.note.trim() ? { note: i.note.trim() } : {}),
      }));

      const mappedSteps = steps.map((s, idx) => ({
        account_id: s.account_id,
        step_order: idx + 1,
        description: s.description.trim() || undefined,
      }));

      const res =
        mode === 'edit' && orderId
          ? await updateOrder(orderId, {
              outbound_type: orderType === 'OUTBOUND' ? outboundType : undefined,
              description: description.trim() || undefined,
              items: mappedItems,
              workflow_steps: mappedSteps,
              is_approval: isApproval,
            })
          : await createOrder({
              warehouse_id: warehouseId,
              code: code.trim() || undefined,
              type: orderType,
              outbound_type: orderType === 'OUTBOUND' ? outboundType : undefined,
              description: description.trim() || undefined,
              items: mappedItems,
              workflow_steps: mappedSteps,
              is_approval: isApproval,
            });

      if (!res.success) {
        notifyError(res.error || 'Không thể lưu phiếu');
        return;
      }
      notifySuccess(res.message || 'Lưu phiếu thành công');
      onSuccess();
      onClose();
    } finally {
      setSubmitting(null);
    }
  };

  const titleLabel =
    orderType === 'INBOUND' ? 'phiếu nhập kho' : 'phiếu xuất kho';
  const modalTitle =
    mode === 'create'
      ? `Tạo mới ${titleLabel}`
      : mode === 'edit'
        ? `Chỉnh sửa ${titleLabel} ${code ? `— ${code}` : ''}`
        : `Chi tiết ${titleLabel} ${code ? `— ${code}` : ''}`;

  const selectedStepAccountIds = steps.map((s) => s.account_id).filter(Boolean);

  const accountOptions = accounts.map((acc) => ({
    value: acc.id,
    label: `${acc.name || acc.username} (${acc.code || acc.username})`,
    searchText: `${acc.name || ''} ${acc.username} ${acc.code || ''}`.toLowerCase(),
  }));

  return (
    <BaseModal title={modalTitle} open={open} onClose={onClose} width={1120}>
      {loading ? (
        <div className="flex justify-center items-center py-20">
          <Spin size="large" />
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <OverlayScrollbarsComponent
            defer
            options={{ scrollbars: { autoHide: 'leave', autoHideDelay: 400 } }}
            className="w-full pr-1 max-h-[calc(80vh-140px)]"
          >
            <div className="flex flex-col gap-5 pb-2">
              {isView && detail && (
                <div className="flex flex-wrap items-center gap-3 bg-[#F5F7FA] px-4 py-2.5 rounded-lg text-sm">
                  <span className="font-semibold">{detail.code}</span>
                  <ApprovalStatusTag status={detail.approval_status} />
                  <span className="text-gray-500">
                    Người tạo: {detail.creator?.name || detail.creator?.username || '-'}
                  </span>
                </div>
              )}

              {/* General Info */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="flex flex-col gap-1">
                  <label className="text-xs font-medium text-gray-600">
                    Kho hàng <span className="text-red-500">*</span>
                  </label>
                  <Select
                    disabled={isView || mode === 'edit'}
                    placeholder="Chọn kho hàng"
                    value={warehouseId || undefined}
                    onChange={(val) => {
                      setWarehouseId(val);
                      if (mode === 'create') loadDefaultWorkflow(val);
                    }}
                    options={warehouses.map((w) => ({
                      value: w.id,
                      label: `${w.name} (${w.code})`,
                    }))}
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-xs font-medium text-gray-600">
                    Mã phiếu (để trống tự sinh)
                  </label>
                  <Input
                    disabled={isView || mode === 'edit'}
                    placeholder={orderType === 'INBOUND' ? 'VD: PN-20261218-0001' : 'VD: PX-20261218-0001'}
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                  />
                </div>

                {orderType === 'OUTBOUND' && (
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-medium text-gray-600">
                      Loại xuất kho
                    </label>
                    <Select
                      disabled={isView}
                      value={outboundType}
                      onChange={(val) => setOutboundType(val)}
                      options={[
                        { value: 'REQUEST_OUTBOUND', label: 'Xuất theo yêu cầu' },
                        { value: 'ORDER_OUTBOUND', label: 'Xuất theo đơn hàng' },
                        { value: 'SALE_OUTBOUND', label: 'Xuất bán' },
                      ]}
                    />
                  </div>
                )}

                <div className="flex flex-col gap-1 md:col-span-3">
                  <label className="text-xs font-medium text-gray-600">
                    Mô tả / Lý do
                  </label>
                  <Input.TextArea
                    disabled={isView}
                    rows={2}
                    placeholder="Nhập mô tả hoặc lý do nhập/xuất kho..."
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                  />
                </div>
              </div>

              {/* Items Table */}
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-[#076EB8] font-semibold text-sm">
                    Danh sách thép tấm ({items.length} dòng)
                  </span>
                  {!isView && (
                    <Button
                      size="small"
                      icon={<FiPlus />}
                      onClick={() => setItems((prev) => [...prev, createEmptyItem()])}
                    >
                      Thêm dòng vật tư
                    </Button>
                  )}
                </div>

                <div className="border border-gray-200 rounded-lg overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-[#F5F7FA] text-[#484848] border-b border-gray-200">
                        <th className="py-2.5 px-2 text-center w-10">#</th>
                        <th className="py-2.5 px-2 text-left min-w-[280px]">
                          Quy cách thép tấm
                        </th>
                        <th className="py-2.5 px-2 text-center w-24">Số tấm</th>
                        <th className="py-2.5 px-2 text-center w-28">KL (kg)</th>
                        <th className="py-2.5 px-2 text-left w-36">Heat No.</th>
                        <th className="py-2.5 px-2 text-left w-36">Lệnh SX</th>
                        <th className="py-2.5 px-2 text-left min-w-[140px]">Ghi chú</th>
                        {!isView && <th className="py-2.5 px-2 text-center w-12"></th>}
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((row, idx) => (
                        <tr key={row.key} className="border-b border-gray-100 last:border-b-0">
                          <td className="py-2 px-2 text-center text-gray-500">{idx + 1}</td>
                          <td className="py-2 px-2">
                            <Select
                              showSearch
                              disabled={isView}
                              className="w-full"
                              size="small"
                              placeholder="Chọn quy cách thép"
                              value={row.material_specification_id || undefined}
                              filterOption={(input, option) =>
                                String(option?.label || '')
                                  .toLowerCase()
                                  .includes(input.toLowerCase())
                              }
                              options={specOptions.map((s) => ({
                                value: s.id,
                                label: s.label,
                              }))}
                              onChange={(val) => {
                                const spec = specMap.get(val);
                                setItems((prev) =>
                                  prev.map((it) =>
                                    it.key === row.key
                                      ? {
                                          ...it,
                                          material_specification_id: val,
                                          weight_kg: spec
                                            ? Number(
                                                (
                                                  spec.weightPerSheetKg *
                                                  it.quantity_sheets
                                                ).toFixed(2),
                                              )
                                            : it.weight_kg,
                                        }
                                      : it,
                                  ),
                                );
                              }}
                            />
                          </td>
                          <td className="py-2 px-2">
                            <InputNumber
                              disabled={isView}
                              size="small"
                              min={1}
                              className="w-full"
                              value={row.quantity_sheets}
                              onChange={(val) => {
                                const qty = Number(val || 1);
                                const spec = specMap.get(row.material_specification_id);
                                setItems((prev) =>
                                  prev.map((it) =>
                                    it.key === row.key
                                      ? {
                                          ...it,
                                          quantity_sheets: qty,
                                          weight_kg: spec
                                            ? Number((spec.weightPerSheetKg * qty).toFixed(2))
                                            : it.weight_kg,
                                        }
                                      : it,
                                  ),
                                );
                              }}
                            />
                          </td>
                          <td className="py-2 px-2">
                            <InputNumber
                              disabled={isView}
                              size="small"
                              min={0}
                              className="w-full"
                              value={row.weight_kg}
                              onChange={(val) =>
                                setItems((prev) =>
                                  prev.map((it) =>
                                    it.key === row.key
                                      ? {
                                          ...it,
                                          weight_kg:
                                            val === null || val === undefined
                                              ? undefined
                                              : Number(val),
                                        }
                                      : it,
                                  ),
                                )
                              }
                            />
                          </td>
                          <td className="py-2 px-2">
                            <Input
                              disabled={isView}
                              size="small"
                              value={row.heat_number}
                              onChange={(e) =>
                                setItems((prev) =>
                                  prev.map((it) =>
                                    it.key === row.key
                                      ? { ...it, heat_number: e.target.value }
                                      : it,
                                  ),
                                )
                              }
                            />
                          </td>
                          <td className="py-2 px-2">
                            <Input
                              disabled={isView}
                              size="small"
                              value={row.production_order_code}
                              onChange={(e) =>
                                setItems((prev) =>
                                  prev.map((it) =>
                                    it.key === row.key
                                      ? { ...it, production_order_code: e.target.value }
                                      : it,
                                  ),
                                )
                              }
                            />
                          </td>
                          <td className="py-2 px-2">
                            <Input
                              disabled={isView}
                              size="small"
                              value={row.note}
                              onChange={(e) =>
                                setItems((prev) =>
                                  prev.map((it) =>
                                    it.key === row.key
                                      ? { ...it, note: e.target.value }
                                      : it,
                                  ),
                                )
                              }
                            />
                          </td>
                          {!isView && (
                            <td className="py-2 px-2 text-center">
                              <Button
                                size="small"
                                type="text"
                                danger
                                disabled={items.length <= 1}
                                icon={<FiTrash2 />}
                                onClick={() =>
                                  setItems((prev) =>
                                    prev.filter((it) => it.key !== row.key),
                                  )
                                }
                              />
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Workflow Steps */}
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-[#076EB8] font-semibold text-sm">
                    Luồng ký duyệt ({steps.length} bước)
                  </span>
                  {!isView && (
                    <Button
                      size="small"
                      icon={<FiPlus />}
                      onClick={() =>
                        setSteps((prev) => [
                          ...prev,
                          {
                            key: `wf-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                            account_id: '',
                            description: `Người duyệt cấp ${prev.length}`,
                          },
                        ])
                      }
                    >
                      Thêm bước duyệt
                    </Button>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {steps.map((step, idx) => (
                    <div
                      key={step.key}
                      className="flex items-center gap-2 p-2.5 rounded-lg border border-gray-200 bg-gray-50/50"
                    >
                      <Tag color={idx === 0 ? 'blue' : 'geekblue'} className="m-0 shrink-0">
                        Bước {idx + 1}
                      </Tag>
                      <Select
                        showSearch
                        disabled={isView || Boolean(step.isCreatorStep)}
                        size="small"
                        className="flex-1 min-w-[160px]"
                        placeholder="Chọn người ký"
                        value={step.account_id || undefined}
                        filterOption={(input, option) =>
                          String((option as any)?.searchText || '').includes(
                            input.toLowerCase(),
                          )
                        }
                        options={accountOptions.map((opt) => ({
                          ...opt,
                          disabled:
                            selectedStepAccountIds.includes(opt.value) &&
                            opt.value !== step.account_id,
                        }))}
                        onChange={(val) =>
                          setSteps((prev) =>
                            prev.map((s) =>
                              s.key === step.key ? { ...s, account_id: val } : s,
                            ),
                          )
                        }
                      />
                      <Input
                        disabled={isView || Boolean(step.isCreatorStep)}
                        size="small"
                        className="w-36"
                        placeholder="Mô tả"
                        value={step.description}
                        onChange={(e) =>
                          setSteps((prev) =>
                            prev.map((s) =>
                              s.key === step.key
                                ? { ...s, description: e.target.value }
                                : s,
                            ),
                          )
                        }
                      />
                      {!isView && (
                        <Button
                          size="small"
                          type="text"
                          danger
                          disabled={steps.length <= 2 || Boolean(step.isCreatorStep)}
                          icon={<FiTrash2 />}
                          onClick={() =>
                            setSteps((prev) => prev.filter((s) => s.key !== step.key))
                          }
                        />
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </OverlayScrollbarsComponent>

          {/* Footer Buttons */}
          <div className="flex items-center justify-end gap-3 pt-3 border-t border-gray-200">
            <Button onClick={onClose}>Đóng</Button>
            {!isView && (
              <>
                <Button
                  loading={submitting === 'draft'}
                  disabled={submitting !== null}
                  onClick={() => handleSubmit(false)}
                >
                  Lưu nháp
                </Button>
                <Button
                  type="primary"
                  loading={submitting === 'approve'}
                  disabled={submitting !== null}
                  onClick={() => handleSubmit(true)}
                  style={{ backgroundColor: '#076EB8' }}
                >
                  Lưu & Gửi duyệt
                </Button>
              </>
            )}
          </div>
        </div>
      )}
    </BaseModal>
  );
}
