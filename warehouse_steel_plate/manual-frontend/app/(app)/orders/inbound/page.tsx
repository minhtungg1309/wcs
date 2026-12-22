import OrderListPage from "../components/OrderListPage";

export default function InboundOrdersPage() {
  return (
    <div className="flex flex-col bg-white rounded-[20px] w-full h-full overflow-hidden px-[15px] pb-[15px]">
      <OrderListPage orderType="INBOUND" />
    </div>
  );
}
