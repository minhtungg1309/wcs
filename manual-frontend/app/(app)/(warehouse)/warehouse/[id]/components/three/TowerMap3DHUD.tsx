'use client';

import React from 'react';
import {
    CompassOutlined,
    SyncOutlined,
    ReloadOutlined,
    SwapOutlined,
    UnorderedListOutlined,
    FullscreenOutlined,
    FullscreenExitOutlined,
    PlayCircleOutlined,
    PauseCircleOutlined,
} from '@ant-design/icons';

export interface Tower3DStats {
    totalRacks: number;
    occupiedCount: number;
    freeCount: number;
    occupancyRate: number;
    reservedCount: number;
}

export type ViewMode3D = 'ISO' | 'TOP' | 'SIDE' | 'FRONT' | 'MOD1' | 'MOD2' | 'MOD3' | 'MOD4' | 'ROLLER';

export interface TowerMap3DHUDProps {
    viewMode: ViewMode3D;
    onViewIsometric: () => void;
    onViewTopDown: () => void;
    onViewSide: () => void;
    onViewRoller?: () => void;
    autoRotate: boolean;
    onToggleAutoRotate: () => void;
    onResetCamera: () => void;
    stats: Tower3DStats;
    onSwitchTo2D?: () => void;
    onOpenInfoModal?: () => void;
    isFullscreen?: boolean;
    onToggleFullscreen?: () => void;
    isPlaying?: boolean;
    onTogglePlay?: () => void;
}

/**
 * Giao diện HUD tích hợp trực tiếp trên Map 3D:
 * 1. Thanh điều khiển góc nhìn & xoay camera (Góc trên bên trái - Image 1)
 * 2. Thẻ thống kê nhanh số lượng vị trí, đang lưu, còn trống, tỷ lệ lấp đầy (Góc trên bên phải - Image 1)
 * 3. Thanh điều khiển trạng thái & nút chuyển chế độ 2D/3D, Xem thông tin, Toàn màn hình (Góc dưới bên phải - Image 2)
 * 4. Bảng chú thích trực quan trạng thái Khay chứa thép và Khay không chứa thép (Góc dưới bên trái)
 */
