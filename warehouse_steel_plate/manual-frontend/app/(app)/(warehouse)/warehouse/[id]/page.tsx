"use client";
import { Suspense, useCallback, useEffect, useState } from "react";
import ProfileContent from "./components/ProfileContent";
import WcsWarehouseSyncPanel from "./components/WcsWarehouseSyncPanel";
import LoadingComponent from "@/components/ui/LoadingComponent";
import { useParams } from "next/navigation";
import { getWarehouseById } from "../warehouseAcction";

export default function WarehouseConfigPage() {
    const params = useParams();
    const id = params.id as string;
    const [warehouse, setWarehouse] = useState<any>(null);
    const [loaded, setLoaded] = useState(false);

    const loadWarehouse = useCallback(async () => {
        try {
            const res: any = await getWarehouseById(id);
            setWarehouse(res?.data ?? res);
        } finally {
            setLoaded(true);
        }
    }, [id]);

    useEffect(() => {
        if (id) void loadWarehouse();
    }, [id, loadWarehouse]);

    if (!loaded) {
        return (
            <div className="flex items-center justify-center min-h-full w-full">
                <LoadingComponent />
            </div>
        );
    }

    if (warehouse?.map_source === "WCS") {
        return (
            <div className="flex flex-col h-full">
                <WcsWarehouseSyncPanel
                    warehouseId={id}
                    warehouse={warehouse}
                    onRefreshWarehouse={() => void loadWarehouse()}
                />
            </div>
        );
    }

    return (
        <Suspense fallback={<div className="flex items-center justify-center min-h-full w-full"><LoadingComponent /></div>}>
            <div className="flex flex-col h-full">
                <ProfileContent id={id} />
            </div>
        </Suspense>
    );
}
