"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Descriptions,
  Input,
  Modal,
  Select,
  Space,
  Switch,
  Table,
  Tag,
  Tooltip,
} from "antd";
import {
  CheckCircleOutlined,
  CloudSyncOutlined,
  ExclamationCircleOutlined,
  ExportOutlined,
  EyeOutlined,
  LinkOutlined,
  ReloadOutlined,
} from "@ant-design/icons";
import { useNotify } from "@/hook/notification/NotificationProvider";
import {
  getWarehouseLocationsList,
  getWarehouseWcsSyncStatus,
  linkWarehouseToWcs,
  listWcsIntegrationSites,
  previewWarehouseWcsSync,
  syncWarehouseFromWcs,
  updateLocation,
} from "../../warehouseAcction";

interface WcsWarehouseSyncPanelProps {
  warehouseId: string;
  warehouse: any;
  onRefreshWarehouse: () => void;
}

const WCS_EDITOR_URL =
  process.env.NEXT_PUBLIC_WCS_EDITOR_URL || "http://localhost:3000/warehouse";

const STATUS_TAG: Record<string, { color: string; label: string }> = {
  SYNCED: { color: "success", label: "Đã đồng bộ" },
  PENDING: { color: "default", label: "Chưa đồng bộ" },
  SYNCING: { color: "processing", label: "Đang đồng bộ" },
  CONFLICT: { color: "warning", label: "Có xung đột tồn kho" },
  FAILED: { color: "error", label: "Đồng bộ lỗi" },
};

const TYPE_TAG: Record<string, { color: string; label: string }> = {
  STORAGE: { color: "blue", label: "Lưu trữ (STORAGE)" },
  BUFFER: { color: "gold", label: "Đệm (BUFFER)" },
  HANDOFF: { color: "green", label: "Cổng NX (HANDOFF)" },
  TEMPORARY: { color: "purple", label: "Mặt sàn (FLOOR)" },
};

