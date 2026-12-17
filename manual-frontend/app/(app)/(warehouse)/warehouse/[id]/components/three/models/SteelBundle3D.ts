import * as THREE from 'three';
import { Tower3DMaterials } from './materials3D';

// Kích thước chuẩn hóa của bó thép / tấm thép (đồng bộ 100% giữa bệ chứa và khu vực chứa hàng)
export const PLATE_WIDTH = 3.62;   // Chiều rộng bó thép chuẩn lọt lòng
export const PLATE_DEPTH = 6.60;   // 6.60m (kéo dài ra để nằm đè chắc chắn lên 4 bệ đỡ chữ V)
export const PLATE_HEIGHT = 0.30;  // 0.30m (độ dày 30cm chuẩn cho kiện phôi thép tấm công nghiệp)

// Viền vát mép kim loại sáng bóng chạy quanh 4 cạnh của mặt đỉnh và mặt đáy tấm thép:
export const RIM_WIDTH = 0.045;    // Bản viền rộng 4.5cm
export const RIM_HEIGHT = 0.008;   // Độ dày gờ nổi viền 8mm

export interface SteelBundleGeometries {
    plateGeo: THREE.BoxGeometry;
    rimFrontRearGeo: THREE.BoxGeometry;
    rimSideGeo: THREE.BoxGeometry;
    sideLayerStripGeo: THREE.BoxGeometry;
    bStrapGeo: THREE.BoxGeometry;
}

export const createSteelBundleGeometries = (): SteelBundleGeometries => {
    return {
        plateGeo: new THREE.BoxGeometry(PLATE_WIDTH, PLATE_HEIGHT, PLATE_DEPTH),
        rimFrontRearGeo: new THREE.BoxGeometry(PLATE_WIDTH, RIM_HEIGHT, RIM_WIDTH),
        rimSideGeo: new THREE.BoxGeometry(RIM_WIDTH, RIM_HEIGHT, PLATE_DEPTH - 2 * RIM_WIDTH),
        sideLayerStripGeo: new THREE.BoxGeometry(0.008, 0.008, PLATE_DEPTH - 0.02),
        bStrapGeo: new THREE.BoxGeometry(PLATE_WIDTH + 0.02, PLATE_HEIGHT + 0.012, 0.045),
    };
};

/**
 * Xây dựng cụm 3D của Bó Thép Tấm (Steel Bundle)
 * Dùng chung đồng bộ 100% cho cả Tấm Thép Chứa Trên Kệ Khay và Tấm Thép Động (transferPlate) trên xe/lifter
 */
export const buildSteelBundleGroup = (
    materials: Tower3DMaterials,
    geos: SteelBundleGeometries,
    name?: string
): THREE.Group => {
    const bundleGroup = new THREE.Group();
    if (name) bundleGroup.name = name;

    const {
        plateGeo,
        rimFrontRearGeo,
        rimSideGeo,
        sideLayerStripGeo,
        bStrapGeo,
    } = geos;

    const {
        bundleMaterials,
        steelBevelRimMat,
        steelLayerStripMat,
        steelStrapMat,
    } = materials;

    // 1. Tấm thép chính (mặt đáy nằm trực tiếp tại y = 0, tiếp xúc đè khít 100% lên bệ đỡ chữ V / con lăn)
    const plateMesh = new THREE.Mesh(plateGeo, bundleMaterials);
    plateMesh.position.set(0, PLATE_HEIGHT / 2, 0);
    plateMesh.castShadow = true;
    plateMesh.receiveShadow = true;
    bundleGroup.add(plateMesh);

    // 2. Khung viền vát cạnh bóng kim loại bo 4 mép trên đỉnh tấm thép
    const topRimY = PLATE_HEIGHT + RIM_HEIGHT / 2;
    const rimFront = new THREE.Mesh(rimFrontRearGeo, steelBevelRimMat);
    rimFront.position.set(0, topRimY, PLATE_DEPTH / 2 - RIM_WIDTH / 2);
    const rimRear = new THREE.Mesh(rimFrontRearGeo, steelBevelRimMat);
    rimRear.position.set(0, topRimY, -PLATE_DEPTH / 2 + RIM_WIDTH / 2);

    const rimLeft = new THREE.Mesh(rimSideGeo, steelBevelRimMat);
    rimLeft.position.set(-PLATE_WIDTH / 2 + RIM_WIDTH / 2, topRimY, 0);
    const rimRight = new THREE.Mesh(rimSideGeo, steelBevelRimMat);
    rimRight.position.set(PLATE_WIDTH / 2 - RIM_WIDTH / 2, topRimY, 0);
    bundleGroup.add(rimFront, rimRear, rimLeft, rimRight);

    // 3. Khung viền vát cạnh bóng kim loại bo 4 mép dưới đáy (tạo đường line highlight tách biệt với con lăn/bệ đỡ)
    const botRimY = RIM_HEIGHT / 2;
    const bRimBotFront = new THREE.Mesh(rimFrontRearGeo, steelBevelRimMat);
    bRimBotFront.position.set(0, botRimY, PLATE_DEPTH / 2 - RIM_WIDTH / 2);
    const bRimBotRear = new THREE.Mesh(rimFrontRearGeo, steelBevelRimMat);
    bRimBotRear.position.set(0, botRimY, -PLATE_DEPTH / 2 + RIM_WIDTH / 2);

    const bRimBotLeft = new THREE.Mesh(rimSideGeo, steelBevelRimMat);
    bRimBotLeft.position.set(-PLATE_WIDTH / 2 + RIM_WIDTH / 2, botRimY, 0);
    const bRimBotRight = new THREE.Mesh(rimSideGeo, steelBevelRimMat);
    bRimBotRight.position.set(PLATE_WIDTH / 2 - RIM_WIDTH / 2, botRimY, 0);
    bundleGroup.add(bRimBotFront, bRimBotRear, bRimBotLeft, bRimBotRight);

    // 4. Các đường nẹp viền chỉ kim loại phân lớp sườn
    [0.33, 0.67].forEach((ratio) => {
        const stripY = PLATE_HEIGHT * ratio;
        const stripL = new THREE.Mesh(sideLayerStripGeo, steelLayerStripMat);
        stripL.position.set(-PLATE_WIDTH / 2 - 0.002, stripY, 0);
        const stripR = new THREE.Mesh(sideLayerStripGeo, steelLayerStripMat);
        stripR.position.set(PLATE_WIDTH / 2 + 0.002, stripY, 0);
        bundleGroup.add(stripL, stripR);
    });

    // 5. 4 đai thép mạ kẽm buộc kiện bó thép
    [-2.40, -0.80, 0.80, 2.40].forEach((sz) => {
        const strap = new THREE.Mesh(bStrapGeo, steelStrapMat);
        strap.position.set(0, PLATE_HEIGHT / 2, sz);
        bundleGroup.add(strap);
    });

    return bundleGroup;
};

