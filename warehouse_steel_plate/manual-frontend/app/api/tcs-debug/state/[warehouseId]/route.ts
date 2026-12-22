import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET(
    _request: Request,
    context: { params: Promise<{ warehouseId: string }> }
) {
    const { warehouseId } = await context.params;
    const baseUrl = process.env.TCS_DEBUG_BASE_INTERNAL || "http://localhost:8082";
    const normalizedBase = baseUrl.endsWith("/") ? baseUrl.slice(0, -1) : baseUrl;
    const url = `${normalizedBase}/debug/state/${encodeURIComponent(warehouseId)}`;

    try {
        const response = await fetch(url, {
            method: "GET",
            headers: {
                Accept: "application/json",
            },
            cache: "no-store",
        });

        const text = await response.text();
        const contentType = response.headers.get("content-type") || "";
        const body = contentType.includes("application/json")
            ? JSON.parse(text || "{}")
            : { message: text };

        if (!response.ok) {
            return NextResponse.json(
                {
                    error: body?.message || body?.error || `TCS debug returned ${response.status}`,
                    detail: body,
                    upstream: url,
                },
                { status: response.status }
            );
        }

        return NextResponse.json(body, {
            headers: {
                "Cache-Control": "no-store",
            },
        });
    } catch (_error: unknown) {
        return NextResponse.json(
            {
                robot_positions: {},
                message: "TCS debug service is not available (Manual Warehouse)",
            },
            {
                status: 200,
                headers: {
                    "Cache-Control": "no-store",
                },
            }
        );
    }
}
