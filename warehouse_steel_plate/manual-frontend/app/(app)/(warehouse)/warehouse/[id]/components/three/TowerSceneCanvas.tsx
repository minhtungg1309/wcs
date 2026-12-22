'use client';

import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { PREVIEW, type TowerScene } from './tower-scene';
import { initTower3DMaterials } from './models/materials3D';
import { buildTowerFrame } from './models/TowerFrame3D';
import { buildTrayInstance } from './models/TrayLevel3D';
import { createSteelBundleGeometries } from './models/SteelBundle3D';
import { createVBracketsGeometries } from './models/VBrackets3D';
import { buildLifterAndPulleys } from './models/Lifter3D';
import { CART_ROLLER_RADIUS, CART_ROLLER_CENTER_Y, buildInfeedCart } from './models/InfeedCart3D';
import { buildHeavyRail, createHeavyRailGeometries } from './models/HeavyRail3D';

export type CameraView = 'ISO' | 'FRONT' | 'TOP' | 'SIDE';
function fittedDistance(camera: THREE.PerspectiveCamera, bounds: THREE.Box3): number {
  const radius = bounds.getBoundingSphere(new THREE.Sphere()).radius;
  const vertical = THREE.MathUtils.degToRad(camera.fov);
  const horizontal = 2 * Math.atan(Math.tan(vertical / 2) * Math.max(camera.aspect, 0.1));
  return Math.max(4, radius / Math.sin(Math.min(vertical, horizontal) / 2) * 1.15);
}
export interface Hover3DInfo {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Props {
  data: TowerScene;
  gridColumns?: number;
  gridRows?: number;
  focusTower?: boolean;
  selectedId: string;
  onSelect: (id: string) => void;
  onHover?: (hover: Hover3DInfo | null) => void;
  view: CameraView;
  reset: number;
  autoRotate?: boolean;
}

export default function TowerSceneCanvas({ data, gridColumns = 0, gridRows = 0, focusTower = false, selectedId, onSelect, onHover, view, reset, autoRotate = false }: Props) {
  const mount = useRef<HTMLDivElement>(null);
  const [error, setError] = useState('');
  const runtime = useRef<{ camera: THREE.PerspectiveCamera; controls: OrbitControls; bounds: THREE.Box3; invalidate: () => void } | null>(null);
  const slotMeshes = useRef(new Map<string, { cargo: THREE.Group; marker: THREE.Mesh; outline: THREE.LineSegments }>());
  const functionalTrays = useRef(new Map<string, THREE.Group>());
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const onHoverRef = useRef(onHover);
  onHoverRef.current = onHover;
  const dataRef = useRef(data);
  dataRef.current = data;
  const layoutKey = JSON.stringify({
    gridColumns,
    gridRows,
    focusTower,
    towers: data.towers,
    slots: data.slots.map(s => [s.id, s.x, s.y]),
    stations: data.stations.map(({ id, nodeId, towerId, x, y, z }) => [id, nodeId, towerId, x, y, z]),
    functionalLocations: data.points.filter(point => point.towerId !== '__FLOOR__' && point.occupancy)
      .map(({ id, x, y, z }) => [id, x, y, z]),
    tracks: data.tracks,
    floorCells: data.floorCells.map(c => [c.id, c.x, c.z, c.areaType, c.occupied, c.reserved]),
  });

  useEffect(() => {
    const element = mount.current;
    if (!element) return;
    setError('');
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false }); }
    catch { setError('Không khởi tạo được 3D. Hãy bật tăng tốc đồ họa hoặc quay lại bản đồ 2D.'); return; }
    let dirty = true;
    const invalidate = () => { dirty = true; renderer.shadowMap.needsUpdate = true; };
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0e1726);
    scene.fog = new THREE.FogExp2(0x0e1726, 0.0035);
    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 2000);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.maxPolarAngle = Math.PI / 2 - 0.02;
    controls.autoRotateSpeed = 1;
    controls.minDistance = 4;
    controls.maxDistance = 500;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
    controls.addEventListener('change', invalidate);
    element.appendChild(renderer.domElement);
    renderer.domElement.setAttribute('aria-label', 'Mô hình 3D tower');
    renderer.domElement.style.touchAction = 'none';
    scene.add(new THREE.AmbientLight(0xffffff, 1.15));
    scene.add(new THREE.HemisphereLight(0xffffff, 0x1e293b, 0.65));
    const rim = new THREE.DirectionalLight(0xdbeafe, 1.4);
    rim.position.set(-30, 50, -40); scene.add(rim);
    const sun = new THREE.DirectionalLight(0xffffff, 2.6);
    sun.position.set(30, 80, 50); sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0004;
    sun.shadow.camera.left = -100; sun.shadow.camera.right = 100;
    sun.shadow.camera.top = 100; sun.shadow.camera.bottom = -100;
    scene.add(sun);
    const root = new THREE.Group(); scene.add(root);
    const materials = initTower3DMaterials();
    const bundle = createSteelBundleGeometries();
    const brackets = createVBracketsGeometries();
    const edge = new THREE.BoxGeometry(PREVIEW.width - 0.14, 0.15, 0.14);
    const pickGeometry = new THREE.BoxGeometry(PREVIEW.width, 0.65, PREVIEW.depth);
    const outlinesGeometry = new THREE.EdgesGeometry(pickGeometry);
    const pickTargets: THREE.Object3D[] = [];
    const meshMap = slotMeshes.current;
    meshMap.clear();
    const functionalTrayMap = functionalTrays.current;
    functionalTrayMap.clear();
    for (const tower of dataRef.current.towers) {
      const group = new THREE.Group();
      group.position.set(tower.x, 0, tower.z ?? 0);
      root.add(group);
      const tDepth = tower.depth ?? PREVIEW.depth;
      if (tower.bankXs.length >= 2) {
        const localBankXs = tower.bankXs.map(bx => bx - tower.x);
        buildTowerFrame({ modGroup: group, xLeft: localBankXs[0], xRight: localBankXs[localBankXs.length - 1],
          bankXs: localBankXs, xShaft: (tower.shafts[0]?.x ?? tower.x) - tower.x, zCenter: 0, towerWidth: PREVIEW.width, towerDepth: tDepth,
          towerHeight: tower.height, baseElevation: PREVIEW.base, modCode: tower.name || tower.code,
          createdTextures: materials.createdTextures }, materials);
      } else {
        // Non-double modules retain all actual sides rather than inventing a second side.
        for (const bankX of tower.bankXs) {
          const x = bankX - tower.x;
          for (const dx of [-PREVIEW.width / 2, PREVIEW.width / 2]) for (const z of [-tDepth / 2, tDepth / 2]) {
            const column = new THREE.Mesh(new THREE.BoxGeometry(0.18, tower.height, 0.18), materials.frameOrangeMat);
            column.position.set(x + dx, tower.height / 2, z); group.add(column);
          }
        }
      }
      for (const shaft of tower.shafts) {
        const lifter = buildLifterAndPulleys({ xShaft: shaft.x - tower.x, zCenter: 0, modCode: `${tower.code}_${shaft.nodeId}`,
          towerHeight: tower.height, towerDepth: tDepth, tableHeight: 1.15,
          rollerRadius: CART_ROLLER_RADIUS, rollerCenterY: CART_ROLLER_CENTER_Y,
          rollerPositionsX: [-1.30, -0.43, 0.43, 1.30] }, materials, group);
        // Display at the lowest configured lifter stop, not a live device pose.
        lifter.lifterGroup.position.y = shaft.y - CART_ROLLER_CENTER_Y - CART_ROLLER_RADIUS;
        const lugY = lifter.lifterGroup.position.y + 0.52;
        for (const cable of lifter.suspensionCables) {
          cable.scale.y = Math.max(0.1, lifter.yTopPulley - lugY);
          cable.position.y = (lifter.yTopPulley + lugY) / 2;
        }
      }
    }
    for (const slot of dataRef.current.slots) {
      const slotZ = slot.z ?? 0;
      const slotDepth = slot.depth ?? PREVIEW.depth;
      const depthScale = slotDepth / PREVIEW.depth;
      const tray = buildTrayInstance(slot.x, slot.y, slotZ, false, materials, bundle, brackets, edge,
        0.15, slotDepth - 0.4, 0.14);
      root.add(tray);
      const marker = new THREE.Mesh(pickGeometry, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.035, depthWrite: false }));
      marker.scale.z = depthScale;
      marker.position.set(slot.x, slot.y + 0.3, slotZ); marker.userData.selectionId = slot.id;
      root.add(marker); pickTargets.push(marker);
      const outline = new THREE.LineSegments(outlinesGeometry, new THREE.LineBasicMaterial({ color: '#f59e0b', depthTest: false }));
      outline.scale.z = depthScale;
      outline.position.copy(marker.position); outline.visible = false; outline.renderOrder = 10; root.add(outline);
      meshMap.set(slot.id, { cargo: tray.userData.cargoGroup, marker, outline });
    }
    // Transfer equipment uses functional node coordinates, not decorative node labels.
    for (const station of dataRef.current.stations) {
      const tower = dataRef.current.towers.find(t => t.id === station.towerId);
      const allShafts = tower ? tower.shafts : dataRef.current.towers.flatMap(t => t.shafts);
      const shaft = [...allShafts].sort((a, b) => Math.abs(a.x - station.x) - Math.abs(b.x - station.x))[0];
      const stationZ = station.z ?? 0;
      const cart = buildInfeedCart({ xInfeed: station.x, xShaft: shaft?.x ?? station.x,
        zCenter: stationZ, zRailFront: 2.3, zRailRear: -2.3, modCode: station.nodeId }, materials);
      cart.infeedGroup.position.y = station.towerId === '__FLOOR__' ? 0 : station.y - cart.rollerTopY;
      root.add(cart.infeedGroup);
      const target = new THREE.Mesh(new THREE.BoxGeometry(3.72, 0.6, 5.85), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
      target.position.set(station.x, station.towerId === '__FLOOR__' ? 0.3 : station.y - 0.2, stationZ);
      target.userData.selectionId = station.id;
      root.add(target); pickTargets.push(target);
    }
    const stationIds = new Set(dataRef.current.stations.map(station => station.id));
    for (const point of dataRef.current.points) {
      if (point.towerId === '__FLOOR__' || !point.occupancy) continue;
      const z = point.z ?? 0;
      const tray = buildTrayInstance(point.x, point.y, z, false, materials, bundle, brackets, edge,
        0.15, PREVIEW.columnPitch - 0.6, 0.14);
      tray.visible = false;
      root.add(tray);
      functionalTrayMap.set(point.id, tray);
      if (!stationIds.has(point.id)) {
        const target = new THREE.Mesh(pickGeometry, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
        target.scale.z = PREVIEW.columnPitch / PREVIEW.depth;
        target.position.set(point.x, point.y + 0.3, z);
        target.userData.selectionId = point.id;
        root.add(target); pickTargets.push(target);
      }
    }
    // Render FLOOR nodes (paths, buffer/temporary storage pads, waiting, charging) projected onto Z front/back
    const floorTileColors: Record<string, number> = {
      moving: 0x3b82f6,
      inbound: 0x10b981,
      outbound: 0xf59e0b,
      waiting: 0x8b5cf6,
      charging: 0x06b6d4,
      buffer: 0xeab308,
      storage: 0x0ea5e9,
    };
    const floorTileGeo = new THREE.BoxGeometry(PREVIEW.columnPitch - 0.35, 0.12, PREVIEW.columnPitch - 0.35);
    for (const cell of dataRef.current.floorCells) {
      const color = cell.occupied ? 0x0ea5e9 : cell.reserved ? 0xf59e0b : (floorTileColors[cell.areaType] ?? 0x475569);
      const pad = new THREE.Mesh(
        floorTileGeo,
        new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.2, transparent: true, opacity: 0.78 }),
      );
      pad.position.set(cell.x, 0.06, cell.z);
      pad.receiveShadow = true;
      pad.userData.selectionId = cell.id;
      root.add(pad);
      pickTargets.push(pad);

      if (cell.occupied) {
        const tray = buildTrayInstance(cell.x, 0.2, cell.z, true, materials, bundle, brackets, edge,
          0.15, PREVIEW.columnPitch - 0.6, 0.14);
        root.add(tray);
      }
    }
    for (const track of dataRef.current.tracks) {
      // Extra length only accommodates the cart's wheelbase at each configured end.
      const min = track.xMin - 2, max = track.xMax + 2;
      const geos = createHeavyRailGeometries(max - min);
      const trackZ = track.z ?? 0;
      for (const dz of [-2.3, 2.3]) {
        const rail = buildHeavyRail(trackZ + dz, (min + max) / 2, min, max, geos, materials);
        rail.position.y = track.towerId === '__FLOOR__' ? 0.05 : track.y - CART_ROLLER_CENTER_Y - CART_ROLLER_RADIUS;
        root.add(rail);
      }
    }
    const contentBounds = new THREE.Box3().setFromObject(root);
    if (contentBounds.isEmpty()) contentBounds.set(new THREE.Vector3(-6, 0, -4), new THREE.Vector3(6, 8, 4));
    const displayRows = dataRef.current.effectiveFloorRows ?? gridRows;
    const rowZEdges = dataRef.current.rowZEdges;
    const hasExactGrid = gridColumns > 0 && displayRows > 0;
    const contentCenter = contentBounds.getCenter(new THREE.Vector3());
    const contentSpan = contentBounds.getSize(new THREE.Vector3());

    // Exact 2D-to-3D floor grid: gridColumns cells along X, displayRows along Z (compressed inside tower bands for realistic 3D proportions).
    const cellPitch = PREVIEW.columnPitch;
    const floorWidth = hasExactGrid ? gridColumns * cellPitch : Math.max(40, contentSpan.x + 24);
    const floorDepth = hasExactGrid && rowZEdges && rowZEdges.length >= 2
      ? Math.abs(rowZEdges[0] - rowZEdges[rowZEdges.length - 1])
      : hasExactGrid ? displayRows * cellPitch : Math.max(32, contentSpan.z + 24);
    const floorCenterX = hasExactGrid ? 0 : contentCenter.x;
    const floorCenterZ = hasExactGrid ? 0 : contentCenter.z;

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(floorWidth + 4, floorDepth + 4),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.65, metalness: 0.25 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    floor.position.set(floorCenterX, -0.04, floorCenterZ);
    scene.add(floor);

    const colsCount = hasExactGrid ? gridColumns : Math.max(1, Math.round(floorWidth / cellPitch));
    const rowsCount = hasExactGrid ? displayRows : Math.max(1, Math.round(floorDepth / cellPitch));
    const halfW = floorWidth / 2;
    const halfD = floorDepth / 2;
    const gridPositions: number[] = [];
    for (let c = 0; c <= colsCount; c++) {
      const x = floorCenterX - halfW + (c / colsCount) * floorWidth;
      gridPositions.push(x, 0.02, floorCenterZ - halfD, x, 0.02, floorCenterZ + halfD);
    }
    if (hasExactGrid && rowZEdges && rowZEdges.length === rowsCount + 1) {
      for (const z of rowZEdges) {
        gridPositions.push(floorCenterX - halfW, 0.02, z, floorCenterX + halfW, 0.02, z);
      }
    } else {
      for (let r = 0; r <= rowsCount; r++) {
        const z = floorCenterZ - halfD + (r / rowsCount) * floorDepth;
        gridPositions.push(floorCenterX - halfW, 0.02, z, floorCenterX + halfW, 0.02, z);
      }
    }
    const gridGeo = new THREE.BufferGeometry();
    gridGeo.setAttribute('position', new THREE.Float32BufferAttribute(gridPositions, 3));
    const gridLines = new THREE.LineSegments(gridGeo, new THREE.LineBasicMaterial({ color: 0x334155 }));
    scene.add(gridLines);

    const shadowHalf = Math.max(100, Math.max(floorWidth, floorDepth) / 2 + 20);
    sun.shadow.camera.left = -shadowHalf;
    sun.shadow.camera.right = shadowHalf;
    sun.shadow.camera.top = shadowHalf;
    sun.shadow.camera.bottom = -shadowHalf;
    sun.shadow.camera.updateProjectionMatrix();
    sun.position.set(floorCenterX + 30, 80, floorCenterZ + 50);
    sun.target.position.set(floorCenterX, 0, floorCenterZ);
    scene.add(sun.target);

    // When showing the whole warehouse, frame the full warehouse floor so towers appear at their exact 2D (col, row) cells.
    const bounds = hasExactGrid && !focusTower
      ? new THREE.Box3(
          new THREE.Vector3(-halfW, 0, -halfD),
          new THREE.Vector3(halfW, Math.max(contentBounds.max.y, 8), halfD),
        )
      : contentBounds;
    const center = bounds.getCenter(new THREE.Vector3());
    controls.target.copy(center);
    runtime.current = { camera, controls, bounds, invalidate };
    const fitCamera = () => {
      const distance = fittedDistance(camera, bounds);
      camera.position.copy(center).add(new THREE.Vector3(0, 0.74, 1).normalize().multiplyScalar(distance));
      camera.lookAt(center); controls.update();
    };
    const resize = () => {
      const width = Math.max(element.clientWidth, 1), height = Math.max(element.clientHeight, 1);
      camera.aspect = width / height; camera.updateProjectionMatrix(); renderer.setSize(width, height); invalidate();
    };
    resize(); fitCamera();
    const observer = new ResizeObserver(resize); observer.observe(element);
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let down = { x: 0, y: 0 };
    const pointerDown = (event: PointerEvent) => { down = { x: event.clientX, y: event.clientY }; };
    const pointerUp = (event: PointerEvent) => {
      if (Math.hypot(event.clientX - down.x, event.clientY - down.y) > 5) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1);
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObjects(pickTargets.filter(target => target.parent?.visible !== false), false)[0];
      if (hit) onSelectRef.current(hit.object.userData.selectionId);
    };
    const pointerMove = (event: PointerEvent) => {
      if (!onHoverRef.current) return;
      if (event.buttons !== 0) {
        onHoverRef.current(null);
        renderer.domElement.style.cursor = '';
        return;
      }
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1);
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObjects(pickTargets.filter(target => target.parent?.visible !== false), false)[0];
      if (hit && hit.object.userData.selectionId) {
        renderer.domElement.style.cursor = 'pointer';
        onHoverRef.current({
          id: hit.object.userData.selectionId,
          x: event.clientX - rect.left,
          y: event.clientY - rect.top,
          width: rect.width,
          height: rect.height,
        });
      } else {
        renderer.domElement.style.cursor = '';
        onHoverRef.current(null);
      }
    };
    const pointerLeave = () => {
      renderer.domElement.style.cursor = '';
      onHoverRef.current?.(null);
    };
    const lost = (event: Event) => { event.preventDefault(); setError('Kết nối đồ họa bị gián đoạn. Hãy chuyển lại 2D và mở lại 3D.'); };
    renderer.domElement.addEventListener('pointerdown', pointerDown);
    renderer.domElement.addEventListener('pointerup', pointerUp);
    renderer.domElement.addEventListener('pointermove', pointerMove);
    renderer.domElement.addEventListener('pointerleave', pointerLeave);
    renderer.domElement.addEventListener('webglcontextlost', lost);
    let frame = 0;
    const render = () => { frame = requestAnimationFrame(render); controls.update(); if (!document.hidden && dirty) { dirty = false; renderer.render(scene, camera); } };
    render();
    return () => {
      cancelAnimationFrame(frame); observer.disconnect(); controls.removeEventListener('change', invalidate); controls.dispose(); runtime.current = null;
      renderer.domElement.removeEventListener('pointerdown', pointerDown);
      renderer.domElement.removeEventListener('pointerup', pointerUp);
      renderer.domElement.removeEventListener('pointermove', pointerMove);
      renderer.domElement.removeEventListener('pointerleave', pointerLeave);
      renderer.domElement.removeEventListener('webglcontextlost', lost);
      const geometries = new Set<THREE.BufferGeometry>(), mats = new Set<THREE.Material>();
      scene.traverse(object => {
        if ('geometry' in object && object.geometry instanceof THREE.BufferGeometry) geometries.add(object.geometry);
        if ('material' in object) for (const material of (Array.isArray(object.material) ? object.material : [object.material])) {
          if (material instanceof THREE.Material) mats.add(material);
        }
      });
      for (const geo of Object.values(bundle)) geometries.add(geo);
      for (const geo of Object.values(brackets)) if (geo instanceof THREE.BufferGeometry) geometries.add(geo);
      geometries.add(edge); geometries.add(pickGeometry); geometries.add(outlinesGeometry);
      const textures = new Set<THREE.Texture>(materials.createdTextures);
      for (const material of mats) for (const value of Object.values(material)) {
        if (value instanceof THREE.Texture) textures.add(value);
      }
      geometries.forEach(g => g.dispose()); mats.forEach(m => m.dispose());
      for (const material of Object.values(materials).flat()) if (material instanceof THREE.Material) material.dispose();
      textures.forEach(t => t.dispose());
      renderer.dispose(); renderer.forceContextLoss(); meshMap.clear(); functionalTrayMap.clear();
      renderer.domElement.remove();
    };
  }, [layoutKey]);

  useEffect(() => {
    for (const slot of data.slots) {
      const mesh = slotMeshes.current.get(slot.id);
      if (!mesh) continue;
      mesh.cargo.visible = slot.occupied && slot.sheets !== 0;
      (mesh.marker.material as THREE.MeshBasicMaterial).color.set(slot.reserved ? '#f59e0b' : slot.occupied ? '#0ea5e9' : '#64748b');
      mesh.outline.visible = selectedId === slot.id;
    }
    for (const point of data.points) {
      const tray = functionalTrays.current.get(point.id);
      if (!tray || !point.occupancy) continue;
      tray.visible = point.occupancy.occupied;
      tray.userData.cargoGroup.visible = point.occupancy.sheets !== 0;
    }
    runtime.current?.invalidate();
  }, [data, selectedId, layoutKey]);

  useEffect(() => {
    const current = runtime.current;
    if (!current) return;
    const { camera, controls, bounds } = current;
    const center = bounds.getCenter(new THREE.Vector3());
    const distance = fittedDistance(camera, bounds);
    const direction = view === 'TOP' ? new THREE.Vector3(0, 1, -0.001) : view === 'SIDE' ? new THREE.Vector3(1, 0.3, 0) : view === 'FRONT' ? new THREE.Vector3(0, 0.15, 1) : new THREE.Vector3(0, 0.74, 1);
    controls.target.copy(center); camera.position.copy(center).add(direction.normalize().multiplyScalar(distance)); controls.update();
  }, [view, reset, layoutKey]);

  useEffect(() => {
    if (runtime.current) {
      runtime.current.controls.autoRotate = autoRotate;
      runtime.current.invalidate();
    }
  }, [autoRotate, layoutKey]);


  return <div className="absolute inset-0" ref={mount} data-testid="tower-scene-canvas">
    {error && <div role="alert" className="absolute inset-0 z-10 flex items-center justify-center bg-white p-6 text-center text-slate-700">{error}</div>}
  </div>;
}
