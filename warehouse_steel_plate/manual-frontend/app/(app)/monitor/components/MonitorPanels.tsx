'use client';
import React, { useState } from 'react';
import { OverlayScrollbarsComponent } from 'overlayscrollbars-react';
import 'overlayscrollbars/overlayscrollbars.css';

interface MockExecutionTask {
    id: string;
    job_code: string;
    type: string;
    product_name: string;
    quantity: number;
    location_name: string;
    status: 'PENDING' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'CANCELLING' | 'CANCELLED' | 'RESERVED';
    timeStr: string;
}

interface MockSystemLog {
    id: string;
    date: string;
    time: string;
    message: string;
    colorClass: string;
}

const MOCK_EXECUTION_TASKS: MockExecutionTask[] = [
    {
        id: 'job-001',
        job_code: 'JOB-IN-20261210-001',
        type: 'Lệnh nhập kho',
        product_name: 'Thép tấm SS400 - 10mm x 1500 x 6000',
        quantity: 6,
        location_name: 'Tower 1 · Trái - Tầng 4',
        status: 'RUNNING',
        timeStr: '14:48 10/12/2026',
    },
    {
        id: 'job-002',
        job_code: 'JOB-OUT-20261210-004',
        type: 'Lệnh xuất kho',
        product_name: 'Thép tấm Q345B - 12mm x 2000 x 6000',
        quantity: 4,
        location_name: 'Tower 2 · Phải - Tầng 2',
        status: 'PENDING',
        timeStr: '14:45 10/12/2026',
    },
    {
        id: 'job-003',
        job_code: 'JOB-IN-20261210-002',
        type: 'Lệnh nhập kho',
        product_name: 'Thép tấm A36 - 8mm x 1500 x 6000',
        quantity: 8,
        location_name: 'Tower 1 · Phải - Tầng 6',
        status: 'PENDING',
        timeStr: '14:40 10/12/2026',
    },
    {
        id: 'job-004',
        job_code: 'JOB-OUT-20261210-003',
        type: 'Lệnh cấp phát sản xuất',
        product_name: 'Thép tấm Inox 304 - 6mm x 1220 x 2440',
        quantity: 10,
        location_name: 'Tower 1 · Trái - Tầng 2',
        status: 'COMPLETED',
        timeStr: '14:32 10/12/2026',
    },
    {
        id: 'job-005',
        job_code: 'JOB-IN-20261210-000',
        type: 'Lệnh nhập lại',
        product_name: 'Thép tấm SS400 - 14mm x 1500 x 6000',
        quantity: 3,
        location_name: 'Tower 2 · Trái - Tầng 5',
        status: 'COMPLETED',
        timeStr: '14:15 10/12/2026',
    },
    {
        id: 'job-006',
        job_code: 'JOB-OUT-20261210-002',
        type: 'Lệnh xuất kho',
        product_name: 'Thép tấm Q235B - 16mm x 2000 x 6000',
        quantity: 2,
        location_name: 'Tower 2 · Phải - Tầng 7',
        status: 'FAILED',
        timeStr: '13:58 10/12/2026',
    },
    {
        id: 'job-007',
        job_code: 'JOB-OUT-20261210-001',
        type: 'Lệnh xuất kho',
        product_name: 'Thép tấm SS400 - 5mm x 1500 x 6000',
        quantity: 12,
        location_name: 'Tower 1 · Trái - Tầng 1',
        status: 'CANCELLED',
        timeStr: '13:40 10/12/2026',
    },
];

