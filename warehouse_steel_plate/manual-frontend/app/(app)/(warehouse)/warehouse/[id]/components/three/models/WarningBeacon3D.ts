import * as THREE from 'three';
import { Tower3DMaterials } from './materials3D';

export interface WarningBeaconOptions {
    x: number;
    yBase: number;
    z: number;
    modCode: string;
    isFront: boolean;
}

export interface WarningBeaconInstance {
    beaconGroup: THREE.Group;
    lensMesh: THREE.Mesh;
    light: THREE.PointLight;
    glowSprite: THREE.Sprite;
    update: (isActive: boolean, timeSec: number) => void;
}

// Hàm tạo texture vầng hào quang phát sáng tỏa rộng 3D (tương tự GantryCrane bên minitor/3d)
function createBeaconGlowTexture(): THREE.CanvasTexture {
    if (typeof document === 'undefined') return new THREE.Texture() as THREE.CanvasTexture;
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (ctx) {
        const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
        gradient.addColorStop(0, '#ffffff');    // Tâm trắng sáng chói
        gradient.addColorStop(0.2, '#ff1a35');  // Đỏ tươi rực rỡ
        gradient.addColorStop(0.55, '#dc2626'); // Đỏ cảnh báo công nghiệp
        gradient.addColorStop(0.85, 'rgba(220, 38, 38, 0.45)');
        gradient.addColorStop(1, 'rgba(220, 38, 38, 0)');
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, 128, 128);
    }
    const texture = new THREE.CanvasTexture(canvas);
    return texture;
}

let sharedGlowTexture: THREE.CanvasTexture | null = null;

/**
 * Cụm Đèn Còi Báo Động Công Nghiệp Cỡ Lớn (Heavy Industrial Strobe Beacon):
 * Thiết kế to, bề thế và phát sáng rực rỡ kèm vầng hào quang 3D giống hệt minitor/3d:
 * 1. Chân đế thép bắt 4 bu-lông mạ kẽm
 * 2. Còi loa âm thanh thoát rãnh
 * 3. Chao đèn vòm cỡ lớn phát quang (Large Strobe Dome Lens)
 * 4. Lõi đèn LED Xenon Strobe phát quang đỏ cực mạnh (emissiveIntensity = 8.5)
 * 5. Lồng nan thép và vành bảo vệ mạ kẽm
 * 6. Nguồn sáng PointLight lan tỏa màu đỏ (công suất mạnh 35.0)
 * 7. Vầng hào quang Sprite phát quang tỏa rộng 3D (Glow Sprite AdditiveBlending)
 */
