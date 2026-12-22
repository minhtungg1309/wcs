import * as THREE from 'three';
import { Tower3DMaterials } from './materials3D';

export interface HeavyRailGeometries {
    solePlateGeo: THREE.BoxGeometry;
    railWebGeo: THREE.BoxGeometry;
    railHeadGeo: THREE.BoxGeometry;
    clampGeo: THREE.BoxGeometry;
    clampBoltGeo: THREE.BoxGeometry;
    bumperGeo: THREE.BoxGeometry;
    bumperPadGeo: THREE.BoxGeometry;
}

export const createHeavyRailGeometries = (railTotalWidth: number): HeavyRailGeometries => {
    return {
        solePlateGeo: new THREE.BoxGeometry(railTotalWidth, 0.045, 0.46), // Đế bản mã thép dày 4.5cm, rộng 46cm
        railWebGeo: new THREE.BoxGeometry(railTotalWidth, 0.16, 0.14),    // Thân ray dày 14cm, cao 16cm
        railHeadGeo: new THREE.BoxGeometry(railTotalWidth, 0.065, 0.13),  // Đỉnh mặt lăn bánh xe rộng 13cm, dày 6.5cm
        clampGeo: new THREE.BoxGeometry(0.18, 0.06, 0.52),               // Ngàm kẹp ray đúc lớn
        clampBoltGeo: new THREE.BoxGeometry(0.04, 0.04, 0.04),            // Bu-lông neo móng cỡ lớn M36
        bumperGeo: new THREE.BoxGeometry(0.35, 0.35, 0.35),               // Cục chặn an toàn giảm chấn lớn
        bumperPadGeo: new THREE.BoxGeometry(0.08, 0.22, 0.22),            // Đệm cao su giảm chấn
    };
};

/**
 * Xây dựng 1 đường ray cẩu trục công nghiệp siêu trường siêu trọng
 */
export const buildHeavyRail = (
    zPos: number,
    railCenterX: number,
    railXMin: number,
    railXMax: number,
    geos: HeavyRailGeometries,
    materials: Tower3DMaterials
): THREE.Group => {
    const railGroup = new THREE.Group();
    const {
        solePlateGeo,
        railWebGeo,
        railHeadGeo,
        clampGeo,
        clampBoltGeo,
        bumperGeo,
        bumperPadGeo,
    } = geos;

    const {
        railSoleMat,
        railSteelMat,
        railHeadMat,
        clampMat,
        infeedSilverMat,
        bumperMat,
        darkSteelMat,
    } = materials;

    // 1. Bản mã đế ray liên tục trên mặt sàn (y = 0.0225)
    const sole = new THREE.Mesh(solePlateGeo, railSoleMat);
    sole.position.set(railCenterX, 0.0225, zPos);
    sole.receiveShadow = true;
    railGroup.add(sole);

    // 2. Thân ray thép chịu tải siêu nặng (y = 0.045 + 0.08 = 0.125)
    const web = new THREE.Mesh(railWebGeo, railSteelMat);
    web.position.set(railCenterX, 0.125, zPos);
    web.castShadow = true;
    web.receiveShadow = true;
    railGroup.add(web);

    // 3. Mặt lăn bánh xe trên đỉnh ray (sáng bóng kim loại, y = 0.2375, đỉnh ở y = 0.27)
    const head = new THREE.Mesh(railHeadGeo, railHeadMat);
    head.position.set(railCenterX, 0.2375, zPos);
    head.castShadow = true;
    railGroup.add(head);

    // 4. Các móc kẹp chân ray và bu-lông sàn bố trí đều đặn mỗi 1.6m
    for (let cx = railXMin + 0.8; cx <= railXMax - 0.8; cx += 1.6) {
        const clamp = new THREE.Mesh(clampGeo, clampMat);
        clamp.position.set(cx, 0.035, zPos);
        railGroup.add(clamp);

        const boltF = new THREE.Mesh(clampBoltGeo, infeedSilverMat);
        boltF.position.set(cx, 0.075, zPos + 0.18);
        const boltR = new THREE.Mesh(clampBoltGeo, infeedSilverMat);
        boltR.position.set(cx, 0.075, zPos - 0.18);
        railGroup.add(boltF, boltR);
    }

    // 5. Cục chặn an toàn cơ khí (End Buffers) tại 2 đầu ray
    const bumpLeft = new THREE.Mesh(bumperGeo, bumperMat);
    bumpLeft.position.set(railXMin + 0.18, 0.18, zPos);
    const padLeft = new THREE.Mesh(bumperPadGeo, darkSteelMat);
    padLeft.position.set(railXMin + 0.36, 0.18, zPos);

    const bumpRight = new THREE.Mesh(bumperGeo, bumperMat);
    bumpRight.position.set(railXMax - 0.18, 0.18, zPos);
    const padRight = new THREE.Mesh(bumperPadGeo, darkSteelMat);
    padRight.position.set(railXMax - 0.36, 0.18, zPos);

    railGroup.add(bumpLeft, padLeft, bumpRight, padRight);

    return railGroup;
};

