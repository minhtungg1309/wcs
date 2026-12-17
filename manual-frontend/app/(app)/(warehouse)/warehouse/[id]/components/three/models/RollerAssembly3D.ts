import * as THREE from 'three';
import { Tower3DMaterials } from './materials3D';

export interface RollerAssemblyOptions {
    radius: number;
    length: number;
    x: number;
    y: number;
}

/**
 * Tạo cụm con lăn chịu tải hạng nặng với đầy đủ chi tiết cơ khí trực quan:
 * 1. Thân con lăn bọc vân xoắn ốc tương phản cao (Zebra / Hazard Spiral Bands)
 * 2. 4 Thanh gân chỉ báo nổi 3D (3D Longitudinal Indicator Ribs) ở 4 góc 0°, 90°, 180°, 270°
 * 3. Cụm bánh đĩa xích 12 răng cưa (12-Tooth Industrial Drive Sprockets) ở 2 đầu
 * 4. Mặt chốt xoay 4 cánh quạt chỉ báo (Spinner End Caps) ở 2 đầu chốt trục
 * 5. Trục thép và cụm gối đỡ ổ bi (Pillow Block Bearings) cố định
 */
export const createRollerAssembly = (
    options: RollerAssemblyOptions,
    materials: Tower3DMaterials
): {
    rollerGroup: THREE.Group;
    stationaryGroup: THREE.Group;
} => {
    const { radius, length, x, y } = options;

    // 1. NHÓM CON LĂN XOAY ĐỒNG TỐC (ROTATING ASSEMBLY)
    const rollerGroup = new THREE.Group();
    rollerGroup.position.set(x, y, 0);

    // A. Thân con lăn bọc vân xoắn ốc tương phản cao
    const cylinderGeo = new THREE.CylinderGeometry(radius, radius, length, 32);
    cylinderGeo.rotateX(Math.PI / 2);
    const rollerCylinder = new THREE.Mesh(cylinderGeo, materials.blackRollerMat);
    rollerCylinder.castShadow = true;
    rollerCylinder.receiveShadow = true;
    rollerGroup.add(rollerCylinder);

    // B. 4 Thanh gân chỉ báo nổi 3D (3D Longitudinal Indicator Ribs) đặt ở 0°, 90°, 180°, 270°
    const ribLength = length - 0.20;
    const ribGeo = new THREE.BoxGeometry(0.024, 0.008, ribLength);
    [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2].forEach((angle) => {
        const rib = new THREE.Mesh(ribGeo, materials.infeedYellowMat);
        const rPos = radius + 0.002;
        rib.position.set(Math.cos(angle) * rPos, Math.sin(angle) * rPos, 0);
        rib.rotation.z = angle;
        rib.castShadow = true;
        rollerGroup.add(rib);
    });

    // C. Hai cụm bánh đĩa xích 12 răng cưa tải nặng (Heavy 12-Tooth Drive Sprockets) ở 2 đầu
    const numTeeth = 12;
    const sprocketDiscRadius = radius * 1.12; // 0.162m
    const sprocketThick = 0.026;
    const sprocketDiscGeo = new THREE.CylinderGeometry(sprocketDiscRadius, sprocketDiscRadius, sprocketThick, 24);
    sprocketDiscGeo.rotateX(Math.PI / 2);

    const toothGeo = new THREE.BoxGeometry(0.022, 0.038, sprocketThick);

    const zFrontSprocket = length / 2 - 0.035;
    const zRearSprocket = -length / 2 + 0.035;

    [zFrontSprocket, zRearSprocket].forEach((zPos) => {
        // Đĩa xích chính màu vàng cơ khí
        const discMesh = new THREE.Mesh(sprocketDiscGeo, materials.yellowBracketMat);
        discMesh.position.set(0, 0, zPos);
        discMesh.castShadow = true;
        rollerGroup.add(discMesh);

        // 12 răng xích nhô ra tạo hiệu ứng cơ khí chân thực
        for (let t = 0; t < numTeeth; t++) {
            const tAngle = (t * Math.PI * 2) / numTeeth;
            const toothMesh = new THREE.Mesh(toothGeo, materials.infeedSilverMat);
            const toothR = sprocketDiscRadius + 0.012;
            toothMesh.position.set(Math.cos(tAngle) * toothR, Math.sin(tAngle) * toothR, zPos);
            toothMesh.rotation.z = tAngle;
            rollerGroup.add(toothMesh);
        }
    });

    // D. Mặt chốt xoay 4 nan quạt chỉ báo góc quay (Spinner End Caps) ở hai mặt tròn đầu con lăn
    const endCapRadius = radius * 0.98;
    const endCapThick = 0.006;
    const endCapGeo = new THREE.CylinderGeometry(endCapRadius, endCapRadius, endCapThick, 32);
    endCapGeo.rotateX(Math.PI / 2);

    const frontSpinner = new THREE.Mesh(endCapGeo, materials.rollerEndSpinnerMat);
    frontSpinner.position.set(0, 0, length / 2 + 0.003);
    const rearSpinner = new THREE.Mesh(endCapGeo, materials.rollerEndSpinnerMat);
    rearSpinner.position.set(0, 0, -length / 2 - 0.003);
    rearSpinner.rotation.y = Math.PI; // Lật mặt texture ra phía ngoài
    rollerGroup.add(frontSpinner, rearSpinner);

    // 2. PHẦN CỐ ĐỊNH KHÔNG XOAY (STATIONARY SUPPORTS)
    const stationaryGroup = new THREE.Group();
    stationaryGroup.position.set(x, y, 0);

    // Trục thép xuyên tâm
    const axleGeo = new THREE.CylinderGeometry(0.038, 0.038, length + 0.16, 16);
    axleGeo.rotateX(Math.PI / 2);
    const axleMesh = new THREE.Mesh(axleGeo, materials.infeedSilverMat);
    stationaryGroup.add(axleMesh);

    // Gối đỡ vòng bi ổ lăn chịu lực (Pillow Block Bearings)
    const pbGeo = new THREE.BoxGeometry(0.16, 0.14, 0.16);
    const pbFront = new THREE.Mesh(pbGeo, materials.darkSteelMat);
    pbFront.position.set(0, 0, length / 2 + 0.04);
    const pbRear = new THREE.Mesh(pbGeo, materials.darkSteelMat);
    pbRear.position.set(0, 0, -length / 2 - 0.04);
    stationaryGroup.add(pbFront, pbRear);

    return {
        rollerGroup,
        stationaryGroup,
    };
};

