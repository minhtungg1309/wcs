"use client";

import React, { useMemo, useState, useEffect } from "react";
import { Select, Space, Tag, Tooltip } from "antd";
import type {
  WcsDeviceWithRuntime,
  WcsLoadUnitRuntime,
  WcsMapSnapshot,
  WcsNode,
  WcsSubMap,
} from "@/types/wcs";

interface FloorPlanMonitorMapProps {
  snapshot: WcsMapSnapshot;
  devices?: WcsDeviceWithRuntime[];
  loadUnits?: WcsLoadUnitRuntime[];
  selectedNodeId?: string;
  onSelectNode?: (node: WcsNode) => void;
}

const CELL_PX = 56;
const HEADER_PX = 30;

function colIndexToLetter(idx: number): string {
  let n = idx;
  let s = "";
  while (n >= 0) {
    s = String.fromCharCode((n % 26) + 65) + s;
    n = Math.floor(n / 26) - 1;
  }
  return s;
}

const POINT_TYPE_STYLE: Record<
  string,
  { bg: string; border: string; text: string; short: string }
> = {
  STORAGE: { bg: "#EFF6FF", border: "#93C5FD", text: "#1D4ED8", short: "Kho" },
  HANDOFF: { bg: "#ECFDF5", border: "#34D399", text: "#047857", short: "Cổng" },
  TRANSFER: { bg: "#FFF7ED", border: "#FB923C", text: "#C2410C", short: "Thang" },
  ROUTE: { bg: "#F8FAFC", border: "#CBD5E1", text: "#475569", short: "Đường" },
  TURN: { bg: "#F1F5F9", border: "#94A3B8", text: "#334155", short: "Rẽ" },
  WAIT: { bg: "#FEFCE8", border: "#FACC15", text: "#A16207", short: "Đợi" },
  CHARGE: { bg: "#F0FDF4", border: "#4ADE80", text: "#15803D", short: "Sạc" },
  PARK: { bg: "#F5F3FF", border: "#C4B5FD", text: "#6D28D9", short: "Đỗ" },
};

