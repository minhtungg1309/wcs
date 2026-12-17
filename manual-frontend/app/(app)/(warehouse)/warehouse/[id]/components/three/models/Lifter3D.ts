import * as THREE from 'three';
import { Tower3DMaterials } from './materials3D';
import { create4ArchedProfileShape, CART_HOUSING_PEAK_Y } from './InfeedCart3D';
import { createRollerAssembly } from './RollerAssembly3D';
import { createWarningBeacon, WarningBeaconInstance } from './WarningBeacon3D';

export interface LifterOptions {
    xShaft: number;
    zCenter: number;
    modCode: string;
    towerHeight: number;
    towerDepth: number;
    tableHeight: number;
    rollerRadius: number;
    rollerCenterY: number;
    rollerPositionsX: number[];
}

export interface LifterResult {
    lifterGroup: THREE.Group;
    suspensionCables: THREE.Mesh[];
    yTopPulley: number;
    warningBeacons: WarningBeaconInstance[];
}

export const buildLifterAndPulleys = (
    options: LifterOptions,
    materials: Tower3DMaterials,
    modGroup: THREE.Group
): LifterResult => {
    const {
        xShaft,
        zCenter,
        modCode,
        towerHeight,
        towerDepth,
        tableHeight,
        rollerRadius,
        rollerCenterY,
        rollerPositionsX,
    } = options;

    const {
        frameOrangeMat,
        darkSteelMat,
        infeedYellowMat,
        infeedSilverMat,
        hazardStripeMat,
        cableSteelMat,
        pulleySheaveMat,
        pulleyRimMat,
    } = materials;

    const lifterGroup = new THREE.Group();
    lifterGroup.name = `LIFTER_${modCode}`;
    lifterGroup.position.set(xShaft, 0, zCenter); // Ban đầu nằm ở đáy tháp
    modGroup.add(lifterGroup);

    const lifterW = 3.66; // Chiều rộng vừa khít khoang thang nâng 3.8m
    const lifterD = 7.15; // Giữ nguyên chiều dài 7.15m
    const lifterFrameH = 0.65; // Khung nâng dày 65cm cực kỳ đầm chắc, hùng hổ

    // 1. Khung chịu lực chính của con Lifter (Dầm hộp thép màu vàng công nghiệp)
    // Chiều dài dầm sườn đặt gọn gàng giữa 2 dầm khóa đầu đuôi lifterEndF và lifterEndB để loại bỏ hoàn toàn giao cắt trùng mặt (Z-fighting)
    const sideBeamLength = lifterD - 0.44; // 6.71m
    const lifterSideBeamGeo = new THREE.BoxGeometry(0.24, lifterFrameH, sideBeamLength);
    const lifterSideL = new THREE.Mesh(lifterSideBeamGeo, infeedYellowMat);
    lifterSideL.position.set(-lifterW / 2 + 0.12, tableHeight - lifterFrameH / 2, 0);
    lifterSideL.castShadow = true;

    const lifterSideR = new THREE.Mesh(lifterSideBeamGeo, infeedYellowMat);
    lifterSideR.position.set(lifterW / 2 - 0.12, tableHeight - lifterFrameH / 2, 0);
    lifterSideR.castShadow = true;

    // Dầm ngang dán decal vằn hổ an toàn CHỈ ở mặt chính diện (+Z và -Z),
    // Các mặt bên cạnh (+X, -X) và trên/dưới dùng sơn vàng infeedYellowMat để loại bỏ 100% hiện tượng moiré/chớp nháy khi nhìn xiên
    const frontBeamMats = [
        infeedYellowMat, // +X: mặt sườn bên phải màu vàng đồng bộ dầm sườn
        infeedYellowMat, // -X: mặt sườn bên trái màu vàng đồng bộ dầm sườn
        infeedYellowMat, // +Y: mặt trên
        infeedYellowMat, // -Y: mặt dưới
        hazardStripeMat, // +Z: mặt chính diện hướng ra ngoài dán vằn hổ an toàn sắc nét
        infeedYellowMat, // -Z: mặt trong quay vào lòng sàn
    ];
    const rearBeamMats = [
        infeedYellowMat, // +X
        infeedYellowMat, // -X
        infeedYellowMat, // +Y
        infeedYellowMat, // -Y
        infeedYellowMat, // +Z: mặt trong
        hazardStripeMat, // -Z: mặt sau chính diện hướng ra ngoài
    ];

    const lifterEndBeamGeo = new THREE.BoxGeometry(lifterW, lifterFrameH, 0.22);
    const lifterEndF = new THREE.Mesh(lifterEndBeamGeo, frontBeamMats);
    lifterEndF.position.set(0, tableHeight - lifterFrameH / 2, lifterD / 2 - 0.11);

    const lifterEndB = new THREE.Mesh(lifterEndBeamGeo, rearBeamMats);
    lifterEndB.position.set(0, tableHeight - lifterFrameH / 2, -lifterD / 2 + 0.11);

    lifterGroup.add(lifterSideL, lifterSideR, lifterEndF, lifterEndB);

    // Cụm mô-tơ điện dẫn động con lăn trên Lifter
    const driveMotorGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.36, 16);
    driveMotorGeo.rotateZ(Math.PI / 2);
    const gearboxGeo = new THREE.BoxGeometry(0.28, 0.24, 0.26);

    const lifterMotor = new THREE.Mesh(driveMotorGeo, darkSteelMat);
    lifterMotor.position.set(0, tableHeight - lifterFrameH / 2, 0);
    const lifterGbox = new THREE.Mesh(gearboxGeo, frameOrangeMat);
    lifterGbox.position.set(0, tableHeight - lifterFrameH / 2, 0.24);
    lifterGroup.add(lifterMotor, lifterGbox);

    // 2. CỤM 4 CON TRƯỢT DẪN HƯỚNG ÔM KHÍT 4 CỘT TRỤ
    const guideCarriageGeo = new THREE.BoxGeometry(0.18, 0.55, 0.18);
    const colOffsetX = 2.10;
    const colOuterZ = towerDepth / 2 + 0.27; // +4.02m (Mặt ngoài cột sắt)

    const shaftCornerCols = [
        { x: -colOffsetX, z: colOuterZ, isFront: true, isLeft: true },   // Cột trước - trái
        { x: colOffsetX, z: colOuterZ, isFront: true, isLeft: false },   // Cột trước - phải
        { x: -colOffsetX, z: -colOuterZ, isFront: false, isLeft: true }, // Cột sau - trái
        { x: colOffsetX, z: -colOuterZ, isFront: false, isLeft: false }, // Cột sau - phải
    ];

    shaftCornerCols.forEach(cPos => {
        const guideCarriage = new THREE.Mesh(guideCarriageGeo, darkSteelMat);
        guideCarriage.position.set(
            cPos.isLeft ? -lifterW / 2 + 0.12 : lifterW / 2 - 0.12,
            tableHeight,
            cPos.isFront ? lifterD / 2 - 0.12 : -lifterD / 2 + 0.12
        );
        guideCarriage.castShadow = true;
        lifterGroup.add(guideCarriage);
    });

    // 3. HAI THANH DÀI RA CỦA LIFTER CHỨA DÂY RÒNG RỌC CHẠY (Cantilever Extension Arms on Lifter)
    // Thiết kế chính xác theo nét vẽ màu đỏ trên ảnh: 2 thanh vươn dài ra phía trước (và 2 thanh phía sau),
    // kết hợp thanh giằng ngang to khỏe liên kết giữa 2 thanh, tạo điểm neo cáp mạnh mẽ
    const outriggerLugY = 0.52; // Cao độ tai móc cáp
    const hoistXOffsets = [-0.95, 0.95]; // Vị trí 2 dây ròng rọc cân đối trong lòng khoang
    const cableHangZ = towerDepth / 2; // +3.75m (chuẩn thẳng đứng theo phương dầm ngang đỉnh)

    const cantileverArmGeo = new THREE.BoxGeometry(0.26, 0.22, 0.45);
    const heavyShackleGeo = new THREE.CylinderGeometry(0.08, 0.08, 0.14, 16);
    heavyShackleGeo.rotateX(Math.PI / 2);
    const turnbuckleGeo = new THREE.CylinderGeometry(0.05, 0.05, 0.26, 12);
    const tieBeamGeo = new THREE.BoxGeometry(1.90 + 0.26, 0.16, 0.14); // Thanh giằng ngang nối 2 thanh dài ra

    [
        { zSign: 1, isFront: true },
        { zSign: -1, isFront: false },
    ].forEach(({ zSign }) => {
        const targetZ = zSign * cableHangZ;
        const armCenterZ = zSign * (cableHangZ - 0.10);

        hoistXOffsets.forEach(hx => {
            // Thanh dầm công-xôn vươn dài ra một tí từ Lifter
            const arm = new THREE.Mesh(cantileverArmGeo, frameOrangeMat);
            arm.position.set(hx, outriggerLugY, armCenterZ);
            arm.castShadow = true;

            // Tai móc cáp mạ crom / thép chịu lực cỡ lớn
            const shackle = new THREE.Mesh(heavyShackleGeo, infeedSilverMat);
            shackle.position.set(hx, outriggerLugY + 0.14, targetZ);

            // Tăng đơ căng cáp công nghiệp tải nặng
            const turnbuckle = new THREE.Mesh(turnbuckleGeo, infeedSilverMat);
            turnbuckle.position.set(hx, outriggerLugY + 0.28, targetZ);

            lifterGroup.add(arm, shackle, turnbuckle);
        });

        // Thanh giằng ngang nối liền 2 thanh vươn dài ra (như nét vẽ màu đỏ nối 2 đầu móc trên ảnh)
        const tieBeam = new THREE.Mesh(tieBeamGeo, frameOrangeMat);
        tieBeam.position.set(0, outriggerLugY, targetZ);
        tieBeam.castShadow = true;
        lifterGroup.add(tieBeam);
    });

    // 4. HỆ THỐNG ĐÚNG 4 THANH CON LĂN MÀU ĐEN CỠ LỚN TRÊN SÀN LIFTER
    // Tích hợp gân chỉ báo xoay 3D, bánh đĩa xích 12 răng cưa và chốt quay spinner trực quan
    const lifterBlackRollers: THREE.Group[] = [];
    const rollerLengthLifter = lifterD - 0.40; // 6.75m

    rollerPositionsX.forEach((rx) => {
        const { rollerGroup, stationaryGroup } = createRollerAssembly(
            {
                radius: rollerRadius,
                length: rollerLengthLifter,
                x: rx,
                y: rollerCenterY,
            },
            materials
        );
        lifterGroup.add(rollerGroup, stationaryGroup);
        lifterBlackRollers.push(rollerGroup);
    });
    lifterGroup.userData.blackRollers = lifterBlackRollers;

    // 4B. HỆ THỐNG KHOANG VÒM BAO QUANH 4 CÂY CON LĂN TRÊN SÀN LIFTER
    const housingLengthLifter = rollerLengthLifter;
    const archRadius = 0.19;
    const archPeakY = CART_HOUSING_PEAK_Y; // 1.28m (hạ thấp khoang ngang tâm trục con lăn)
    const valleyY = tableHeight + 0.015;
    const bulkheadThickness = 0.06;

    // Mặt bích vòm trước và sau sàn Lifter
    const archedEndShapeLifter = create4ArchedProfileShape(
        rollerPositionsX,
        tableHeight,
        archPeakY,
        valleyY,
        lifterW - 0.10,
        archRadius
    );

    const endBulkheadGeoLifter = new THREE.ExtrudeGeometry(archedEndShapeLifter, {
        depth: bulkheadThickness,
        bevelEnabled: true,
        bevelThickness: 0.008,
        bevelSize: 0.008,
        bevelSegments: 2,
    });

    const frontBulkheadLifter = new THREE.Mesh(endBulkheadGeoLifter, infeedYellowMat);
    frontBulkheadLifter.position.set(0, 0, lifterD / 2 - bulkheadThickness - 0.01);
    frontBulkheadLifter.castShadow = true;

    const rearBulkheadLifter = new THREE.Mesh(endBulkheadGeoLifter, infeedYellowMat);
    rearBulkheadLifter.position.set(0, 0, -lifterD / 2 + 0.01);
    rearBulkheadLifter.castShadow = true;
    lifterGroup.add(frontBulkheadLifter, rearBulkheadLifter);

    // Vách khoang vòm dọc bao quanh 2 bên mỗi cây con lăn trên Lifter (hạ thấp xuống không nhô cao thành tai)
    const flankHeight = 0.10;
    const flankY = tableHeight + flankHeight / 2;
    const flankGeoLifter = new THREE.BoxGeometry(0.04, flankHeight, housingLengthLifter - 0.10);

    rollerPositionsX.forEach((rx) => {
        const flankL = new THREE.Mesh(flankGeoLifter, infeedYellowMat);
        flankL.position.set(rx - archRadius + 0.02, flankY, 0);
        flankL.castShadow = true;

        const flankR = new THREE.Mesh(flankGeoLifter, infeedYellowMat);
        flankR.position.set(rx + archRadius - 0.02, flankY, 0);
        flankR.castShadow = true;

        lifterGroup.add(flankL, flankR);
    });

    // Sàn gân lót đáy các thung lũng liên kết giữa các khoang trên Lifter
    const valleyPlateThickness = 0.03;
    const valleyYPos = valleyY + valleyPlateThickness / 2;
    [-0.865, 0.0, 0.865].forEach((vx) => {
        const vPlateGeo = new THREE.BoxGeometry(0.48, valleyPlateThickness, housingLengthLifter - 0.12);
        const vPlate = new THREE.Mesh(vPlateGeo, darkSteelMat);
        vPlate.position.set(vx, valleyYPos, 0);
        vPlate.castShadow = true;
        lifterGroup.add(vPlate);
    });

    // 5. HỆ THỐNG CỤM RÒNG RỌC NẰM TRÊN THANH NGANG ĐỈNH THÁP & DÂY CÁP TO KHỎE
    // Chuẩn xác theo ảnh: 2 ròng rọc gắn trên dầm ngang đỉnh, nối với trục tời, dây cáp to bản thả thẳng đứng xuống
    const yTopPulley = towerHeight + 0.18; // Cao độ tâm ròng rọc trên thanh ngang

    // Bánh ròng rọc cỡ lớn (đường kính 640mm, to khỏe, nhìn mạnh mẽ)
    const pulleyRadius = 0.32;
    const pulleySheaveGeo = new THREE.CylinderGeometry(pulleyRadius, pulleyRadius, 0.16, 32);
    pulleySheaveGeo.rotateX(Math.PI / 2);
    const pulleyRimGeo = new THREE.CylinderGeometry(pulleyRadius + 0.035, pulleyRadius + 0.035, 0.08, 32);
    pulleyRimGeo.rotateX(Math.PI / 2);
    const pulleyHubCapGeo = new THREE.CylinderGeometry(0.09, 0.09, 0.20, 16);
    pulleyHubCapGeo.rotateX(Math.PI / 2);

    // Gá đỡ bản mã chữ U kẹp bánh ròng rọc
    const sheaveClevisGeo = new THREE.BoxGeometry(0.32, 0.52, 0.26);

    // Dầm đỡ cụm ròng rọc nằm trên thanh ngang (to khỏe, bề thế)
    const hoistGirderGeo = new THREE.BoxGeometry(2.60, 0.34, 0.30);

    // Trục tang cuốn cáp & mô-tơ tời điện trung tâm (nối 2 ròng rọc theo nét vẽ của người dùng)
    const winchDrumGeo = new THREE.CylinderGeometry(0.18, 0.18, 1.05, 24);
    winchDrumGeo.rotateZ(Math.PI / 2);
    const hoistMotorGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.48, 16);
    hoistMotorGeo.rotateZ(Math.PI / 2);
    const hoistGboxGeo = new THREE.BoxGeometry(0.38, 0.35, 0.34);

    // Dây cáp ròng rọc to bản (bán kính 0.08m = đường kính 160mm, to khỏe, nhìn mạnh mẽ)
    const cableRadius = 0.08;
    const cableGeo = new THREE.CylinderGeometry(cableRadius, cableRadius, 1.0, 20);
    const suspensionCables: THREE.Mesh[] = [];
    const warningBeacons: WarningBeaconInstance[] = [];

    [
        { zSign: 1, isFront: true },
        { zSign: -1, isFront: false },
    ].forEach(({ zSign, isFront }) => {
        const beamWorldZ = zCenter + zSign * cableHangZ; // +3.75m hoặc -3.75m (trên dầm ngang)

        // Dầm thép to đỡ cụm ròng rọc gá trên thanh ngang
        const hoistGirder = new THREE.Mesh(hoistGirderGeo, frameOrangeMat);
        hoistGirder.position.set(xShaft, yTopPulley, beamWorldZ);
        hoistGirder.castShadow = true;
        modGroup.add(hoistGirder);

        // Tang cuốn cáp kết nối giữa 2 ròng rọc (như nét vẽ đỏ trên dầm đỉnh của user)
        const winchDrum = new THREE.Mesh(winchDrumGeo, darkSteelMat);
        winchDrum.position.set(xShaft, yTopPulley, beamWorldZ);
        const hoistMotor = new THREE.Mesh(hoistMotorGeo, darkSteelMat);
        hoistMotor.position.set(xShaft - 0.28, yTopPulley + 0.22, beamWorldZ);

        // Hộp số màu vàng/cam trên dầm đỉnh ("cục màu vàng á")
        const hoistGbox = new THREE.Mesh(hoistGboxGeo, frameOrangeMat);
        hoistGbox.position.set(xShaft + 0.28, yTopPulley + 0.22, beamWorldZ);
        modGroup.add(winchDrum, hoistMotor, hoistGbox);

        // 2 Chuông / Đèn cảnh báo nhấp nháy cỡ lớn 2 bên (trước và sau) nằm ngay trên đỉnh "cục màu vàng" (hoistGbox)
        // Chuẩn xác 100% theo ảnh 2 người dùng đã khoanh vùng và yêu cầu
        const beaconX = xShaft + 0.28;
        const beaconYBase = yTopPulley + 0.22 + 0.35 / 2; // Tọa lạc trực tiếp trên mặt đỉnh của hộp số màu vàng
        const beaconInstance = createWarningBeacon(
            {
                x: beaconX,
                yBase: beaconYBase,
                z: beamWorldZ,
                modCode,
                isFront,
            },
            materials
        );
        modGroup.add(beaconInstance.beaconGroup);
        warningBeacons.push(beaconInstance);

        // 2 Bánh ròng rọc trên thanh ngang & 2 Dây cáp kéo
        hoistXOffsets.forEach(hx => {
            const pulleyWorldX = xShaft + hx;

            // Gá kẹp ròng rọc
            const clevis = new THREE.Mesh(sheaveClevisGeo, frameOrangeMat);
            clevis.position.set(pulleyWorldX, yTopPulley, beamWorldZ);
            clevis.castShadow = true;

            // Bánh ròng rọc thép chịu tải
            const sheave = new THREE.Mesh(pulleySheaveGeo, pulleySheaveMat);
            sheave.position.set(pulleyWorldX, yTopPulley, beamWorldZ);
            sheave.castShadow = true;

            const sheaveRim = new THREE.Mesh(pulleyRimGeo, pulleyRimMat);
            sheaveRim.position.set(pulleyWorldX, yTopPulley, beamWorldZ);

            const hubCap = new THREE.Mesh(pulleyHubCapGeo, infeedSilverMat);
            hubCap.position.set(pulleyWorldX, yTopPulley, beamWorldZ);

            modGroup.add(clevis, sheave, sheaveRim, hubCap);

            // Dây cáp ròng rọc to bản thả thẳng đứng xuống Lifter
            const cable = new THREE.Mesh(cableGeo, cableSteelMat);
            const initialLen = yTopPulley - (outriggerLugY + 0.28);
            cable.scale.set(1, initialLen, 1);
            cable.position.set(pulleyWorldX, (yTopPulley + outriggerLugY + 0.28) / 2, beamWorldZ);
            cable.castShadow = true;
            modGroup.add(cable);

            suspensionCables.push(cable);
        });
    });

    return {
        lifterGroup,
        suspensionCables,
        yTopPulley,
        warningBeacons,
    };
};

