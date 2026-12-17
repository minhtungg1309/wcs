import AppLayoutComponents from "./components/AppLayoutComponents";
import { cookies } from "next/headers";
import { getAuthenticatedLayout } from "@/lib/data/cached-layout";
import { redirect } from "next/navigation";

export default async function RootLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    const cookieStore = await cookies();
    const token = cookieStore.get("accessToken")?.value || "";
    let username = "";

    let isAdmin = false;
    let mustChangePassword = false;
    // 1. Nếu không có token -> đá về trang login
    if (!token) {
        redirect("/login");
    }

    let menuData = [];
    try {
        const identity = await getAuthenticatedLayout(token);
        menuData = identity.menus;
        username = identity.user?.name || identity.user?.username || "";
        isAdmin = identity.user?.roles?.includes("ADMIN") === true;
        mustChangePassword = identity.user?.must_change_password === true;
    } catch (error: any) {
        console.error("Error fetching sidebar menu:", error);
        // Token hết hạn hoặc không hợp lệ → đá về login
        if (error?.status === 401 || error?.status === 403) {
            redirect("/login");
        }
    }

    return (
        <AppLayoutComponents menuData={menuData} username={username} isAdmin={isAdmin} mustChangePassword={mustChangePassword}>
            {children}
        </AppLayoutComponents>
    );
}