export const createWarningBeacon = (
    options: WarningBeaconOptions,
    materials: Tower3DMaterials
): WarningBeaconInstance => {
    const { x, yBase, z, modCode, isFront } = options;

    if (!sharedGlowTexture) {
        sharedGlowTexture = createBeaconGlowTexture();
    }

    const beaconGroup = new THREE.Group();
    beaconGroup.name = `WARNING_BEACON_${modCode}_${isFront ? 'FRONT' : 'REAR'}`;
    beaconGroup.position.set(x, yBase, z);

    // 1. Chân đế thép hình nón dập gân (Industrial Flanged Mounting Base - to bản, vững chãi)
    const baseRadiusTop = 0.14;
    const baseRadiusBottom = 0.16;
    const basePlateH = 0.05;
    const basePlateGeo = new THREE.CylinderGeometry(baseRadiusTop, baseRadiusBottom, basePlateH, 24);
    const basePlate = new THREE.Mesh(basePlateGeo, materials.darkSteelMat);
    basePlate.position.y = basePlateH / 2;
    basePlate.castShadow = true;
    beaconGroup.add(basePlate);

    // 4 Bu-lông gắn chân đế mạ kẽm
    const boltGeo = new THREE.CylinderGeometry(0.016, 0.016, 0.03, 8);
    [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2].forEach((ang) => {
        const bolt = new THREE.Mesh(boltGeo, materials.infeedSilverMat);
        bolt.position.set(Math.cos(ang) * 0.135, basePlateH + 0.005, Math.sin(ang) * 0.135);
        beaconGroup.add(bolt);
    });

    // 2. Thân loa còi báo động (Siren Sounder / Speaker Horn)
    const sounderH = 0.08;
    const sounderGeo = new THREE.CylinderGeometry(0.11, 0.125, sounderH, 24);
    const sounder = new THREE.Mesh(sounderGeo, materials.darkSteelMat);
    sounder.position.y = basePlateH + sounderH / 2;
    sounder.castShadow = true;
    beaconGroup.add(sounder);

    // Vành rãnh thoát âm loa còi
    const soundRimGeo = new THREE.TorusGeometry(0.12, 0.012, 8, 24);
    soundRimGeo.rotateX(Math.PI / 2);
    const soundRim = new THREE.Mesh(soundRimGeo, materials.infeedSilverMat);
    soundRim.position.y = basePlateH + sounderH - 0.01;
    beaconGroup.add(soundRim);

    // 3. Chao đèn báo nhấp nháy phát quang cỡ lớn (Large Flashing Strobe Beacon Dome)
    const domeMountY = basePlateH + sounderH; // 0.13m
    const domeRadius = 0.115; // Đèn to rõ, oai vệ
    const domeCylinderH = 0.22;
    const domeGeo = new THREE.CylinderGeometry(domeRadius, domeRadius, domeCylinderH, 24);
    const domeCapGeo = new THREE.SphereGeometry(domeRadius, 24, 16, 0, Math.PI * 2, 0, Math.PI / 2);

    // Vật liệu chao đèn phát quang nhấp nháy công nghiệp
    const lensMat = new THREE.MeshStandardMaterial({
        color: 0x440808, // Ban đầu tắt: màu đỏ sẫm tối
        emissive: 0xff1122,
        emissiveIntensity: 0.0,
        roughness: 0.12,
        metalness: 0.10,
        transparent: true,
        opacity: 0.88,
    });

    const domeCylinder = new THREE.Mesh(domeGeo, lensMat);
    domeCylinder.position.y = domeMountY + domeCylinderH / 2;
    domeCylinder.castShadow = true;

    const domeCap = new THREE.Mesh(domeCapGeo, lensMat);
    domeCap.position.y = domeMountY + domeCylinderH;
    domeCap.castShadow = true;

    beaconGroup.add(domeCylinder, domeCap);

    // Lõi đèn LED Xenon Strobe phát quang cực mạnh bên trong (giống bulbMat trong minitor/3d)
    const bulbMat = new THREE.MeshStandardMaterial({
        color: 0xff0000,
        emissive: 0xff1122,
        emissiveIntensity: 0.0,
        roughness: 0.15,
        metalness: 0.1,
    });
    const bulbGeo = new THREE.CylinderGeometry(0.065, 0.065, 0.18, 18);
    const bulbMesh = new THREE.Mesh(bulbGeo, bulbMat);
    bulbMesh.position.y = domeMountY + 0.10;
    beaconGroup.add(bulbMesh);

    // 4. Lồng nan thép và vành đai bảo vệ chống va chạm
    const wireMat = materials.infeedSilverMat;
    const guardRibGeo = new THREE.CylinderGeometry(0.010, 0.010, domeCylinderH + domeRadius + 0.04, 10);
    const guardRadius = domeRadius + 0.022;

    for (let bi = 0; bi < 4; bi++) {
        const barAngle = (bi * Math.PI) / 2;
        const barMesh = new THREE.Mesh(guardRibGeo, wireMat);
        barMesh.position.set(
            Math.cos(barAngle) * guardRadius,
            domeMountY + (domeCylinderH + domeRadius + 0.04) / 2,
            Math.sin(barAngle) * guardRadius
        );
        beaconGroup.add(barMesh);
    }

    const guardRingGeo = new THREE.TorusGeometry(guardRadius, 0.010, 8, 24);
    guardRingGeo.rotateX(Math.PI / 2);
    const guardRingMid = new THREE.Mesh(guardRingGeo, wireMat);
    guardRingMid.position.y = domeMountY + domeCylinderH * 0.6;
    const guardRingTop = new THREE.Mesh(guardRingGeo, wireMat);
    guardRingTop.position.y = domeMountY + domeCylinderH + domeRadius * 0.7;
    beaconGroup.add(guardRingMid, guardRingTop);

    // 5. Nguồn sáng PointLight lan tỏa cực mạnh màu đỏ (như bên minitor/3d)
    const light = new THREE.PointLight(0xff1122, 0, 38, 1.3);
    light.position.y = domeMountY + domeCylinderH / 2;
    beaconGroup.add(light);

    // 6. Vầng hào quang Sprite phát quang tỏa rộng 3D (Glow Sprite AdditiveBlending chuẩn minitor/3d)
    const glowMat = new THREE.SpriteMaterial({
        map: sharedGlowTexture,
        color: 0xff2222,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
    });
    const glowSprite = new THREE.Sprite(glowMat);
    glowSprite.scale.set(5.5, 5.5, 1);
    glowSprite.position.set(0, domeMountY + domeCylinderH / 2, 0);
    glowSprite.visible = false;
    beaconGroup.add(glowSprite);

    // Hàm cập nhật trạng thái nhấp nháy đồng bộ
    const update = (isActive: boolean, timeSec: number) => {
        if (!isActive) {
            // TẮT hoàn toàn
            lensMat.emissiveIntensity = 0.0;
            lensMat.color.setHex(0x440808);
            bulbMat.emissiveIntensity = 0.0;
            light.intensity = 0.0;
            glowSprite.visible = false;
            glowMat.opacity = 0.0;
            return;
        }

        // BẬT NHẤP NHÁY: Chu kỳ chớp nháy cảnh báo công nghiệp rõ nét (tần số ~2.2 Hz)
        const flashPhase = Math.sin(timeSec * 14);
        const isFlashOn = flashPhase > 0.05;

        if (isFlashOn) {
            // Pha sáng rực: Phát sáng đỏ công nghiệp rực rỡ như minitor/3d
            bulbMat.emissiveIntensity = 8.5;
            lensMat.emissiveIntensity = 4.8;
            lensMat.color.setHex(0xff3b30);
            light.intensity = 12.0;
            glowSprite.visible = true;
            glowMat.opacity = 0.95;
            glowSprite.scale.set(3.2, 3.2, 1);
        } else {
            // Pha ngắt nhịp giữa các lần chớp: Tắt tối hoàn toàn
            bulbMat.emissiveIntensity = 0.0;
            lensMat.emissiveIntensity = 0.0;
            lensMat.color.setHex(0x440808);
            light.intensity = 0.0;
            glowSprite.visible = false;
            glowMat.opacity = 0.0;
        }
    };

    return {
        beaconGroup,
        lensMesh: domeCylinder,
        light,
        glowSprite,
        update,
    };
};
