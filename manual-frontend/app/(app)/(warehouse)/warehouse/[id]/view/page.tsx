"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  Alert,
  Button,
  Input,
  Segmented,
  Select,
  Space,
  Tag,
  Tooltip,
} from "antd";
import {
  ArrowLeftOutlined,
  PlayCircleOutlined,
  ReloadOutlined,
  SettingOutlined,
  StopOutlined,
  EyeOutlined,
  SyncOutlined,
  RobotOutlined,
} from "@ant-design/icons";
import { OverlayScrollbarsComponent } from "overlayscrollbars-react";
import LoadingComponent from "@/components/ui/LoadingComponent";
import BaseModal from "@/components/ui/BaseModal";
import ModalThemeProvider from "@/components/ui/ModalThemeProvider";
import { useNotify } from "@/hook/notification/NotificationProvider";
import ElevationPreviewMap from "../components/ElevationPreviewMap";
import FloorPlanMonitorMap from "../components/FloorPlanMonitorMap";
import {
  cancelWcsExecution,
  createWcsExecution,
  getWcsExecutionDetail,
  getWcsSiteRuntime,
  getWcsVersionSnapshot,
  listWcsMapVersions,
  listWcsWorkflows,
  manualMoveWcsDevice,
  retryWcsExecutionStep,
} from "../../wcsActions";
import type {
  WcsExecutionDetail,
  WcsMapSnapshot,
  WcsMapVersion,
  WcsNode,
  WcsSiteRuntimeSnapshot,
  WcsWorkflowWithSteps,
} from "@/types/wcs";

const JOB_STATUS_COLOR: Record<string, string> = {
  PENDING: "default",
  ACCEPTED: "processing",
  RUNNING: "processing",
  CANCELLING: "warning",
  COMPLETED: "success",
  FAILED: "error",
  CANCELLED: "default",
  REJECTED: "error",
};

