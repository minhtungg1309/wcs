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
