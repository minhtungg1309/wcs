'use client';
import React, { useState, useEffect } from 'react';
import dynamic from 'next/dynamic';
import { Spin, Button, Select } from 'antd';
import { FullscreenOutlined, FullscreenExitOutlined, SwapOutlined } from '@ant-design/icons';
import { getWarehouse } from '@/app/(app)/(warehouse)/warehouse/warehouseAcction';
import { WarehouseConfigProvider, useWarehouseConfig } from '@/app/(app)/(warehouse)/warehouse/[id]/components/WarehouseContext';
import WarehouseMap from '@/app/(app)/(warehouse)/warehouse/[id]/components/WarehouseMap';
import LogicalMonitorMap from '@/app/(app)/(warehouse)/warehouse/[id]/components/LogicalMonitorMap';

const WarehouseMap3D = dynamic(
    () => import('@/app/(app)/(warehouse)/warehouse/[id]/components/three/WarehouseMap3D'),
    {
        ssr: false,
        loading: () => (
            <div className="flex h-full w-full items-center justify-center bg-slate-950 text-slate-300">
                Đang tải bản đồ 3D…
            </div>
        ),
    }
);

interface MonitorMapInnerProps {
    warehouses: any[];
    selectedWarehouseId: string;
    onWarehouseChange: (id: string) => void;
    isFullscreen: boolean;
    onToggleFullscreen: () => void;
    onModeChange?: (mode: '2D' | '3D') => void;
}