const MOCK_SYSTEM_LOGS: MockSystemLog[] = [
    {
        id: 'log-01',
        date: '10/12/2026',
        time: '14:49:12',
        message: 'Lifter Tower 1 đang nâng khay TRAY-014 lên Tầng 4 (Bên trái)',
        colorClass: 'text-[#1849d6] font-medium',
    },
    {
        id: 'log-02',
        date: '10/12/2026',
        time: '14:48:35',
        message: 'Xe nạp Cổng nhập 1 đã chuyển khay TRAY-014 vào trục Lifter Tower 1',
        colorClass: 'text-[#148634] font-medium',
    },
    {
        id: 'log-03',
        date: '10/12/2026',
        time: '14:48:02',
        message: 'Bắt đầu thực hiện lệnh nhập kho JOB-IN-20261210-001',
        colorClass: 'text-[#1849d6] font-medium',
    },
    {
        id: 'log-04',
        date: '10/12/2026',
        time: '14:35:18',
        message: 'Hoàn thành lệnh cấp phát sản xuất JOB-OUT-20261210-003 tại Cổng xuất 1',
        colorClass: 'text-[#148634] font-medium',
    },
    {
        id: 'log-05',
        date: '10/12/2026',
        time: '14:33:04',
        message: 'Lifter Tower 1 đang hạ khay TRAY-008 từ Tầng 2 xuống trạm xuất hàng',
        colorClass: 'text-[#1849d6] font-medium',
    },
    {
        id: 'log-06',
        date: '10/12/2026',
        time: '14:18:40',
        message: 'Đã lưu khay TRAY-021 thành công vào vị trí Tower 2 · Trái - Tầng 5',
        colorClass: 'text-[#148634] font-medium',
    },
    {
        id: 'log-07',
        date: '10/12/2026',
        time: '13:59:11',
        message: 'Lỗi cảm biến quá tải hành trình trên Lifter Tower 2 (JOB-OUT-20261210-002)',
        colorClass: 'text-[#c60808] font-medium',
    },
    {
        id: 'log-08',
        date: '10/12/2026',
        time: '13:41:05',
        message: 'Đã hủy lệnh xuất kho JOB-OUT-20261210-001 theo yêu cầu người vận hành',
        colorClass: 'text-[#c60808] font-medium',
    },
    {
        id: 'log-09',
        date: '10/12/2026',
        time: '13:30:00',
        message: 'Hệ thống PLC Tower 1 & Tower 2 kết nối ổn định (Heartbeat OK)',
        colorClass: 'text-[#484848] font-normal',
    },
];

type StatusFilter = 'all' | 'pending' | 'active' | 'completed' | 'failed' | 'cancelling' | 'cancelled' | 'reserved';

const getJobStatusInfo = (rawStatus: MockExecutionTask['status']) => {
    switch (rawStatus) {
        case 'COMPLETED':
            return {
                key: 'completed',
                label: 'Hoàn thành',
                pillClass: 'bg-[#E6F8EB] text-[#28A745] border border-[#B7EB8F]/60',
            };
        case 'RESERVED':
            return {
                key: 'reserved',
                label: 'Đang đặt chỗ',
                pillClass: 'bg-[#F5F3FF] text-[#8B5CF6] border border-[#DDD6FE]',
            };
        case 'RUNNING':
            return {
                key: 'active',
                label: 'Đang thực hiện',
                pillClass: 'bg-[#E6F4FF] text-[#1849d6] border border-[#91CAFF]',
            };
        case 'PENDING':
            return {
                key: 'pending',
                label: 'Chờ thực hiện',
                pillClass: 'bg-[#F5F5F5] text-[#545454] border border-[#D9D9D9]',
            };
        case 'CANCELLING':
            return {
                key: 'cancelling',
                label: 'Chờ hủy',
                pillClass: 'bg-[#FFF7E6] text-[#FA8C16] border border-[#FFD591]',
            };
        case 'CANCELLED':
            return {
                key: 'cancelled',
                label: 'Đã hủy',
                pillClass: 'bg-[#F5F5F5] text-[#545454] border border-[#D9D9D9]',
            };
        case 'FAILED':
            return {
                key: 'failed',
                label: 'Lỗi',
                pillClass: 'bg-[#FFF1F0] text-[#FF4D4F] border border-[#FFA39E]/60',
            };
    }
};

