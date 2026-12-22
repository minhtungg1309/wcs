"use client";

import React, { useState } from "react";
import {
  Button,
  Form,
  Input,
  Modal,
  Popconfirm,
  Select,
  Space,
  Table,
  Tag,
} from "antd";
import { DeleteOutlined, PlusOutlined } from "@ant-design/icons";
import type { WcsAreaType, WcsDispatchOwner, WcsOperationalArea } from "@/types/wcs";
import { deleteWcsArea, upsertWcsArea } from "../../wcsActions";
import { useNotify } from "@/hook/notification/NotificationProvider";

interface OperationalAreasModalProps {
  open: boolean;
  siteId: string;
  areas: WcsOperationalArea[];
  onClose: () => void;
  onChanged: () => void;
}

const AREA_TYPE_OPTIONS: Array<{ value: WcsAreaType; label: string; color: string }> = [
  { value: "DIRECT_STORAGE", label: "DIRECT_STORAGE (Tháp kệ / Lifter)", color: "blue" },
  { value: "FREE_SPACE", label: "FREE_SPACE (Mặt sàn AMR / Xe nâng)", color: "green" },
  { value: "SHUTTLE_GRID", label: "SHUTTLE_GRID (Lưới Shuttle 4 chiều)", color: "purple" },
  { value: "CONVEYOR_NETWORK", label: "CONVEYOR_NETWORK (Băng tải)", color: "orange" },
  { value: "HYBRID", label: "HYBRID (Hỗn hợp)", color: "cyan" },
];

const DISPATCH_OWNER_OPTIONS: Array<{ value: WcsDispatchOwner; label: string }> = [
  { value: "WCS", label: "WCS (WCS tự điều phối)" },
  { value: "VENDOR", label: "VENDOR (Hãng ngoài / PLC tự điều phối)" },
];

export default function OperationalAreasModal({
  open,
  siteId,
  areas,
  onClose,
  onChanged,
}: OperationalAreasModalProps) {
  const notify = useNotify();
  const [form] = Form.useForm();
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const handleSave = async (values: {
    code: string;
    name: string;
    area_type: WcsAreaType;
    dispatch_owner: WcsDispatchOwner;
    tower_code?: string;
  }) => {
    setSaving(true);
    try {
      const attrs =
        values.area_type === "DIRECT_STORAGE" && values.tower_code?.trim()
          ? { tower_code: values.tower_code.trim().toUpperCase() }
          : undefined;
      const res = await upsertWcsArea(siteId, {
        code: values.code.trim().toUpperCase(),
        name: values.name.trim(),
        area_type: values.area_type,
        dispatch_owner: values.dispatch_owner || "WCS",
        ...(attrs ? { attributes: attrs } : {}),
      });
      if (!res.ok) {
        notify.error(res.error);
        return;
      }
      notify.success(`Đã lưu khu vận hành ${res.data.code}`);
      form.resetFields();
      onChanged();
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (areaId: string) => {
    setDeletingId(areaId);
    try {
      const res = await deleteWcsArea(siteId, areaId);
      if (!res.ok) {
        notify.error(res.error);
        return;
      }
      notify.success("Đã xóa khu vận hành");
      onChanged();
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <Modal
      title="Quản lý Khu vực vận hành (Operational Areas)"
      open={open}
      onCancel={onClose}
      footer={null}
      width={780}
    >
      <div className="space-y-4">
        <div className="text-[12px] text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
          Mỗi cụm thiết bị điều phối độc lập khai báo 1 Khu vực vận hành (VD: <strong>TOWER-M1</strong>,{" "}
          <strong>TOWER-M2</strong> loại <code>DIRECT_STORAGE</code>; mặt sàn xe tự hành{" "}
          <strong>FLOOR-AMR</strong> loại <code>FREE_SPACE</code>). Các khu có thể cùng hiển thị trên 1 mặt bằng tầng{" "}
          <code>SubMap</code>.
        </div>

        <Form
          form={form}
          layout="inline"
          onFinish={handleSave}
          initialValues={{ area_type: "DIRECT_STORAGE", dispatch_owner: "WCS" }}
          className="flex flex-wrap gap-2 items-start"
        >
          <Form.Item
            name="code"
            rules={[{ required: true, message: "Nhập mã khu" }]}
            style={{ width: 145, marginBottom: 8 }}
          >
            <Input placeholder="Mã (VD: TOWER-M3)" />
          </Form.Item>
          <Form.Item
            name="name"
            rules={[{ required: true, message: "Nhập tên khu" }]}
            style={{ width: 175, marginBottom: 8 }}
          >
            <Input placeholder="Tên (VD: Tower 3)" />
          </Form.Item>
          <Form.Item
            name="area_type"
            rules={[{ required: true }]}
            style={{ width: 220, marginBottom: 8 }}
          >
            <Select options={AREA_TYPE_OPTIONS} />
          </Form.Item>
          <Form.Item name="tower_code" style={{ width: 110, marginBottom: 8 }}>
            <Input placeholder="Mã tháp (M3)" />
          </Form.Item>
          <Form.Item name="dispatch_owner" style={{ width: 185, marginBottom: 8 }}>
            <Select options={DISPATCH_OWNER_OPTIONS} />
          </Form.Item>
          <Form.Item style={{ marginBottom: 8 }}>
            <Button type="primary" htmlType="submit" icon={<PlusOutlined />} loading={saving}>
              Lưu khu
            </Button>
          </Form.Item>
        </Form>

        <Table
          rowKey="id"
          size="small"
          pagination={false}
          dataSource={areas}
          columns={[
            {
              title: "Mã khu",
              dataIndex: "code",
              width: 130,
              render: (v: string) => <span className="font-semibold">{v}</span>,
            },
            {
              title: "Tên khu vận hành",
              dataIndex: "name",
            },
            {
              title: "Loại công nghệ",
              dataIndex: "area_type",
              width: 170,
              render: (v: string) => {
                const found = AREA_TYPE_OPTIONS.find((o) => o.value === v);
                return <Tag color={found?.color || "default"}>{v}</Tag>;
              },
            },
            {
              title: "Chủ điều phối",
              dataIndex: "dispatch_owner",
              width: 110,
              render: (v: string) => <Tag>{v || "WCS"}</Tag>,
            },
            {
              title: "",
              key: "actions",
              width: 70,
              align: "center",
              render: (_: any, r: WcsOperationalArea) => (
                <Space>
                  <Popconfirm
                    title={`Xóa khu ${r.code}?`}
                    description="Chỉ nên xóa khu chưa có ô vị trí hoặc thiết bị gắn vào."
                    onConfirm={() => void handleDelete(r.id)}
                  >
                    <Button
                      size="small"
                      danger
                      type="text"
                      icon={<DeleteOutlined />}
                      loading={deletingId === r.id}
                    />
                  </Popconfirm>
                </Space>
              ),
            },
          ]}
        />
      </div>
    </Modal>
  );
}
