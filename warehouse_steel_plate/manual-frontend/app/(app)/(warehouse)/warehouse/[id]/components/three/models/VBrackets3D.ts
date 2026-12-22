import * as THREE from 'three';
import { Tower3DMaterials } from './materials3D';

// -------------------------------------------------------------
// GEOMETRIES & DIMENSIONS CHO BỆ ĐỠ CHỮ V Ở 4 GÓC MỖI Ô (Triangular Cantilever V-Brackets)
// Chuẩn 100% theo hình ảnh đính kèm (thanh ngang có lỗ oval, thanh dọc áp cột, gân tam giác chữ V, màu vàng)
// -------------------------------------------------------------
export const V_ARM_LENGTH = 0.65;  // Chiều dài thanh ngang rút ngắn lại còn 65cm theo yêu cầu
export const V_ARM_WIDTH = 0.14;   // Bản rộng 14cm to to dày dặn theo yêu cầu
export const V_LEG_HEIGHT = 0.32;  // Chiều cao thanh dọc áp vào cột 32cm
export const V_FLANGE_THICK = 0.025; // Độ dày thép 25mm đầm chắc

export interface VBracketsGeometries {
    vArmTopGeo: THREE.BoxGeometry;
    vArmLipGeo: THREE.BoxGeometry;
    vLegFaceGeo: THREE.BoxGeometry;
    vLegLipGeo: THREE.BoxGeometry;
    vGussetGeo: THREE.ExtrudeGeometry;
    vSlotHGeo: THREE.BoxGeometry;
    vSlotVGeo: THREE.BoxGeometry;
}

export const createVBracketsGeometries = (): VBracketsGeometries => {
    const vArmTopGeo = new THREE.BoxGeometry(V_ARM_WIDTH, V_FLANGE_THICK, V_ARM_LENGTH);
    const vArmLipGeo = new THREE.BoxGeometry(0.018, 0.06, V_ARM_LENGTH); // Mép bẻ gập chữ L cụp xuống
    const vLegFaceGeo = new THREE.BoxGeometry(V_ARM_WIDTH, V_LEG_HEIGHT, V_FLANGE_THICK);
    const vLegLipGeo = new THREE.BoxGeometry(0.018, V_LEG_HEIGHT, 0.06); // Mép gấp dọc áp cột

    // Gân tăng cứng tam giác chữ V trợ lực gọn gàng, cân đối với chiều dài thanh ngang 65cm:
    const vGussetShape = new THREE.Shape();
    vGussetShape.moveTo(0, 0);
    vGussetShape.lineTo(0.35, 0);
    vGussetShape.lineTo(0, -0.24);
    vGussetShape.closePath();
    const vGussetGeo = new THREE.ExtrudeGeometry(vGussetShape, { depth: 0.022, bevelEnabled: false });

    // Lỗ oval dập gân (Punch slots)
    const vSlotHGeo = new THREE.BoxGeometry(0.04, 0.003, 0.10);
    const vSlotVGeo = new THREE.BoxGeometry(0.04, 0.08, 0.003);

    return {
        vArmTopGeo,
        vArmLipGeo,
        vLegFaceGeo,
        vLegLipGeo,
        vGussetGeo,
        vSlotHGeo,
        vSlotVGeo,
    };
};

/**
 * Thêm 4 bệ đỡ chữ V tại 4 góc của mỗi ô khay kệ tầng (đỡ trọn vẹn mép dưới của bó thép)
 */
export const addVBracketsCornersToGroup = (
    targetGroup: THREE.Group,
    materials: Tower3DMaterials,
    geos: VBracketsGeometries
) => {
    const {
        vArmTopGeo,
        vArmLipGeo,
        vLegFaceGeo,
        vLegLipGeo,
        vGussetGeo,
        vSlotHGeo,
        vSlotVGeo,
    } = geos;

    const { yellowBracketMat, bracketSlotMat } = materials;

    const cornerConfigs = [
        { signX: -1, signZ: 1 },  // Góc trước - trái
        { signX: 1, signZ: 1 },   // Góc trước - phải
        { signX: -1, signZ: -1 }, // Góc sau - trái
        { signX: 1, signZ: -1 },  // Góc sau - phải
    ];

    cornerConfigs.forEach(({ signX, signZ }) => {
        const posX = signX * 1.70;
        const posZArm = signZ * (3.525 - V_ARM_LENGTH / 2);
        const posZCol = signZ * 3.525;
        const lipX = posX + signX * (V_ARM_WIDTH / 2 - 0.009);

        // 1. Thanh ngang vươn ra đỡ bó thép (mặt đỉnh ở y = 0)
        const armTop = new THREE.Mesh(vArmTopGeo, yellowBracketMat);
        armTop.position.set(posX, -V_FLANGE_THICK / 2, posZArm);
        armTop.castShadow = true;
        armTop.receiveShadow = true;
        targetGroup.add(armTop);

        // Mép bẻ gập chữ L cụp xuống bên ngoài
        const armLip = new THREE.Mesh(vArmLipGeo, yellowBracketMat);
        armLip.position.set(lipX, -0.03, posZArm);
        armLip.castShadow = true;
        targetGroup.add(armLip);

        // 3 lỗ oval dài trên mặt đỉnh như ảnh mẫu
        [0.16, 0.32, 0.48].forEach((offset) => {
            const slot = new THREE.Mesh(vSlotHGeo, bracketSlotMat);
            slot.position.set(posX, 0.001, posZCol - signZ * offset);
            targetGroup.add(slot);
        });

        // 2. Thanh dọc áp vào cột trụ (cao 32cm, chạy từ y = 0 xuống y = -0.32m)
        const legFace = new THREE.Mesh(vLegFaceGeo, yellowBracketMat);
        legFace.position.set(posX, -V_LEG_HEIGHT / 2, posZCol + signZ * (V_FLANGE_THICK / 2));
        legFace.castShadow = true;
        targetGroup.add(legFace);

        const legLip = new THREE.Mesh(vLegLipGeo, yellowBracketMat);
        legLip.position.set(lipX, -V_LEG_HEIGHT / 2, posZCol + signZ * 0.03);
        legLip.castShadow = true;
        targetGroup.add(legLip);

        // 3 lỗ oval dài trên thanh dọc áp cột
        [-0.08, -0.16, -0.24].forEach((slotY) => {
            const slotV = new THREE.Mesh(vSlotVGeo, bracketSlotMat);
            slotV.position.set(posX, slotY, posZCol - signZ * 0.001);
            targetGroup.add(slotV);
        });

        // 3. Bản mã tam giác gân chữ V trợ lực (nối từ y = -0.24m trên cột lên y = 0 trên thanh ngang)
        const gusset = new THREE.Mesh(vGussetGeo, yellowBracketMat);
        gusset.position.set(posX - signX * 0.01, 0, posZCol);
        gusset.rotation.y = (signZ * Math.PI) / 2;
        gusset.castShadow = true;
        targetGroup.add(gusset);
    });
};

