"use client";

import { useEffect, useState } from "react";
import { ConfigProvider, Space } from "antd";
import SeachComponent from "@/components/ui/SeachComponent";
import CustomTable from "@/components/ui/CustomTable";
import ActionIcon from "@/components/ui/ActionIcon";
import ModalThemeProvider from "@/components/ui/ModalThemeProvider";
import { useTableQuery } from "@/hook/useTableQuery";
import { getJobs, type TrayJob } from "../jobAction";
import { getJobColumns } from "./JobColumn";
import ModalCreateJob from "./ModalCreateJob";
import ModalJobDetail from "./ModalJobDetail";

interface JobTableProps {
    jobType: TrayJob["job_type"];
    defaultWarehouseId?: string;
    permissions: string[];
}

export default function JobTable({
    jobType,
    defaultWarehouseId = "",
    permissions = [],
}: JobTableProps) {
    const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
    const [viewingJob, setViewingJob] = useState<TrayJob | null>(null);

    const inbound = jobType === "INBOUND";
    const grants = permissions.map((permission) =>
        permission.trim().toUpperCase().replace(/_(READ|UPDATE)$/, ":$1")
    );
    const canCreate =
        grants.includes("TRAY:UPDATE") &&
        (!inbound || grants.includes("WAREHOUSE:READ"));

    const {
        data: rawData,
        total,
        refetch,
        onPageChange,
        onSearchChange,
        params,
        setParams,
    } = useTableQuery<TrayJob, { warehouse_id: string }>({
        queryKey: `jobs-${jobType}`,
        fetchFn: (query) => getJobs({ ...query, job_type: jobType }),
        initialParams: { warehouse_id: defaultWarehouseId, limit: 20 },
    });

    // Lắng nghe khi người dùng đổi kho ở Header
    useEffect(() => {
        const handleWarehouseChanged = (e: any) => {
            const newWarehouseId = e?.detail?.warehouseId;
            if (newWarehouseId) {
                setParams((prev) => ({
                    ...prev,
                    warehouse_id: newWarehouseId,
                    page: 1,
                }));
            }
        };

        window.addEventListener("warehouse_changed", handleWarehouseChanged);
        return () => {
            window.removeEventListener("warehouse_changed", handleWarehouseChanged);
        };
    }, [setParams]);

    return (
        <ModalThemeProvider>
            <div className="flex flex-col h-full min-h-0">
                {/* Header Toolbar */}
                <div className="flex justify-between items-start shrink-0">
                    <div className="min-w-0 flex-1 mr-2">
                        <h2 className="text-[#373838] font-roboto font-medium leading-none tracking-normal lg:text-[16px] text-[14px] truncate">
                            {inbound ? "Quản lý job nhập khay" : "Quản lý job xuất khay"}
                        </h2>
                        <p className="text-[#5F5D5D] !leading-none font-roboto font-normal leading-normal tracking-normal mt-[8px] lg:text-[14px] text-[12px] truncate">
                            Tổng số: {total} lệnh
                        </p>
                    </div>

                    <ConfigProvider
                        theme={{
                            components: {
                                Input: {
                                    colorBorder: "#DADBDD",
                                    hoverBorderColor: "#DADBDD",
                                    activeBorderColor: "#DADBDD",
                                    activeShadow: "none",
                                },
                            },
                        }}
                    >
                        <Space style={{ gap: 15 }}>
                            <SeachComponent
                                aria-label="Tìm job"
                                placeholder="Tìm theo mã job, mã khay"
                                className="!w-[220px] lg:!w-[300px]"
                                value={params.search}
                                onValueChange={onSearchChange}
                            />

                            <ActionIcon
                                type="create"
                                title="Tạo job"
                                width={40}
                                height={40}
                                onClick={() => setIsCreateModalOpen(true)}
                                disabled={!canCreate || !params.warehouse_id}
                            />
                        </Space>
                    </ConfigProvider>
                </div>

                <div className="w-full h-[1px] bg-gray-200 mb-[10px] mt-[5px] shrink-0"></div>

                {/* Table Content */}
                <div className="flex-1 min-h-0">
                    <CustomTable
                        dataTable={rawData}
                        columns={getJobColumns({
                            onView: (job) => setViewingJob(job),
                        })}
                        keyIndex="id"
                        pagination={{
                            current: params.page,
                            pageSize: params.limit,
                            total,
                            onChange: onPageChange,
                        }}
                    />
                </div>

                {/* Create Job Modal */}
                {isCreateModalOpen && (
                    <ModalCreateJob
                        open={isCreateModalOpen}
                        warehouseId={params.warehouse_id}
                        jobType={jobType}
                        onClose={() => setIsCreateModalOpen(false)}
                        onSuccess={() => {
                            setIsCreateModalOpen(false);
                            void refetch();
                        }}
                    />
                )}

                {/* Job Detail Modal */}
                {viewingJob && (
                    <ModalJobDetail
                        open={Boolean(viewingJob)}
                        job={viewingJob}
                        warehouseId={viewingJob.warehouse_id || params.warehouse_id}
                        canComplete={canCreate}
                        canCancel={grants.includes("JOB:UPDATE")}
                        onArrived={() => {
                            setViewingJob((job) => job?.id === viewingJob.id && job.to_location
                                ? { ...job, to_location: { ...job.to_location, is_occupied: true } }
                                : job);
                            void refetch();
                        }}
                        onCompleted={() => {
                            setViewingJob(null);
                            void refetch();
                        }}
                        onClose={() => setViewingJob(null)}
                    />
                )}
            </div>
        </ModalThemeProvider>
    );
}
