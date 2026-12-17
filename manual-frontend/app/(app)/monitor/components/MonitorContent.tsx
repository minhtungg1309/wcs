'use client';
import { useState } from 'react';
import { OverlayScrollbarsComponent } from 'overlayscrollbars-react';
import { useIsMobile } from '@/hook/useIsMobile';
import MonitorMap from './MonitorMap';
import MonitorPanels from './MonitorPanels';

export default function MonitorContent() {
    const isMobile = useIsMobile(1024);
    const [isFullscreen, setIsFullscreen] = useState(false);
    const [mapMode, setMapMode] = useState<'2D' | '3D'>('2D');
    const isFullscreen3D = isFullscreen && mapMode === '3D';

    const mainContent = (
        <div className={`w-full h-full flex flex-col lg:flex-row gap-4 overflow-visible lg:overflow-hidden min-h-0 ${isFullscreen && mapMode === '2D' ? 'p-5 bg-[#f1f5f9]' : ''}`}>
            {/* Left Column: 2D / 3D Warehouse Map */}
            <div className={`w-full relative min-w-0 ${isFullscreen3D ? 'h-full flex-1' : 'h-[420px] sm:h-[500px] lg:h-full lg:flex-1 shrink-0 lg:shrink'}`}>
                <MonitorMap onFullscreenChange={setIsFullscreen} onModeChange={setMapMode} />
            </div>
            {/* Right Column: Execution List & System Logs (hidden only in 3D fullscreen) */}
            {!isFullscreen3D && (
                <div className="w-full  lg:w-[420px] shrink-0 h-auto lg:h-full min-h-0 overflow-visible lg:overflow-hidden flex flex-col pb-4 lg:pb-0">
                    <MonitorPanels />
                </div>
            )}
        </div>
    );

    if (isMobile && !isFullscreen3D) {
        return (
            <OverlayScrollbarsComponent
                className="w-full h-full"
                options={{
                    scrollbars: {
                        theme: 'os-theme-dark',
                        autoHide: 'leave',
                        autoHideDelay: 500,
                    },
                    overflow: {
                        x: 'hidden',
                        y: 'scroll',
                    },
                }}
                defer
            >
                <div className="w-full min-h-full flex flex-col gap-4 px-1 py-1">
                    {mainContent}
                </div>
            </OverlayScrollbarsComponent>
        );
    }

    return (
        <div
            className={
                isFullscreen3D
                    ? 'fixed inset-0 z-[1000] w-screen h-screen overflow-hidden flex flex-col'
                    : isFullscreen
                        ? 'w-full h-full overflow-hidden flex flex-col gap-4 bg-[#f1f5f9]'
                        : 'w-full h-full overflow-hidden flex flex-col gap-4 px-1 py-1'
            }
        >
            {mainContent}
        </div>
    );
}
