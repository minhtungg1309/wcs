'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  App,
  Badge,
  Button,
  Card,
  Col,
  Divider,
  Empty,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Row,
  Select,
  Space,
  Switch,
  Table,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  ApiOutlined,
  DeleteOutlined,
  EditOutlined,
  EyeOutlined,
  PlusOutlined,
  ReloadOutlined,
  RobotOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import type {
  WcsDeviceWithRuntime,
  WcsOperationalArea,
  WcsSite,
  WcsStation,
  WcsUpsertDeviceInput,
} from '@/types/wcs';
import {
  deleteWcsDevice,
  getWcsVersionSnapshot,
  listWcsAreas,
  listWcsDevices,
  listWcsMapVersions,
  listWcsSites,
  queryWcsDeviceState,
  upsertWcsDevice,
} from '@/app/(app)/(warehouse)/warehouse/wcsActions';

const { Title, Text } = Typography;

const DRIVER_OPTIONS = [
  { label: 'gateway_grpc (Device Gateway gRPC)', value: 'gateway_grpc' },
];

const DEVICE_CLASS_OPTIONS = [
  { label: 'LIFTER (Thang nâng / Tháp)', value: 'LIFTER' },
  { label: 'CARRIER (Xe tự hành AMR / AGV / Shuttle)', value: 'CARRIER' },
  { label: 'CONVEYOR (Băng tải)', value: 'CONVEYOR' },
  { label: 'STATION_IO (Trạm cảm biến / I/O)', value: 'STATION_IO' },
  { label: 'SUB_GATEWAY (Cổng điều khiển con)', value: 'SUB_GATEWAY' },
];

const TRANSPORT_OPTIONS = [
  { label: 'SIM (Giả lập)', value: 'SIM' },
  { label: 'HTTP (Gateway HTTP/REST)', value: 'HTTP' },
  { label: 'MODBUS_TCP (PLC Modbus)', value: 'MODBUS_TCP' },
  { label: 'S7 (Siemens S7)', value: 'S7' },
  { label: 'TCP (Socket TCP)', value: 'TCP' },
  { label: 'MQTT (Broker MQTT)', value: 'MQTT' },
  { label: 'OPC_UA', value: 'OPC_UA' },
];

const CAPABILITY_OPTIONS = [
  { label: 'TOWER_LIFTER', value: 'TOWER_LIFTER' },
  { label: 'STEEL_PLATE', value: 'STEEL_PLATE' },
  { label: 'FLOOR_AMR', value: 'FLOOR_AMR' },
  { label: 'PALLET_CARRY', value: 'PALLET_CARRY' },
  { label: 'HEAVY_LOAD', value: 'HEAVY_LOAD' },
  { label: 'SHUTTLE_4WAY', value: 'SHUTTLE_4WAY' },
];

interface DevicePreset {
  key: string;
  label: string;
  desc: string;
  values: Partial<WcsUpsertDeviceInput> & { configText?: string };
}

