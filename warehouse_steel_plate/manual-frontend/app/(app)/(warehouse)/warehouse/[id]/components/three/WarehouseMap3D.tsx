'use client';

import { useMemo, useState } from 'react';
import { Modal } from 'antd';
import { useWarehouseConfig } from '../WarehouseContext';
import { buildTowerScene, nodeTypeName } from './tower-scene';
import TowerSceneCanvas, { type CameraView, type Hover3DInfo } from './TowerSceneCanvas';
import { TowerMap3DHUD } from './TowerMap3DHUD';

interface Props {
  onSwitchTo2D: () => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
}

export default function WarehouseMap3D({ onSwitchTo2D, isFullscreen, onToggleFullscreen }: Props) {
  const { modules, nodes, areas, allLocations, rows, columns, isLoading, selectedCells, setSelectedCells } = useWarehouseConfig();
  const [towerId, setTowerId] = useState('');
  const [view, setView] = useState<CameraView>('ISO');
  const [reset, setReset] = useState(0);
  const [autoRotate, setAutoRotate] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [hovered, setHovered] = useState<Hover3DInfo | null>(null);
  const grid = useMemo(() => (columns > 0 && rows > 0 ? { rows, columns } : undefined), [rows, columns]);
  const scene = useMemo(() => buildTowerScene(
    towerId ? modules.filter(m => m.id === towerId) : modules,
    Object.values(nodes), allLocations, areas, grid,
  ), [modules, nodes, areas, allLocations, towerId, grid]);
  const reserved = scene.slots.filter(slot => slot.reserved && !slot.occupied).length;
  const selectedNode = Object.values(nodes).find(node => node.cellKeys?.some(key => selectedCells.has(key)));
  const selectedPoint = scene.points.find(point => point.nodeId === selectedNode?.nodeId);
  const selected = scene.slots.find(slot => slot.id === selectedPoint?.slotId);
  const selectedId = selectedPoint?.id || '';
  const hoveredPoint = hovered ? scene.points.find(point => point.id === hovered.id) : undefined;
  const hoveredSlot = hoveredPoint ? scene.slots.find(slot => slot.id === hoveredPoint.slotId) : undefined;
  const select = (id: string) => {
    const point = scene.points.find(item => item.id === id);
    const node = Object.values(nodes).find(item => item.nodeId === point?.nodeId);
    setSelectedCells(new Set(node?.cellKeys || []));
  };

  return <div className={`absolute inset-0 overflow-hidden bg-slate-950 select-none ${isFullscreen ? '' : 'rounded-xl border border-slate-800 shadow-sm'}`} data-testid="tower-map-3d">
    {isLoading ? <div role="status" className="p-6 text-slate-300">Đang tải dữ liệu kho…</div> : !scene.towers.length ?
      <div role="status" className="p-6 text-slate-300">Kho chưa có tower để hiển thị.</div> :
      <TowerSceneCanvas data={scene} gridColumns={columns} gridRows={rows} focusTower={Boolean(towerId)} selectedId={selectedId} onSelect={select} onHover={setHovered} view={view} reset={reset} autoRotate={autoRotate} />}
    <TowerMap3DHUD
      viewMode={view}
      onViewIsometric={() => setView('ISO')}
      onViewTopDown={() => setView('TOP')}
      onViewSide={() => setView('SIDE')}
      autoRotate={autoRotate}
      onToggleAutoRotate={() => setAutoRotate(value => !value)}
      onResetCamera={() => { setView('ISO'); setReset(value => value + 1); }}
      stats={{ totalRacks: scene.slots.length, occupiedCount: scene.occupied,
        freeCount: scene.slots.length - scene.occupied - reserved,
        occupancyRate: scene.slots.length ? Math.round(scene.occupied / scene.slots.length * 100) : 0,
        reservedCount: reserved }}
      onSwitchTo2D={onSwitchTo2D}
      onOpenInfoModal={() => setInfoOpen(true)}
      isFullscreen={isFullscreen}
      onToggleFullscreen={onToggleFullscreen}
    />
    {hovered && hoveredPoint && (() => {
      const showBelow = hovered.y < 180;
      const clampedLeft = Math.min(Math.max(hovered.x, 110), Math.max(110, hovered.width - 110));
      const isOccupied = hoveredSlot ? hoveredSlot.occupied : Boolean(hoveredPoint.occupancy?.occupied);
      const isReserved = hoveredSlot ? hoveredSlot.reserved : Boolean(hoveredPoint.occupancy?.reserved);
      const sheets = hoveredSlot ? hoveredSlot.sheets : hoveredPoint.occupancy?.sheets;
      const trayCode = hoveredSlot ? hoveredSlot.trayCode : hoveredPoint.occupancy?.trayCode;
      return (
        <div
          className="pointer-events-none absolute z-30 min-w-[180px] max-w-[240px] rounded-lg border border-slate-600/80 bg-[#0f172a]/95 p-3 text-[11px] text-slate-200 shadow-xl backdrop-blur-md flex flex-col gap-1"
          style={{
            left: clampedLeft,
            top: showBelow ? hovered.y + 14 : hovered.y - 12,
            transform: showBelow ? 'translate(-50%, 0%)' : 'translate(-50%, -100%)',
          }}
        >
          <div className="font-bold text-sky-400 border-b border-slate-700/80 pb-1">
            {hoveredSlot?.name || hoveredPoint.name}
          </div>
          {hoveredSlot ? (
            <div className="text-slate-300">{hoveredSlot.towerName} · Bên {hoveredSlot.side} · Mức {hoveredSlot.level}</div>
          ) : (
            <div className="text-slate-300">{hoveredPoint.towerName} · {nodeTypeName(hoveredPoint.areaType)}</div>
          )}
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-400">Vị trí:</span>
            <span className="font-semibold text-slate-100">{hoveredSlot?.code || hoveredPoint.code}</span>
          </div>
          {trayCode && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">Khay:</span>
              <span className="font-semibold text-slate-100">{trayCode}</span>
            </div>
          )}
          {(hoveredSlot || hoveredPoint.occupancy) && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">Trạng thái:</span>
              <span className={isOccupied ? 'text-emerald-400 font-semibold' : isReserved ? 'text-amber-400 font-semibold' : 'text-sky-400 font-semibold'}>
                {isOccupied ? (sheets === 0 ? 'Có khay rỗng' : 'Đang chứa hàng') : isReserved ? 'Đã đặt trước' : 'Ô trống'}
              </span>
            </div>
          )}
        </div>
      );
    })()}
    {selectedPoint && <div role="region" aria-label="Chi tiết vị trí 3D" className="absolute bottom-16 right-3 z-20 max-h-[45%] max-w-[calc(100%-24px)] overflow-auto rounded-xl border border-slate-700/60 bg-[#1e293b]/95 p-4 text-sm text-slate-200 shadow-xl backdrop-blur-md">
      <div className="flex items-start justify-between gap-5"><strong className="text-sky-400">{selected?.name || selectedPoint.name}</strong><button aria-label="Đóng chi tiết vị trí" onClick={() => select('')}>×</button></div>
      {selected ? <>
      <p className="mt-1 text-slate-300">{selected.towerName} · Bên {selected.side} · Mức {selected.level}</p>
      <p className="mt-1">Mã vị trí: {selected.code}</p>
      <p>{selected.occupied ? selected.sheets === 0 ? 'Có khay rỗng' : 'Có khay/hàng' : selected.reserved ? 'Đã đặt trước' : 'Trống'}</p>
      {selected.trayCode && <p>Khay: {selected.trayCode}</p>}
      {selected.sheets !== undefined && <p>Số tấm: {selected.sheets}</p>}
      {selected.weightKg !== undefined && <p>Khối lượng: {selected.weightKg.toLocaleString('vi-VN')} kg</p>}
      </> : <>
        <p className="mt-1">{selectedPoint.towerName} · {nodeTypeName(selectedPoint.areaType)}</p>
        <p>Mã node: {selectedPoint.code}</p>
        <p>Cột {selectedPoint.column} · Hàng {selectedPoint.row}</p>
        {selectedPoint.occupancy && <>
          <p>{selectedPoint.occupancy.occupied ? selectedPoint.occupancy.sheets === 0 ? 'Có khay rỗng' : 'Có khay/hàng' : selectedPoint.occupancy.reserved ? 'Đã đặt trước' : 'Trống'}</p>
          {selectedPoint.occupancy.trayCode && <p>Khay: {selectedPoint.occupancy.trayCode}</p>}
        </>}
      </>}
      {selectedPoint.zoneName && <p>Khu vực: {selectedPoint.zoneName} ({selectedPoint.zoneCode})</p>}
      <p className="mt-1 text-xs text-slate-400">Hướng đi: {Object.entries(selectedPoint.directions).filter(([, enabled]) => enabled).map(([key]) => ({ up: '↑', right: '→', down: '↓', left: '←' }[key])).join(' ') || 'Chưa khai báo'}</p>
    </div>}
    <Modal title="Thông tin hệ thống tower" open={infoOpen} onCancel={() => setInfoOpen(false)} footer={null} width={800}>
      <div className="flex flex-wrap gap-3 py-3">
        <select aria-label="Tower hiển thị 3D" value={towerId} onChange={event => { setTowerId(event.target.value); setSelectedCells(new Set()); }} className="rounded border border-slate-300 p-2">
          <option value="">Tất cả tower</option>
          {modules.map(module => <option key={module.id} value={module.id}>{module.name}</option>)}
        </select>
        <select aria-label="Chọn vị trí 3D" value={selectedId} onChange={event => { select(event.target.value); setInfoOpen(false); }} className="min-w-0 flex-1 rounded border border-slate-300 p-2">
          <option value="">Chọn vị trí…</option>
          <optgroup label="Ô chứa hàng">
            {scene.slots.map(slot => <option key={slot.id} value={slot.id}>{slot.towerName} · {slot.side}-{slot.level} · {slot.code}</option>)}
          </optgroup>
          <optgroup label="Vị trí chức năng và đường đi">
            {scene.points.filter(point => !point.slotId).map(point => <option key={point.id} value={point.id}>{point.towerName} · {nodeTypeName(point.areaType)} · {point.code}</option>)}
          </optgroup>
        </select>
      </div>
      <p data-testid="scene-capacity">{scene.towers.length} tower · {scene.slots.length} vị trí · {scene.occupied} có khay/hàng · {reserved} đặt trước · {scene.slots.length - scene.occupied - reserved} trống</p>
      <p data-testid="scene-node-count" className="mt-2">{scene.points.length} node · {new Set(scene.points.map(point => point.zoneId).filter(Boolean)).size} khu vực · {scene.edges.length} hướng nối</p>
      {!scene.slots.length && !isLoading && <p className="mt-2">Chưa có vị trí lưu trữ được cấu hình.</p>}
      <p className="mt-3 text-xs text-slate-500">Kéo để xoay · Cuộn để phóng to · Chọn ô để xem thông tin.</p>
      <p className="mt-2 text-xs text-amber-700">Kích thước minh họa. Lifter hiển thị tại điểm dừng thấp nhất đã cấu hình, chưa phải vị trí thiết bị trực tiếp.</p>
    </Modal>
  </div>;
}
