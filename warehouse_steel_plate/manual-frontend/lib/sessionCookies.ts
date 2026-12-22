import { cookies } from "next/headers";

/** Every cookie written at login (see loginAction) plus legacy ones. */
const SESSION_COOKIES = [
    "accessToken",
    "refreshToken",
    "username",
    "accountName",
    "accountCode",
    "accountId",
    "userRoles",
    "selectedWarehouseId",
] as const;

/**
 * Options for every session cookie. `Secure` is opt-in through
 * SESSION_COOKIE_SECURE=true so the app keeps working on plain-HTTP
 * intranet deployments; turn it on whenever the site is served over HTTPS.
 */
export function sessionCookieOptions(maxAge: number, httpOnly = false) {
    return {
        httpOnly,
        path: "/",
        secure: false,
        sameSite: "lax" as const,
        maxAge,
    };
}

/** Removes all session cookies; used by logout and after a password change. */
export async function clearSessionCookies(): Promise<void> {
    const store = await cookies();
    for (const name of SESSION_COOKIES) store.delete(name);
}
