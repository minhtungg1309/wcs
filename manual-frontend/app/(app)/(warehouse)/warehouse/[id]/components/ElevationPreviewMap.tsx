"use client";

import React, { useMemo, useState } from "react";
import { Select, Tag, Tooltip } from "antd";
import { CheckCircleOutlined, WarningOutlined } from "@ant-design/icons";
import type {
  WcsDeviceWithRuntime,
  WcsLoadUnitRuntime,
  WcsMapSnapshot,
  WcsSubMap,
} from "@/types/wcs";
import {
  buildSubMapCanvasNodes,
  getSubMapGridSpec,
  pointTypeToAreaType,
  type WcsPositionConfig,
} from "./wcs-map-adapter";
import { getSelectedTileName } from "./warehouse-types";

interface ElevationPreviewMapProps {
  snapshot: WcsMapSnapshot;
  subMaps: WcsSubMap[];
  activeSubMapId: string;
  liveActiveNodes: Record<string, WcsPositionConfig>;
  devices?: WcsDeviceWithRuntime[];
  loadUnits?: WcsLoadUnitRuntime[];
  onSelectSubMap?: (subMapId: string) => void;
}

const CELL_PX = 38;

const POINT_PRIORITY: Record<string, number> = {
  TRANSFER: 6,
  STORAGE: 5,
  HANDOFF: 4,
  WAIT: 3,
  CHARGE: 2,
  ROUTE: 1,
};

function getColName(index: number): string {
  let name = "";
  let i = index;
  while (i >= 0) {
    name = String.fromCharCode(65 + (i % 26)) + name;
    i = Math.floor(i / 26) - 1;
  }
  return name;
}

interface ProjectedCell {
  subMap: WcsSubMap;
  row: number;
  col: number;
  node: WcsPositionConfig;
  allRowMatches: Array<{ row: number; node: WcsPositionConfig }>;
}

