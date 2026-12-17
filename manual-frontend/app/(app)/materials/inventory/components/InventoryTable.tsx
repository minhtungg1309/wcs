"use client";

import { useState, useEffect } from "react";
import Image from "next/image";
import { Input, Select, ConfigProvider, Spin } from "antd";
import CustomTable from "@/components/ui/CustomTable";
import ModalThemeProvider from "@/components/ui/ModalThemeProvider";
import { useTableQuery } from "@/hook/useTableQuery";
import { getMaterialGrades, getMaterials } from "../../materialAction";
import { getInventoryReport, type InventoryReportItem } from "../inventoryAction";
import { getInventoryColumns, ChildPositionsTable } from "./InventoryColumn";

interface OptionItem {
    label: string;
    value: string;
}

export default function InventoryTable() {
    const [selectedGradeId, setSelectedGradeId] = useState<string>("all");
    const [selectedMaterialId, setSelectedMaterialId] = useState<string>("all");
    const [selectedInStorage, setSelectedInStorage] = useState<string>("all");
    const [gradeOptions, setGradeOptions] = useState<OptionItem[]>([]);
    const [materialOptions, setMaterialOptions] = useState<OptionItem[]>([]);

    const {
        data: rawData,
        total,
        isLoading,
        onPageChange,
        onSearchChange,
        params,
        setParams,
    } = useTableQuery<InventoryReportItem>({
        queryKey: "material-inventory-report",
        fetchFn: getInventoryReport,
        initialParams: { limit: 20, page: 1 },
    });

    useEffect(() => {
        let active = true;
        const loadFilters = async () => {
            const [gradesRes, materialsRes] = await Promise.all([
                getMaterialGrades({ limit: 500 }),
                getMaterials({ limit: 1000 }),
            ]);
            if (!active) return;
            if (gradesRes.success && Array.isArray(gradesRes.data)) {
                setGradeOptions(
                    gradesRes.data.map((g) => ({
                        value: g.id,
                        label: g.name ? `${g.code} - ${g.name}` : g.code,
                    })),
                );
            }
            if (materialsRes.success && Array.isArray(materialsRes.data)) {
                setMaterialOptions(
                    materialsRes.data.map((m) => ({
                        value: m.id,
                        label: `${m.code} - ${m.name}`,
                    })),
                );
            }
        };
        void loadFilters();
        return () => { active = false; };
    }, []);

    const handleGradeChange = (val?: string) => {
        const selected = val || "all";
        setSelectedGradeId(selected);
        setParams((prev) => ({
            ...prev,
            material_grade_id: selected === "all" ? undefined : selected,
            page: 1,
        }));
    };

    const handleMaterialChange = (val?: string) => {
        const selected = val || "all";
        setSelectedMaterialId(selected);
        setParams((prev) => ({
            ...prev,
            material_id: selected === "all" ? undefined : selected,
            page: 1,
        }));
    };

    const handleInStorageChange = (val?: string) => {
        const selected = val || "all";
        setSelectedInStorage(selected);
        setParams((prev) => ({
            ...prev,
            in_storage: selected === "all" ? undefined : selected === "true",
            page: 1,
        }));
    };

    const inStorageOptions: OptionItem[] = [
        { label: "Tất cả vị trí", value: "all" },
        { label: "Lưu trữ trong kho", value: "true" },
        { label: "Chưa vào ô (Ngoài kho)", value: "false" },
    ];

    return (
        <div className="flex flex-col h-full min-h-0">
            {/* Header toolbar giống Theo dõi tồn kho vật tư của Bình Cơ */}
            <div className="flex justify-between items-start shrink-0 flex-wrap gap-2 sm:gap-3 mb-2 sm:mb-0">
                <div className="min-w-0 flex-1 mr-2">
                    <h2 className="text-[#373838] font-roboto font-medium leading-none tracking-normal pt-[10px] sm:pt-[18px] lg:text-[18px] text-[14px] truncate">
                        Theo dõi tồn kho vật tư
                    </h2>
                </div>

                <ModalThemeProvider>
                    <ConfigProvider
                        theme={{
                            components: {
                                Input: {
                                    colorBorder: "#DADBDD",
                                    hoverBorderColor: "#DADBDD",
                                    activeBorderColor: "#DADBDD",
                                    activeShadow: "none",
                                },
                                Select: {
                                    colorBorder: "#DADBDD",
                                    hoverBorderColor: "#DADBDD",
                                    activeBorderColor: "#DADBDD",
                                },
                            },
                        }}
                    >
                        <div className="w-full lg:w-auto flex flex-wrap items-center gap-[10px] pt-0 sm:pt-[10px]">
                            <Input
                                placeholder="Nhập vào tìm kiếm"
                                prefix={
                                    <Image
                                        src="/icon.svg/search.svg"
                                        alt="search"
                                        width={18}
                                        height={18}
                                        className="mr-[6px]"
                                    />
                                }
                                allowClear
                                className="rounded-[8px] w-full lg:!w-[260px]"
                                style={{ fontSize: "14px", height: "40px" }}
                                value={params.search || ""}
                                onChange={(e) => onSearchChange(e.target.value)}
                            />

                            <Select
                                placeholder="Chọn mác thép"
                                allowClear
                                showSearch
                                optionFilterProp="label"
                                className="rounded-[8px] !w-[calc(50%-5px)] sm:!w-auto sm:flex-1 lg:flex-initial lg:!w-[190px]"
                                style={{ height: "40px" }}
                                value={selectedGradeId === "all" ? undefined : selectedGradeId}
                                onChange={handleGradeChange}
                                onClear={() => handleGradeChange("all")}
                                options={[{ label: "Tất cả mác thép", value: "all" }, ...gradeOptions]}
                                suffixIcon={<Image src="/icon.svg/dow.svg" alt="down" width={14} height={14} />}
                            />

                            <Select
                                placeholder="Vị trí tồn kho"
                                allowClear
                                className="rounded-[8px] !w-[calc(50%-5px)] sm:!w-auto sm:flex-1 lg:flex-initial lg:!w-[210px]"
                                style={{ height: "40px" }}
                                value={selectedInStorage === "all" ? undefined : selectedInStorage}
                                onChange={handleInStorageChange}
                                onClear={() => handleInStorageChange("all")}
                                options={inStorageOptions}
                                suffixIcon={<Image src="/icon.svg/dow.svg" alt="down" width={14} height={14} />}
                            />

                            <Select
                                placeholder="Chọn vật tư"
                                allowClear
                                showSearch
                                optionFilterProp="label"
                                className="rounded-[8px] w-full sm:!w-auto sm:flex-1 lg:flex-initial lg:!w-[250px]"
                                style={{ height: "40px" }}
                                value={selectedMaterialId === "all" ? undefined : selectedMaterialId}
                                onChange={handleMaterialChange}
                                onClear={() => handleMaterialChange("all")}
                                options={[{ label: "Tất cả vật tư", value: "all" }, ...materialOptions]}
                                suffixIcon={<Image src="/icon.svg/dow.svg" alt="down" width={14} height={14} />}
                            />
                        </div>
                    </ConfigProvider>
                </ModalThemeProvider>
            </div>

            <div className="w-full h-[1px] bg-gray-200 mb-[10px] mt-[8px] shrink-0" />

            {/* Expandable Table */}
            <div className="flex-1 min-h-0 relative">
                {isLoading && (
                    <div className="absolute inset-0 bg-white/50 z-10 flex items-center justify-center">
                        <Spin size="large" />
                    </div>
                )}
                <CustomTable
                    dataTable={rawData}
                    columns={getInventoryColumns({ page: params.page, limit: params.limit })}
                    keyIndex="material_specification_id"
                    pagination={{
                        current: params.page,
                        pageSize: params.limit,
                        total,
                        onChange: onPageChange,
                    }}
                    expandable={{
                        expandedRowRender: (record: InventoryReportItem) => (
                            <ChildPositionsTable positions={record.positions} />
                        ),
                        expandIcon: ({ expanded, onExpand, record }) => (
                            <Image
                                src={expanded ? "/icon.svg/minus-square.svg" : "/icon.svg/add-square.svg"}
                                alt="Expand"
                                width={18}
                                height={18}
                                className="cursor-pointer hover:opacity-80 transition-opacity inline-block align-middle"
                                onClick={(e) => onExpand(record, e)}
                            />
                        ),
                        expandedRowClassName: () => "no-padding-expanded-row",
                    }}
                />
            </div>
        </div>
    );
}
