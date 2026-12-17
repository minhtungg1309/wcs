import * as THREE from 'three';
import { Tower3DMaterials } from './materials3D';
import { SteelBundleGeometries, buildSteelBundleGroup } from './SteelBundle3D';
import { VBracketsGeometries, addVBracketsCornersToGroup } from './VBrackets3D';

export interface TrayLevelGeometries {
    edgeFrontRearGeo: THREE.BoxGeometry;
    bundleGeos: SteelBundleGeometries;
    vBracketGeos: VBracketsGeometries;
}

export const createTrayLevelGeometries = (
    frameSpanX: number,
    beamHeight: number,
    edgeThickness: number
): TrayLevelGeometries => {
    return {
        edgeFrontRearGeo: new THREE.BoxGeometry(frameSpanX, beamHeight, edgeThickness),
        bundleGeos: (null as any), // Will be injected or passed
        vBracketGeos: (null as any),
    };
};

/**
 * Xây dựng khay kệ tầng của tháp lưu trữ phôi kim loại:
 * - 4 bệ đỡ chữ V màu vàng tại 4 góc
 * - Dầm ngang trước và dầm ngang sau (màu cam công nghiệp)
 * - Nếu ô có chứa hàng (isOccupied): bó thép nằm đè trực tiếp lên 4 bệ đỡ chữ V
 */
export const buildTrayInstance = (
    xPos: number,
    yPos: number,
    zCenter: number,
    isOccupied: boolean,
    materials: Tower3DMaterials,
    bundleGeos: SteelBundleGeometries,
    vBracketGeos: VBracketsGeometries,
    edgeFrontRearGeo: THREE.BoxGeometry,
    beamHeight: number,
    frameSpanZ: number,
    edgeThickness: number,
    cargoType?: string
): THREE.Group => {
    const group = new THREE.Group();
    group.position.set(xPos, yPos, zCenter);

    // --- A. 4 BỆ ĐỠ CHỮ V Ở 4 GÓC ĐỠ BÓ THÉP (MÀU VÀNG) ---
    addVBracketsCornersToGroup(group, materials, vBracketGeos);

    // --- B. HAI THANH DẦM NGANG TRƯỚC VÀ SAU (Màu cam công nghiệp) ---
    const edgeFront = new THREE.Mesh(edgeFrontRearGeo, materials.frameOrangeMat);
    edgeFront.position.set(0, beamHeight / 2, frameSpanZ / 2 - edgeThickness / 2);
    edgeFront.castShadow = true;

    const edgeRear = new THREE.Mesh(edgeFrontRearGeo, materials.frameOrangeMat);
    edgeRear.position.set(0, beamHeight / 2, -frameSpanZ / 2 + edgeThickness / 2);
    edgeRear.castShadow = true;

    group.add(edgeFront, edgeRear);

    // --- C. BÓ THÉP TẤM NẰM ĐÈ TRỰC TIẾP LÊN 4 BỆ ĐỠ CHỮ V ---
    // Luôn gắn sẵn bundleGroup dùng chung geometry/material và điều khiển ẩn/hiện theo trạng thái lưu kho
    const bundleGroup = buildSteelBundleGroup(materials, bundleGeos);
    bundleGroup.visible = isOccupied;
    group.add(bundleGroup);
    group.userData.cargoGroup = bundleGroup;

    return group;
};

