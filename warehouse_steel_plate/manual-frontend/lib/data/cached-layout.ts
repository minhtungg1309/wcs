
import { serverFetch } from "@/lib/serverFetch";

export async function getAuthenticatedLayout(token: string) {
    try {
        const data = await serverFetch<any>(
            "authorization/me",
            {
                method: "GET",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${token}`,
                },
                cache: "no-store",
            }
        );
        return { menus: data?.menus || [], user: data?.user };
    } catch (error) {
        console.error("Error fetching menu in getCachedMenuSideBar:", error);
        throw error;
    }
}