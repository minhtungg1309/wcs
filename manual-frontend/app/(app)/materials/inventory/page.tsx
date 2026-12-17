import InventoryTable from "./components/InventoryTable";

export default function MaterialInventoryPage() {
    return (
        <div className="flex flex-col bg-white rounded-[20px] w-full h-full overflow-hidden p-4">
            <InventoryTable />
        </div>
    );
}
