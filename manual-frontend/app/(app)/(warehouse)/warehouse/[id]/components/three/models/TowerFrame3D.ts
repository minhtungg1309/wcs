import * as THREE from 'three';
import { Tower3DMaterials, createTowerSignTexture } from './materials3D';

export interface TowerFrameOptions {
    modGroup: THREE.Group;
    xLeft: number;
    xShaft: number;
    xRight: number;
    bankXs?: number[];
    zCenter: number;
    towerWidth: number;
    towerDepth: number;
    towerHeight: number;
    baseElevation: number;
    modCode: string;
    createdTextures: THREE.CanvasTexture[];
}

export const buildTowerFrame = (
    options: TowerFrameOptions,
    materials: Tower3DMaterials
) => {
    const {
        modGroup,
        xLeft,
        xRight,
        bankXs,
        zCenter,
        towerWidth,
        towerDepth,
        towerHeight,
        baseElevation,
        modCode,
        createdTextures,
    } = options;
    const banks = bankXs && bankXs.length >= 2 ? [...bankXs].sort((a, b) => a - b) : [xLeft, xRight];
    const outerLeft = banks[0];
    const outerRight = banks[banks.length - 1];
    const portalCenter = (outerLeft + outerRight) / 2;

    const { frameOrangeMat, infeedSilverMat, bracingMat } = materials;

    // 1. KHUNG THÉP ĐỨNG CHÍNH (CỘT TRỤ & CHÂN ĐẾ CHUẨN CƠ KHÍ THEO BẢN VẼ)
    // Tỷ lệ chuẩn 100% theo ảnh đính kèm: Cột vuông 60mm : Bản mã 120mm : Gân 70mm
    const colW = 0.45; // Chiều rộng cột thép hộp vuông
    const colD = 0.45;
    const basePlateSize = 0.95; // Bản mã vuông rộng gấp đôi cột (tỷ lệ 120mm : 60mm)
    const basePlateH = 0.04;    // Chiều dày bản mã 40mm
    const bHalf = basePlateSize / 2;
    const bR = 0.035;           // Bán kính bo góc nhẹ của bản mã

    // Tạo Shape bản mã vuông bo tròn 4 góc và khoét 4 lỗ bu-lông tròn ở 4 góc
    const basePlateShape = new THREE.Shape();
    basePlateShape.moveTo(-bHalf + bR, -bHalf);
    basePlateShape.lineTo(bHalf - bR, -bHalf);
    basePlateShape.quadraticCurveTo(bHalf, -bHalf, bHalf, -bHalf + bR);
    basePlateShape.lineTo(bHalf, bHalf - bR);
    basePlateShape.quadraticCurveTo(bHalf, bHalf, bHalf - bR, bHalf);
    basePlateShape.lineTo(-bHalf + bR, bHalf);
    basePlateShape.quadraticCurveTo(-bHalf, bHalf, -bHalf, bHalf - bR);
    basePlateShape.lineTo(-bHalf, -bHalf + bR);
    basePlateShape.quadraticCurveTo(-bHalf, -bHalf, -bHalf + bR, -bHalf);

    // 4 lỗ bu-lông neo tròn xuyên bản mã tại 4 góc
    const holeRadius = 0.042;
    const holeOffset = bHalf - 0.10;
    const boltHoleCoords = [
        { x: -holeOffset, y: -holeOffset },
        { x: holeOffset, y: -holeOffset },
        { x: holeOffset, y: holeOffset },
        { x: -holeOffset, y: holeOffset },
    ];
    boltHoleCoords.forEach(({ x, y }) => {
        const holePath = new THREE.Path();
        holePath.absarc(x, y, holeRadius, 0, Math.PI * 2, true);
        basePlateShape.holes.push(holePath);
    });

    const colBasePlateGeo = new THREE.ExtrudeGeometry(basePlateShape, {
        depth: basePlateH,
        curveSegments: 8,
        bevelEnabled: true,
        bevelSegments: 1,
        steps: 1,
        bevelSize: 0.004,
        bevelThickness: 0.004,
    });
    colBasePlateGeo.rotateX(-Math.PI / 2); // Nằm phẳng ngang mặt sàn

    // Gân tăng cứng tam giác (Gusset plate) chuẩn tỉ lệ 70mm : 120mm
    const gussetBase = 0.22;   // Chiều dài đáy gân từ mặt cột ra gần sát mép bản mã
    const gussetHeight = 0.52; // Chiều cao gân áp dọc theo cột
    const gussetThick = 0.028; // Chiều dày thép gân 28mm

    const gussetShape = new THREE.Shape();
    gussetShape.moveTo(0, 0);
    gussetShape.lineTo(gussetBase, 0);
    gussetShape.lineTo(gussetBase, 0.025);
    gussetShape.lineTo(0.015, gussetHeight);
    gussetShape.lineTo(0, gussetHeight);
    gussetShape.closePath();

    const gussetGeo = new THREE.ExtrudeGeometry(gussetShape, {
        depth: gussetThick,
        bevelEnabled: true,
        bevelSegments: 1,
        steps: 1,
        bevelSize: 0.003,
        bevelThickness: 0.003,
    });
    // Dịch tâm extrusion về giữa để đối xứng trục
    gussetGeo.translate(0, 0, -gussetThick / 2);

    // Bu-lông neo lục giác và long-đen mạ kẽm tại 4 lỗ neo
    const anchorNutGeo = new THREE.CylinderGeometry(0.038, 0.038, 0.025, 6);
    const anchorWasherGeo = new THREE.CylinderGeometry(0.052, 0.052, 0.008, 16);

    const colActualHeight = towerHeight - basePlateH;
    const colGeo = new THREE.BoxGeometry(colW, colActualHeight, colD);

    const colPositions = banks.flatMap((bx) => [
        { x: bx - towerWidth / 2, z: zCenter - towerDepth / 2 },
        { x: bx - towerWidth / 2, z: zCenter + towerDepth / 2 },
        { x: bx + towerWidth / 2, z: zCenter - towerDepth / 2 },
        { x: bx + towerWidth / 2, z: zCenter + towerDepth / 2 },
    ]);

    colPositions.forEach((pos) => {
        // 1. Thân cột thép hộp đứng vươn lên từ mặt bản mã
        const colMesh = new THREE.Mesh(colGeo, frameOrangeMat);
        colMesh.position.set(pos.x, basePlateH + colActualHeight / 2, pos.z);
        colMesh.castShadow = true;
        colMesh.receiveShadow = true;
        modGroup.add(colMesh);

        // 2. Tấm bản mã đế vuông màu cam có 4 lỗ neo tại 4 góc
        const basePlate = new THREE.Mesh(colBasePlateGeo, frameOrangeMat);
        basePlate.position.set(pos.x, 0, pos.z);
        basePlate.receiveShadow = true;
        basePlate.castShadow = true;
        modGroup.add(basePlate);

        // 3. 4 Bu-lông neo và long-đen mạ kẽm tại 4 lỗ neo
        boltHoleCoords.forEach(({ x, y: z }) => {
            const washer = new THREE.Mesh(anchorWasherGeo, infeedSilverMat);
            washer.position.set(pos.x + x, basePlateH + 0.004, pos.z + z);
            const nut = new THREE.Mesh(anchorNutGeo, infeedSilverMat);
            nut.position.set(pos.x + x, basePlateH + 0.008 + 0.0125, pos.z + z);
            modGroup.add(washer, nut);
        });

        // 4. Đúng 4 gân tăng cứng tam giác hàn tại 4 mặt của cột (trước, sau, phải, trái)
        // Mặt trước (+Z)
        const gFront = new THREE.Mesh(gussetGeo, frameOrangeMat);
        gFront.position.set(pos.x, basePlateH, pos.z + colD / 2);
        gFront.rotation.y = -Math.PI / 2;
        gFront.castShadow = true;

        // Mặt sau (-Z)
        const gBack = new THREE.Mesh(gussetGeo, frameOrangeMat);
        gBack.position.set(pos.x, basePlateH, pos.z - colD / 2);
        gBack.rotation.y = Math.PI / 2;
        gBack.castShadow = true;

        // Mặt phải (+X)
        const gRight = new THREE.Mesh(gussetGeo, frameOrangeMat);
        gRight.position.set(pos.x + colW / 2, basePlateH, pos.z);
        gRight.rotation.y = 0;
        gRight.castShadow = true;

        // Mặt trái (-X)
        const gLeft = new THREE.Mesh(gussetGeo, frameOrangeMat);
        gLeft.position.set(pos.x - colW / 2, basePlateH, pos.z);
        gLeft.rotation.y = Math.PI;
        gLeft.castShadow = true;

        modGroup.add(gFront, gBack, gRight, gLeft);
    });

    // 2. DÀN GIÀN DẦM ĐỈNH LIÊN KẾT TOÀN BỘ CỤM THÁP (Overhead Portal Framework)
    const topPortalWidth = outerRight - outerLeft + towerWidth + 0.4;
    const topBeamGeo = new THREE.BoxGeometry(topPortalWidth, 0.42, 0.45);

    const topFrontBeam = new THREE.Mesh(topBeamGeo, frameOrangeMat);
    topFrontBeam.position.set(portalCenter, towerHeight + 0.1, zCenter + towerDepth / 2);
    modGroup.add(topFrontBeam);

    const topBackBeam = new THREE.Mesh(topBeamGeo, frameOrangeMat);
    topBackBeam.position.set(portalCenter, towerHeight + 0.1, zCenter - towerDepth / 2);
    modGroup.add(topBackBeam);

    const topMidBeam = new THREE.Mesh(new THREE.BoxGeometry(topPortalWidth, 0.35, 0.35), frameOrangeMat);
    topMidBeam.position.set(portalCenter, towerHeight + 0.1, zCenter);
    modGroup.add(topMidBeam);

    // Dầm dọc khóa đỉnh cho từng cột kệ
    const crownGeo = new THREE.BoxGeometry(0.35, 0.35, towerDepth);
    for (const bx of banks) {
        const crown = new THREE.Mesh(crownGeo, frameOrangeMat);
        crown.position.set(bx, towerHeight + 0.1, zCenter);
        modGroup.add(crown);
    }

    // Biển hiệu "TOWER" trắng viền cam trên dầm đỉnh mặt trước
    const signTexture = createTowerSignTexture(modCode || 'TOWER');
    if (signTexture) {
        createdTextures.push(signTexture);
        const signMat = new THREE.MeshBasicMaterial({ map: signTexture });
        const signMesh = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.75, 0.08), signMat);
        signMesh.position.set(portalCenter, towerHeight + 0.55, zCenter + towerDepth / 2 + 0.12);
        modGroup.add(signMesh);
    }

    // 3. GIẰNG CHÉO CHỮ X HAI BÊN SƯỜN NGOÀI (Thanh ống thép chịu lực to, chắc chắn theo yêu cầu)
    const createXBracing = (sideX: number) => {
        const braceHeight = towerHeight - baseElevation;
        const braceCenterY = baseElevation + braceHeight / 2;
        const diagLen = Math.sqrt(braceHeight * braceHeight + towerDepth * towerDepth);
        // Tăng kích thước từ 0.055m (110mm) lên 0.11m (đường kính 220mm to và khỏe khoắn), bề mặt tròn mịn 16 cạnh
        const diagGeo = new THREE.CylinderGeometry(0.11, 0.11, diagLen, 16);

        const diag1 = new THREE.Mesh(diagGeo, bracingMat);
        diag1.position.set(sideX, braceCenterY, zCenter);
        diag1.rotation.x = Math.atan2(towerDepth, braceHeight);
        diag1.castShadow = true;
        modGroup.add(diag1);

        const diag2 = new THREE.Mesh(diagGeo, bracingMat);
        diag2.position.set(sideX, braceCenterY, zCenter);
        diag2.rotation.x = -Math.atan2(towerDepth, braceHeight);
        diag2.castShadow = true;
        modGroup.add(diag2);

        // Bản mã tròn liên kết tại tâm giao điểm chữ X (Mechanical Center Joint Plate)
        const centerJointGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.10, 16);
        centerJointGeo.rotateZ(Math.PI / 2);
        const centerJoint = new THREE.Mesh(centerJointGeo, frameOrangeMat);
        centerJoint.position.set(sideX, braceCenterY, zCenter);
        centerJoint.castShadow = true;
        modGroup.add(centerJoint);
    };
    createXBracing(outerLeft - towerWidth / 2);
    createXBracing(outerRight + towerWidth / 2);
};