export const TowerMap3DHUD: React.FC<TowerMap3DHUDProps> = ({
    viewMode,
    onViewIsometric,
    onViewTopDown,
    onViewSide,
    autoRotate,
    onToggleAutoRotate,
    onResetCamera,
    stats,
    onSwitchTo2D,
    onOpenInfoModal,
    isFullscreen = false,
    onToggleFullscreen,
    isPlaying = false,
    onTogglePlay,
}) => {
    return (
        <>
            {/* 1. THANH ĐIỀU KHIỂN GÓC NHÌN 3D (GÓC TRÊN BÊN TRÁI - IMAGE 1) */}
            <div className="absolute top-2 left-2 sm:top-3 sm:left-3 z-30 flex items-center gap-1 sm:gap-2 bg-[#1e293b]/85 backdrop-blur-md px-2 py-1 sm:px-3 sm:py-1.5 rounded-xl border border-slate-700/60 shadow-xl text-[11px] sm:text-xs text-slate-200 max-w-[calc(100vw-16px)]">
                <span className="font-semibold text-sky-400 mr-0.5 sm:mr-1 flex items-center gap-1 shrink-0">
                    <CompassOutlined /> <span className="hidden xs:inline">3D View:</span>
                </span>

                <div title="Góc nhìn phối cảnh 3D tiêu chuẩn" className="shrink-0">
                    <button
                        type="button"
                        onClick={onViewIsometric}
                        className={`px-1.5 sm:px-2.5 py-0.5 sm:py-1 rounded-md transition-all border font-medium cursor-pointer text-[11px] sm:text-xs ${viewMode === 'ISO'
                            ? 'bg-sky-600 text-white border-sky-500 shadow-sm'
                            : 'bg-slate-800/80 hover:bg-sky-600 hover:text-white border-slate-700'
                            }`}
                    >
                        Phối cảnh
                    </button>
                </div>

                <div title="Góc nhìn 2D từ trên xuống" className="shrink-0">
                    <button
                        type="button"
                        onClick={onViewTopDown}
                        className={`px-1.5 sm:px-2.5 py-0.5 sm:py-1 rounded-md transition-all border font-medium cursor-pointer text-[11px] sm:text-xs ${viewMode === 'TOP'
                            ? 'bg-sky-600 text-white border-sky-500 shadow-sm'
                            : 'bg-slate-800/80 hover:bg-sky-600 hover:text-white border-slate-700'
                            }`}
                    >
                        Nhìn trên
                    </button>
                </div>

                <div title="Góc nhìn từ cạnh hông" className="shrink-0">
                    <button
                        type="button"
                        onClick={onViewSide}
                        className={`px-1.5 sm:px-2.5 py-0.5 sm:py-1 rounded-md transition-all border font-medium cursor-pointer text-[11px] sm:text-xs ${viewMode === 'SIDE'
                            ? 'bg-sky-600 text-white border-sky-500 shadow-sm'
                            : 'bg-slate-800/80 hover:bg-sky-600 hover:text-white border-slate-700'
                            }`}
                    >
                        Mặt bên
                    </button>
                </div>

                {/* {onViewRoller && (
                    <div title="Góc nhìn cận cảnh con lăn và bàn nạp hàng" className="shrink-0">
                        <button
                            type="button"
                            onClick={onViewRoller}
                            className={`px-1.5 sm:px-2.5 py-0.5 sm:py-1 rounded-md transition-all border font-medium cursor-pointer text-[11px] sm:text-xs ${viewMode === 'ROLLER'
                                ? 'bg-amber-600 text-white border-amber-500 shadow-sm'
                                : 'bg-slate-800/80 hover:bg-amber-600 hover:text-white border-slate-700 text-amber-300'
                                }`}
                        >
                            Cận cảnh con lăn
                        </button>
                    </div>
                )} */}

                <div className="w-[1px] h-3 sm:h-4 bg-slate-700 mx-0.5 sm:mx-1 shrink-0" />

                <div title={autoRotate ? 'Dừng xoay tự động' : 'Bật xoay tự động quanh kho tháp'} className="shrink-0">
                    <button
                        type="button"
                        onClick={onToggleAutoRotate}
                        aria-label={autoRotate ? 'Dừng xoay tự động' : 'Bật xoay tự động'}
                        aria-pressed={autoRotate}
                        className={`p-0.5 px-1.5 sm:p-1 sm:px-2 rounded-md transition-all border cursor-pointer ${autoRotate
                            ? 'bg-sky-500 text-white border-sky-400'
                            : 'bg-slate-800/80 hover:bg-slate-700 border-slate-700 text-slate-200'
                            }`}
                    >
                        <SyncOutlined spin={autoRotate} className="text-[11px] sm:text-xs" />
                    </button>
                </div>

                <div title="Đặt lại góc nhìn ban đầu" className="shrink-0">
                    <button
                        type="button"
                        onClick={onResetCamera}
                        aria-label="Đặt lại góc nhìn ban đầu"
                        className="p-0.5 px-1.5 sm:p-1 sm:px-2 rounded-md bg-slate-800/80 hover:bg-slate-700 transition-all border border-slate-700 cursor-pointer text-slate-200"
                    >
                        <ReloadOutlined className="text-[11px] sm:text-xs" />
                    </button>
                </div>
            </div>

            {/* 2. THẺ THỐNG KÊ NHANH (GÓC TRÊN BÊN PHẢI - IMAGE 1) */}
            <div data-testid="scene-stats" className="absolute top-14 right-2 sm:right-3 xl:top-3 z-30 hidden md:flex items-center gap-3 bg-[#1e293b]/85 backdrop-blur-md px-3.5 py-1.5 sm:py-2 rounded-xl border border-slate-700/60 shadow-xl text-xs select-none">
                <div className="flex flex-col">
                    <span className="text-slate-400 text-[11px] leading-tight">Tổng vị trí</span>
                    <span className="font-bold text-slate-100 text-[13px] leading-snug">{stats.totalRacks}</span>
                </div>
                <div className="w-[1px] h-6 bg-slate-700" />
                <div className="flex flex-col">
                    <span className="text-slate-400 text-[11px] leading-tight">Đang lưu</span>
                    <span className="font-bold text-emerald-400 text-[13px] leading-snug">{stats.occupiedCount}</span>
                </div>
                <div className="w-[1px] h-6 bg-slate-700" />
                <div className="flex flex-col">
                    <span className="text-slate-400 text-[11px] leading-tight">Còn trống</span>
                    <span className="font-bold text-sky-400 text-[13px] leading-snug">{stats.freeCount}</span>
                </div>
                <div className="w-[1px] h-6 bg-slate-700" />
                <div className="flex flex-col">
                    <span className="text-slate-400 text-[11px] leading-tight">Đặt trước</span>
                    <span className="font-bold text-amber-400 text-[13px] leading-snug">{stats.reservedCount}</span>
                </div>
                <div className="w-[1px] h-6 bg-slate-700" />
                <div className="flex flex-col">
                    <span className="text-slate-400 text-[11px] leading-tight">Lấp đầy</span>
                    <span className="font-bold text-amber-400 text-[13px] leading-snug">{stats.occupancyRate}%</span>
                </div>
            </div>

            {/* 3. THANH ĐIỀU KHIỂN HÀNH ĐỘNG 3D (GÓC DƯỚI BÊN PHẢI - IMAGE 2) */}
            <div className="absolute bottom-2 right-2 sm:bottom-3 sm:right-3 z-30 flex items-center gap-1.5 sm:gap-2 bg-[#1e293b]/85 backdrop-blur-md px-2.5 py-1.5 sm:px-3 sm:py-1.5 rounded-xl border border-slate-700/60 shadow-xl text-xs text-slate-200 select-none max-w-[calc(100vw-16px)] flex-wrap justify-end">
                <div className="flex items-center gap-1.5 pr-0.5 sm:pr-1">
                    <span className="font-semibold text-slate-100 text-[12px] sm:text-[13px] whitespace-nowrap">
                        Giám sát hoạt động 3D
                    </span>
                    <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#10b981]/15 text-[#10b981] border border-[#10b981]/30">
                        3D Map
                    </span>
                </div>

                <div className="w-[1px] h-4 bg-slate-700 hidden xs:block" />

                {/* Nút Chạy / Tạm dừng mô phỏng */}
                {onTogglePlay && (
                    <button
                        type="button"
                        onClick={onTogglePlay}
                        title={isPlaying ? "Tạm dừng mô phỏng" : "Bắt đầu chạy mô phỏng"}
                        className="px-2 sm:px-2.5 py-1 rounded-lg bg-slate-800/90 hover:bg-slate-700 text-sky-400 hover:text-sky-300 font-medium text-[11px] sm:text-xs flex items-center gap-1.5 transition-all border border-slate-700 cursor-pointer shadow-xs"
                    >
                        {isPlaying ? (
                            <>
                                <PauseCircleOutlined className="text-sm text-amber-400" />
                                <span className="text-amber-400">Tạm dừng</span>
                            </>
                        ) : (
                            <>
                                <PlayCircleOutlined className="text-sm text-sky-400" />
                                <span>Chạy mô phỏng</span>
                            </>
                        )}
                    </button>
                )}

                {/* Nút Chuyển sang Bản đồ 2D */}
                {onSwitchTo2D && (
                    <button
                        type="button"
                        onClick={onSwitchTo2D}
                        aria-label="Bản đồ 2D"
                        title="Chuyển sang bản đồ 2D"
                        className="px-2.5 sm:px-3 py-1 rounded-lg bg-[#0284c7] hover:bg-[#0369a1] text-white font-medium text-[11px] sm:text-xs flex items-center gap-1.5 transition-all cursor-pointer shadow-xs border border-sky-500"
                    >
                        <SwapOutlined className="text-xs" />
                        <span>Bản đồ 2D</span>
                    </button>
                )}

                {/* Nút Xem thông tin */}
                {onOpenInfoModal && (
                    <button
                        type="button"
                        onClick={onOpenInfoModal}
                        aria-label="Xem thông tin"
                        title="Xem thông tin vị trí các kệ"
                        className="px-2 sm:px-2.5 py-1 rounded-lg bg-slate-800/90 hover:bg-slate-700 text-slate-200 font-medium text-[11px] sm:text-xs flex items-center gap-1.5 transition-all border border-slate-700 cursor-pointer shadow-xs"
                    >
                        <UnorderedListOutlined className="text-xs text-slate-300" />
                        <span>Xem thông tin</span>
                    </button>
                )}

                {/* Nút Toàn màn hình */}
                {onToggleFullscreen && (
                    <button
                        type="button"
                        onClick={onToggleFullscreen}
                        aria-label={isFullscreen ? 'Thoát toàn màn hình' : 'Toàn màn hình'}
                        title={isFullscreen ? "Thoát toàn màn hình" : "Toàn màn hình"}
                        className="w-[28px] h-[28px] rounded-lg bg-slate-800/90 hover:bg-slate-700 text-amber-400 hover:text-amber-300 flex items-center justify-center transition-all border border-slate-700 cursor-pointer shadow-xs"
                    >
                        {isFullscreen ? (
                            <FullscreenExitOutlined className="text-sm" />
                        ) : (
                            <FullscreenOutlined className="text-sm" />
                        )}
                    </button>
                )}
            </div>

            {/* 4. CHÚ THÍCH TRẠNG THÁI KHAY (GÓC DƯỚI BÊN TRÁI) */}
            <div className="absolute bottom-2 left-2 sm:bottom-3 sm:left-3 z-30 flex flex-wrap sm:flex-nowrap items-center gap-2 sm:gap-3 bg-[#1e293b]/90 backdrop-blur-md px-2.5 py-1.5 sm:px-3 sm:py-2 rounded-xl border border-slate-700/60 shadow-xl text-xs text-slate-200 select-none max-w-[calc(100vw-16px)]">
                {/* Tiêu đề Chú thích */}
                <div className="flex items-center gap-1.5 pr-1 border-r border-slate-700/80">
                    <span className="w-2 h-2 rounded-full bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.8)]" />
                    <span className="font-semibold text-slate-300 text-[11px] sm:text-xs whitespace-nowrap">
                        Chú thích:
                    </span>
                </div>

                {/* Mục 1: Khay chứa thép (Tấm thép đè trọn vẹn lên khay mô phỏng đúng hình 1, không thấy 4 bệ góc vì thép đã đè lên) */}
                <div className="flex items-center gap-2 hover:bg-slate-800/60 px-1.5 py-0.5 rounded-lg transition-colors cursor-default">
                    {/* SVG Khay chứa thép */}
                    <svg
                        width="38"
                        height="24"
                        viewBox="0 0 38 24"
                        fill="none"
                        xmlns="http://www.w3.org/2000/svg"
                        className="shrink-0 shadow-sm rounded-[3px] overflow-hidden"
                    >
                        {/* Khung ô khay 4 cạnh màu cam công nghiệp */}
                        <rect x="0.5" y="0.5" width="37" height="23" rx="2" fill="#0f172a" stroke="#ea580c" strokeWidth="1.2" />

                        {/* Tấm thép mạ kẽm lớn nằm đè trọn vẹn lên mặt khay */}
                        <rect x="1.5" y="1.5" width="35" height="21" rx="1.5" fill="url(#hudSteelPlateGrad)" stroke="#64748b" strokeWidth="0.7" />

                        {/* Vệt ánh kim phản chiếu ánh sáng bên trái tấm thép */}
                        <rect x="2" y="2" width="7" height="20" fill="url(#hudSteelSheen)" opacity="0.65" />

                        {/* Viền vát cạnh bóng kim loại mép ngoài tấm thép */}
                        <rect x="1.5" y="1.5" width="35" height="21" rx="1.5" stroke="#475569" strokeWidth="0.5" fill="none" />

                        {/* 4 dải đai thép đen chạy dọc từ trên xuống chia tấm thép */}
                        <line x1="8.5" y1="1.5" x2="8.5" y2="22.5" stroke="#111827" strokeWidth="1.2" />
                        <line x1="15.5" y1="1.5" x2="15.5" y2="22.5" stroke="#111827" strokeWidth="1.2" />
                        <line x1="22.5" y1="1.5" x2="22.5" y2="22.5" stroke="#111827" strokeWidth="1.2" />
                        <line x1="29.5" y1="1.5" x2="29.5" y2="22.5" stroke="#111827" strokeWidth="1.2" />

                        <defs>
                            <linearGradient id="hudSteelPlateGrad" x1="1.5" y1="1.5" x2="36.5" y2="22.5" gradientUnits="userSpaceOnUse">
                                <stop stopColor="#e2e8f0" />
                                <stop offset="0.3" stopColor="#c8d3dc" />
                                <stop offset="0.7" stopColor="#b4c2ce" />
                                <stop offset="1" stopColor="#94a3b8" />
                            </linearGradient>
                            <linearGradient id="hudSteelSheen" x1="2" y1="2" x2="9" y2="2" gradientUnits="userSpaceOnUse">
                                <stop stopColor="#ffffff" stopOpacity="0.85" />
                                <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
                            </linearGradient>
                        </defs>
                    </svg>

                    <div className="flex flex-col">
                        {/* <div className="flex items-center gap-1.5 leading-tight">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0 shadow-[0_0_6px_rgba(52,211,153,0.8)]" />
                            <span className="font-medium text-slate-100 text-[11px] sm:text-xs whitespace-nowrap">
                                Khay chứa thép
                            </span>
                        </div> */}
                        <span className="text-[10px] text-emerald-400/90 font-medium pl-3">
                            Vị trí chứa hàng
                        </span>
                    </div>
                </div>

                <div className="w-[1px] h-5 sm:h-6 bg-slate-700/80 shrink-0" />

                {/* Mục 2: Khay không chứa thép (Phác họa đúng chuẩn 4 bệ đỡ chữ V màu vàng trên 3D map, không có mũi tên chỉ hướng) */}
                <div className="flex items-center gap-2 hover:bg-slate-800/60 px-1.5 py-0.5 rounded-lg transition-colors cursor-default">
                    {/* SVG Khay không chứa thép */}
                    <svg
                        width="38"
                        height="24"
                        viewBox="0 0 38 24"
                        fill="none"
                        xmlns="http://www.w3.org/2000/svg"
                        className="shrink-0 shadow-sm rounded-[3px] overflow-hidden"
                    >
                        {/* Khung ô khay 4 cạnh màu cam công nghiệp (kích thước bằng nhau và giống khay chứa thép) */}
                        <rect x="0.5" y="0.5" width="37" height="23" rx="2" fill="#0f172a" stroke="#ea580c" strokeWidth="1.2" />

                        {/* Các thanh ray dầm giằng ngang của ô khay (lòng ô trống rỗng không có bó thép) */}
                        <line x1="1" y1="6.5" x2="37" y2="6.5" stroke="#334155" strokeWidth="0.8" strokeDasharray="2 1.5" />
                        <line x1="1" y1="17.5" x2="37" y2="17.5" stroke="#334155" strokeWidth="0.8" strokeDasharray="2 1.5" />
                        <line x1="19" y1="1" x2="19" y2="23" stroke="#1e293b" strokeWidth="1" strokeDasharray="2 2" />

                        {/* 4 thanh bệ đỡ màu vàng phẳng tại 4 góc phác họa chuẩn theo khay trên 3D map (không có mũi tên chỉ hướng) */}
                        {/* Bệ đỡ góc trên-trái */}
                        <rect x="1.5" y="1.5" width="7.5" height="4.5" rx="0.5" fill="#f59e0b" stroke="#d97706" strokeWidth="0.8" />
                        <line x1="3" y1="3.75" x2="7" y2="3.75" stroke="#92400e" strokeWidth="0.8" strokeLinecap="round" />

                        {/* Bệ đỡ góc trên-phải */}
                        <rect x="29" y="1.5" width="7.5" height="4.5" rx="0.5" fill="#f59e0b" stroke="#d97706" strokeWidth="0.8" />
                        <line x1="30.5" y1="3.75" x2="34.5" y2="3.75" stroke="#92400e" strokeWidth="0.8" strokeLinecap="round" />

                        {/* Bệ đỡ góc dưới-trái */}
                        <rect x="1.5" y="18" width="7.5" height="4.5" rx="0.5" fill="#f59e0b" stroke="#d97706" strokeWidth="0.8" />
                        <line x1="3" y1="20.25" x2="7" y2="20.25" stroke="#92400e" strokeWidth="0.8" strokeLinecap="round" />

                        {/* Bệ đỡ góc dưới-phải */}
                        <rect x="29" y="18" width="7.5" height="4.5" rx="0.5" fill="#f59e0b" stroke="#d97706" strokeWidth="0.8" />
                        <line x1="30.5" y1="20.25" x2="34.5" y2="20.25" stroke="#92400e" strokeWidth="0.8" strokeLinecap="round" />
                    </svg>

                    <div className="flex flex-col">
                        {/* <div className="flex items-center gap-1.5 leading-tight">
                            <span className="w-1.5 h-1.5 rounded-full bg-sky-400 shrink-0 shadow-[0_0_6px_rgba(56,189,248,0.8)]" />
                            <span className="font-medium text-slate-200 text-[11px] sm:text-xs whitespace-nowrap">
                                Khay không chứa thép
                            </span>
                        </div> */}
                        <span className="text-[10px] text-sky-400/90 font-medium pl-3">
                            Vị trí trống
                        </span>
                    </div>
                </div>
            </div>
        </>
    );
};