const DEVICE_PRESETS: DevicePreset[] = [
  {
    key: 'seer_sim',
    label: 'SEER AMR Simulator (gRPC)',
    desc: 'Device Gateway / SEER TCP simulator',
    values: {
      sn: 'AMR-01',
      name: 'SEER AMR Simulator',
      device_class: 'CARRIER',
      mode: 'SIM',
      transport: 'TCP',
      driver: 'gateway_grpc',
      vendor: 'SEER_SIM',
      model: 'SEER_SIMULATOR',
      endpoint: '127.0.0.1:9095',
      capabilities: ['FLOOR_AMR', 'PALLET_CARRY', 'PICK', 'PLACE'],
      is_enabled: true,
      configText: JSON.stringify({ exec_timeout_ms: 60000 }, null, 2),
    },
  },
  {
    key: 'seer_amr',
    label: 'SEER AMR (gRPC)',
    desc: 'Device Gateway / SEER TCP controller',
    values: {
      sn: 'AMR-01',
      name: 'SEER AMR',
      device_class: 'CARRIER',
      mode: 'REAL',
      transport: 'TCP',
      driver: 'gateway_grpc',
      vendor: 'SEER',
      endpoint: '127.0.0.1:9095',
      capabilities: ['FLOOR_AMR'],
      is_enabled: false,
      configText: JSON.stringify({ exec_timeout_ms: 60000 }, null, 2),
    },
  },
  {
    key: 'sim_tower',
    label: 'Tháp ảo qua Gateway',
    desc: 'Virtual Tower profile trên SIM Gateway :9096',
    values: {
      sn: 'SIM-LIFTER-01',
      name: 'Tháp nâng giả lập #1',
      device_class: 'LIFTER',
      mode: 'SIM',
      transport: 'SIM',
      driver: 'gateway_grpc',
      vendor: 'WCS_SIM',
      model: 'VIRTUAL_TOWER_V1',
      endpoint: '',
      capabilities: ['TOWER_LIFTER', 'STEEL_PLATE'],
      max_weight_kg: 3000,
      is_enabled: true,
      configText: JSON.stringify({ simulation_profile: "virtual_tower", level_travel_ms: 450, pick_place_ms: 400 }, null, 2),
    },
  },
  {
    key: 'sim_amr',
    label: 'Xe AMR ảo qua Gateway',
    desc: 'Virtual AMR profile trên SIM Gateway :9096',
    values: {
      sn: 'SIM-AMR-01',
      name: 'Xe AMR Mặt sàn #1',
      device_class: 'CARRIER',
      mode: 'SIM',
      transport: 'SIM',
      driver: 'gateway_grpc',
      vendor: 'WCS_SIM',
      model: 'VIRTUAL_AMR_V1',
      endpoint: '',
      capabilities: ['FLOOR_AMR', 'STEEL_PLATE'],
      max_weight_kg: 1500,
      is_enabled: true,
      configText: JSON.stringify({ simulation_profile: "virtual_amr", velocity_mms: 2000, pick_place_ms: 350 }, null, 2),
    },
  },
  {
    key: 'shuttle_sim',
    label: 'Shuttle 4D Simulator (gRPC :9098)',
    desc: 'Device Gateway MQTT nối shuttle_simulator.py (Python)',
    values: {
      sn: 'SHUTTLE-001',
      name: 'Shuttle 4 chiều Simulator #1',
      device_class: 'CARRIER',
      mode: 'SIM',
      transport: 'MQTT',
      driver: 'gateway_grpc',
      vendor: 'SHUTTLE_SIM',
      model: 'SHUTTLE_4WAY',
      endpoint: '127.0.0.1:9098',
      capabilities: ['SHUTTLE_4WAY', 'PALLET_CARRY', 'PICK', 'PLACE'],
      max_weight_kg: 1500,
      is_enabled: true,
      configText: JSON.stringify({ exec_timeout_ms: 60000 }, null, 2),
    },
  },
  {
    key: 'real_plc_grpc',
    label: 'PLC Tháp thực tế (gRPC)',
    desc: 'Đấu nối qua Device Gateway gRPC tới PLC Tháp thép tấm',
    values: {
      sn: 'PLC-TOWER-01',
      name: 'PLC Tháp Thép Tấm #1',
      device_class: 'LIFTER',
      mode: 'REAL',
      transport: 'TCP',
      driver: 'gateway_grpc',
      vendor: 'SIEMENS_PLC',
      model: 'S7-1500_TOWER',
      endpoint: '192.168.1.50:9097',
      capabilities: ['TOWER_LIFTER', 'STEEL_PLATE', 'PICK', 'PLACE'],
      max_weight_kg: 5000,
      is_enabled: false,
      configText: JSON.stringify({ exec_timeout_ms: 60000 }, null, 2),
    },
  },
];