export default function FloorPlanMonitorMap({
  snapshot,
  devices = [],
  loadUnits = [],
  selectedNodeId,
  onSelectNode,
}: FloorPlanMonitorMapProps) {
  const areaById = useMemo(() => {
    const m = new Map<string, string>();
    snapshot.areas.forEach((a) => m.set(a.id, a.area_type));
    return m;
  }, [snapshot.areas]);

  const sortedSubMaps = useMemo(() => {
    return [...snapshot.sub_maps].sort((a, b) => a.floor_no - b.floor_no);
  }, [snapshot.sub_maps]);

  const defaultSubMapId = useMemo(() => {
    const floor = sortedSubMaps.find(
      (sm) =>
        sm.attributes?.is_floor_layer === true ||
        (sm.area_id ? areaById.get(sm.area_id) === "FREE_SPACE" : false) ||
        sm.code.toUpperCase().startsWith("FLOOR"),
    );
    return floor?.id || sortedSubMaps[0]?.id || "";
  }, [sortedSubMaps, areaById]);

  const [selectedSubMapId, setSelectedSubMapId] = useState<string>(defaultSubMapId);

  useEffect(() => {
    if (!selectedSubMapId || !sortedSubMaps.some((s) => s.id === selectedSubMapId)) {
      setSelectedSubMapId(defaultSubMapId);
    }
  }, [defaultSubMapId, selectedSubMapId, sortedSubMaps]);

  const activeSubMap: WcsSubMap | undefined = useMemo(
    () => sortedSubMaps.find((s) => s.id === selectedSubMapId) || sortedSubMaps[0],
    [sortedSubMaps, selectedSubMapId],
  );

  const cellMM = Number(activeSubMap?.attributes?.cell_mm) || 1200;

  const { rows, cols, nodesInSubMap, nodeById, edgesInSubMap } = useMemo(() => {
    if (!activeSubMap) {
      return {
        rows: 8,
        cols: 12,
        nodesInSubMap: [] as WcsNode[],
        nodeById: new Map<string, WcsNode>(),
        edgesInSubMap: [],
      };
    }
    const nodes = snapshot.nodes.filter((n) => n.sub_map_id === activeSubMap.id);
    const nMap = new Map<string, WcsNode>();
    let maxCol = Math.max(1, Math.round((activeSubMap.width_mm || 14400) / cellMM));
    let maxRow = Math.max(1, Math.round((activeSubMap.height_mm || 9600) / cellMM));

    nodes.forEach((n) => {
      nMap.set(n.id, n);
      const c = Math.round(n.x / cellMM) + 1;
      const r = Math.round(n.y / cellMM) + 1;
      if (c > maxCol) maxCol = c;
      if (r > maxRow) maxRow = r;
    });

    const edges = snapshot.edges.filter((e) => e.sub_map_id === activeSubMap.id && e.is_enabled);
    return {
      rows: Math.min(maxRow, 30),
      cols: Math.min(maxCol, 30),
      nodesInSubMap: nodes,
      nodeById: nMap,
      edgesInSubMap: edges,
    };
  }, [activeSubMap, snapshot.nodes, snapshot.edges, cellMM]);

  // Map nodeId -> binding location_code (for labels & load unit overlay)
  const bindingByNodeId = useMemo(() => {
    const bindingById = new Map(snapshot.bindings.map((b) => [b.id, b]));
    const out = new Map<string, { location_code: string; location_type: string }>();
    snapshot.access_points.forEach((ap) => {
      if (!ap.access_node_id) return;
      const b = bindingById.get(ap.binding_id);
      if (b) {
        out.set(ap.access_node_id, {
          location_code: b.location_code,
          location_type: b.location_type,
        });
      }
    });
    // Also fallback by physical_slot_ref / location_code matching node.code
    nodesInSubMap.forEach((n) => {
      if (out.has(n.id)) return;
      const b = snapshot.bindings.find(
        (x) => x.location_code === n.code || x.physical_slot_ref === n.code,
      );
      if (b) {
        out.set(n.id, { location_code: b.location_code, location_type: b.location_type });
      }
    });
    return out;
  }, [snapshot.bindings, snapshot.access_points, nodesInSubMap]);

  // Map location_code -> active load units currently stored there
  const loadUnitByLoc = useMemo(() => {
    const out = new Map<string, WcsLoadUnitRuntime>();
    loadUnits.forEach((lu) => {
      if (lu.holder_type === "LOCATION" && lu.location_code) {
        out.set(lu.location_code, lu);
      }
    });
    return out;
  }, [loadUnits]);

  // Filter devices visible on this floor:
  // - Any CARRIER (AMR/AGV/Shuttle) whose sub_map matches OR has no sub_map yet (show on floor layer)
  // - Any other device explicitly reporting current_sub_map_id === activeSubMap.id
  const visibleDevices = useMemo(() => {
    if (!activeSubMap) return [];
    const isFloor =
      activeSubMap.attributes?.is_floor_layer === true ||
      (activeSubMap.area_id ? areaById.get(activeSubMap.area_id) === "FREE_SPACE" : false) ||
      activeSubMap.code.toUpperCase().startsWith("FLOOR");

    return devices.filter((d) => {
      const rt = d.runtime;
      if (rt?.current_sub_map_id === activeSubMap.id) return true;
      const devFloor =
        Number(rt?.raw_state?.current_level) ||
        (rt ? Math.round((rt.z || 0) / 1000) + 1 : 0);
      if (d.device.device_class === "CARRIER") {
        if (devFloor > 0 && devFloor === activeSubMap.floor_no) return true;
        if (!rt?.current_sub_map_id && devFloor <= 0 && isFloor) return true;
      }
      return false;
    });
  }, [devices, activeSubMap, areaById]);

  // Index nodes by grid (rowIdx, colIdx)
  const nodeByCell = useMemo(() => {
    const m = new Map<string, WcsNode>();
    nodesInSubMap.forEach((n) => {
      const c = Math.max(0, Math.round(n.x / cellMM));
      const r = Math.max(0, Math.round(n.y / cellMM));
      m.set(`${r}_${c}`, n);
    });
    return m;
  }, [nodesInSubMap, cellMM]);

  if (!activeSubMap) {
    return (
      <div className="w-full h-full flex items-center justify-center text-sm text-slate-400">
        Chưa có lớp/tầng nào trong bản đồ.
      </div>
    );
  }

  const gridWidth = cols * CELL_PX;
  const gridHeight = rows * CELL_PX;

  return (
    <div className="flex flex-col h-full w-full bg-white rounded-xl border border-slate-200 overflow-hidden">
      {/* Toolbar */}
      <div className="px-3 py-2 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
        <Space wrap size={8}>
          <span className="text-xs font-semibold text-slate-700">Lớp mặt bằng:</span>
          <Select
            size="small"
            style={{ width: 220 }}
            value={activeSubMap.id}
            onChange={setSelectedSubMapId}
            options={sortedSubMaps.map((sm) => ({
              value: sm.id,
              label: `${sm.attributes?.name || sm.code} (${sm.code} · T${sm.floor_no})`,
            }))}
          />
          <Tag color="blue" className="!m-0">
            {rows}×{cols} ô · {cellMM}mm
          </Tag>
          <Tag color="cyan" className="!m-0">
            {visibleDevices.length} thiết bị trên lớp
          </Tag>
        </Space>

        <Space wrap size={6} className="text-[11px]">
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#EFF6FF] border border-[#93C5FD]" />
            Kho / Sàn
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#ECFDF5] border border-[#34D399]" />
            Cổng Handoff
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#FFF7ED] border border-[#FB923C]" />
            Thang nâng
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full bg-indigo-600" />
            Xe AMR
          </span>
        </Space>
      </div>

      {/* Scrollable 2D Top-Down Grid */}
      <div className="flex-1 overflow-auto p-4 bg-[#fafcff]">
        <div
          className="relative inline-block select-none"
          style={{
            width: HEADER_PX + gridWidth,
            height: HEADER_PX + gridHeight,
          }}
        >
          {/* Column headers (A, B, C...) */}
          {Array.from({ length: cols }).map((_, c) => (
            <div
              key={`col-${c}`}
              className="absolute flex items-center justify-center text-[11px] font-semibold text-slate-400"
              style={{
                left: HEADER_PX + c * CELL_PX,
                top: 0,
                width: CELL_PX,
                height: HEADER_PX,
              }}
            >
              {colIndexToLetter(c)}
            </div>
          ))}

          {/* Row headers (1, 2, 3...) */}
          {Array.from({ length: rows }).map((_, r) => (
            <div
              key={`row-${r}`}
              className="absolute flex items-center justify-center text-[11px] font-semibold text-slate-400"
              style={{
                left: 0,
                top: HEADER_PX + r * CELL_PX,
                width: HEADER_PX,
                height: CELL_PX,
              }}
            >
              {r + 1}
            </div>
          ))}

          {/* Grid Cells */}
          <div
            className="absolute border border-slate-200 bg-white rounded-md overflow-hidden"
            style={{
              left: HEADER_PX,
              top: HEADER_PX,
              width: gridWidth,
              height: gridHeight,
            }}
          >
            {Array.from({ length: rows }).map((_, r) =>
              Array.from({ length: cols }).map((__, c) => {
                const node = nodeByCell.get(`${r}_${c}`);
                const binding = node ? bindingByNodeId.get(node.id) : undefined;
                const lu = binding ? loadUnitByLoc.get(binding.location_code) : undefined;
                const st = node
                  ? POINT_TYPE_STYLE[node.point_type] || POINT_TYPE_STYLE.ROUTE
                  : null;

                const isSelected = !!node && node.id === selectedNodeId;
                return (
                  <Tooltip
                    key={`cell-${r}-${c}`}
                    title={
                      node ? (
                        <div className="text-xs">
                          <div className="font-semibold">{node.code}</div>
                          <div>Loại: {node.point_type}</div>
                          <div>
                            Tọa độ: ({Math.round(node.x)}, {Math.round(node.y)}) mm
                          </div>
                          {binding && (
                            <div>
                              Vị trí: {binding.location_code} ({binding.location_type})
                            </div>
                          )}
                          {lu && <div className="text-amber-300">Đang chứa: {lu.load_unit_code}</div>}
                          {onSelectNode && <div className="text-sky-300 mt-0.5">Click để chọn điểm đích di chuyển</div>}
                        </div>
                      ) : (
                        `Ô ${colIndexToLetter(c)}${r + 1} (Trống)`
                      )
                    }
                  >
                    <div
                      onClick={() => node && onSelectNode && onSelectNode(node)}
                      className={`absolute flex flex-col items-center justify-center text-center transition-colors ${
                        node && onSelectNode ? "cursor-pointer hover:brightness-95" : ""
                      }`}
                      style={{
                        left: c * CELL_PX,
                        top: r * CELL_PX,
                        width: CELL_PX,
                        height: CELL_PX,
                        borderRight: "1px dashed #e2e8f0",
                        borderBottom: "1px dashed #e2e8f0",
                        backgroundColor: isSelected ? "#DBEAFE" : st ? st.bg : "transparent",
                      }}
                    >
                      {node ? (
                        <div
                          className={`w-[46px] h-[46px] rounded-md flex flex-col items-center justify-center px-0.5 leading-tight ${
                            isSelected ? "ring-2 ring-blue-600 shadow-sm" : ""
                          }`}
                          style={{
                            border: `1.5px solid ${isSelected ? "#2563EB" : st?.border || "#cbd5e1"}`,
                            color: st?.text || "#334155",
                          }}
                        >
                          <span className="text-[9px] font-semibold truncate w-full">
                            {binding?.location_code || node.code}
                          </span>
                          {lu ? (
                            <span className="mt-0.5 px-1 py-0.2 rounded bg-blue-600 text-white text-[8px] font-bold truncate max-w-full">
                              {lu.load_unit_code}
                            </span>
                          ) : (
                            <span className="text-[8px] opacity-70">{st?.short}</span>
                          )}
                        </div>
                      ) : (
                        <span className="w-1 h-1 rounded-full bg-slate-200" />
                      )}
                    </div>
                  </Tooltip>
                );
              }),
            )}

            {/* SVG Overlay: Directed Edges */}
            <svg
              className="absolute inset-0 pointer-events-none"
              width={gridWidth}
              height={gridHeight}
            >
              <defs>
                <marker
                  id="amr-arrow"
                  markerWidth="6"
                  markerHeight="6"
                  refX="5"
                  refY="3"
                  orient="auto"
                >
                  <path d="M0,0 L6,3 L0,6 Z" fill="#94A3B8" />
                </marker>
              </defs>
              {edgesInSubMap.map((edge) => {
                const from = nodeById.get(edge.from_node_id);
                const to = nodeById.get(edge.to_node_id);
                if (!from || !to) return null;
                const x1 = Math.round(from.x / cellMM) * CELL_PX + CELL_PX / 2;
                const y1 = Math.round(from.y / cellMM) * CELL_PX + CELL_PX / 2;
                const x2 = Math.round(to.x / cellMM) * CELL_PX + CELL_PX / 2;
                const y2 = Math.round(to.y / cellMM) * CELL_PX + CELL_PX / 2;
                return (
                  <line
                    key={edge.id}
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke="#94A3B8"
                    strokeWidth={1.5}
                    strokeDasharray="3 3"
                    opacity={0.75}
                    markerEnd="url(#amr-arrow)"
                  />
                );
              })}
            </svg>

            {/* Live AMR / Carrier Overlay */}
            {visibleDevices.map((d) => {
              const rt = d.runtime;
              const colPos = Math.max(0, Math.min(cols - 1, (rt?.x || 0) / cellMM));
              const rowPos = Math.max(0, Math.min(rows - 1, (rt?.y || 0) / cellMM));
              const leftPx = colPos * CELL_PX + CELL_PX / 2;
              const topPx = rowPos * CELL_PX + CELL_PX / 2;
              const isBusy = rt?.op_state === "BUSY";
              const hasLoad = !!rt?.has_load;

              return (
                <Tooltip
                  key={d.device.id}
                  title={
                    <div className="text-xs space-y-0.5">
                      <div className="font-semibold">
                        {d.device.sn} ({d.device.name})
                      </div>
                      <div>
                        Trạng thái: {rt?.op_state || "IDLE"} · {rt?.online_state || "ONLINE"}
                      </div>
                      <div>
                        Tọa độ: ({Math.round(rt?.x || 0)}, {Math.round(rt?.y || 0)}) mm
                      </div>
                      <div>
                        Pin: {rt?.battery_pct ?? 100}% · {hasLoad ? "Đang chở hàng" : "Không tải"}
                      </div>
                    </div>
                  }
                >
                  <div
                    className="absolute z-20 -translate-x-1/2 -translate-y-1/2 transition-all duration-300 ease-linear cursor-pointer"
                    style={{ left: leftPx, top: topPx }}
                  >
                    <div className="relative flex flex-col items-center">
                      {isBusy && (
                        <span className="absolute -inset-1.5 rounded-full bg-indigo-400/40 animate-ping" />
                      )}
                      <div
                        className={`relative w-10 h-10 rounded-full border-2 flex flex-col items-center justify-center shadow-md text-white font-bold text-[9px] ${
                          hasLoad
                            ? "bg-amber-600 border-amber-200"
                            : isBusy
                              ? "bg-indigo-600 border-indigo-200"
                              : "bg-emerald-600 border-emerald-200"
                        }`}
                      >
                        <span>{d.device.device_class === "LIFTER" ? "LIFT" : "AMR"}</span>
                        {hasLoad && <span className="text-[7px] leading-none">LOAD</span>}
                      </div>
                      <span className="mt-0.5 px-1.5 py-0.2 rounded bg-slate-900/85 text-white text-[9px] font-mono whitespace-nowrap">
                        {d.device.sn}
                      </span>
                    </div>
                  </div>
                </Tooltip>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