export default function WarehouseMonitorViewPage() {
  const params = useParams();
  const router = useRouter();
  const notify = useNotify();
  const siteId = params.id as string;

  const [loading, setLoading] = useState(true);
  const [versions, setVersions] = useState<WcsMapVersion[]>([]);
  const [versionId, setVersionId] = useState<string>("");
  const [snapshot, setSnapshot] = useState<WcsMapSnapshot | null>(null);
  const [runtime, setRuntime] = useState<WcsSiteRuntimeSnapshot | null>(null);

  // Right-side map view mode & Manual Click-to-Move
  const [viewMode, setViewMode] = useState<"ELEVATION" | "FLOOR_PLAN">("FLOOR_PLAN");
  const [selectedMoveDeviceId, setSelectedMoveDeviceId] = useState<string>("");
  const [selectedTargetNode, setSelectedTargetNode] = useState<WcsNode | null>(null);
  const [movingManual, setMovingManual] = useState(false);
  const [workflows, setWorkflows] = useState<WcsWorkflowWithSteps[]>([]);
  const [selectedWorkflowCode, setSelectedWorkflowCode] = useState<string>("");

  // Simulation Form State
  const [simMode, setSimMode] = useState<"GOAL_BASED" | "EXPLICIT_PLAN" | "MULTI_CHAIN">("GOAL_BASED");
  const [opType, setOpType] = useState<"INBOUND" | "OUTBOUND" | "TRANSFER">("OUTBOUND");
  const [loadUnitCode, setLoadUnitCode] = useState("TRAY-01");
  const [fromLoc, setFromLoc] = useState<string>("");
  const [toLoc, setToLoc] = useState<string>("");

  // Explicit 4-step double-deep reshuffle fields
  const [trayA, setTrayA] = useState("TRAY-A");
  const [trayB, setTrayB] = useState("TRAY-B");
  const [slotD1, setSlotD1] = useState<string>("");
  const [slotD2, setSlotD2] = useState<string>("");
  const [slotBuf, setSlotBuf] = useState<string>("");
  const [slotOut, setSlotOut] = useState<string>("");

  // Multi-device chain (Tower -> Handoff -> Floor AMR)
  const [chainLoadCode, setChainLoadCode] = useState("STEEL-01");
  const [chainFromTower, setChainFromTower] = useState<string>("");
  const [chainHandoff, setChainHandoff] = useState<string>("");
  const [chainToFloor, setChainToFloor] = useState<string>("");

  const [submitting, setSubmitting] = useState(false);

  // Execution Detail Modal (commands + events)
  const [detailModal, setDetailModal] = useState<{
    open: boolean;
    detail: WcsExecutionDetail | null;
  }>({ open: false, detail: null });

  // 1. Load Map Versions
  const loadInitial = useCallback(async () => {
    if (!siteId) return;
    setLoading(true);
    try {
      const [verRes, wfRes] = await Promise.all([
        listWcsMapVersions(siteId),
        listWcsWorkflows(siteId),
      ]);
      if (wfRes.ok) {
        setWorkflows(wfRes.data);
      }
      if (!verRes.ok) {
        notify.error(verRes.error);
        return;
      }
      const sorted = [...verRes.data].sort((a, b) => b.revision - a.revision);
      setVersions(sorted);
      const published = sorted.find((v) => v.status === "PUBLISHED");
      const chosen = published || sorted[0];
      if (chosen) {
        setVersionId(chosen.id);
      }
    } finally {
      setLoading(false);
    }
  }, [siteId, notify]);

  useEffect(() => {
    loadInitial();
  }, [loadInitial]);

  // 2. Load Snapshot for chosen MapVersion
  useEffect(() => {
    if (!versionId) return;
    let cancelled = false;
    const fetchSnap = async () => {
      const res = await getWcsVersionSnapshot(versionId);
      if (cancelled) return;
      if (!res.ok) {
        notify.error(res.error);
        return;
      }
      const snap = res.data;
      setSnapshot(snap);

      // Pre-select sensible defaults from bindings
      const storages = snap.bindings.filter((b) => b.location_type === "STORAGE");
      const handoffs = snap.bindings.filter((b) => b.location_type === "HANDOFF");
      const buffers = snap.bindings.filter((b) => b.location_type === "BUFFER");
      const floors = snap.bindings.filter((b) => b.location_type === "FLOOR");

      if (storages.length > 0) setFromLoc((p) => p || storages[0].location_code);
      if (handoffs.length > 0) setToLoc((p) => p || handoffs[0].location_code);
      else if (storages.length > 1) setToLoc((p) => p || storages[1].location_code);

      // Auto-populate M1 double-deep reshuffle defaults if available
      const d1 = storages.find((b) => b.depth_index === 1);
      const d2 = storages.find((b) => b.depth_index === 2 && (!d1 || b.lane_code === d1.lane_code));
      if (d1) setSlotD1((p) => p || d1.location_code);
      if (d2) setSlotD2((p) => p || d2.location_code);
      if (buffers[0]) setSlotBuf((p) => p || buffers[0].location_code);
      if (handoffs[0]) setSlotOut((p) => p || handoffs[0].location_code);

      // Auto-populate Multi-device chain defaults
      if (storages[0]) setChainFromTower((p) => p || storages[0].location_code);
      if (handoffs[0]) setChainHandoff((p) => p || handoffs[0].location_code);
      if (floors[0]) setChainToFloor((p) => p || floors[0].location_code);
    };
    fetchSnap();
    return () => {
      cancelled = true;
    };
  }, [versionId, notify]);

  // 3. Poll live WCS Runtime (fast 350ms while a job or device is busy, 2000ms when idle)
  const hasActiveJob = useMemo(() => {
    const jobBusy = (runtime?.recent_jobs || []).some((j) =>
      ["PENDING", "ACCEPTED", "RUNNING", "CANCELLING"].includes(j.status),
    );
    const devBusy = (runtime?.devices || []).some((d) => d.runtime?.op_state === "BUSY");
    return jobBusy || devBusy;
  }, [runtime]);

  useEffect(() => {
    if (!selectedMoveDeviceId && (runtime?.devices || []).length > 0) {
      const carrier = runtime!.devices.find((d) => d.device.device_class === "CARRIER");
      setSelectedMoveDeviceId((carrier || runtime!.devices[0]).device.id);
    }
  }, [runtime, selectedMoveDeviceId]);

  const handleManualMove = async () => {
    if (!siteId || !selectedMoveDeviceId || !selectedTargetNode) {
      notify.warning("Hãy chọn thiết bị và click chọn 1 ô trên bản đồ trước.");
      return;
    }
    setMovingManual(true);
    try {
      const res = await manualMoveWcsDevice(siteId, selectedMoveDeviceId, {
        map_version_id: versionId || undefined,
        target_node_id: selectedTargetNode.id,
        target_node_code: selectedTargetNode.code,
      });
      if (!res.ok) {
        notify.error(res.error);
        return;
      }
      notify.success(
        `Đã lệnh ${res.data.device_sn} di chuyển tới ${res.data.target_node_code} (${res.data.path_nodes} điểm)`,
      );
      fetchRuntime();
    } finally {
      setMovingManual(false);
    }
  };

  const fetchRuntime = useCallback(async () => {
    if (!siteId) return;
    const res = await getWcsSiteRuntime(siteId);
    if (res.ok) {
      setRuntime(res.data);
    }
  }, [siteId]);

  useEffect(() => {
    fetchRuntime();
    const interval = setInterval(fetchRuntime, hasActiveJob ? 350 : 2000);
    return () => clearInterval(interval);
  }, [fetchRuntime, hasActiveJob]);

  const locationOptions = useMemo(() => {
    return (snapshot?.bindings || []).map((b) => ({
      value: b.location_code,
      label: `${b.location_code} (${b.location_type}${b.depth_index > 1 ? ` · D${b.depth_index}` : ""})`,
    }));
  }, [snapshot]);

  const handleRunSimulation = async () => {
    if (!siteId || !versionId) {
      notify.warning("Chưa có phiên bản bản đồ để chạy.");
      return;
    }
    setSubmitting(true);
    try {
      let res;
      if (simMode === "GOAL_BASED") {
        if (!loadUnitCode.trim() || !fromLoc || !toLoc) {
          notify.warning("Vui lòng nhập Mã khay, Vị trí nguồn và Vị trí đích.");
          return;
        }
        res = await createWcsExecution(siteId, {
          environment: "SIMULATION",
          planning_mode: "GOAL_BASED",
          operation_type: opType,
          map_version_id: versionId,
          workflow_code: selectedWorkflowCode || undefined,
          load_unit_code: loadUnitCode.trim(),
          load_unit_type: "TRAY",
          from_location_id: fromLoc,
          to_location_id: toLoc,
        });
      } else if (simMode === "MULTI_CHAIN") {
        if (!chainFromTower || !chainHandoff || !chainToFloor) {
          notify.warning("Vui lòng chọn đủ 3 vị trí: Ô Tháp, Cổng Handoff và Ô Mặt sàn (AMR).");
          return;
        }
        res = await createWcsExecution(siteId, {
          environment: "SIMULATION",
          planning_mode: "EXPLICIT_PLAN",
          operation_type: "OUTBOUND",
          map_version_id: versionId,
          workflow_code: selectedWorkflowCode || "amr_floor_transfer_v1",
          load_unit_code: chainLoadCode.trim() || "STEEL-01",
          load_unit_type: "TRAY",
          movements: [
            {
              movement_id: "M1_TOWER",
              type: "OUTBOUND",
              load_unit_code: chainLoadCode.trim() || "STEEL-01",
              from_location_id: chainFromTower,
              to_location_id: chainHandoff,
            },
            {
              movement_id: "M2_AMR",
              type: "TRANSFER",
              load_unit_code: chainLoadCode.trim() || "STEEL-01",
              from_location_id: chainHandoff,
              to_location_id: chainToFloor,
            },
          ],
        });
      } else {
        if (!slotD1 || !slotD2 || !slotBuf || !slotOut) {
          notify.warning("Vui lòng chọn đủ 4 vị trí: D1, D2, Buffer và Cổng Handoff.");
          return;
        }
        res = await createWcsExecution(siteId, {
          environment: "SIMULATION",
          planning_mode: "EXPLICIT_PLAN",
          operation_type: "OUTBOUND",
          map_version_id: versionId,
          workflow_code: selectedWorkflowCode || undefined,
          load_unit_code: trayB.trim() || "TRAY-B",
          load_unit_type: "TRAY",
          movements: [
            { movement_id: "M1", type: "RESHUFFLE", load_unit_code: trayA.trim() || "TRAY-A", from_location_id: slotD1, to_location_id: slotBuf },
            { movement_id: "M2", type: "PULL_FORWARD", load_unit_code: trayB.trim() || "TRAY-B", from_location_id: slotD2, to_location_id: slotD1 },
            { movement_id: "M3", type: "OUTBOUND", load_unit_code: trayB.trim() || "TRAY-B", from_location_id: slotD1, to_location_id: slotOut },
            { movement_id: "M4", type: "RESHUFFLE", load_unit_code: trayA.trim() || "TRAY-A", from_location_id: slotBuf, to_location_id: slotD1 },
          ],
        });
      }

      if (!res.ok) {
        notify.error(res.error);
        return;
      }
      notify.success(`Đã phát lệnh ${res.data.job.external_execution_id} — đang chạy giả lập!`);
      await fetchRuntime();
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelJob = async (execId: string) => {
    const res = await cancelWcsExecution(execId);
    if (!res.ok) notify.error(res.error);
    else {
      notify.info(`Đã gửi yêu cầu hủy lệnh ${execId}`);
      fetchRuntime();
    }
  };

  const handleOpenDetail = async (execId: string) => {
    const res = await getWcsExecutionDetail(execId);
    if (!res.ok) {
      notify.error(res.error);
      return;
    }
    setDetailModal({ open: true, detail: res.data });
  };

  const handleRetryStep = async (execId: string, stepId: string) => {
    const res = await retryWcsExecutionStep(execId, stepId);
    if (!res.ok) {
      notify.error(res.error);
      return;
    }
    notify.success("Đã gửi yêu cầu thử lại bước bị lỗi!");
    setDetailModal({ open: true, detail: res.data });
    fetchRuntime();
  };

  return (
    <ModalThemeProvider>
      <div className="flex flex-col bg-white rounded-[20px] min-h-full h-full relative overflow-hidden">
        {loading && (
          <div className="absolute inset-0 z-50 bg-white/70 flex items-center justify-center">
            <LoadingComponent />
          </div>
        )}

        {/* Top Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-[#e5e7eb] shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Button
              type="text"
              size="small"
              icon={<ArrowLeftOutlined />}
              onClick={() => router.push("/warehouse")}
            />
            <span className="text-[16px] font-semibold text-[#1f2937] truncate">
              Giám sát &amp; Giả lập WCS{snapshot?.site?.name ? `: ${snapshot.site.name}` : ""}
            </span>
            <Tag
              color={hasActiveJob ? "processing" : "success"}
              icon={hasActiveJob ? <SyncOutlined spin /> : undefined}
              className="!m-0"
            >
              {hasActiveJob ? "Đang thực thi (Polling 350ms)" : "Sẵn sàng"}
            </Tag>
          </div>

          <Space wrap>
            <Select
              size="middle"
              style={{ width: 170 }}
              value={versionId || undefined}
              onChange={setVersionId}
              placeholder="Phiên bản bản đồ"
              options={versions.map((v) => ({
                value: v.id,
                label: `v${v.revision} · ${v.status}`,
              }))}
            />
            <Button icon={<ReloadOutlined />} onClick={fetchRuntime}>
              Làm mới
            </Button>
            <Button
              icon={<RobotOutlined />}
              onClick={() => router.push("/devices")}
            >
              Thiết bị
            </Button>
            <Button
              icon={<SettingOutlined />}
              onClick={() => router.push(`/warehouse/${siteId}`)}
            >
              Cấu hình bản đồ
            </Button>
          </Space>
        </div>

        {/* Body: Left Simulation Controls + Right Live 2D Elevation Map */}
        <div className="flex flex-col lg:flex-row flex-1 min-h-0 overflow-hidden">
          {/* LEFT PANEL */}
          <div className="w-full lg:w-[410px] shrink-0 border-b lg:border-b-0 lg:border-r border-[#e5e7eb] p-3 flex flex-col min-h-0 overflow-hidden">
            <OverlayScrollbarsComponent
              defer
              options={{ scrollbars: { autoHide: "leave", autoHideDelay: 400 } }}
              style={{ height: "100%" }}
            >
              <div className="space-y-3 pr-1 pb-4">
                {/* 1. Simulation Dispatcher */}
                <div className="p-3 rounded-[10px] border border-[#076EB8] bg-[#F8FBFF] space-y-2.5">
                  <div className="text-[14px] font-semibold text-[#076EB8]">
                    Giả lập chạy lệnh (Tháp &amp; Xe AMR)
                  </div>

                  <Segmented
                    block
                    size="small"
                    value={simMode}
                    onChange={(v) =>
                      setSimMode(v as "GOAL_BASED" | "EXPLICIT_PLAN" | "MULTI_CHAIN")
                    }
                    options={[
                      { value: "GOAL_BASED", label: "Đơn lẻ" },
                      { value: "EXPLICIT_PLAN", label: "Đảo khay M1" },
                      { value: "MULTI_CHAIN", label: "Tháp → AMR" },
                    ]}
                  />

                  {simMode === "GOAL_BASED" ? (
                    <div className="space-y-2">
                      <div className="grid grid-cols-2 gap-2">
                        <Select
                          value={opType}
                          onChange={setOpType}
                          options={[
                            { value: "INBOUND", label: "INBOUND (Nhập)" },
                            { value: "OUTBOUND", label: "OUTBOUND (Xuất)" },
                            { value: "TRANSFER", label: "TRANSFER (Chuyển)" },
                          ]}
                        />
                        <Input
                          value={loadUnitCode}
                          onChange={(e) => setLoadUnitCode(e.target.value)}
                          placeholder="Mã khay (VD: TRAY-01)"
                        />
                      </div>
                      <Select
                        showSearch
                        optionFilterProp="label"
                        className="w-full"
                        placeholder="Từ vị trí (Source)"
                        value={fromLoc || undefined}
                        onChange={setFromLoc}
                        options={locationOptions}
                      />
                      <Select
                        showSearch
                        optionFilterProp="label"
                        className="w-full"
                        placeholder="Đến vị trí (Target)"
                        value={toLoc || undefined}
                        onChange={setToLoc}
                        options={locationOptions}
                      />
                    </div>
                  ) : simMode === "MULTI_CHAIN" ? (
                    <div className="space-y-2">
                      <Input
                        size="small"
                        addonBefore="Mã hàng"
                        value={chainLoadCode}
                        onChange={(e) => setChainLoadCode(e.target.value)}
                        placeholder="VD: STEEL-01"
                      />
                      <Select
                        size="small"
                        showSearch
                        optionFilterProp="label"
                        className="w-full"
                        placeholder="1. Ô nguồn trên Tháp (STORAGE)"
                        value={chainFromTower || undefined}
                        onChange={setChainFromTower}
                        options={locationOptions}
                      />
                      <Select
                        size="small"
                        showSearch
                        optionFilterProp="label"
                        className="w-full"
                        placeholder="2. Cổng bàn giao (HANDOFF)"
                        value={chainHandoff || undefined}
                        onChange={setChainHandoff}
                        options={locationOptions}
                      />
                      <Select
                        size="small"
                        showSearch
                        optionFilterProp="label"
                        className="w-full"
                        placeholder="3. Đích mặt sàn cho AMR (FLOOR)"
                        value={chainToFloor || undefined}
                        onChange={setChainToFloor}
                        options={locationOptions}
                      />
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div className="grid grid-cols-2 gap-2">
                        <Input
                          size="small"
                          addonBefore="A"
                          value={trayA}
                          onChange={(e) => setTrayA(e.target.value)}
                          placeholder="Khay chắn D1"
                        />
                        <Input
                          size="small"
                          addonBefore="B"
                          value={trayB}
                          onChange={(e) => setTrayB(e.target.value)}
                          placeholder="Khay xuất D2"
                        />
                      </div>
                      <Select
                        size="small"
                        showSearch
                        optionFilterProp="label"
                        className="w-full"
                        placeholder="Ô D1 (chứa khay chắn A)"
                        value={slotD1 || undefined}
                        onChange={setSlotD1}
                        options={locationOptions}
                      />
                      <Select
                        size="small"
                        showSearch
                        optionFilterProp="label"
                        className="w-full"
                        placeholder="Ô D2 (chứa khay xuất B)"
                        value={slotD2 || undefined}
                        onChange={setSlotD2}
                        options={locationOptions}
                      />
                      <Select
                        size="small"
                        showSearch
                        optionFilterProp="label"
                        className="w-full"
                        placeholder="Ô Đệm (BUFFER)"
                        value={slotBuf || undefined}
                        onChange={setSlotBuf}
                        options={locationOptions}
                      />
                      <Select
                        size="small"
                        showSearch
                        optionFilterProp="label"
                        className="w-full"
                        placeholder="Cổng xuất (HANDOFF)"
                        value={slotOut || undefined}
                        onChange={setSlotOut}
                        options={locationOptions}
                      />
                    </div>
                  )}

                  <Select
                    size="small"
                    allowClear
                    className="w-full"
                    placeholder="Kịch bản Workflow (mặc định: chuẩn 4 bước)"
                    value={selectedWorkflowCode || undefined}
                    onChange={(v) => setSelectedWorkflowCode(v || "")}
                    options={workflows.map((w) => ({
                      value: w.workflow.code,
                      label: `${w.workflow.name} (${w.workflow.code} · ${w.steps.length} bước)`,
                    }))}
                  />

                  <Button
                    type="primary"
                    block
                    icon={<PlayCircleOutlined />}
                    loading={submitting}
                    disabled={!snapshot || snapshot.bindings.length < 2}
                    onClick={handleRunSimulation}
                    className="!bg-[#076EB8]"
                  >
                    {simMode === "GOAL_BASED"
                      ? "Chạy lệnh giả lập"
                      : simMode === "MULTI_CHAIN"
                        ? "Chạy dây chuyền Tháp → AMR"
                        : "Chạy kịch bản đảo khay 4 bước"}
                  </Button>
                </div>

                {/* 2. Live Devices */}
                <div className="p-3 rounded-[10px] border border-[#e5e7eb] bg-white space-y-2">
                  <div className="text-[13px] font-semibold text-[#374151]">
                    Thiết bị đang kết nối ({runtime?.devices.length || 0})
                  </div>
                  {(runtime?.devices || []).length === 0 ? (
                    <div className="text-[12px] text-gray-400">
                      Chưa có thiết bị — hệ thống sẽ tự tạo Virtual Tower Lifter khi chạy lệnh giả lập đầu tiên.
                    </div>
                  ) : (
                    (runtime?.devices || []).map((d) => {
                      const level =
                        Number(d.runtime?.raw_state?.current_level) ||
                        Math.max(1, Math.round((d.runtime?.z || 0) / 1000) + 1);
                      return (
                        <div
                          key={d.device.id}
                          className="p-2 rounded-lg border border-gray-100 bg-[#fafcff] flex items-center justify-between gap-2 text-[12px]"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-[#076EB8] truncate">
                              {d.device.sn}
                            </div>
                            <div className="text-gray-500">
                              {d.device.device_class === "CARRIER"
                                ? `(${Math.round(d.runtime?.x || 0)}, ${Math.round(d.runtime?.y || 0)})mm`
                                : `Tầng ${level}`}{" "}
                              · {d.device.driver} ({d.device.mode})
                            </div>
                          </div>
                          <div className="flex flex-col items-end gap-1 shrink-0">
                            <Tag
                              color={d.runtime?.op_state === "BUSY" ? "orange" : "green"}
                              className="!m-0"
                            >
                              {d.runtime?.op_state || "IDLE"}
                            </Tag>
                            {d.runtime?.has_load && (
                              <Tag color="blue" className="!m-0 !text-[10px]">
                                Đang mang hàng
                              </Tag>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* 3. Recent Jobs */}
                <div className="p-3 rounded-[10px] border border-[#e5e7eb] bg-white space-y-2">
                  <div className="text-[13px] font-semibold text-[#374151]">
                    Lệnh gần đây ({runtime?.recent_jobs.length || 0})
                  </div>
                  {(runtime?.recent_jobs || []).length === 0 ? (
                    <div className="text-[12px] text-gray-400">Chưa có lệnh nào được chạy.</div>
                  ) : (
                    (runtime?.recent_jobs || []).map((job) => {
                      const isRunning = ["PENDING", "ACCEPTED", "RUNNING"].includes(job.status);
                      return (
                        <div
                          key={job.id}
                          className="p-2 rounded-lg border border-gray-100 bg-[#fafcff] space-y-1 text-[12px]"
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-mono font-semibold text-[#1f2937] truncate">
                              {job.external_execution_id}
                            </span>
                            <Tag color={JOB_STATUS_COLOR[job.status] || "default"} className="!m-0">
                              {job.status}
                            </Tag>
                          </div>
                          <div className="text-gray-600 truncate">
                            <b>{job.load_unit_code}</b>: {job.from_location_ref} → {job.to_location_ref}
                          </div>
                          <div className="flex items-center justify-between pt-0.5">
                            <span className="text-[11px] text-gray-400">
                              {job.planning_mode} · seq #{job.last_sequence}
                            </span>
                            <Space size={4}>
                              {isRunning && (
                                <Tooltip title="Hủy lệnh">
                                  <Button
                                    size="small"
                                    danger
                                    icon={<StopOutlined />}
                                    onClick={() => handleCancelJob(job.external_execution_id)}
                                  />
                                </Tooltip>
                              )}
                              <Button
                                size="small"
                                icon={<EyeOutlined />}
                                onClick={() => handleOpenDetail(job.external_execution_id)}
                              >
                                Chi tiết
                              </Button>
                            </Space>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </OverlayScrollbarsComponent>
          </div>

          {/* RIGHT PANEL: LIVE 2D ELEVATION / FLOOR PLAN MAP */}
          <div className="flex-1 min-w-0 p-3 flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
              <Segmented
                value={viewMode}
                onChange={(v) => setViewMode(v as "ELEVATION" | "FLOOR_PLAN")}
                options={[
                  { value: "ELEVATION", label: "Mặt đứng 2D (Tháp & Lifter)" },
                  { value: "FLOOR_PLAN", label: "Mặt bằng 2D (Mặt sàn & Xe AMR)" },
                ]}
              />

              {viewMode === "FLOOR_PLAN" && (runtime?.devices || []).length > 0 && (
                <Space wrap size={6} className="bg-blue-50/80 border border-blue-200 rounded-lg px-2.5 py-1">
                  <span className="text-[12px] font-semibold text-[#076EB8]">Di chuyển thủ công:</span>
                  <Select
                    size="small"
                    style={{ width: 145 }}
                    value={selectedMoveDeviceId || undefined}
                    onChange={setSelectedMoveDeviceId}
                    options={(runtime?.devices || []).map((d) => ({
                      value: d.device.id,
                      label: d.device.sn,
                    }))}
                  />
                  <Tag color={selectedTargetNode ? "blue" : "default"} className="!m-0">
                    {selectedTargetNode ? `Đích: ${selectedTargetNode.code}` : "Click chọn 1 ô trên bản đồ"}
                  </Tag>
                  <Button
                    size="small"
                    type="primary"
                    icon={<PlayCircleOutlined />}
                    loading={movingManual}
                    disabled={!selectedMoveDeviceId || !selectedTargetNode}
                    onClick={handleManualMove}
                    className="!bg-[#076EB8]"
                  >
                    Di chuyển
                  </Button>
                </Space>
              )}
            </div>

            <div className="flex-1 min-h-0">
              {snapshot && snapshot.sub_maps.length > 0 ? (
                viewMode === "ELEVATION" ? (
                  <ElevationPreviewMap
                    snapshot={snapshot}
                    subMaps={snapshot.sub_maps}
                    activeSubMapId=""
                    liveActiveNodes={{}}
                    devices={runtime?.devices || []}
                    loadUnits={runtime?.load_units || []}
                  />
                ) : (
                  <FloorPlanMonitorMap
                    snapshot={snapshot}
                    devices={runtime?.devices || []}
                    loadUnits={runtime?.load_units || []}
                    selectedNodeId={selectedTargetNode?.id}
                    onSelectNode={setSelectedTargetNode}
                  />
                )
              ) : (
                <div className="w-full h-full flex items-center justify-center p-6">
                  <Alert
                    type="info"
                    showIcon
                    title="Chưa có bản đồ để giám sát"
                    description="Vào Cấu hình bản đồ để tạo tầng hoặc Seed Tháp M1 trước khi chạy giả lập."
                  />
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Execution Detail Modal: Movements, Hardware Commands, Outbox Events */}
        <BaseModal
          title={`Chi tiết lệnh ${detailModal.detail?.job.external_execution_id || ""}`}
          open={detailModal.open}
          onClose={() => setDetailModal({ open: false, detail: null })}
          width={820}
        >
          {detailModal.detail && (
            <div className="w-full space-y-4 max-h-[65vh] overflow-y-auto pr-1">
              <Space wrap>
                <Tag color={JOB_STATUS_COLOR[detailModal.detail.job.status] || "default"}>
                  {detailModal.detail.job.status}
                </Tag>
                <Tag color="blue">{detailModal.detail.job.planning_mode}</Tag>
                <Tag color="purple">{detailModal.detail.job.workflow_code}</Tag>
                <Tag>{detailModal.detail.job.load_unit_code}</Tag>
                <Tag>
                  {detailModal.detail.job.from_location_ref} → {detailModal.detail.job.to_location_ref}
                </Tag>
              </Space>

              {(detailModal.detail.steps || []).length > 0 && (
                <div>
                  <div className="text-[13px] font-semibold text-[#076EB8] mb-1.5">
                    Tiến trình từng bước Workflow ({detailModal.detail.steps?.length || 0})
                  </div>
                  <div className="space-y-1.5">
                    {(detailModal.detail.steps || []).map((st) => (
                      <div
                        key={st.id}
                        className="p-2 rounded border border-gray-200 bg-white text-[12px] flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <Tag className="!m-0 mr-1.5">#{st.step_no}</Tag>
                          <Tag color="geekblue" className="!m-0 mr-1.5">
                            {st.action_type}
                          </Tag>
                          <span className="font-medium text-slate-800">{st.name}</span>
                          <span className="text-gray-400 ml-2 text-[11px]">
                            ({st.step_code} · lần {st.attempt}/{st.max_attempts})
                          </span>
                          {st.error_message && (
                            <div className="text-red-500 text-[11px] mt-0.5">{st.error_message}</div>
                          )}
                        </div>
                        <Space size={6} className="shrink-0">
                          {st.status === "FAILED" && (
                            <Button
                              size="small"
                              type="primary"
                              danger
                              onClick={() =>
                                handleRetryStep(
                                  detailModal.detail!.job.external_execution_id,
                                  st.id,
                                )
                              }
                            >
                              Thử lại
                            </Button>
                          )}
                          <Tag
                            color={
                              st.status === "DONE"
                                ? "success"
                                : st.status === "FAILED"
                                  ? "error"
                                  : st.status === "RUNNING"
                                    ? "processing"
                                    : st.status === "SKIPPED"
                                      ? "warning"
                                      : "default"
                            }
                            className="!m-0"
                          >
                            {st.status}
                          </Tag>
                        </Space>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <div className="text-[13px] font-semibold text-[#076EB8] mb-1.5">
                  Lệnh phần cứng gửi xuống DeviceAdapter ({detailModal.detail.commands.length})
                </div>
                <div className="space-y-1.5">
                  {detailModal.detail.commands.map((c) => (
                    <div
                      key={c.id}
                      className="p-2 rounded border border-gray-200 bg-[#fafcff] text-[12px] flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <Tag color="geekblue" className="!m-0 mr-1.5">{c.action_type}</Tag>
                        <span className="font-mono font-medium">{c.target_slot_ref}</span>
                        <span className="text-gray-500 ml-2 font-mono text-[11px]">
                          {JSON.stringify(c.target_address)}
                        </span>
                      </div>
                      <Tag color={c.status === "DONE" ? "success" : c.status === "FAILED" || c.status === "TIMEOUT" ? "error" : "processing"}>
                        {c.status}
                      </Tag>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-[13px] font-semibold text-[#076EB8] mb-1.5">
                  Chuỗi sự kiện Outbox gửi về WMS ({detailModal.detail.events.length})
                </div>
                <div className="space-y-1">
                  {detailModal.detail.events.map((ev) => (
                    <div
                      key={ev.id}
                      className="px-2.5 py-1.5 rounded border border-gray-100 bg-gray-50 text-[12px] flex items-center justify-between gap-2"
                    >
                      <div>
                        <Tag className="!m-0 mr-2">seq #{ev.sequence}</Tag>
                        <span className="font-semibold text-[#1f2937]">{ev.event_type}</span>
                      </div>
                      <span className="text-[11px] text-gray-500 font-mono truncate max-w-[360px]">
                        {JSON.stringify(ev.envelope?.payload || {})}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </BaseModal>
      </div>
    </ModalThemeProvider>
  );
}