export default function DevicesPage() {
  const router = useRouter();
  const { message } = App.useApp();

  const [sites, setSites] = useState<WcsSite[]>([]);
  const [selectedSiteId, setSelectedSiteId] = useState<string>('');
  const [areas, setAreas] = useState<WcsOperationalArea[]>([]);
  const [devices, setDevices] = useState<WcsDeviceWithRuntime[]>([]);
  const [stationOptions, setStationOptions] = useState<Array<{ label: string; value: string; type: string }>>([]);
  const [loadingSites, setLoadingSites] = useState(true);
  const [loadingDevices, setLoadingDevices] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editingSN, setEditingSN] = useState<string | null>(null);
  const [form] = Form.useForm();

  const loadSites = useCallback(async () => {
    setLoadingSites(true);
    const res = await listWcsSites();
    if (res.ok) {
      setSites(res.data);
      if (res.data.length > 0 && !selectedSiteId) {
        setSelectedSiteId(res.data[0].id);
      }
    } else {
      message.error(res.error);
    }
    setLoadingSites(false);
  }, [message, selectedSiteId]);

  const loadSiteDetails = useCallback(
    async (siteId: string) => {
      if (!siteId) return;
      setLoadingDevices(true);
      const [areasRes, devsRes, versionsRes] = await Promise.all([
        listWcsAreas(siteId),
        listWcsDevices(siteId),
        listWcsMapVersions(siteId),
      ]);
      if (areasRes.ok) {
        setAreas(areasRes.data);
      } else {
        message.error(areasRes.error);
      }
      if (devsRes.ok) {
        setDevices(devsRes.data);
      } else {
        message.error(devsRes.error);
      }
      if (versionsRes.ok && versionsRes.data.length > 0) {
        const targetVer =
          versionsRes.data.find((v) => v.status === 'PUBLISHED') || versionsRes.data[0];
        const snapRes = await getWcsVersionSnapshot(targetVer.id);
        if (snapRes.ok) {
          const subMapById = new Map(snapRes.data.sub_maps.map((sm) => [sm.id, sm]));
          const nodeById = new Map(snapRes.data.nodes.map((n) => [n.id, n]));
          const opts = (snapRes.data.stations || [])
            .slice()
            .sort((a: WcsStation, b: WcsStation) => {
              const rank = (t: string) =>
                t === 'ELEVATOR_PORT' ? 0 : t === 'HANDOFF' ? 1 : t === 'CONVEYOR_PORT' ? 2 : 3;
              const dr = rank(a.station_type) - rank(b.station_type);
              return dr !== 0 ? dr : a.code.localeCompare(b.code);
            })
            .map((st: WcsStation) => {
              const sm = st.sub_map_id ? subMapById.get(st.sub_map_id) : undefined;
              const node = st.node_id ? nodeById.get(st.node_id) : undefined;
              const locHint = [sm?.code, node?.code].filter(Boolean).join(' · ');
              return {
                value: st.code,
                type: st.station_type,
                label: locHint
                  ? `${st.code} (${locHint} · ${st.station_type})`
                  : `${st.code} (${st.station_type})`,
              };
            });
          setStationOptions(opts);
        } else {
          setStationOptions([]);
        }
      } else {
        setStationOptions([]);
      }
      setLoadingDevices(false);
    },
    [message],
  );

  useEffect(() => {
    loadSites();
  }, [loadSites]);

  useEffect(() => {
    if (selectedSiteId) {
      loadSiteDetails(selectedSiteId);
    }
  }, [selectedSiteId, loadSiteDetails]);

  const areaById = useMemo(() => {
    const map = new Map<string, WcsOperationalArea>();
    areas.forEach((a) => map.set(a.id, a));
    return map;
  }, [areas]);

  const findDefaultAreaId = useCallback(
    (deviceClass?: string) => {
      if (areas.length === 0) return undefined;
      if (deviceClass === 'CARRIER') {
        const floorArea = areas.find((a) => a.area_type === 'FREE_SPACE');
        if (floorArea) return floorArea.id;
      }
      if (deviceClass === 'LIFTER') {
        const towerArea = areas.find((a) => a.area_type === 'DIRECT_STORAGE');
        if (towerArea) return towerArea.id;
      }
      return areas[0].id;
    },
    [areas],
  );

  const openCreateModal = (preset?: DevicePreset) => {
    setEditingSN(null);
    const base = preset?.values || DEVICE_PRESETS[0].values;
    form.setFieldsValue({
      area_id: findDefaultAreaId(base.device_class),
      sn: base.sn || '',
      name: base.name || '',
      device_class: base.device_class || 'LIFTER',
      mode: base.mode || 'SIM',
      transport: base.transport || 'SIM',
      driver: base.driver || 'gateway_grpc',
      vendor: base.vendor || 'WCS_SIM',
      model: base.model || '',
      endpoint: base.endpoint || '',
      capabilities: base.capabilities || [],
      max_weight_kg: base.max_weight_kg ?? 3000,
      is_enabled: base.is_enabled ?? true,
      served_station_codes: [],
      configText: base.configText || '{}',
    });
    setModalOpen(true);
  };

  const extractServedStations = (cfg?: Record<string, any> | null): string[] => {
    if (!cfg || typeof cfg !== 'object') return [];
    const list: string[] = [];
    if (Array.isArray(cfg.served_station_codes)) {
      list.push(...cfg.served_station_codes.map(String));
    }
    if (Array.isArray(cfg.station_codes)) {
      list.push(...cfg.station_codes.map(String));
    }
    if (typeof cfg.station_code === 'string' && cfg.station_code.trim()) {
      list.push(cfg.station_code.trim());
    }
    if (typeof cfg.home_station_code === 'string' && cfg.home_station_code.trim()) {
      list.push(cfg.home_station_code.trim());
    }
    return Array.from(new Set(list.filter(Boolean)));
  };

  const openEditModal = (row: WcsDeviceWithRuntime) => {
    const d = row.device;
    setEditingSN(d.sn);
    form.setFieldsValue({
      area_id: d.area_id,
      sn: d.sn,
      name: d.name,
      device_class: d.device_class,
      mode: d.mode,
      transport: d.transport,
      driver: d.driver,
      vendor: d.vendor,
      model: d.model,
      endpoint: d.endpoint || '',
      capabilities: d.capabilities || [],
      max_weight_kg: d.max_weight_kg ?? null,
      is_enabled: d.is_enabled,
      served_station_codes: extractServedStations(d.config),
      configText: d.config ? JSON.stringify(d.config, null, 2) : '{}',
    });
    setModalOpen(true);
  };

  const handleSave = async () => {
    if (!selectedSiteId) return;
    try {
      const vals = await form.validateFields();
      let parsedConfig: Record<string, any> | null = null;
      if (vals.configText && String(vals.configText).trim() !== '') {
        try {
          parsedConfig = JSON.parse(vals.configText);
        } catch {
          message.error('Config JSON không hợp lệ. Vui lòng kiểm tra cú pháp JSON.');
          return;
        }
      }

      const servedStations: string[] = Array.isArray(vals.served_station_codes)
        ? vals.served_station_codes.map((s: string) => String(s).trim()).filter(Boolean)
        : [];
      if (servedStations.length > 0) {
        parsedConfig = { ...(parsedConfig || {}), served_station_codes: servedStations };
      } else if (parsedConfig && 'served_station_codes' in parsedConfig) {
        const rest = { ...parsedConfig };
        delete rest.served_station_codes;
        parsedConfig = rest;
      }

      const payload: WcsUpsertDeviceInput = {
        area_id: vals.area_id,
        sn: String(vals.sn).trim(),
        name: String(vals.name).trim(),
        device_class: vals.device_class,
        mode: vals.mode,
        transport: vals.transport,
        driver: vals.driver,
        vendor: vals.vendor || undefined,
        model: vals.model || undefined,
        endpoint: vals.endpoint ? String(vals.endpoint).trim() : null,
        capabilities: vals.capabilities || [],
        max_weight_kg: vals.max_weight_kg ?? null,
        is_enabled: vals.is_enabled ?? true,
        config: parsedConfig,
      };

      setSaving(true);
      const res = await upsertWcsDevice(selectedSiteId, payload);
      setSaving(false);

      if (!res.ok) {
        message.error(res.error);
        return;
      }
      message.success(editingSN ? `Đã cập nhật thiết bị ${payload.sn}` : `Đã thêm thiết bị ${payload.sn}`);
      setModalOpen(false);
      loadSiteDetails(selectedSiteId);
    } catch {
      // form validation error
    }
  };

  const handleDelete = async (deviceId: string, sn: string) => {
    if (!selectedSiteId) return;
    const res = await deleteWcsDevice(selectedSiteId, deviceId);
    if (!res.ok) {
      message.error(res.error);
      return;
    }
    message.success(`Đã xóa thiết bị ${sn}`);
    loadSiteDetails(selectedSiteId);
  };

  const handleSyncState = async (deviceId: string, sn: string) => {
    if (!selectedSiteId) return;
    const res = await queryWcsDeviceState(selectedSiteId, deviceId);
    if (!res.ok) {
      message.error(`Không thể đồng bộ ${sn}: ${res.error}`);
      return;
    }
    message.success(`Đã đồng bộ trạng thái ${sn} từ Device Gateway`);
    loadSiteDetails(selectedSiteId);
  };

  const columns: ColumnsType<WcsDeviceWithRuntime> = [
    {
      title: 'Thiết bị (SN / Tên)',
      key: 'sn',
      render: (_, row) => (
        <div>
          <div className="font-semibold text-slate-800 flex items-center gap-2">
            <RobotOutlined className="text-blue-600" />
            <span>{row.device.sn}</span>
            {!row.device.is_enabled && <Tag color="default">Tắt</Tag>}
          </div>
          <div className="text-xs text-slate-500">{row.device.name}</div>
        </div>
      ),
    },
    {
      title: 'Loại & Trạm phục vụ',
      key: 'class_area',
      render: (_, row) => {
        const area = areaById.get(row.device.area_id);
        const servedStations = extractServedStations(row.device.config);
        return (
          <div className="space-y-1">
            <div>
              <Tag color={row.device.device_class === 'LIFTER' ? 'blue' : 'cyan'}>
                {row.device.device_class}
              </Tag>
              <Tag color={row.device.mode === 'REAL' ? 'red' : 'purple'}>
                {row.device.mode}
              </Tag>
            </div>
            {servedStations.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {servedStations.map((st) => (
                  <Tag key={st} color="orange" className="text-[11px] font-mono">
                    {st}
                  </Tag>
                ))}
              </div>
            )}
            <div className="text-xs text-slate-500">
              {area ? `${area.name} (${area.code})` : row.device.area_id.slice(0, 8)}
            </div>
          </div>
        );
      },
    },
    {
      title: 'Driver & Kết nối',
      key: 'driver',
      render: (_, row) => (
        <div className="text-xs space-y-1">
          <div>
            <Tag icon={<ApiOutlined />} color="geekblue">
              {row.device.driver}
            </Tag>
            <Tag>{row.device.transport}</Tag>
          </div>
          {row.device.endpoint ? (
            <div className="font-mono text-slate-600">{row.device.endpoint}</div>
          ) : (
            <div className="text-slate-400 italic">Default SIM Gateway</div>
          )}
        </div>
      ),
    },
    {
      title: 'Trạng thái Runtime',
      key: 'runtime',
      render: (_, row) => {
        const rt = row.runtime;
        if (!rt) return <Tag>Chưa khởi tạo</Tag>;
        const online = rt.online_state === 'ONLINE';
        const opColor =
          rt.op_state === 'BUSY'
            ? 'processing'
            : rt.op_state === 'ERROR'
              ? 'error'
              : 'success';
        return (
          <div className="text-xs space-y-1">
            <div className="flex items-center gap-2">
              <Badge status={online ? 'success' : 'default'} text={rt.online_state} />
              <Badge status={opColor} text={rt.op_state} />
            </div>
            <div className="text-slate-500 font-mono">
              x:{Math.round(rt.x)} y:{Math.round(rt.y)} z:{Math.round(rt.z)}
              {rt.has_load ? ' · Có hàng' : ''}
            </div>
          </div>
        );
      },
    },
    {
      title: 'Năng lực & Tải trọng',
      key: 'caps',
      render: (_, row) => (
        <div className="space-y-1">
          <div className="flex flex-wrap gap-1">
            {(row.device.capabilities || []).map((c) => (
              <Tag key={c} className="text-[11px]">
                {c}
              </Tag>
            ))}
          </div>
          {row.device.max_weight_kg ? (
            <div className="text-xs text-slate-500">Max: {row.device.max_weight_kg} kg</div>
          ) : null}
        </div>
      ),
    },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 145,
      render: (_, row) => (
        <Space>
          <Tooltip title="Đồng bộ trạng thái từ Device Gateway">
            <Button
              size="small"
              icon={<ReloadOutlined />}
              onClick={() => handleSyncState(row.device.id, row.device.sn)}
            />
          </Tooltip>
          <Tooltip title="Chỉnh sửa thiết bị">
            <Button
              size="small"
              icon={<EditOutlined />}
              onClick={() => openEditModal(row)}
            />
          </Tooltip>
          <Popconfirm
            title={`Xóa thiết bị ${row.device.sn}?`}
            description="Thao tác này sẽ xóa cấu hình và trạng thái runtime của thiết bị."
            onConfirm={() => handleDelete(row.device.id, row.device.sn)}
            okText="Xóa"
            cancelText="Hủy"
          >
            <Button size="small" danger icon={<DeleteOutlined />} />
          </Popconfirm>
        </Space>
      ),
    },
  ];

  const selectedSite = sites.find((s) => s.id === selectedSiteId);

  return (
    <div className="p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Title level={4} className="!mb-0">
            Quản lý Thiết bị &amp; Device Gateway (WCS)
          </Title>
          <Text type="secondary">
            Khai báo Tháp/Lifter, Xe AMR, Băng tải và cấu hình kết nối Adapter (Giả lập nội bộ, Simulator Hub :8095 hoặc PLC Gateway thực tế).
          </Text>
        </div>

        <Space wrap>
          <Select
            style={{ width: 260 }}
            loading={loadingSites}
            value={selectedSiteId || undefined}
            onChange={(val) => setSelectedSiteId(val)}
            placeholder="Chọn kho (Site)"
            options={sites.map((s) => ({
              label: `${s.name} (${s.site_code}) · ${s.environment}`,
              value: s.id,
            }))}
          />
          <Button
            icon={<ReloadOutlined />}
            onClick={() => selectedSiteId && loadSiteDetails(selectedSiteId)}
            loading={loadingDevices}
          >
            Làm mới
          </Button>
          {selectedSiteId && (
            <Button
              icon={<EyeOutlined />}
              onClick={() => router.push(`/warehouse/${selectedSiteId}/view`)}
            >
              Mở Giám sát 2D
            </Button>
          )}
          <Button
            type="primary"
            icon={<PlusOutlined />}
            disabled={!selectedSiteId || areas.length === 0}
            onClick={() => openCreateModal()}
          >
            Thêm thiết bị
          </Button>
        </Space>
      </div>

      {/* Quick Presets */}
      <Card size="small" className="bg-slate-50/70">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-slate-600 flex items-center gap-1 mr-1">
            <ThunderboltOutlined className="text-amber-500" />
            Thêm nhanh theo mẫu:
          </span>
          {DEVICE_PRESETS.map((p) => (
            <Tooltip key={p.key} title={p.desc}>
              <Button
                size="small"
                disabled={!selectedSiteId || areas.length === 0}
                onClick={() => openCreateModal(p)}
              >
                + {p.label}
              </Button>
            </Tooltip>
          ))}
        </div>
      </Card>

      {/* Devices Table */}
      <Card
        size="small"
        title={
          <Space>
            <span>Danh sách thiết bị ({devices.length})</span>
            {selectedSite && (
              <Tag color={selectedSite.environment === 'PRODUCTION' ? 'red' : 'purple'}>
                Site Environment: {selectedSite.environment}
              </Tag>
            )}
          </Space>
        }
      >
        {!selectedSiteId ? (
          <Empty description="Chưa có kho WCS nào. Hãy tạo kho ở mục Cấu hình bản đồ kho trước." />
        ) : (
          <Table<WcsDeviceWithRuntime>
            rowKey={(r) => r.device.id}
            columns={columns}
            dataSource={devices}
            loading={loadingDevices}
            pagination={{ pageSize: 12 }}
            locale={{
              emptyText: (
                <Empty description="Kho này chưa có thiết bị nào. Nhấn 'Thêm nhanh theo mẫu' ở trên để khai báo Tháp hoặc Xe AMR." />
              ),
            }}
          />
        )}
      </Card>

      {/* Create / Edit Modal */}
      <Modal
        open={modalOpen}
        title={editingSN ? `Chỉnh sửa thiết bị: ${editingSN}` : 'Khai báo thiết bị WCS mới'}
        onCancel={() => setModalOpen(false)}
        onOk={handleSave}
        confirmLoading={saving}
        okText="Lưu thiết bị"
        cancelText="Hủy"
        width={680}
        destroyOnHidden
      >
        <Form form={form} layout="vertical" size="middle">
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item
                name="sn"
                label="Mã thiết bị (SN)"
                rules={[{ required: true, message: 'Nhập mã SN duy nhất' }]}
              >
                <Input placeholder="VD: SIM-AMR-01 hoặc PLC-TOWER-01" disabled={!!editingSN} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item
                name="name"
                label="Tên hiển thị"
                rules={[{ required: true, message: 'Nhập tên thiết bị' }]}
              >
                <Input placeholder="VD: Xe AMR Mặt sàn #1" />
              </Form.Item>
            </Col>
          </Row>

          <Row gutter={12}>
            <Col span={12}>
              <Form.Item
                name="area_id"
                label="Khu vực vận hành (Operational Area)"
                rules={[{ required: true, message: 'Chọn khu vực' }]}
              >
                <Select
                  placeholder="Chọn khu vực"
                  options={areas.map((a) => ({
                    label: `${a.name} (${a.code} · ${a.area_type})`,
                    value: a.id,
                  }))}
                />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item
                name="device_class"
                label="Loại thiết bị (Device Class)"
                rules={[{ required: true }]}
              >
                <Select options={DEVICE_CLASS_OPTIONS} />
              </Form.Item>
            </Col>
          </Row>

          <Row gutter={12}>
            <Col span={8}>
              <Form.Item name="mode" label="Chế độ (SIM / REAL)" rules={[{ required: true }]}>
                <Select
                  options={[
                    { label: 'SIM (Giả lập)', value: 'SIM' },
                    { label: 'REAL (Thiết bị thật)', value: 'REAL' },
                  ]}
                />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="transport" label="Giao thức kết nối" rules={[{ required: true }]}>
                <Select options={TRANSPORT_OPTIONS} />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="max_weight_kg" label="Tải trọng tối đa (kg)">
                <InputNumber className="w-full" min={0} step={100} />
              </Form.Item>
            </Col>
          </Row>

          <Row gutter={12}>
            <Col span={12}>
              <Form.Item name="driver" label="Adapter Driver" rules={[{ required: true }]}>
                <Select options={DRIVER_OPTIONS} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item
                name="endpoint"
                label="Endpoint Gateway (URL / IP:Port)"
                tooltip="HTTP Hub: http://localhost:8095; SEER gRPC Gateway: 127.0.0.1:9095."
              >
                <Input placeholder="127.0.0.1:9095 (gRPC), SIM Gateway mặc định :9096" />
              </Form.Item>
            </Col>
          </Row>

          <Row gutter={12}>
            <Col span={12}>
              <Form.Item name="vendor" label="Hãng / Vendor">
                <Input placeholder="WCS_SIM / SIEMENS / HIKROBOT..." />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="model" label="Model">
                <Input placeholder="VIRTUAL_AMR_V1 / S7-1500..." />
              </Form.Item>
            </Col>
          </Row>

          <Row gutter={12} align="middle">
            <Col span={18}>
              <Form.Item name="capabilities" label="Năng lực (Capabilities)">
                <Select
                  mode="tags"
                  placeholder="Chọn hoặc gõ năng lực..."
                  options={CAPABILITY_OPTIONS}
                />
              </Form.Item>
            </Col>
            <Col span={6}>
              <Form.Item name="is_enabled" label="Kích hoạt" valuePropName="checked">
                <Switch />
              </Form.Item>
            </Col>
          </Row>

          <Form.Item
            name="served_station_codes"
            label="Trạm / Điểm thao tác phục vụ trên bản đồ (Station)"
            tooltip="Gắn Thang nâng với trạm trục tương ứng (VD: ST-M1-LIFTER-L01 tại C2, ST-M2-LIFTER-L01 tại J2). WCS tự lần dọc trục thang nâng để gửi lệnh đúng máy."
          >
            <Select
              mode="tags"
              allowClear
              showSearch
              optionFilterProp="label"
              placeholder="Chọn trạm trên bản đồ (VD: ST-M1-LIFTER-L01, ST-M2-LIFTER-L01...)"
              options={stationOptions.map((o) => ({ label: o.label, value: o.value }))}
            />
          </Form.Item>

          <Divider className="!my-2" />

          <Form.Item
            name="configText"
            label="Cấu hình nâng cao (Config JSON — timing, timeout, thanh ghi PLC...)"
          >
            <Input.TextArea rows={4} className="font-mono text-xs" />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