export default function ElevationPreviewMap({
  snapshot,
  subMaps,
  activeSubMapId,
  liveActiveNodes,
  devices = [],
  loadUnits = [],
  onSelectSubMap,
}: ElevationPreviewMapProps) {
  const [sliceRow, setSliceRow] = useState<number | "ALL">("ALL");

  // Index live load units by location_code / physical_slot_ref
  const loadUnitByLoc = useMemo(() => {
    const map = new Map<string, WcsLoadUnitRuntime>();
    loadUnits.forEach((lu) => {
      if (lu.holder_type !== "LOCATION") return;
      if (lu.location_code) map.set(lu.location_code, lu);
      if (lu.physical_slot_ref) map.set(lu.physical_slot_ref, lu);
    });
    return map;
  }, [loadUnits]);

  // Index live devices by floor level (from raw_state.current_level or z/1000+1 or sub_map_id)
  const devicesByFloorNo = useMemo(() => {
    const map = new Map<number, WcsDeviceWithRuntime[]>();
    const smFloorById = new Map<string, number>();
    subMaps.forEach((sm) => smFloorById.set(sm.id, sm.floor_no));

    devices.forEach((d) => {
      const rt = d.runtime;
      if (!rt) return;
      const rawLevel = Number(rt.raw_state?.current_level);
      const level =
        Number.isFinite(rawLevel) && rawLevel > 0
          ? rawLevel
          : rt.current_sub_map_id && smFloorById.has(rt.current_sub_map_id)
            ? smFloorById.get(rt.current_sub_map_id)!
            : Math.max(1, Math.round((rt.z || 0) / 1000) + 1);
      if (!map.has(level)) map.set(level, []);
      map.get(level)!.push(d);
    });
    return map;
  }, [devices, subMaps]);

  // Sort floors bottom-to-top for elevation display (highest floor at top of screen, Floor 1 at bottom)
  const sortedFloorsDesc = useMemo(() => {
    return [...subMaps].sort(
      (a, b) => b.floor_no - a.floor_no || b.code.localeCompare(a.code),
    );
  }, [subMaps]);

  // Build grid data per SubMap (using liveActiveNodes for the currently edited SubMap!)
  const {
    maxCols,
    maxRows,
    cellByFloorCol,
    lifterHomeFloorByCol,
    lifterShaftCount,
    stationAreaByCode,
    alignmentCheck,
  } = useMemo(() => {
    let colsMax = 1;
    let rowsMax = 1;
    const grid = new Map<string, ProjectedCell>();
    const lifterColsByFloor = new Map<string, Set<number>>();
    const storageColsByFloor = new Map<string, Set<number>>();

    for (const sm of sortedFloorsDesc) {
      const spec = getSubMapGridSpec(sm);
      const isLive = sm.id === activeSubMapId;
      const built = isLive
        ? { nodes: liveActiveNodes, rows: spec.rows, cols: spec.cols }
        : buildSubMapCanvasNodes(snapshot, sm);

      if (built.cols > colsMax) colsMax = built.cols;
      if (built.rows > rowsMax) rowsMax = built.rows;

      const prefix = `map_${sm.id}:`;
      const byCol = new Map<number, Array<{ row: number; node: WcsPositionConfig }>>();

      for (const [fullKey, cfg] of Object.entries(built.nodes)) {
        if (!fullKey.startsWith(prefix)) continue;
        const coord = fullKey.slice(prefix.length);
        const [r, c] = coord.split(",").map(Number);
        if (!Number.isInteger(r) || !Number.isInteger(c)) continue;
        if (r + 1 > rowsMax) rowsMax = r + 1;
        if (c + 1 > colsMax) colsMax = c + 1;
        if (sliceRow !== "ALL" && r !== sliceRow) continue;

        if (!byCol.has(c)) byCol.set(c, []);
        byCol.get(c)!.push({ row: r, node: cfg });
      }

      const lCols = new Set<number>();
      const sCols = new Set<number>();

      for (const [c, list] of byCol.entries()) {
        // Pick highest-priority node when projecting all rows
        list.sort((a, b) => {
          const pa = POINT_PRIORITY[(a.node.wcs?.point_type || a.node.pointType || "").toUpperCase()] || 0;
          const pb = POINT_PRIORITY[(b.node.wcs?.point_type || b.node.pointType || "").toUpperCase()] || 0;
          if (pb !== pa) return pb - pa;
          return a.row - b.row;
        });
        const best = list[0];
        const pt = (best.node.wcs?.point_type || best.node.pointType || "").toUpperCase();
        if (pt === "TRANSFER") lCols.add(c);
        if (pt === "STORAGE") sCols.add(c);

        grid.set(`${sm.id}:${c}`, {
          subMap: sm,
          row: best.row,
          col: c,
          node: best.node,
          allRowMatches: list,
        });
      }

      if (lCols.size > 0) lifterColsByFloor.set(sm.id, lCols);
      if (sCols.size > 0) storageColsByFloor.set(sm.id, sCols);
    }

    // Alignment check across floors
    let aligned = true;
    let message = "";
    if (lifterColsByFloor.size >= 2) {
      const entries = Array.from(lifterColsByFloor.values());
      const ref = Array.from(entries[0]).sort((a, b) => a - b).join(",");
      const mismatched = entries.some(
        (s) => Array.from(s).sort((a, b) => a - b).join(",") !== ref,
      );
      if (mismatched) {
        aligned = false;
        message = "Trục Lifter (TRANSFER) bị lệch cột giữa các tầng";
      } else {
        const colLabels = Array.from(entries[0]).map(getColName).join(", ");
        message = `Khớp trục Lifter (${lifterColsByFloor.size}/${sortedFloorsDesc.length} tầng tại cột ${colLabels})`;
      }
    } else if (storageColsByFloor.size >= 2) {
      const entries = Array.from(storageColsByFloor.values());
      const ref = Array.from(entries[0]).sort((a, b) => a - b).join(",");
      const mismatched = entries.some(
        (s) => Array.from(s).sort((a, b) => a - b).join(",") !== ref,
      );
      if (mismatched) {
        aligned = false;
        message = "Cột ô chứa (STORAGE) khác nhau giữa các tầng";
      } else {
        message = `Khớp cột ô chứa trên ${storageColsByFloor.size} tầng`;
      }
    } else {
      message = "Đang xem mặt đứng (chỉ xem)";
    }

    const lifterHomeFloorByCol = new Map<number, number>();
    for (const [key, cell] of grid.entries()) {
      const pt = (cell.node.wcs?.point_type || cell.node.pointType || "").toUpperCase();
      if (pt !== "TRANSFER") continue;
      const prev = lifterHomeFloorByCol.get(cell.col);
      if (prev === undefined || cell.subMap.floor_no < prev) {
        lifterHomeFloorByCol.set(cell.col, cell.subMap.floor_no);
      }
    }

    // Check which lifter columns have a live LIFTER device mapped (so preview mode only falls back to Home when no live device exists for that shaft)
    const lifterShaftCount = lifterHomeFloorByCol.size;
    const stationAreaByCode = new Map<string, string>();
    snapshot.stations.forEach((st) => {
      stationAreaByCode.set(st.code, st.area_id);
    });

    return {
      maxCols: colsMax,
      maxRows: rowsMax,
      cellByFloorCol: grid,
      lifterHomeFloorByCol,
      lifterShaftCount,
      stationAreaByCode,
      alignmentCheck: { aligned, message },
    };
  }, [sortedFloorsDesc, snapshot, activeSubMapId, liveActiveNodes, sliceRow]);

  // Helper to check if a cell at (floorIdx, col) is STORAGE so we can draw clean blue rack borders like WMS
  const isStorageAt = (floorIdx: number, col: number): boolean => {
    if (floorIdx < 0 || floorIdx >= sortedFloorsDesc.length || col < 0 || col >= maxCols) {
      return false;
    }
    const sm = sortedFloorsDesc[floorIdx];
    const cell = cellByFloorCol.get(`${sm.id}:${col}`);
    if (!cell) return false;
    const pt = (cell.node.wcs?.point_type || cell.node.pointType || "").toUpperCase();
    return pt === "STORAGE";
  };

  // Helper to check if a cell at (floorIdx, col) is a Lifter shaft (TRANSFER)
  const isLifterAt = (floorIdx: number, col: number): boolean => {
    if (floorIdx < 0 || floorIdx >= sortedFloorsDesc.length || col < 0 || col >= maxCols) {
      return false;
    }
    const sm = sortedFloorsDesc[floorIdx];
    const cell = cellByFloorCol.get(`${sm.id}:${col}`);
    if (!cell) return false;
    const pt = (cell.node.wcs?.point_type || cell.node.pointType || "").toUpperCase();
    return pt === "TRANSFER";
  };

  return (
    <div className="flex flex-col flex-1 min-h-0 w-full bg-white rounded-[10px] border border-[#e5e7eb] overflow-hidden">
      {/* Header Controls */}
      <div className="px-4 py-2.5 border-b border-[#f0f0f0] bg-[#fafcff] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-[14px] font-semibold text-[#1f2937]">
            Xem mặt cắt đứng 2D
          </span>
          <Tag color="green" className="!m-0">
            Chỉ xem
          </Tag>
          <Select
            size="small"
            style={{ width: 190 }}
            value={sliceRow}
            onChange={(v) => setSliceRow(v)}
            options={[
              { value: "ALL", label: "Chiếu đứng (Gộp tất cả hàng)" },
              ...Array.from({ length: maxRows }, (_, r) => ({
                value: r,
                label: `Mặt cắt Hàng ${r + 1}`,
              })),
            ]}
          />
        </div>

        <Tag
          color={alignmentCheck.aligned ? "blue" : "warning"}
          icon={alignmentCheck.aligned ? <CheckCircleOutlined /> : <WarningOutlined />}
          className="!m-0"
        >
          {alignmentCheck.message}
        </Tag>
      </div>

      {/* Scrollable 2D Elevation Grid */}
      <div className="flex-1 overflow-auto p-5 bg-white">
        {sortedFloorsDesc.length === 0 ? (
          <div className="w-full h-full flex items-center justify-center text-gray-400 text-[13px]">
            Chưa có tầng nào để hiển thị mặt đứng.
          </div>
        ) : (
          <div className="inline-block">
            {/* Column Headers: A, B, C, D... */}
            <div className="flex items-center mb-1" style={{ paddingLeft: 108 }}>
              {Array.from({ length: maxCols }, (_, c) => (
                <div
                  key={`col-h-${c}`}
                  className="text-center text-[13px] font-medium text-[#545454] select-none shrink-0"
                  style={{ width: CELL_PX }}
                >
                  {getColName(c)}
                </div>
              ))}
            </div>

            {/* Stacked Floor Rows (top = highest floor, bottom = Floor 1) */}
            <div className="flex flex-col">
              {sortedFloorsDesc.map((sm, floorIdx) => {
                const isActive = sm.id === activeSubMapId;
                const floorLabel = sm.attributes?.label
                  ? `${sm.code}`
                  : `T${sm.floor_no}`;
                return (
                  <div key={sm.id} className="flex items-center">
                    {/* Floor Y-Axis Label */}
                    <button
                      type="button"
                      onClick={() => onSelectSubMap?.(sm.id)}
                      title={`Chuyển sang chỉnh sửa ${sm.attributes?.label || sm.code}`}
                      className={`w-[100px] mr-2 pr-2 text-right text-[12px] truncate rounded px-1.5 py-1 transition-colors cursor-pointer shrink-0 ${
                        isActive
                          ? "bg-[#EAF6FF] text-[#076EB8] font-semibold"
                          : "text-[#545454] hover:bg-gray-100"
                      }`}
                    >
                      T{sm.floor_no} · {floorLabel}
                    </button>

                    {/* Cells across X columns */}
                    <div className="flex">
                      {Array.from({ length: maxCols }, (_, c) => {
                        const cell = cellByFloorCol.get(`${sm.id}:${c}`);
                        const pt = cell
                          ? (cell.node.wcs?.point_type || cell.node.pointType || "").toUpperCase()
                          : "";
                        const areaType = cell
                          ? cell.node.areaType || pointTypeToAreaType(pt)
                          : "";
                        const isStorage = pt === "STORAGE";
                        const isLifter = pt === "TRANSFER";
                        const isHandoff = pt === "HANDOFF";

                        const hasLifterAbove = isLifter && isLifterAt(floorIdx - 1, c);
                        const hasLifterBelow = isLifter && isLifterAt(floorIdx + 1, c);

                        // Live runtime overlays: Load Unit occupying this slot, or Lifter device currently at this floor/shaft
                        const locCode = cell?.node.wcs?.binding?.location_code || cell?.node.code || "";
                        const slotRef = cell?.node.wcs?.binding?.physical_slot_ref || "";
                        const occupiedLoad =
                          (locCode && loadUnitByLoc.get(locCode)) ||
                          (slotRef && loadUnitByLoc.get(slotRef)) ||
                          null;

                        const cellAreaId =
                          (cell?.node.wcs?.station?.code &&
                            stationAreaByCode.get(cell.node.wcs.station.code)) ||
                          sm.area_id;
                        const cellMM = Number(sm.attributes?.cell_mm) || 1200;
                        const matchesShaftDevice = (d: WcsDeviceWithRuntime) => {
                          if (d.device.device_class !== "LIFTER") return false;
                          if (lifterShaftCount <= 1) return true;
                          if (d.device.area_id && cellAreaId && d.device.area_id === cellAreaId) {
                            return true;
                          }
                          if (d.runtime && typeof d.runtime.x === "number") {
                            return Math.round(d.runtime.x / cellMM) === c;
                          }
                          return false;
                        };

                        const hasLiveLifterForShaft = isLifter
                          ? devices.some(matchesShaftDevice)
                          : false;
                        const floorDevices = devicesByFloorNo.get(sm.floor_no) || [];
                        const activeLifterHere = isLifter
                          ? floorDevices.find(matchesShaftDevice) || null
                          : null;

                        const isHomeLifterFloor =
                          isLifter && lifterHomeFloorByCol.get(c) === sm.floor_no;
                        const showLifterCabin =
                          isLifter &&
                          (activeLifterHere !== null ||
                            (!hasLiveLifterForShaft && isHomeLifterFloor));

                        let bgColor = "transparent";
                        if (isStorage) bgColor = "#EEF6FF";
                        else if (isLifter) bgColor = showLifterCabin ? "#FFF7ED" : "#FFFDF9";
                        else if (isHandoff) bgColor = "#D2FFDB";
                        else if (pt === "WAIT") bgColor = "#F4F8FF";
                        else if (pt === "ROUTE") bgColor = "#F8FAFC";
                        else if (pt === "CHARGE") bgColor = "#FAF5FF";

                        if (activeLifterHere) {
                          bgColor =
                            activeLifterHere.runtime?.op_state === "BUSY"
                              ? "#FED7AA"
                              : "#FFEDD5";
                        }

                        // Draw clean outer blue borders around contiguous STORAGE blocks
                        // and continuous vertical orange shaft borders for Lifter columns
                        const borderTop = isStorage && !isStorageAt(floorIdx - 1, c)
                          ? "1.5px solid #2563EB"
                          : isLifter
                            ? hasLifterAbove
                              ? "1px dashed #FED7AA"
                              : "1.5px solid #FF8D28"
                            : isHandoff
                              ? "1px solid #009130"
                              : "1px solid transparent";
                        const borderBottom = isStorage && !isStorageAt(floorIdx + 1, c)
                          ? "1.5px solid #2563EB"
                          : isLifter
                            ? hasLifterBelow
                              ? "1px dashed #FED7AA"
                              : "1.5px solid #FF8D28"
                            : isHandoff
                              ? "1px solid #009130"
                              : "1px solid transparent";
                        const borderLeft = isStorage && !isStorageAt(floorIdx, c - 1)
                          ? "1.5px solid #2563EB"
                          : isLifter
                            ? "1.5px solid #FF8D28"
                            : isHandoff
                              ? "1px solid #009130"
                              : "1px solid transparent";
                        const borderRight = isStorage && !isStorageAt(floorIdx, c + 1)
                          ? "1.5px solid #2563EB"
                          : isLifter
                            ? "1.5px solid #FF8D28"
                            : isHandoff
                              ? "1px solid #009130"
                              : "1px solid transparent";

                        const tileImg = cell
                          ? getSelectedTileName(
                              { up: false, right: false, down: false, left: false },
                              areaType,
                            )
                          : "";

                        const content = (
                          <div
                            className={`flex items-center justify-center relative shrink-0 select-none transition-colors duration-200 ${
                              activeLifterHere?.runtime?.op_state === "BUSY"
                                ? "ring-2 ring-[#EA580C] z-10"
                                : ""
                            }`}
                            style={{
                              width: CELL_PX,
                              height: CELL_PX,
                              backgroundColor: bgColor,
                              borderTop,
                              borderBottom,
                              borderLeft,
                              borderRight,
                            }}
                          >
                            {cell ? (
                              <>
                                {isLifter ? (
                                  <>
                                    {/* Continuous vertical guide rails for Lifter shaft */}
                                    <svg
                                      viewBox="0 0 38 38"
                                      className="absolute inset-0 w-full h-full pointer-events-none"
                                      aria-hidden="true"
                                    >
                                      <line
                                        x1="9"
                                        y1={hasLifterAbove ? "0" : "4"}
                                        x2="9"
                                        y2={hasLifterBelow ? "38" : "34"}
                                        stroke="#FDBA74"
                                        strokeWidth="1.75"
                                      />
                                      <line
                                        x1="29"
                                        y1={hasLifterAbove ? "0" : "4"}
                                        x2="29"
                                        y2={hasLifterBelow ? "38" : "34"}
                                        stroke="#FDBA74"
                                        strokeWidth="1.75"
                                      />
                                      {!showLifterCabin && (
                                        <>
                                          <line
                                            x1="19"
                                            y1={hasLifterAbove ? "0" : "6"}
                                            x2="19"
                                            y2={hasLifterBelow ? "38" : "32"}
                                            stroke="#FB923C"
                                            strokeWidth="1"
                                            strokeDasharray="3 3"
                                            opacity="0.7"
                                          />
                                          <circle
                                            cx="19"
                                            cy="19"
                                            r="2.5"
                                            fill="#FFF7ED"
                                            stroke="#F97316"
                                            strokeWidth="1.25"
                                          />
                                        </>
                                      )}
                                    </svg>
                                    {showLifterCabin && (
                                      <img
                                        src="/svgMap/lifter-new.svg"
                                        alt="Lifter Cabin"
                                        className="w-[24px] h-[16px] relative z-[1] drop-shadow-xs"
                                      />
                                    )}
                                  </>
                                ) : occupiedLoad ? (
                                  <img
                                    src="/svgMap/goods.svg"
                                    alt={occupiedLoad.load_unit_code}
                                    className="w-[26px] h-[26px]"
                                  />
                                ) : (
                                  <img
                                    src={`/svgMap/${tileImg || "node.svg"}`}
                                    alt={pt}
                                    className={
                                      tileImg === "lifter-new.svg"
                                        ? "w-[24px] h-[16px]"
                                        : tileImg === "nx.svg"
                                          ? "w-[20px] h-[20px]"
                                          : "w-[26px] h-[26px]"
                                    }
                                  />
                                )}
                                {activeLifterHere && (
                                  <span
                                    className={`absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full border border-white z-[2] ${
                                      activeLifterHere.runtime?.op_state === "BUSY"
                                        ? "bg-[#EA580C] animate-ping"
                                        : "bg-[#16A34A]"
                                    }`}
                                  />
                                )}
                                {activeLifterHere?.runtime?.has_load && (
                                  <img
                                    src="/svgMap/goods.svg"
                                    alt="Carrying load"
                                    className="w-[15px] h-[15px] absolute bottom-0.5 right-0.5 drop-shadow z-[2]"
                                  />
                                )}
                              </>
                            ) : (
                              <span className="w-[4px] h-[4px] rounded-full bg-[#677594]/70" />
                            )}
                          </div>
                        );

                        if (!cell) {
                          return <div key={`${sm.id}-${c}`}>{content}</div>;
                        }

                        return (
                          <Tooltip
                            key={`${sm.id}-${c}`}
                            title={
                              <div className="text-[11px] space-y-0.5">
                                <div className="font-semibold text-[#7dd3fc]">
                                  {sm.code} · Cột {getColName(c)} · Hàng {cell.row + 1}
                                </div>
                                <div>Mã node: {cell.node.code}</div>
                                <div>
                                  Loại:{" "}
                                  {isLifter
                                    ? showLifterCabin
                                      ? "Trục Lifter · Vị trí Cabin (TRANSFER)"
                                      : "Trục di chuyển Lifter · Điểm dừng tầng (TRANSFER)"
                                    : pt}
                                </div>
                                {cell.node.wcs?.station?.code && (
                                  <div>Trạm: {cell.node.wcs.station.code}</div>
                                )}
                                {cell.node.wcs?.binding?.location_code && (
                                  <div>Vị trí: {cell.node.wcs.binding.location_code}</div>
                                )}
                                {occupiedLoad && (
                                  <div className="text-emerald-300 font-semibold">
                                    Đang chứa khay: {occupiedLoad.load_unit_code}
                                  </div>
                                )}
                                {activeLifterHere && (
                                  <div className="text-orange-300 font-semibold">
                                    Lifter: {activeLifterHere.device.sn} ({activeLifterHere.runtime?.op_state})
                                    {activeLifterHere.runtime?.has_load ? " · Đang mang hàng" : ""}
                                  </div>
                                )}
                                {cell.allRowMatches.length > 1 && (
                                  <div className="text-amber-300">
                                    (+{cell.allRowMatches.length - 1} ô khác cùng cột ở hàng khác)
                                  </div>
                                )}
                              </div>
                            }
                          >
                            {content}
                          </Tooltip>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
