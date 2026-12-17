import WorkflowTable from "./WorkflowTable";
import { listWcsSites } from "../wcsActions";

export default async function WorkflowContent() {
    try {
        const response = await listWcsSites();

        if (!response.ok) {
            return (
                <div className="flex flex-col bg-white rounded-[20px] p-6">
                    <h3 className="text-lg font-semibold mb-2">Lỗi tải dữ liệu WCS</h3>
                    <p className="text-sm text-red-700 mb-4">{response.error}</p>
                    <p className="text-sm text-gray-500">
                        Kiểm tra WCS backend đang chạy tại <code>http://localhost:8090/api/v1/wcs</code>.
                    </p>
                </div>
            );
        }

        return (
            <div className="h-full flex flex-col">
                <WorkflowTable raw={response.data} />
            </div>
        );
    } catch (err: any) {
        if (err?.digest?.startsWith('NEXT_REDIRECT')) throw err;
        console.error("Failed to load WCS sites:", err);
        const message = err?.message || "Không thể tải danh sách kho từ WCS";
        return (
            <div className="flex flex-col bg-white rounded-[20px] p-6">
                <h3 className="text-lg font-semibold mb-2">Lỗi tải dữ liệu</h3>
                <p className="text-sm text-gray-600 mb-4">{message}</p>
                <p className="text-sm text-gray-500">Vui lòng thử làm mới trang hoặc kiểm tra kết nối WCS.</p>
            </div>
        );
    }
}
