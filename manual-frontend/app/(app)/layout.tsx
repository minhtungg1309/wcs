import AppLayoutComponents from "./components/AppLayoutComponents";

const WCS_MENU_DATA = [
    {
        id: "wcs-map-group",
        name: "Quản lý WCS",
        code: "WCS_MAP",
        icon: "FaWarehouse",
        order_number: 1,
        children: [
            {
                id: "wcs-sites",
                name: "Cấu hình bản đồ kho",
                code: "WCS_SITES",
                icon: "FaMapMarkedAlt",
                path: "/warehouse",
                order_number: 1,
            },
            {
                id: "wcs-devices",
                name: "Quản lý thiết bị & Gateway",
                code: "WCS_DEVICES",
                icon: "FaRobot",
                path: "/devices",
                order_number: 2,
            },
            {
                id: "wcs-workflows",
                name: "Kịch bản Workflow",
                code: "WCS_WORKFLOWS",
                icon: "FaProjectDiagram",
                path: "/workflows",
                order_number: 3,
            },
        ],
    },
];

export default async function RootLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    return (
        <AppLayoutComponents
            menuData={WCS_MENU_DATA}
            username="WCS Operator"
            isAdmin={true}
            mustChangePassword={false}
        >
            {children}
        </AppLayoutComponents>
    );
}