const MonitorMapInner: React.FC<MonitorMapInnerProps> = ({
    warehouses,
    selectedWarehouseId,
    onWarehouseChange,
    isFullscreen,
    onToggleFullscreen,
    onModeChange,
}) => {
    const { setActiveTab } = useWarehouseConfig();
    const [mode, setMode] = useState<'2D' | '3D'>('2D');
    const activeWarehouse = warehouses.find((w: any) => String(w.id || w._id) === selectedWarehouseId);
    const isWcsWarehouse = activeWarehouse?.map_source === 'WCS';

    useEffect(() => {
        onModeChange?.(mode);
    }, [mode, onModeChange]);

    useEffect(() => {
        setActiveTab('position');
    }, [setActiveTab]);

    return (
        <div className="flex flex-col h-full w-full">
            {mode === '2D' && (
                <div className="flex flex-wrap items-center justify-between gap-2 mb-[10px] shrink-0">
                    <div className="flex items-center gap-2 min-w-0">
                        <h2 className="text-[15px] sm:text-[16px] font-medium text-[#484848] whitespace-nowrap">
                            Giám sát hoạt động 2D
                        </h2>
                        <span className="inline-flex items-center px-1.5 sm:px-2 py-0.5 rounded text-[10px] sm:text-[11px] font-semibold bg-[#f0fdf4] text-[#16a34a] border border-[#bbf7d0] shrink-0">
                            2D Map
                        </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                        {warehouses.length > 1 && (
                            <Select
                                size="middle"
                                value={selectedWarehouseId}
                                onChange={onWarehouseChange}
                                options={warehouses.map((w: any) => ({
                                    value: String(w.id || w._id),
                                    label: w.name || w.code || String(w.id),
                                }))}
                                className="min-w-[160px] !h-[32px]"
                            />
                        )}
                        <div title="Chuyển sang bản đồ 3D">
                            <Button
                                type="default"
                                icon={<SwapOutlined />}
                                onClick={() => setMode('3D')}
                                className="flex items-center justify-center h-[32px] rounded-lg font-medium !border-[#076eb8] !text-[#076eb8] transition-all bg-white"
                            >
                                <span className="text-[#076eb8] font-medium">Bản đồ 3D</span>
                            </Button>
                        </div>
                        <div title={isFullscreen ? 'Thoát toàn màn hình' : 'Toàn màn hình'}>
                            <button
                                type="button"
                                onClick={onToggleFullscreen}
                                className="flex items-center justify-center w-[32px] h-[32px] rounded-lg border border-[rgba(3,103,204,0.3)] hover:border-[#076eb8] text-[#076eb8] hover:bg-[#e6f4ff] transition-all bg-white cursor-pointer shadow-sm active:scale-95 outline-none focus:outline-none"
                            >
                                {isFullscreen ? (
                                    <FullscreenExitOutlined className="text-[16px]" />
                                ) : (
                                    <FullscreenOutlined className="text-[16px]" />
                                )}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            <div
                className={
                    isFullscreen
                        ? `flex-1 min-h-0 relative w-full overflow-hidden ${mode === '3D' ? 'bg-slate-950' : 'bg-[#F8FCFF]'}`
                        : 'flex-1 min-h-0 relative w-full  overflow-hidden border border-[#D6E4F0] shadow-sm'
                }
            >
                {mode === '2D' ? (
                    isWcsWarehouse ? (
                        <div className="h-full w-full overflow-auto p-3 bg-[#f8fafc]">
                            <LogicalMonitorMap warehouseId={selectedWarehouseId} />
                        </div>
                    ) : (
                        <WarehouseMap />
                    )
                ) : (
                    <WarehouseMap3D
                        onSwitchTo2D={() => setMode('2D')}
                        isFullscreen={isFullscreen}
                        onToggleFullscreen={onToggleFullscreen}
                    />
                )}
            </div>
        </div>
    );
};

interface MonitorMapProps {
    onFullscreenChange?: (isFullscreen: boolean) => void;
    onModeChange?: (mode: '2D' | '3D') => void;
}

export default function MonitorMap({ onFullscreenChange, onModeChange }: MonitorMapProps = {}) {
    const [selectedWarehouseId, setSelectedWarehouseId] = useState<string>('');
    const [loading, setLoading] = useState<boolean>(true);
    const [warehouseRows, setWarehouseRows] = useState<number>(14);
    const [warehouseCols, setWarehouseCols] = useState<number>(38);
    const [warehouses, setWarehouses] = useState<any[]>([]);
    const [isFullscreen, setIsFullscreen] = useState(false);

    useEffect(() => {
        const handleFullscreenChange = () => {
            setIsFullscreen(Boolean(document.fullscreenElement));
        };
        document.addEventListener('fullscreenchange', handleFullscreenChange);
        return () => {
            document.removeEventListener('fullscreenchange', handleFullscreenChange);
        };
    }, []);

    useEffect(() => {
        onFullscreenChange?.(isFullscreen);
        if (isFullscreen) {
            document.documentElement.classList.add('app-fullscreen-mode');
        } else {
            document.documentElement.classList.remove('app-fullscreen-mode');
        }
        const timer = setTimeout(() => {
            window.dispatchEvent(new Event('resize'));
        }, 100);
        return () => {
            document.documentElement.classList.remove('app-fullscreen-mode');
            window.dispatchEvent(new Event('resize'));
            clearTimeout(timer);
        };
    }, [isFullscreen, onFullscreenChange]);

    const toggleFullscreen = () => {
        if (!document.fullscreenElement) {
            document.documentElement
                .requestFullscreen()
                .then(() => setIsFullscreen(true))
                .catch(() => setIsFullscreen(true));
        } else if (document.exitFullscreen) {
            document
                .exitFullscreen()
                .then(() => setIsFullscreen(false))
                .catch(() => setIsFullscreen(false));
        } else {
            setIsFullscreen((prev) => !prev);
        }
    };

    const getCookie = (name: string) => {
        if (typeof document === 'undefined') return '';
        const value = `; ${document.cookie}`;
        const parts = value.split(`; ${name}=`);
        if (parts.length === 2) return parts.pop()?.split(';').shift() || '';
        return '';
    };

    useEffect(() => {
        const loadWarehouseId = () => {
            const cookieWId = getCookie('selectedWarehouseId') || getCookie('warehouse_id');

            setLoading(true);
            getWarehouse({ page: 1, limit: 20 })
                .then((res: any) => {
                    const elements = res?.elements || res?.data || res?.rows || (Array.isArray(res) ? res : []);
                    setWarehouses(elements);

                    if (cookieWId) {
                        const matched = elements.find((w: any) => String(w.id || w._id) === cookieWId);
                        setSelectedWarehouseId(cookieWId);
                        if (matched) {
                            setWarehouseRows(matched.row || matched.Row || 14);
                            setWarehouseCols(matched.column || matched.Column || 38);
                        }
                        return;
                    }

                    if (elements.length > 0) {
                        const first = elements[0];
                        const activeId = String(first.id || first._id || '');
                        if (activeId) {
                            setSelectedWarehouseId(activeId);
                            setWarehouseRows(first.row || first.Row || 14);
                            setWarehouseCols(first.column || first.Column || 38);
                        }
                    }
                })
                .catch((err) => {
                    console.error('Failed to load warehouse:', err);
                    if (cookieWId) setSelectedWarehouseId(cookieWId);
                })
                .finally(() => {
                    setLoading(false);
                });
        };

        loadWarehouseId();

        if (typeof window !== 'undefined') {
            window.addEventListener('warehouseChanged', loadWarehouseId);
            return () => {
                window.removeEventListener('warehouseChanged', loadWarehouseId);
            };
        }
    }, []);

    if (loading) {
        return (
            <div className="flex flex-col relative h-full min-h-[300px] justify-center items-center bg-[#eff7ff] rounded-lg border border-[rgba(3,103,204,0.3)] shadow-[0px_4px_12px_rgba(3,103,204,0.15)]">
                <div >Đang tải giám sát hoạt động...</div>

            </div>
        );
    }

    if (!selectedWarehouseId) {
        return (
            <div className="flex flex-col relative h-full min-h-[300px] justify-center items-center bg-[#eff7ff] rounded-lg border border-[rgba(3,103,204,0.3)] shadow-[0px_4px_12px_rgba(3,103,204,0.15)]">
                <span className="text-gray-500 font-medium">Không tìm thấy thông tin kho hàng nào trên hệ thống.</span>
            </div>
        );
    }

    return (
        <div className="flex flex-col relative h-full w-full">
            <WarehouseConfigProvider
                key={selectedWarehouseId}
                warehouseId={selectedWarehouseId}
                initialRows={warehouseRows}
                initialColumns={warehouseCols}
                readOnly={true}
            >
                <MonitorMapInner
                    warehouses={warehouses}
                    selectedWarehouseId={selectedWarehouseId}
                    onWarehouseChange={(id) => {
                        setSelectedWarehouseId(id);
                        const selected = warehouses.find((w: any) => String(w.id || w._id) === id);
                        if (selected) {
                            setWarehouseRows(selected.row || selected.Row || 14);
                            setWarehouseCols(selected.column || selected.Column || 38);
                        }
                    }}
                    isFullscreen={isFullscreen}
                    onToggleFullscreen={toggleFullscreen}
                    onModeChange={onModeChange}
                />
            </WarehouseConfigProvider>
        </div>
    );
}
