import * as THREE from 'three';
import { Tower3DMaterials } from './materials3D';
import { createRollerAssembly } from './RollerAssembly3D';

export interface InfeedCartOptions {
    xInfeed: number;
    xShaft: number;
    zCenter: number;
    zRailFront: number;
    zRailRear: number;
    modCode: string;
}

export interface InfeedCartResult {
    infeedGroup: THREE.Group;
    rollerTopY: number;
}

export const CART_ROLLER_RADIUS = 0.145; // Bán kính 14.5cm (đường kính 290mm to khỏe)
export const CART_ROLLER_CENTER_Y = 1.28; // Nâng tâm con lăn lên 1.28m (cao hơn)
export const CART_ROLLER_TOP_Y = CART_ROLLER_CENTER_Y + CART_ROLLER_RADIUS; // 1.425m
export const CART_HOUSING_PEAK_Y = 1.28; // Hạ đỉnh khoang vòm thấp xuống bằng đúng tâm trục con lăn (lộ rõ 50% bán nguyệt đỉnh con lăn)

/**
 * Tạo hình dạng 2D mặt cắt vòm 4 đỉnh vòm lượn sóng (4 Arched Crests Profile Shape)
 * Chuẩn xác 100% theo nét vẽ phác thảo màu đỏ của người dùng trên ảnh
 */
export const create4ArchedProfileShape = (
    rollerPositions: number[],
    baseY: number,     // 1.15
    peakY: number,     // 1.385
    valleyY: number,   // 1.165
    width: number,     // 3.64
    archRadius: number // 0.19
): THREE.Shape => {
    const shape = new THREE.Shape();
    const halfW = width / 2;

    // Bắt đầu từ góc đáy bên trái
    shape.moveTo(-halfW, baseY);

    // Đoạn dốc lên chân vòm thứ nhất
    const r0 = rollerPositions[0];
    shape.lineTo(r0 - archRadius, baseY + 0.02);

    for (let i = 0; i < rollerPositions.length; i++) {
        const rx = rollerPositions[i];
        const xEnd = rx + archRadius;

        // Vòm lượn cong mượt mà lên đỉnh rồi hạ xuống chân vòm
        shape.bezierCurveTo(
            rx - archRadius * 0.55, peakY,
            rx + archRadius * 0.55, peakY,
            xEnd, baseY + 0.02
        );

        // Nếu chưa phải con lăn cuối cùng thì tạo thung lũng (khoảng trũng giữa 2 con lăn)
        if (i < rollerPositions.length - 1) {
            const rxNext = rollerPositions[i + 1];
            const valleyX = (rx + rxNext) / 2;
            const nextStart = rxNext - archRadius;

            // Uốn cong trũng xuống thung lũng rồi cong nhẹ lên chân vòm kế tiếp
            shape.quadraticCurveTo((xEnd + valleyX) / 2, valleyY, valleyX, valleyY);
            shape.quadraticCurveTo((valleyX + nextStart) / 2, valleyY, nextStart, baseY + 0.02);
        }
    }

    // Nối ra mép phải
    shape.lineTo(halfW, baseY);
    // Khép kín đáy
    shape.lineTo(-halfW, baseY);

    return shape;
};

