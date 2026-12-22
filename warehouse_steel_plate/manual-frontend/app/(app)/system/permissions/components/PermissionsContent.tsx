import PermissionsTable from "./PermissionsTable";
import { getAllResources, getAllActions } from "../permissionsAction";

export default async function PermissionsContent() {
    const [resourcesRes, actionsRes] = await Promise.all([
        getAllResources(),
        getAllActions(),
    ]);

    const resources = Array.isArray(resourcesRes?.data)
        ? resourcesRes.data
        : (resourcesRes?.data?.elements || resourcesRes?.data?.data || []);

    const actions = Array.isArray(actionsRes?.data)
        ? actionsRes.data
        : (actionsRes?.data?.elements || actionsRes?.data?.data || []);

    const resourceOptions = resources.map((r: any) => ({
        label: `${r.name} (${r.code})`,
        value: r.id,
        code: r.code,
        name: r.name,
    }));

    const actionOptions = actions.map((a: any) => ({
        label: `${a.name} (${a.code})`,
        value: a.id,
        code: a.code,
        name: a.name,
    }));

    return (
        <div className="h-full flex flex-col">
            <PermissionsTable
                resourceOptions={resourceOptions}
                actionOptions={actionOptions}
            />
        </div>
    );
}
