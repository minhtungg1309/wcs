import * as THREE from 'three';

// Hàm tạo Texture biển hiệu "TOWER" trên đỉnh dầm tháp (chuẩn thiết kế LogiTower thực tế trong ảnh)
export const createTowerSignTexture = (text: string = 'TOWER'): THREE.CanvasTexture | null => {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 160;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // Nền trắng tinh khiết
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 512, 160);

    // Viền kim loại dập nổi
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, 504, 152);

    // Dải cam công nghiệp trên đỉnh biển
    ctx.fillStyle = '#eb7f23';
    ctx.fillRect(0, 0, 512, 14);

    // Dòng chữ TOWER / Module Name màu xanh than / đen đậm
    ctx.font = 'bold 72px sans-serif';
    ctx.fillStyle = '#0f172a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 256, 92);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
};

// Hàm tạo Texture sơn vằn hổ vàng-đen phản quang an toàn công nghiệp (OSHA/ISO Hazard Chevron Stripes)
export const createHazardStripeTexture = (): THREE.CanvasTexture | null => {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#f59e0b'; // Màu vàng công nghiệp
    ctx.fillRect(0, 0, 512, 128);
    ctx.fillStyle = '#0f172a'; // Sọc đen than an toàn
    const stripeW = 56;
    for (let x = -128; x < 512 + 128; x += stripeW * 2) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x + stripeW, 0);
        ctx.lineTo(x + stripeW - 64, 128);
        ctx.lineTo(x - 64, 128);
        ctx.closePath();
        ctx.fill();
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(4, 1);
    texture.generateMipmaps = true;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.anisotropy = 8;
    return texture;
};

// Hàm tạo Texture xoắn ốc công nghiệp tương phản cao cho con lăn (để thấy rõ con lăn xoay khi chạy mô phỏng)
export const createRollerTexture = (): THREE.CanvasTexture | null => {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // Nền thép đen than công nghiệp
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, 512, 512);

    // Vẽ các dải sọc xoắn ốc chéo màu vàng an toàn (#facc15) và viền trắng phản quang siêu nổi bật
    const stripeWidth = 80;
    const step = 160;
    for (let x = -512; x < 1024; x += step) {
        // Dải màu vàng tươi phản quang (Safety High-Vis Yellow)
        ctx.fillStyle = '#facc15';
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x + stripeWidth, 0);
        ctx.lineTo(x + stripeWidth + 256, 512);
        ctx.lineTo(x + 256, 512);
        ctx.closePath();
        ctx.fill();

        // Đường chỉ viền trắng kim loại sáng bóng phản quang
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(x + stripeWidth, 0);
        ctx.lineTo(x + stripeWidth + 256, 512);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x + 256, 512);
        ctx.stroke();

        // Vạch điểm nhấn màu cam công nghiệp ở giữa dải vàng
        ctx.fillStyle = '#ea580c';
        ctx.beginPath();
        ctx.moveTo(x + stripeWidth / 2 - 8, 0);
        ctx.lineTo(x + stripeWidth / 2 + 8, 0);
        ctx.lineTo(x + stripeWidth / 2 + 8 + 256, 512);
        ctx.lineTo(x + stripeWidth / 2 - 8 + 256, 512);
        ctx.closePath();
        ctx.fill();
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(2, 6);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
};