export const buildInfeedCart = (
    options: InfeedCartOptions,
    materials: Tower3DMaterials
): InfeedCartResult => {
    const {
        xInfeed,
        xShaft,
        zCenter,
        zRailFront,
        zRailRear,
        modCode,
    } = options;

    const {
        frameOrangeMat,
        darkSteelMat,
        infeedYellowMat,
        infeedSilverMat,
        railSteelMat,
        railHeadMat,
        hazardStripeMat,
    } = materials;

    const infeedGroup = new THREE.Group();
    infeedGroup.name = `INFEED_${modCode}`;
    infeedGroup.position.set(xInfeed, 0, zCenter);

    const cartLengthZ = 5.85; // Bệ nạp dài 5.85m nâng đỡ vừa vặn kiện thép, lọt qua 2 chân cột tháp (7.05m)
    const tableWidth = 3.72;  // Chiều rộng bệ nạp 3.72m
    const tableHeight = 1.15; // Nâng cao bệ lên 1.15m hùng hổ và đầm chắc

    // 1. CỤM 4 BÁNH XE CẨU TRỤC RAY THÉP ĐÚC CỠ LỚN (Đường kính 30cm)
    const wheelRadius = 0.15; // Bán kính 15cm (đường kính 30cm)
    const wheelWidth = 0.08;  // Bản bánh xe rộng 8cm
    const wheelCenterY = 0.27 + wheelRadius; // 0.42m (tiếp xúc khít mặt đỉnh ray y = 0.27m)

    const flangedWheelGeo = new THREE.CylinderGeometry(wheelRadius, wheelRadius, wheelWidth, 24);
    flangedWheelGeo.rotateX(Math.PI / 2); // Trục bánh xe nằm dọc Z, lăn dọc ray X

    const wheelFlangeGeo = new THREE.CylinderGeometry(wheelRadius + 0.035, wheelRadius + 0.035, 0.016, 24);
    wheelFlangeGeo.rotateX(Math.PI / 2);

    const axleCapGeo = new THREE.CylinderGeometry(0.045, 0.045, 0.12, 16);
    axleCapGeo.rotateX(Math.PI / 2);

    const wheelForkGeo = new THREE.BoxGeometry(0.24, 0.22, 0.18);
    const trackSweeperGeo = new THREE.BoxGeometry(0.04, 0.10, 0.16); // Thanh gạt chướng ngại vật dọn ray

    const wheelOffsets = [
        // 2 bánh trên ray trước (zRailFront = +2.30m)
        { x: -tableWidth / 2 + 0.45, z: zRailFront, isFront: true },
        { x: tableWidth / 2 - 0.45, z: zRailFront, isFront: true },
        // 2 bánh trên ray sau (zRailRear = -2.30m)
        { x: -tableWidth / 2 + 0.45, z: zRailRear, isFront: false },
        { x: tableWidth / 2 - 0.45, z: zRailRear, isFront: false },
    ];

    const wheelPivots: THREE.Group[] = [];

    wheelOffsets.forEach((wo) => {
        // Càng gá bánh xe bằng thép đúc màu cam đậm
        const fork = new THREE.Mesh(wheelForkGeo, frameOrangeMat);
        fork.position.set(wo.x, 0.38, wo.z);
        fork.castShadow = true;
        infeedGroup.add(fork);

        // Thanh gạt đá dọn ray an toàn gắn phía trước và sau bánh xe
        const sweeperL = new THREE.Mesh(trackSweeperGeo, darkSteelMat);
        sweeperL.position.set(wo.x - 0.14, 0.30, wo.z);
        const sweeperR = new THREE.Mesh(trackSweeperGeo, darkSteelMat);
        sweeperR.position.set(wo.x + 0.14, 0.30, wo.z);
        infeedGroup.add(sweeperL, sweeperR);

        // Pivot quay của bánh xe
        const pivot = new THREE.Group();
        pivot.position.set(wo.x, wheelCenterY, wo.z);

        // Mặt lăn bánh xe cẩu thép sáng bóng
        const wheel = new THREE.Mesh(flangedWheelGeo, railHeadMat);
        wheel.castShadow = true;

        // Gờ mép an toàn ôm phía trong ray
        const flange = new THREE.Mesh(wheelFlangeGeo, railSteelMat);
        flange.position.set(0, 0, wo.isFront ? -0.045 : 0.045);

        // Nắp chốt trục mạ bạc lớn
        const axleCap = new THREE.Mesh(axleCapGeo, infeedSilverMat);

        pivot.add(wheel, flange, axleCap);
        infeedGroup.add(pivot);
        wheelPivots.push(pivot);
    });

    // 2. KHUNG GẦM ĐẾ DƯỚI HẠNG NẶNG (Heavy Lower Chassis at y = 0.52m)
    const lowerChassisBeamGeo = new THREE.BoxGeometry(0.26, 0.20, cartLengthZ);
    const lowerChassisL = new THREE.Mesh(lowerChassisBeamGeo, infeedYellowMat);
    lowerChassisL.position.set(-tableWidth / 2 + 0.45, 0.52, 0);
    lowerChassisL.castShadow = true;
    const lowerChassisR = new THREE.Mesh(lowerChassisBeamGeo, infeedYellowMat);
    lowerChassisR.position.set(tableWidth / 2 - 0.45, 0.52, 0);
    lowerChassisR.castShadow = true;
    infeedGroup.add(lowerChassisL, lowerChassisR);

    // Các dầm ngang chữ H liên kết khung gầm
    const lowerCrossBeamGeo = new THREE.BoxGeometry(tableWidth - 0.40, 0.18, 0.16);
    [-1.9, -0.65, 0.65, 1.9].forEach((cz) => {
        const cross = new THREE.Mesh(lowerCrossBeamGeo, infeedYellowMat);
        cross.position.set(0, 0.52, cz);
        cross.castShadow = true;
        infeedGroup.add(cross);
    });

    // 2 Cụm Mô-tơ điện & Hộp số giảm tốc truyền động bánh xe (Motor Drive Units)
    const driveMotorGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.36, 16);
    driveMotorGeo.rotateZ(Math.PI / 2);
    const gearboxGeo = new THREE.BoxGeometry(0.28, 0.24, 0.26);

    [-1.2, 1.2].forEach((mz) => {
        const motor = new THREE.Mesh(driveMotorGeo, darkSteelMat);
        motor.position.set(0, 0.45, mz);
        const gbox = new THREE.Mesh(gearboxGeo, frameOrangeMat);
        gbox.position.set(0, 0.45, mz + 0.22);
        infeedGroup.add(motor, gbox);
    });

    // 3. TẤM CHẮN BẢO VỆ 2 BÊN SƯỜN XE NẠP (Chassis Side Skirts - Màu vàng công nghiệp)
    const hazardSkirtGeo = new THREE.BoxGeometry(0.04, 0.24, cartLengthZ - 0.4);
    const skirtFront = new THREE.Mesh(hazardSkirtGeo, infeedYellowMat);
    skirtFront.position.set(tableWidth / 2 + 0.02, 0.52, 0);
    const skirtRear = new THREE.Mesh(hazardSkirtGeo, infeedYellowMat);
    skirtRear.position.set(-tableWidth / 2 - 0.02, 0.52, 0);
    infeedGroup.add(skirtFront, skirtRear);

    // 4. TRỤ ĐỨNG & GIẰNG CHÉO CHỮ V NÂNG KHUNG CON LĂN LÊN tableHeight = 1.15m
    const pillarHeight = tableHeight - 0.52; // 0.63m
    const heavyPillarGeo = new THREE.BoxGeometry(0.20, pillarHeight, 0.20);
    const pillarY = 0.52 + pillarHeight / 2; // 0.835m

    [-1.9, 0, 1.9].forEach((pz) => {
        const pL = new THREE.Mesh(heavyPillarGeo, infeedYellowMat);
        pL.position.set(-tableWidth / 2 + 0.45, pillarY, pz);
        pL.castShadow = true;
        const pR = new THREE.Mesh(heavyPillarGeo, infeedYellowMat);
        pR.position.set(tableWidth / 2 - 0.45, pillarY, pz);
        pR.castShadow = true;
        infeedGroup.add(pL, pR);
    });

    // Thanh giằng chéo gia cố chữ X giữa các trụ
    const heavyBraceGeo = new THREE.BoxGeometry(0.09, 0.09, 1.8);
    [-0.95, 0.95].forEach((bz) => {
        const bL1 = new THREE.Mesh(heavyBraceGeo, frameOrangeMat);
        bL1.position.set(-tableWidth / 2 + 0.45, pillarY, bz);
        bL1.rotation.x = 0.45;
        const bR1 = new THREE.Mesh(heavyBraceGeo, frameOrangeMat);
        bR1.position.set(tableWidth / 2 - 0.45, pillarY, bz);
        bR1.rotation.x = 0.45;
        infeedGroup.add(bL1, bR1);
    });

    // 5. KHUNG DẦM MẶT BÀN TẦNG TRÊN (Upper Conveyor Bed at y = 1.15m)
    const upperChassisGeo = new THREE.BoxGeometry(0.24, 0.18, cartLengthZ);
    const upperBedL = new THREE.Mesh(upperChassisGeo, infeedYellowMat);
    upperBedL.position.set(-tableWidth / 2 + 0.12, tableHeight, 0);
    upperBedL.castShadow = true;
    const upperBedR = new THREE.Mesh(upperChassisGeo, infeedYellowMat);
    upperBedR.position.set(tableWidth / 2 - 0.12, tableHeight, 0);
    upperBedR.castShadow = true;
    infeedGroup.add(upperBedL, upperBedR);

    // Dầm khóa đầu và cuối bệ máy (dán vằn hổ an toàn mặt chính diện)
    const infeedEndFMats = [
        infeedYellowMat, // +X
        infeedYellowMat, // -X
        infeedYellowMat, // +Y
        infeedYellowMat, // -Y
        hazardStripeMat, // +Z (Mặt chính diện)
        infeedYellowMat, // -Z
    ];
    const infeedEndBMats = [
        infeedYellowMat, // +X
        infeedYellowMat, // -X
        infeedYellowMat, // +Y
        infeedYellowMat, // -Y
        infeedYellowMat, // +Z
        hazardStripeMat, // -Z (Mặt sau chính diện)
    ];
    const endBedGeo = new THREE.BoxGeometry(tableWidth, 0.18, 0.18);
    const endFrontBed = new THREE.Mesh(endBedGeo, infeedEndFMats);
    endFrontBed.position.set(0, tableHeight, cartLengthZ / 2 - 0.09);
    const endBackBed = new THREE.Mesh(endBedGeo, infeedEndBMats);
    endBackBed.position.set(0, tableHeight, -cartLengthZ / 2 + 0.09);
    infeedGroup.add(endFrontBed, endBackBed);

    // 6. HỆ THỐNG ĐÚNG 4 THANH CON LĂN MÀU ĐEN CỠ LỚN (4 Big Heavy Black Rollers)
    // Tích hợp gân chỉ báo xoay 3D, bánh đĩa xích 12 răng cưa và chốt quay spinner trực quan
    const cartBlackRollers: THREE.Group[] = [];
    const rollerRadius = CART_ROLLER_RADIUS; // Bán kính 14.5cm (đường kính 290mm to khỏe)
    const rollerLengthCart = 5.60;
    const rollerCenterY = CART_ROLLER_CENTER_Y; // 1.28m (nâng con lăn cao hơn)
    const rollerTopY = CART_ROLLER_TOP_Y; // 1.425m

    const rollerPositionsX = [-1.30, -0.43, 0.43, 1.30];
    rollerPositionsX.forEach((rx) => {
        const { rollerGroup, stationaryGroup } = createRollerAssembly(
            {
                radius: rollerRadius,
                length: rollerLengthCart,
                x: rx,
                y: rollerCenterY,
            },
            materials
        );
        infeedGroup.add(rollerGroup, stationaryGroup);
        cartBlackRollers.push(rollerGroup);
    });

    // 7. HỆ THỐNG KHOANG VÒM BAO QUANH 4 CÂY CON LĂN (4-Arched Roller Housings & Compartments)
    // Thiết kế hạ thấp khoang xuống để con lăn nhô cao lộ rõ nửa trên
    const housingLength = rollerLengthCart;
    const archRadius = 0.19;
    const archPeakY = CART_HOUSING_PEAK_Y; // 1.28m (hạ khoang vòm thấp xuống, ngang tâm trục con lăn)
    const valleyY = tableHeight + 0.015; // 1.165m
    const bulkheadThickness = 0.06;

    // A. Hai mặt bích vòm đầu và cuối bệ (Front & Rear Arched Bulkheads)
    const archedEndShape = create4ArchedProfileShape(
        rollerPositionsX,
        tableHeight,
        archPeakY,
        valleyY,
        tableWidth - 0.10,
        archRadius
    );

    const endBulkheadGeo = new THREE.ExtrudeGeometry(archedEndShape, {
        depth: bulkheadThickness,
        bevelEnabled: true,
        bevelThickness: 0.008,
        bevelSize: 0.008,
        bevelSegments: 2,
    });
    // Canh giữa theo trục Z tại mặt trước và mặt sau
    const frontBulkhead = new THREE.Mesh(endBulkheadGeo, infeedYellowMat);
    frontBulkhead.position.set(0, 0, cartLengthZ / 2 - bulkheadThickness - 0.01);
    frontBulkhead.castShadow = true;

    const rearBulkhead = new THREE.Mesh(endBulkheadGeo, infeedYellowMat);
    rearBulkhead.position.set(0, 0, -cartLengthZ / 2 + 0.01);
    rearBulkhead.castShadow = true;
    infeedGroup.add(frontBulkhead, rearBulkhead);

    // B. Nắp chụp ổ bi gối đỡ trục con lăn mạ thép sẫm trên 2 mặt bích đầu vòm
    const bearingHubGeo = new THREE.CylinderGeometry(0.065, 0.065, 0.03, 20);
    bearingHubGeo.rotateX(Math.PI / 2);

    rollerPositionsX.forEach((rx) => {
        // Mặt trước
        const hubF = new THREE.Mesh(bearingHubGeo, darkSteelMat);
        hubF.position.set(rx, rollerCenterY, cartLengthZ / 2 + 0.01);
        infeedGroup.add(hubF);

        // Mặt sau
        const hubR = new THREE.Mesh(bearingHubGeo, darkSteelMat);
        hubR.position.set(rx, rollerCenterY, -cartLengthZ / 2 - 0.01);
        infeedGroup.add(hubR);
    });

    // C. Vách khoang vòm dọc bao quanh 2 bên mỗi cây con lăn (Longitudinal Arched Housing Panels)
    // Hạ thấp vách sườn xuống (chiều cao 10cm, nằm gọn dưới đỉnh vòm, không nhô cao thành tai vuông)
    const flankHeight = 0.10;
    const flankY = tableHeight + flankHeight / 2; // 1.20m, đỉnh vách tại 1.25m (< archPeakY 1.28m)
    const flankGeo = new THREE.BoxGeometry(0.04, flankHeight, housingLength - 0.10);

    rollerPositionsX.forEach((rx) => {
        // Vách ôm sườn trái con lăn
        const flankL = new THREE.Mesh(flankGeo, infeedYellowMat);
        flankL.position.set(rx - archRadius + 0.02, flankY, 0);
        flankL.castShadow = true;

        // Vách ôm sườn phải con lăn
        const flankR = new THREE.Mesh(flankGeo, infeedYellowMat);
        flankR.position.set(rx + archRadius - 0.02, flankY, 0);
        flankR.castShadow = true;

        infeedGroup.add(flankL, flankR);
    });

    // D. Các tấm sàn gân lót đáy liên kết các khoang (Inter-compartment Valley Deck Plates)
    const valleyPlateThickness = 0.03;
    const valleyYPos = valleyY + valleyPlateThickness / 2;
    [-0.865, 0.0, 0.865].forEach((vx) => {
        const vPlateGeo = new THREE.BoxGeometry(0.48, valleyPlateThickness, housingLength - 0.12);
        const vPlate = new THREE.Mesh(vPlateGeo, darkSteelMat);
        vPlate.position.set(vx, valleyYPos, 0);
        vPlate.castShadow = true;
        infeedGroup.add(vPlate);
    });

    // Sàn cánh 2 bên sườn ngoài cùng
    const sidePlateW = 0.32;
    const sidePlateGeo = new THREE.BoxGeometry(sidePlateW, valleyPlateThickness, housingLength - 0.12);
    const sidePlateL = new THREE.Mesh(sidePlateGeo, infeedYellowMat);
    sidePlateL.position.set(-tableWidth / 2 + sidePlateW / 2 + 0.12, valleyYPos, 0);
    const sidePlateR = new THREE.Mesh(sidePlateGeo, infeedYellowMat);
    sidePlateR.position.set(tableWidth / 2 - sidePlateW / 2 - 0.12, valleyYPos, 0);
    infeedGroup.add(sidePlateL, sidePlateR);

    // E. Các gân vòm tăng cứng ngang (Transverse Arched Rib Gussets) đặt cách đều dọc chiều dài
    const ribGeo = new THREE.BoxGeometry(0.04, 0.12, 0.06);
    [-1.8, -0.6, 0.6, 1.8].forEach((rz) => {
        rollerPositionsX.forEach((rx) => {
            const ribL = new THREE.Mesh(ribGeo, frameOrangeMat);
            ribL.position.set(rx - archRadius - 0.01, tableHeight + 0.08, rz);
            const ribR = new THREE.Mesh(ribGeo, frameOrangeMat);
            ribR.position.set(rx + archRadius + 0.01, tableHeight + 0.08, rz);
            infeedGroup.add(ribL, ribR);
        });
    });

    infeedGroup.userData = {
        wheelPivots,
        homeX: xInfeed,
        shaftX: xShaft,
        blackRollers: cartBlackRollers,
    };

    return {
        infeedGroup,
        rollerTopY,
    };
};

