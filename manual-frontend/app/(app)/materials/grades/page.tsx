import { getCurrentUserPermissions } from "../materialAction";
import MaterialGradeTable from "./components/MaterialGradeTable";

export default async function MaterialGradesPage() {
    const permissions = await getCurrentUserPermissions();

    return (
        <div className="flex flex-col bg-white rounded-[20px] w-full h-full overflow-hidden p-4">
            <MaterialGradeTable userPermissions={permissions} />
        </div>
    );
}
