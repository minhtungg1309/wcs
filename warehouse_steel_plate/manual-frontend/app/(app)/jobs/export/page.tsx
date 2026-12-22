import { cookies } from "next/headers";
import { getCurrentUserPermissions, getWarehouses } from "../../trays/trayAction";
import JobTable from "../components/JobTable";

export default async function JobsPage() {
    const cookieStore = await cookies();
    const currentWarehouseId = cookieStore.get("selectedWarehouseId")?.value;
    const [warehouseResult, permissions] = await Promise.all([getWarehouses(), getCurrentUserPermissions()]);
    const warehouses = warehouseResult.success ? warehouseResult.data ?? [] : [];

    const hasValidWarehouse = Boolean(
        currentWarehouseId && warehouses.some((w: { id?: string }) => w.id === currentWarehouseId)
    );
    const defaultWarehouseId = (hasValidWarehouse ? currentWarehouseId : warehouses[0]?.id) || "";

    return (
        <div className="flex flex-col bg-white rounded-[20px] w-full h-full overflow-hidden p-4">
            <JobTable key="OUTBOUND" jobType="OUTBOUND" defaultWarehouseId={defaultWarehouseId} permissions={permissions} />
        </div>
    );
}
