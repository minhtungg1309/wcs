'use client';

import React, { useMemo, useState, useEffect } from 'react';
import dayjs from 'dayjs';
import { Input, Select, DatePicker, ConfigProvider, Spin } from 'antd';
import Image from 'next/image';
import CustomTable from '@/components/ui/CustomTable';
import ModalThemeProvider from '@/components/ui/ModalThemeProvider';
import { useTableQuery } from '@/hook/useTableQuery';
import { getMaterials } from '../../materialAction';
import { getDiary, type DiaryItem } from '../diaryAction';
import { getDiaryColumns } from './DiaryColumn';

const { RangePicker } = DatePicker;

export default function DiaryTable() {
    const [materialOptions, setMaterialOptions] = useState<{ label: string; value: string }[]>([]);

    useEffect(() => {
        let active = true;
        void getMaterials({ limit: 1000 }).then((res) => {
            if (!active || !res.success || !Array.isArray(res.data)) return;
            setMaterialOptions(
                res.data.map((m) => ({
                    label: `${m.code} - ${m.name}`,
                    value: m.id,
                })),
            );
        });
        return () => { active = false; };
    }, []);

    const {
        data: rawData,
        total,
        isLoading,
        onPageChange,
        onSearchChange,
        params,
        setParams,
    } = useTableQuery<DiaryItem>({
        queryKey: 'material-diary-report',
        fetchFn: getDiary,
        initialParams: { page: 1, limit: 20 },
    });

    const dataTable: DiaryItem[] = useMemo(() => {
        if (!Array.isArray(rawData)) return [];
        return rawData.map((item, index) => ({
            ...item,
            stt: (params.page - 1) * params.limit + index + 1,
        }));
    }, [rawData, params.page, params.limit]);

    const handleDateChange = (dates: any) => {
        setParams((prev) => ({
            ...prev,
            start_date: dates && dates[0] ? dates[0].format('YYYY-MM-DD') : undefined,
            end_date: dates && dates[1] ? dates[1].format('YYYY-MM-DD') : undefined,
            page: 1,
        }));
    };

    const handleMaterialChange = (val?: string) => {
        setParams((prev) => ({
            ...prev,
            material_id: val || undefined,
            page: 1,
        }));
    };

    const handleTransactionTypeChange = (val?: string) => {
        setParams((prev) => ({
            ...prev,
            transaction_type: val || undefined,
            page: 1,
        }));
    };

    const selectMaterialOptions = useMemo(
        () => [{ label: 'Tất cả vật tư', value: '' }, ...materialOptions],
        [materialOptions],
    );

    const transactionTypeOptions = [
        { label: 'Tất cả loại biến động', value: '' },
        { label: 'Nhập kho', value: 'INBOUND' },
        { label: 'Xuất kho', value: 'OUTBOUND' },
        { label: 'Điều chỉnh', value: 'ADJUST' },
        { label: 'Chuyển vị trí', value: 'TRANSFER' },
        { label: 'Cắt tiêu hao', value: 'CUT_CONSUME' },
    ];

    const columns = useMemo(() => getDiaryColumns(), []);

    return (
        <ModalThemeProvider>
            <div className="flex flex-col h-full min-h-0">
                {/* Header toolbar giống Nhật ký biến động vật tư của Bình Cơ */}
                <div className="flex justify-between items-start shrink-0 flex-wrap gap-2 sm:gap-3 mb-2 sm:mb-0">
                    <div className="min-w-0 flex-1 mr-2">
                        <h2 className="text-[#373838] font-roboto font-medium leading-none tracking-normal pt-[10px] sm:pt-[18px] lg:text-[18px] text-[14px] truncate">
                            Nhật ký biến động vật tư
                        </h2>
                    </div>

                    <ConfigProvider
                        theme={{
                            components: {
                                Input: {
                                    colorBorder: '#DADBDD',
                                    hoverBorderColor: '#DADBDD',
                                    activeBorderColor: '#DADBDD',
                                    activeShadow: 'none',
                                },
                                Select: {
                                    colorBorder: '#DADBDD',
                                    hoverBorderColor: '#DADBDD',
                                    activeBorderColor: '#DADBDD',
                                },
                            },
                        }}
                    >
                        <div className="w-full lg:w-auto flex flex-wrap items-center gap-[10px] pt-0 sm:pt-[10px]">
                            {/* Input Search */}
                            <Input
                                placeholder="Nhập vào tìm kiếm"
                                allowClear
                                prefix={
                                    <Image
                                        src="/icon.svg/search.svg"
                                        alt="search"
                                        width={18}
                                        height={18}
                                        className="mr-[6px]"
                                    />
                                }
                                className="rounded-[8px] w-full sm:w-auto sm:flex-1 lg:flex-initial lg:!w-[250px]"
                                style={{ fontSize: '14px', height: '40px' }}
                                value={params.search || ''}
                                onChange={(e) => onSearchChange(e.target.value)}
                            />

                            {/* Select Vật tư */}
                            <Select
                                style={{ height: '40px' }}
                                placeholder="Chọn vật tư"
                                allowClear
                                showSearch
                                optionFilterProp="label"
                                className="rounded-[8px] !w-[calc(50%-5px)] sm:!w-auto sm:flex-1 lg:flex-initial lg:!w-[220px]"
                                onChange={handleMaterialChange}
                                onClear={() => handleMaterialChange('')}
                                options={selectMaterialOptions}
                                value={params.material_id || undefined}
                                suffixIcon={<Image src="/icon.svg/dow.svg" alt="dow" width={14} height={14} />}
                            />

                            {/* Select Loại biến động */}
                            <Select
                                style={{ height: '40px' }}
                                placeholder="Loại biến động"
                                allowClear
                                className="rounded-[8px] !w-[calc(50%-5px)] sm:!w-auto sm:flex-1 lg:flex-initial lg:!w-[180px]"
                                onChange={handleTransactionTypeChange}
                                onClear={() => handleTransactionTypeChange('')}
                                options={transactionTypeOptions}
                                value={params.transaction_type || undefined}
                                suffixIcon={<Image src="/icon.svg/dow.svg" alt="dow" width={14} height={14} />}
                            />

                            {/* RangePicker Thời gian */}
                            <div className="flex justify-between items-center w-full md:w-[270px] h-[40px] border border-[#DADBDD] rounded-[8px] bg-white px-[12px]">
                                <div className="flex-1 min-w-0">
                                    <RangePicker
                                        variant="borderless"
                                        allowClear
                                        value={[
                                            params.start_date ? dayjs(params.start_date) : null,
                                            params.end_date ? dayjs(params.end_date) : null,
                                        ]}
                                        className="w-full !px-0 [&_.ant-picker-range-separator]:!px-1"
                                        format="DD/MM/YYYY"
                                        placeholder={['Từ ngày', 'Đến ngày']}
                                        separator={<span className="text-[#54545499] text-[15px]">⇀</span>}
                                        suffixIcon={null}
                                        onChange={handleDateChange}
                                    />
                                </div>
                                <div className="flex-shrink-0 ml-1">
                                    <Image src="/icon.svg/date.svg" alt="date" width={16} height={16} />
                                </div>
                            </div>
                        </div>
                    </ConfigProvider>
                </div>

                <div className="w-full h-[1px] bg-gray-200 mb-[10px] mt-[8px] shrink-0" />

                {/* Data Table */}
                <div className="flex-1 min-h-0 relative">
                    {isLoading && (
                        <div className="absolute inset-0 bg-white/50 z-10 flex items-center justify-center">
                            <Spin size="large" />
                        </div>
                    )}
                    <CustomTable<DiaryItem>
                        dataTable={dataTable}
                        columns={columns}
                        keyIndex="id"
                        pagination={{
                            current: params.page,
                            pageSize: params.limit,
                            total,
                            onChange: onPageChange,
                        }}
                    />
                </div>
            </div>
        </ModalThemeProvider>
    );
}