// Hàm tạo Texture mặt chốt xoay 4 cánh quạt (Spinner / Cross Hub) ở hai đầu con lăn
export const createRollerEndSpinnerTexture = (): THREE.CanvasTexture | null => {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const cx = 128;
    const cy = 128;
    const r = 120;

    // Nền đen than
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    // 4 nan quạt tương phản (2 nan vàng #facc15, 2 nan đen #0f172a)
    for (let i = 0; i < 4; i++) {
        if (i % 2 === 0) {
            ctx.fillStyle = '#facc15';
            ctx.beginPath();
            ctx.moveTo(cx, cy);
            ctx.arc(cx, cy, r - 8, (i * Math.PI) / 2, ((i + 1) * Math.PI) / 2);
            ctx.closePath();
            ctx.fill();
        }
    }

    // Viền kim loại ngoài
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(cx, cy, r - 5, 0, Math.PI * 2);
    ctx.stroke();

    // Chốt bu-lông trung tâm mạ kẽm
    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.arc(cx, cy, 32, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 5;
    ctx.stroke();

    // Đầu tán ốc lục giác trung tâm
    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    for (let a = 0; a < 6; a++) {
        const ang = (a * Math.PI) / 3;
        const px = cx + Math.cos(ang) * 16;
        const py = cy + Math.sin(ang) * 16;
        if (a === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
};

export interface Tower3DMaterials {
    createdTextures: THREE.CanvasTexture[];
    frameOrangeMat: THREE.MeshStandardMaterial;
    darkSteelMat: THREE.MeshStandardMaterial;
    trayDeckMat: THREE.MeshStandardMaterial;
    trayRimMat: THREE.MeshStandardMaterial;
    trayFrontLipMat: THREE.MeshStandardMaterial;
    bundleGreenMat: THREE.MeshStandardMaterial;
    bundleBlueMat: THREE.MeshStandardMaterial;
    infeedYellowMat: THREE.MeshStandardMaterial;
    infeedSilverMat: THREE.MeshStandardMaterial;
    infeedRollerMat: THREE.MeshStandardMaterial;
    railSteelMat: THREE.MeshStandardMaterial;
    railHeadMat: THREE.MeshStandardMaterial;
    railSoleMat: THREE.MeshStandardMaterial;
    clampMat: THREE.MeshStandardMaterial;
    bumperMat: THREE.MeshStandardMaterial;
    steelPlateMat: THREE.MeshStandardMaterial;
    steelPlateTopMat: THREE.MeshStandardMaterial;
    steelBevelRimMat: THREE.MeshStandardMaterial;
    steelLayerStripMat: THREE.MeshStandardMaterial;
    steelStrapMat: THREE.MeshStandardMaterial;
    blackRollerMat: THREE.MeshStandardMaterial;
    rollerEndSpinnerMat: THREE.MeshStandardMaterial;
    cableSteelMat: THREE.MeshStandardMaterial;
    pulleySheaveMat: THREE.MeshStandardMaterial;
    pulleyRimMat: THREE.MeshStandardMaterial;
    hazardStripeMat: THREE.MeshStandardMaterial;
    bracingMat: THREE.MeshStandardMaterial;
    yellowBracketMat: THREE.MeshStandardMaterial;
    bracketSlotMat: THREE.MeshStandardMaterial;
    bundleMaterials: THREE.Material[];
}

export const initTower3DMaterials = (): Tower3DMaterials => {
    const createdTextures: THREE.CanvasTexture[] = [];
    const hazardTexture = createHazardStripeTexture();
    if (hazardTexture) createdTextures.push(hazardTexture);

    const hazardStripeMat = hazardTexture
        ? new THREE.MeshStandardMaterial({ map: hazardTexture, roughness: 0.35, metalness: 0.30 })
        : new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.4, metalness: 0.3 });

    const frameOrangeMat = new THREE.MeshStandardMaterial({
        color: 0xeb7f23, // Vibrant Industrial Orange chuẩn ảnh thật
        roughness: 0.32,
        metalness: 0.45,
    });

    const darkSteelMat = new THREE.MeshStandardMaterial({
        color: 0x1e293b,
        roughness: 0.4,
        metalness: 0.8,
    });

    const trayDeckMat = new THREE.MeshStandardMaterial({
        color: 0x111827,
        roughness: 0.35,
        metalness: 0.8,
    });

    const trayRimMat = new THREE.MeshStandardMaterial({
        color: 0x030712,
        roughness: 0.28,
        metalness: 0.85,
    });

    const trayFrontLipMat = new THREE.MeshStandardMaterial({
        color: 0x475569,
        roughness: 0.3,
        metalness: 0.8,
    });

    const bundleGreenMat = new THREE.MeshStandardMaterial({
        color: 0x16a34a,
        roughness: 0.4,
        metalness: 0.5,
    });

    const bundleBlueMat = new THREE.MeshStandardMaterial({
        color: 0x0284c7,
        roughness: 0.4,
        metalness: 0.5,
    });

    const infeedYellowMat = new THREE.MeshStandardMaterial({
        color: 0xf59e0b, // Màu vàng công nghiệp rực rỡ (Industrial Golden Yellow)
        roughness: 0.32,
        metalness: 0.45,
    });

    const infeedSilverMat = new THREE.MeshStandardMaterial({
        color: 0xe2e8f0, // Trục chốt bạc, bu-lông mạ kẽm sáng
        roughness: 0.22,
        metalness: 0.88,
    });

    const infeedRollerMat = new THREE.MeshStandardMaterial({
        color: 0x94a3b8,
        roughness: 0.28,
        metalness: 0.82,
    });

    const railSteelMat = new THREE.MeshStandardMaterial({
        color: 0x18181b, // Thân ray thép xám đen chịu lực
        roughness: 0.35,
        metalness: 0.85,
    });

    const railHeadMat = new THREE.MeshStandardMaterial({
        color: 0xe2e8f0, // Đỉnh ray sáng bóng ánh kim do bánh xe thép lăn
        roughness: 0.18,
        metalness: 0.95,
    });

    const railSoleMat = new THREE.MeshStandardMaterial({
        color: 0x334155,
        roughness: 0.5,
        metalness: 0.75,
    });

    const clampMat = new THREE.MeshStandardMaterial({
        color: 0x0f172a,
        roughness: 0.4,
        metalness: 0.8,
    });

    const bumperMat = new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        roughness: 0.35,
        metalness: 0.4,
    });

    // Tấm thép: Màu mạ kẽm ánh kim sáng đồng bộ như thép ống bên minitor/3d (roundPipeBodyMat: 0xc8d3dc)
    const steelPlateMat = new THREE.MeshStandardMaterial({
        color: 0xc8d3dc, // Thép mạ kẽm ánh kim sáng đồng bộ như thép ống minitor/3d
        roughness: 0.30,
        metalness: 0.82,
    });

    const steelPlateTopMat = new THREE.MeshStandardMaterial({
        color: 0xd4dee7, // Mặt trên phay kim loại ánh sáng phản chiếu sắc nét
        roughness: 0.22,
        metalness: 0.88,
    });

    const steelBevelRimMat = new THREE.MeshStandardMaterial({
        color: 0xe2e8f0, // Viền vát mép kim loại cắt phẳng sáng bóng như miệng ống bên minitor/3d
        roughness: 0.20,
        metalness: 0.90,
    });

    const steelLayerStripMat = new THREE.MeshStandardMaterial({
        color: 0x94a3b8, // Nẹp chỉ kim loại phân tầng sườn
        roughness: 0.25,    
        metalness: 0.85,
    });

    const steelStrapMat = new THREE.MeshStandardMaterial({
        color: 0x1c1e22, // Đai thép cơ khí cán nguội sơn đen như blackStrapMat bên minitor/3d
        roughness: 0.32,
        metalness: 0.75,
    });

    const rollerTexture = createRollerTexture();
    if (rollerTexture) {
        createdTextures.push(rollerTexture);
    }

    const blackRollerMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: rollerTexture || undefined,
        roughness: 0.30,
        metalness: 0.85,
    });

    const rollerEndSpinnerTexture = createRollerEndSpinnerTexture();
    if (rollerEndSpinnerTexture) {
        createdTextures.push(rollerEndSpinnerTexture);
    }

    const rollerEndSpinnerMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: rollerEndSpinnerTexture || undefined,
        roughness: 0.25,
        metalness: 0.80,
    });

    const cableSteelMat = new THREE.MeshStandardMaterial({
        color: 0x334155, // Màu cáp thép đậm chắc, mạnh mẽ (Dark Braided Steel Wire Rope)
        roughness: 0.30,
        metalness: 0.85,
    });

    const pulleySheaveMat = new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        roughness: 0.28,
        metalness: 0.70,
    });

    const pulleyRimMat = new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        roughness: 0.18,
        metalness: 0.95,
    });

    const bracingMat = new THREE.MeshStandardMaterial({
        color: 0xeb7f23,
        roughness: 0.35,
        metalness: 0.5,
    });

    const yellowBracketMat = new THREE.MeshStandardMaterial({
        color: 0xf59e0b, // Màu vàng công nghiệp rực rỡ
        roughness: 0.28,
        metalness: 0.50,
    });

    const bracketSlotMat = new THREE.MeshStandardMaterial({
        color: 0x1e293b, // Lỗ oval dập gân màu sẫm cơ khí nổi trên nền vàng
        roughness: 0.40,
        metalness: 0.70,
    });

    const bundleMaterials: THREE.Material[] = [
        steelPlateMat,    // Phải (+X)
        steelPlateMat,    // Trái (-X)
        steelPlateTopMat, // Trên (+Y - ánh kim xám bạc sang trọng)
        steelPlateMat,    // Dưới (-Y)
        steelPlateMat,    // Trước (+Z)
        steelPlateMat,    // Sau (-Z)
    ];

    return {
        createdTextures,
        frameOrangeMat,
        darkSteelMat,
        trayDeckMat,
        trayRimMat,
        trayFrontLipMat,
        bundleGreenMat,
        bundleBlueMat,
        infeedYellowMat,
        infeedSilverMat,
        infeedRollerMat,
        railSteelMat,
        railHeadMat,
        railSoleMat,
        clampMat,
        bumperMat,
        steelPlateMat,
        steelPlateTopMat,
        steelBevelRimMat,
        steelLayerStripMat,
        steelStrapMat,
        blackRollerMat,
        rollerEndSpinnerMat,
        cableSteelMat,
        pulleySheaveMat,
        pulleyRimMat,
        hazardStripeMat,
        bracingMat,
        yellowBracketMat,
        bracketSlotMat,
        bundleMaterials,
    };
};

