import { Space } from "antd";
import type { ColumnsType } from "antd/es/table";
import ActionIcon from "@/components/ui/ActionIcon";
import { TrayJob } from "../jobAction";

const statusLabels: Record<string, string> = {
    COMPLETED: "Hoàn tất",
    PENDING: "Chờ xử lý",
    RUNNING: "Đang thực hiện",
    FAILED: "Thất bại",
    CANCELLED: "Đã hủy",
};

interface JobColumnsProps {
    onView?: (job: TrayJob) => void;
}

export const getJobColumns = ({
    onView,
}: JobColumnsProps = {}): ColumnsType<TrayJob> => [
    {
        title: "STT",
        key: "index",
        width: 70,
        className: "stt-column",
        align: "center",
        render: (_: any, __: any, index: number) => index + 1,
    },
    {
        title: "Mã job",
        dataIndex: "code",
        key: "code",
        width: 210,
        align: "center",
        render: (text: string, job: TrayJob) => (
            <div className="flex flex-col items-center gap-0.5">
                <span>{text || ""}</span>
                {job.order?.code && (
                    <span className="text-[11px] px-1.5 py-0.5 rounded bg-blue-50 text-[#076EB8] font-medium">
                        Phiếu: {job.order.code}
                    </span>
                )}
            </div>
        ),
    },
    {
        title: "Loại job",
        dataIndex: "job_type",
        key: "job_type",
        width: 130,
        align: "center",
        render: (type: string) => {
            const isInbound = type === "INBOUND";
            return (
                <span
                    style={{
                        color: isInbound ? "#148634" : "#1849D6",
                        backgroundColor: isInbound ? "#DBFFE5" : "#D2DDFF",
                        padding: "5px 12px",
                        borderRadius: "20px",
                        fontSize: "14px",
                        fontWeight: 400,
                        fontFamily: "roboto",
                        lineHeight: "100%",
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        height: "26px",
                    }}
                >
                    {isInbound ? "Nhập khay" : "Xuất khay"}
                </span>
            );
        },
    },
    {
        title: "Mã khay",
        key: "tray_code",
        width: 140,
        align: "center",
        render: (_: any, job: TrayJob) => job.tray?.tray_code ?? "—",
    },
    {
        title: "Vị trí nguồn",
        key: "from_location",
        width: 150,
        align: "center",
        render: (_: any, job: TrayJob) => job.from_location?.code ?? "Ngoài tower",
    },
    {
        title: "Vị trí đích",
        key: "to_location",
        width: 150,
        align: "center",
        render: (_: any, job: TrayJob) => job.to_location?.code ?? "Ngoài tower",
    },
    {
        title: "Trạng thái",
        dataIndex: "status",
        key: "status",
        width: 150,
        align: "center",
        render: (status: string) => {
            const isCompleted = status === "COMPLETED";
            const isFailed = status === "FAILED" || status === "CANCELLED";
            const isRunning = status === "RUNNING";

            let color = "#5F5D5D";
            let bg = "#F5F5F5";

            if (isCompleted) {
                color = "#148634";
                bg = "#DBFFE5";
            } else if (isFailed) {
                color = "#D32F2F";
                bg = "#FFEBEE";
            } else if (isRunning) {
                color = "#076EB8";
                bg = "#E6F4FF";
            } else {
                color = "#E65100";
                bg = "#FFF3E0";
            }

            return (
                <span
                    style={{
                        color,
                        backgroundColor: bg,
                        padding: "5px 12px",
                        borderRadius: "20px",
                        fontSize: "14px",
                        fontWeight: 400,
                        fontFamily: "roboto",
                        lineHeight: "100%",
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        height: "26px",
                    }}
                >
                    {statusLabels[status] ?? status}
                </span>
            );
        },
    },
    {
        title: "Thời gian tạo",
        dataIndex: "created_at",
        key: "created_at",
        width: 180,
        align: "center",
        render: (created_at: string) =>
            created_at
                ? new Date(created_at).toLocaleString("vi-VN", {
                      timeZone: "Asia/Ho_Chi_Minh",
                  })
                : "—",
    },
    {
        title: "Hành động",
        key: "action",
        align: "center",
        width: 120,
        render: (_: any, record: TrayJob) => (
            <Space size={6}>
                <ActionIcon
                    type="view"
                    width={20}
                    height={20}
                    title="Xem chi tiết"
                    onClick={() => onView && onView(record)}
                />
            </Space>
        ),
    },
];
