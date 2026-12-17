import { getMaterialGrades, getCurrentUserPermissions } from "./materialAction";
import MaterialTable from "./components/MaterialTable";

export default async function MaterialsPage() {
    const [gradesRes, permissions] = await Promise.all([
        getMaterialGrades({ limit: 100 }),
        getCurrentUserPermissions(),
    ]);

    const grades = gradesRes.success && gradesRes.data ? gradesRes.data : [];

    return (
        <div className="flex flex-col bg-white rounded-[20px] w-full h-full overflow-hidden p-4">
            <MaterialTable
                materialGrades={grades}
                userPermissions={permissions}
            />
        </div>
    );
}
