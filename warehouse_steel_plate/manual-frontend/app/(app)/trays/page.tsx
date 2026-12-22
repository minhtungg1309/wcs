import {
    getTrayTypes,
    getWarehouses,
    getMaterialSpecificationsList,
    getCurrentUserPermissions
} from "./trayAction";
import TrayTable from "./components/TrayTable";

export default async function TraysPage() {
    const [typesRes, warehousesRes, specsRes, permissions] = await Promise.all([
        getTrayTypes({ limit: 100 }),
        getWarehouses(),
        getMaterialSpecificationsList(),
        getCurrentUserPermissions(),
    ]);

    const trayTypes = typesRes.success && typesRes.data ? typesRes.data : [];
    const warehouses = warehousesRes.success && warehousesRes.data ? warehousesRes.data : [];
    const materialSpecs = specsRes.success && specsRes.data ? specsRes.data : [];

    return (
        <div className="flex flex-col bg-white rounded-[20px] w-full h-full overflow-hidden p-4">
            <TrayTable
                trayTypes={trayTypes}
                warehouses={warehouses}
                materialSpecs={materialSpecs}
                userPermissions={permissions}
            />
        </div>
    );
}