export default function MonitorPanels() {
    const [activeStatus, setActiveStatus] = useState<StatusFilter>('all');

    const tasks = MOCK_EXECUTION_TASKS;
    const logs = MOCK_SYSTEM_LOGS;

    const allCount = tasks.length;
    const pendingCount = tasks.filter((t) => getJobStatusInfo(t.status).key === 'pending').length;
    const activeCount = tasks.filter((t) => getJobStatusInfo(t.status).key === 'active').length;
    const completedCount = tasks.filter((t) => getJobStatusInfo(t.status).key === 'completed').length;
    const failedCount = tasks.filter((t) => getJobStatusInfo(t.status).key === 'failed').length;
    const cancellingCount = tasks.filter((t) => getJobStatusInfo(t.status).key === 'cancelling').length;
    const cancelledCount = tasks.filter((t) => getJobStatusInfo(t.status).key === 'cancelled').length;
    const reservedCount = tasks.filter((t) => getJobStatusInfo(t.status).key === 'reserved').length;

    const filteredTasks =
        activeStatus === 'all'
            ? tasks
            : tasks.filter((t) => getJobStatusInfo(t.status).key === activeStatus);

    return (
        <div className="w-full h-full flex flex-col gap-3 min-h-0">
            {/* Panel 1: Danh sách thực hiện */}
            <div className="bg-white rounded-lg border border-[rgba(3,103,204,0.3)] shadow-[0px_4px_4px_0px_#0000000D] flex flex-col overflow-hidden h-[380px] lg:h-auto lg:flex-1 min-h-0 shrink-0 lg:shrink">
                <div className="pt-[8px] pl-[10px] border-b border-[rgba(3,103,204,0.3)] pb-[7px] font-normal text-[#484848] text-[14px] leading-none shrink-0">
                    Danh sách thực hiện
                </div>

                <OverlayScrollbarsComponent
                    defer
                    className="w-full text-[11px] px-[10px] pt-[8px] pb-[6px] leading-none text-[#545454] shrink-0"
                    options={{
                        overflow: { x: 'scroll', y: 'hidden' },
                        scrollbars: { theme: 'os-theme-dark', autoHide: 'leave', autoHideDelay: 300 },
                    }}
                    onWheel={(e) => {
                        const viewport = e.currentTarget.querySelector('.os-viewport');
                        if (viewport && e.deltaY !== 0) {
                            viewport.scrollLeft += e.deltaY;
                        }
                    }}
                >
                    <div className="flex gap-[10px] whitespace-nowrap min-w-max pb-1">
                        <span
                            onClick={() => setActiveStatus('all')}
                            className={`cursor-pointer transition-all duration-200 pb-[1px] border-b-[1px] ${activeStatus === 'all' ? 'font-bold text-[#076eb8] border-[#076eb8]' : 'font-normal text-[#076eb8] border-transparent'}`}
                        >
                            Tất cả ({allCount})
                        </span>
                        <span
                            onClick={() => setActiveStatus('pending')}
                            className={`cursor-pointer transition-all duration-200 pb-[1px] border-b-[1px] ${activeStatus === 'pending' ? 'font-bold text-[#8e44ad] border-[#8e44ad]' : 'font-normal text-[#8e44ad] border-transparent'}`}
                        >
                            Chờ thực hiện ({pendingCount})
                        </span>
                        <span
                            onClick={() => setActiveStatus('active')}
                            className={`cursor-pointer transition-all duration-200 pb-[1px] border-b-[1px] ${activeStatus === 'active' ? 'font-bold text-[#1849d6] border-[#1849d6]' : 'font-normal text-[#1849d6] border-transparent'}`}
                        >
                            Đang thực hiện ({activeCount})
                        </span>
                        <span
                            onClick={() => setActiveStatus('completed')}
                            className={`cursor-pointer transition-all duration-200 pb-[1px] border-b-[1px] ${activeStatus === 'completed' ? 'font-bold text-[#148634] border-[#148634]' : 'font-normal text-[#148634] border-transparent'}`}
                        >
                            Hoàn thành ({completedCount})
                        </span>
                        <span
                            onClick={() => setActiveStatus('failed')}
                            className={`cursor-pointer transition-all duration-200 pb-[1px] border-b-[1px] ${activeStatus === 'failed' ? 'font-bold text-[#c60808] border-[#c60808]' : 'font-normal text-[#c60808] border-transparent'}`}
                        >
                            Lỗi ({failedCount})
                        </span>
                        <span
                            onClick={() => setActiveStatus('cancelling')}
                            className={`cursor-pointer transition-all duration-200 pb-[1px] border-b-[1px] ${activeStatus === 'cancelling' ? 'font-bold text-[#FA8C16] border-[#FA8C16]' : 'font-normal text-[#FA8C16] border-transparent'}`}
                        >
                            Chờ hủy ({cancellingCount})
                        </span>
                        <span
                            onClick={() => setActiveStatus('cancelled')}
                            className={`cursor-pointer transition-all duration-200 pb-[1px] border-b-[1px] ${activeStatus === 'cancelled' ? 'font-bold text-[#545454] border-[#545454]' : 'font-normal text-[#545454] border-transparent'}`}
                        >
                            Đã hủy ({cancelledCount})
                        </span>
                        {reservedCount > 0 && (
                            <span
                                onClick={() => setActiveStatus('reserved')}
                                className={`cursor-pointer transition-all duration-200 pb-[1px] border-b-[1px] ${activeStatus === 'reserved' ? 'font-bold text-[#8B5CF6] border-[#8B5CF6]' : 'font-normal text-[#8B5CF6] border-transparent'}`}
                            >
                                Đang đặt chỗ ({reservedCount})
                            </span>
                        )}
                    </div>
                </OverlayScrollbarsComponent>

                <OverlayScrollbarsComponent
                    defer
                    className="flex-1 min-h-0 !pr-[10px] !pb-[10px] !pl-[10px]"
                    options={{ scrollbars: { autoHide: 'leave', autoHideDelay: 500, theme: 'os-theme-dark' } }}
                >
                    {filteredTasks.length === 0 ? (
                        <div className="flex h-full items-center justify-center py-4 text-gray-400 text-[11px] font-normal">
                            Chưa có lệnh nào ở trạng thái này
                        </div>
                    ) : (
                        <div className="flex flex-col gap-2.5">
                            {filteredTasks.map((task) => {
                                const statusInfo = getJobStatusInfo(task.status);
                                const isPending = statusInfo.key === 'pending';
                                let timeDisplay = task.timeStr;
                                if (isPending && timeDisplay) {
                                    const parts = timeDisplay.trim().split(' ');
                                    timeDisplay = parts.length > 1 ? parts.slice(1).join(' ') : timeDisplay;
                                }

                                return (
                                    <div
                                        key={task.id}
                                        className="rounded-lg border border-[#E7ECFC] bg-[#FAFCFF] p-2.5 flex flex-col gap-1.5"
                                    >
                                        <div className="flex items-center justify-between min-w-0 gap-2">
                                            <div className="flex items-center gap-3 min-w-0 flex-1">
                                                <div className="w-10 h-10 rounded-full bg-[#E8F5FF] flex items-center justify-center shrink-0">
                                                    <img
                                                        src="/svgMap/goods.svg"
                                                        alt="Vật tư"
                                                        className="w-5 h-5 object-contain"
                                                    />
                                                </div>
                                                <div className="flex flex-col min-w-0">
                                                    <span className="text-[12px] text-[#8C8C8C] font-normal leading-tight">
                                                        Mã lệnh
                                                    </span>
                                                    <span
                                                        className="text-[13px] font-bold text-[#262626] truncate leading-tight mt-0.5"
                                                        title={task.job_code}
                                                    >
                                                        {task.job_code}
                                                    </span>
                                                </div>
                                            </div>

                                            <div className="flex flex-col items-end shrink-0 gap-1">
                                                {timeDisplay && (
                                                    <span className="text-[11px] text-[#8C8C8C] font-normal leading-tight">
                                                        {timeDisplay}
                                                    </span>
                                                )}
                                                <span
                                                    className={`rounded-full px-2.5 py-1 text-[11px] font-normal leading-none inline-flex items-center justify-center ${statusInfo.pillClass}`}
                                                >
                                                    {statusInfo.label}
                                                </span>
                                            </div>
                                        </div>

                                        <div className="flex items-center justify-between gap-2">
                                            <span
                                                className="text-[12.5px] font-normal text-[#262626] truncate flex-1 min-w-0"
                                                title={task.product_name}
                                            >
                                                {task.product_name}
                                            </span>
                                            <span className="text-[#175CD3] font-medium text-[12px] shrink-0">
                                                x{task.quantity}
                                            </span>
                                        </div>

                                        <div className="flex items-center justify-between gap-2 text-[12px] text-[#595959]">
                                            <div className="flex items-center gap-1.5 min-w-0 flex-1">
                                                <svg className="w-4 h-4 text-[#1849d6] shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1.007 1.007 0 01.707.293l5.414 5.414a1.007 1.007 0 01.293.707V19a2 2 0 01-2 2z" />
                                                </svg>
                                                <span className="truncate font-normal" title={task.type}>
                                                    {task.type}
                                                </span>
                                            </div>
                                            <div className="flex items-center gap-1 shrink-0 text-[#595959]">
                                                <svg className="w-4 h-4 text-[#1849d6] shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
                                                </svg>
                                                <span className="font-normal">Vị trí: {task.location_name}</span>
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </OverlayScrollbarsComponent>
            </div>

            {/* Panel 2: Log hệ thống */}
            <div className="bg-white rounded-lg border border-[rgba(3,103,204,0.3)] shadow-[0px_4px_4px_0px_#0000000D] flex flex-col overflow-hidden h-[340px] lg:h-auto lg:flex-1 min-h-0 shrink-0 lg:shrink">
                <div className="pt-[8px] pl-[10px] border-b border-[rgba(3,103,204,0.3)] pb-[7px] font-normal text-[#484848] text-[14px] leading-none shrink-0">
                    Log hệ thống
                </div>

                <div className="flex gap-2 px-[15px] py-[8px] bg-[#F4F8FC] border-b border-[#E7ECFC] text-[12px] font-medium text-[#484848] leading-none shrink-0">
                    <span className="w-[85px] shrink-0">Ngày</span>
                    <span className="w-[75px] shrink-0">Thời gian</span>
                    <span className="flex-1 min-w-0">Nội dung</span>
                </div>

                <OverlayScrollbarsComponent
                    defer
                    className="flex-1 min-h-0 px-[15px] py-[4px]"
                    options={{ scrollbars: { autoHide: 'leave', autoHideDelay: 500, theme: 'os-theme-dark' } }}
                >
                    <div className="flex flex-col">
                        {logs.map((log) => (
                            <div
                                key={log.id}
                                className={`flex gap-2 text-[12px] h-[36px] items-center border-b border-dashed border-[#E7ECFC] min-w-0 ${log.colorClass}`}
                            >
                                <span className={`w-[85px] shrink-0 whitespace-nowrap ${log.colorClass}`}>{log.date}</span>
                                <span className={`w-[75px] shrink-0 whitespace-nowrap ${log.colorClass}`}>{log.time}</span>
                                <span className={`text-[12px] leading-tight truncate flex-1 min-w-0 ${log.colorClass}`} title={log.message}>
                                    {log.message}
                                </span>
                            </div>
                        ))}
                    </div>
                </OverlayScrollbarsComponent>
            </div>
        </div>
    );
}