export default function WcsWarehouseSyncPanel({
  warehouseId,
  warehouse,
  onRefreshWarehouse,
}: WcsWarehouseSyncPanelProps) {
  const notify = useNotify();
  const [statusData, setStatusData] = useState<any>(null);
  const [wcsSites, setWcsSites] = useState<any[]>([]);
  const [selectedSiteId, setSelectedSiteId] = useState<string | undefined>(
    warehouse?.wcs_site_id || undefined,
  );
  const [locations, setLocations] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [linking, setLinking] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewData, setPreviewData] = useState<any>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  const [searchText, setSearchText] = useState("");
  const [filterType, setFilterType] = useState<string>("ALL");
  const [filterTower, setFilterTower] = useState<string>("ALL");

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [statusRes, sitesRes, locsRes]: any[] = await Promise.all([
        getWarehouseWcsSyncStatus(warehouseId),
        listWcsIntegrationSites(),
        getWarehouseLocationsList(warehouseId),
      ]);
      const st = statusRes?.data ?? statusRes;
      if (st && !st.error) {
        setStatusData(st);
        if (st.wcs_site_id) setSelectedSiteId(st.wcs_site_id);
      }
      const sites = sitesRes?.data?.sites ?? sitesRes?.sites ?? [];
      if (Array.isArray(sites)) setWcsSites(sites);

      const elems = locsRes?.data?.elements ?? locsRes?.elements ?? [];
      if (Array.isArray(elems)) setLocations(elems);
    } finally {
      setLoading(false);
    }
  }, [warehouseId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleLinkSite = async () => {
    setLinking(true);
    try {
      const res: any = await linkWarehouseToWcs(warehouseId, selectedSiteId);
      if (res?.error) {
        notify.error(res.error);
      } else {
        notify.success("Đã liên kết kho WMS với Site WCS thành công");
        await loadAll();
        onRefreshWarehouse();
      }
    } finally {
      setLinking(false);
    }
  };

  const handlePreview = async () => {
    setPreviewLoading(true);
    setPreviewOpen(true);
    try {
      const res: any = await previewWarehouseWcsSync(warehouseId, selectedSiteId);
      if (res?.error) {
        notify.error(res.error);
        setPreviewOpen(false);
      } else {
        setPreviewData(res?.data ?? res);
      }
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleSyncNow = async () => {
    setSyncing(true);
    try {
      const res: any = await syncWarehouseFromWcs(warehouseId, selectedSiteId);
      if (res?.error) {
        notify.error(res.error);
      } else {
        const d = res?.data ?? res;
        notify.success(
          `Đồng bộ thành công Revision ${d.map_revision}: +${d.locations_created} mới, ${d.locations_updated} cập nhật, ${d.locations_disabled} vô hiệu hóa (Pair WCS: ${d.bindings_paired})`,
        );
        setPreviewOpen(false);
        await loadAll();
        onRefreshWarehouse();
      }
    } finally {
      setSyncing(false);
    }
  };

  const handleToggleLocationStatus = async (loc: any, checked: boolean) => {
    const res: any = await updateLocation(loc.id, { status: checked ? 1 : 0 });
    if (res?.error) {
      notify.error(res.error);
    } else {
      notify.success(
        checked ? `Đã mở khóa ô ${loc.code}` : `Đã khóa ô ${loc.code}`,
      );
      await loadAll();
    }
  };

  const towerOptions = useMemo(() => {
    const map = new Map<string, string>();
    (warehouse?.towers || []).forEach((t: any) => {
      map.set(t.id, `${t.code} — ${t.name}`);
    });
    return Array.from(map.entries()).map(([value, label]) => ({ value, label }));
  }, [warehouse?.towers]);

  const filteredLocations = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return locations.filter((l) => {
      if (filterType !== "ALL" && l.location_type !== filterType) return false;
      if (filterTower !== "ALL" && l.tower_id !== filterTower) return false;
      if (q) {
        const hay = `${l.code || ""} ${l.lane_code || ""} ${l.wcs_location_id || ""} ${l.qrcode || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [locations, filterType, filterTower, searchText]);

  const syncInfo = statusData?.sync;
  const statusMeta =
    STATUS_TAG[syncInfo?.status || "PENDING"] || STATUS_TAG.PENDING;
  const linkedSite = wcsSites.find((s) => s.id === statusData?.wcs_site_id);

  return (
    <div className="p-5 space-y-4 overflow-auto h-full bg-[#F8FAFC]">
      <Card
        loading={loading}
        title={
          <div className="flex items-center justify-between flex-wrap gap-2">
            <Space>
              <span className="text-[16px] font-semibold text-[#1E293B]">
                Quản lý bản đồ kho: {warehouse?.name} ({warehouse?.code})
              </span>
              <Tag color="blue">Nguồn bản đồ: WCS</Tag>
              <Tag color={statusMeta.color}>{statusMeta.label}</Tag>
              {statusData?.has_update && (
                <Tag color="orange" icon={<ExclamationCircleOutlined />}>
                  WCS có phiên bản mới (v{statusData.latest_wcs_revision})
                </Tag>
              )}
            </Space>
            <Space wrap>
              <Button icon={<ReloadOutlined />} onClick={() => void loadAll()}>
                Làm mới
              </Button>
              <Button
                icon={<EyeOutlined />}
                disabled={!selectedSiteId}
                onClick={() => void handlePreview()}
              >
                Xem trước thay đổi
              </Button>
              <Button
                type="primary"
                icon={<CloudSyncOutlined />}
                loading={syncing}
                disabled={!selectedSiteId}
                onClick={() => void handleSyncNow()}
              >
                Đồng bộ bản đồ
              </Button>
              <Button
                icon={<ExportOutlined />}
                href={WCS_EDITOR_URL}
                target="_blank"
              >
                Mở WCS Map Editor
              </Button>
            </Space>
          </div>
        }
      >
        <Descriptions bordered size="small" column={{ xs: 1, sm: 2, md: 4 }}>
          <Descriptions.Item label="Nguồn bản đồ">
            <Tag color="blue">Go WCS (Master Map)</Tag>
          </Descriptions.Item>
          <Descriptions.Item label="Phiên bản đã đồng bộ">
            <strong>v{syncInfo?.synced_revision ?? warehouse?.map_revision ?? 0}</strong>
            {statusData?.latest_wcs_revision != null && (
              <span className="text-gray-500 ml-1">
                / WCS mới nhất: v{statusData.latest_wcs_revision}
              </span>
            )}
          </Descriptions.Item>
          <Descriptions.Item label="Tổng số vị trí WMS">
            <strong>{locations.length}</strong> vị trí
            {statusData?.wcs_location_count != null && (
              <span className="text-gray-500 ml-1">
                (WCS: {statusData.wcs_location_count})
              </span>
            )}
          </Descriptions.Item>
          <Descriptions.Item label="Đồng bộ gần nhất">
            {syncInfo?.last_synced_at
              ? new Date(syncInfo.last_synced_at).toLocaleString("vi-VN")
              : "Chưa đồng bộ"}
          </Descriptions.Item>
          <Descriptions.Item label="Site WCS liên kết" span={4}>
            <Space wrap>
              <Select
                style={{ minWidth: 320 }}
                value={selectedSiteId}
                onChange={(v) => setSelectedSiteId(v)}
                placeholder="Chọn Site WCS để liên kết"
                options={wcsSites.map((s) => ({
                  value: s.id,
                  label: `${s.site_code} — ${s.name} (${s.environment})`,
                }))}
              />
              <Button
                icon={<LinkOutlined />}
                loading={linking}
                onClick={() => void handleLinkSite()}
              >
                {statusData?.wcs_site_id ? "Cập nhật liên kết Site" : "Liên kết / Tạo Site WCS"}
              </Button>
              {linkedSite && (
                <Tag color="green" icon={<CheckCircleOutlined />}>
                  Đã gắn: {linkedSite.site_code}
                </Tag>
              )}
            </Space>
          </Descriptions.Item>
        </Descriptions>

        {syncInfo?.error_message && (
          <Alert
            className="mt-3"
            type={syncInfo.status === "CONFLICT" ? "warning" : "error"}
            showIcon
            message={syncInfo.error_message}
          />
        )}
      </Card>

      <Card
        title={`Danh sách vị trí nghiệp vụ (${filteredLocations.length}/${locations.length})`}
        extra={
          <Space wrap>
            <Input.Search
              placeholder="Tìm mã ô, làn, QR..."
              allowClear
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              style={{ width: 220 }}
            />
            <Select
              value={filterTower}
              onChange={setFilterTower}
              style={{ width: 170 }}
              options={[
                { value: "ALL", label: "Tất cả tháp" },
                ...towerOptions,
              ]}
            />
            <Select
              value={filterType}
              onChange={setFilterType}
              style={{ width: 170 }}
              options={[
                { value: "ALL", label: "Tất cả loại ô" },
                { value: "STORAGE", label: "Lưu trữ (STORAGE)" },
                { value: "BUFFER", label: "Đệm (BUFFER)" },
                { value: "HANDOFF", label: "Cổng NX (HANDOFF)" },
                { value: "TEMPORARY", label: "Mặt sàn (FLOOR)" },
              ]}
            />
          </Space>
        }
      >
        <Table
          rowKey="id"
          size="small"
          loading={loading}
          dataSource={filteredLocations}
          pagination={{ pageSize: 20, showSizeChanger: true }}
          columns={[
            {
              title: "Mã vị trí",
              dataIndex: "code",
              width: 140,
              render: (v: string) => <span className="font-semibold">{v}</span>,
            },
            {
              title: "Loại",
              dataIndex: "location_type",
              width: 150,
              render: (t: string) => {
                const m = TYPE_TAG[t] || { color: "default", label: t };
                return <Tag color={m.color}>{m.label}</Tag>;
              },
            },
            {
              title: "Làn (Lane)",
              dataIndex: "lane_code",
              width: 140,
              render: (v: string) => v || "-",
            },
            {
              title: "Tầng",
              dataIndex: "level_number",
              width: 75,
              align: "center",
              render: (v: number | null) => (v != null ? `L${v}` : "-"),
            },
            {
              title: "Độ sâu",
              dataIndex: "depth_index",
              width: 80,
              align: "center",
              render: (v: number | null) => (v != null ? `D${v}` : "-"),
            },
            {
              title: "WCS Slot Ref",
              dataIndex: "wcs_location_id",
              width: 170,
              render: (v: string) => (
                <span className="text-xs font-mono text-gray-600">{v || "-"}</span>
              ),
            },
            {
              title: "Tồn kho / Khay",
              key: "tray",
              width: 160,
              render: (_: any, r: any) =>
                r.tray ? (
                  <Tag color="cyan">
                    {r.tray.tray_code} ({r.tray.total_sheets ?? 0} tấm)
                  </Tag>
                ) : r.is_occupied ? (
                  <Tag color="orange">Đang chứa hàng</Tag>
                ) : (
                  <span className="text-gray-400">Trống</span>
                ),
            },
            {
              title: "Hoạt động",
              dataIndex: "status",
              width: 100,
              align: "center",
              render: (st: number, r: any) => (
                <Tooltip title={st === 1 ? "Đang bật — bấm để khóa ô" : "Đang khóa — bấm để mở ô"}>
                  <Switch
                    size="small"
                    checked={st === 1}
                    onChange={(checked) => void handleToggleLocationStatus(r, checked)}
                  />
                </Tooltip>
              ),
            },
          ]}
        />
      </Card>

      <Modal
        title="Xem trước đồng bộ bản đồ từ Go WCS"
        open={previewOpen}
        onCancel={() => setPreviewOpen(false)}
        width={760}
        footer={[
          <Button key="close" onClick={() => setPreviewOpen(false)}>
            Đóng
          </Button>,
          <Button
            key="sync"
            type="primary"
            icon={<CloudSyncOutlined />}
            loading={syncing}
            onClick={() => void handleSyncNow()}
          >
            Xác nhận đồng bộ ngay
          </Button>,
        ]}
      >
        {previewLoading ? (
          <div className="py-8 text-center text-gray-500">Đang tải bản xem trước từ WCS...</div>
        ) : previewData ? (
          <div className="space-y-3">
            <Descriptions bordered size="small" column={2}>
              <Descriptions.Item label="Site WCS">{previewData.site_code}</Descriptions.Item>
              <Descriptions.Item label="Phiên bản">
                v{previewData.synced_revision} → <strong>v{previewData.map_revision}</strong>
              </Descriptions.Item>
              <Descriptions.Item label="Thêm mới">
                <Tag color="green">+{previewData.summary?.to_create ?? 0} ô</Tag>
              </Descriptions.Item>
              <Descriptions.Item label="Cập nhật">
                <Tag color="blue">{previewData.summary?.to_update ?? 0} ô</Tag>
              </Descriptions.Item>
              <Descriptions.Item label="Vô hiệu hóa (trống)">
                <Tag color="default">{previewData.summary?.to_disable ?? 0} ô</Tag>
              </Descriptions.Item>
              <Descriptions.Item label="Xung đột tồn kho">
                <Tag color={previewData.summary?.conflicts > 0 ? "red" : "green"}>
                  {previewData.summary?.conflicts ?? 0} ô
                </Tag>
              </Descriptions.Item>
            </Descriptions>
            {previewData.conflicts?.length > 0 && (
              <Alert
                type="warning"
                showIcon
                message="Phát hiện ô bị xóa trên WCS nhưng đang chứa khay/job trên WMS"
                description={previewData.conflicts
                  .map(
                    (c: any) =>
                      `${c.location_code} (${c.reason}${c.tray_code ? `: ${c.tray_code}` : ""})`,
                  )
                  .join(", ")}
              />
            )}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
