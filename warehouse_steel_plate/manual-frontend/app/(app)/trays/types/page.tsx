import { getCurrentUserPermissions } from "../trayAction";
import TrayTypeTable from "./components/TrayTypeTable";

export default async function TrayTypesPage() {
    const permissions = await getCurrentUserPermissions();

    return (
        <div className="flex flex-col bg-white rounded-[20px] w-full h-full overflow-hidden p-4">
            <TrayTypeTable userPermissions={permissions} />
        </div>
    );
}
