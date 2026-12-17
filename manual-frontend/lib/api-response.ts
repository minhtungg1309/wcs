/** Adapt the HTTP envelope for existing UI actions while they migrate to data/meta. */
export function adaptApiResponse(payload: unknown, endpoint: string): unknown {
    if (!payload || typeof payload !== 'object' || !('success' in payload) ||
        payload.success !== true || !('data' in payload)) return payload;

    const envelope = payload as { data: unknown; meta?: Record<string, unknown>; message?: string };
    const path = endpoint.split('?')[0].replace(/^\/+|\/+$/g, '');
    if (path === 'menu/tree') return envelope.data;
    if (envelope.data !== null && typeof envelope.data !== 'object') return envelope.data;
    const fields = envelope.data && !Array.isArray(envelope.data) ? envelope.data : {};
    return {
        status: 'success',
        success: true,
        elements: envelope.data,
        ...fields,
        ...envelope.meta,
        data: envelope.data,
        ...(envelope.message ? { message: envelope.message } : {}),
    };
}

export function apiErrorMessage(payload: unknown): string | undefined {
    if (!payload || typeof payload !== 'object' || !('error' in payload)) return undefined;
    const error = payload.error;
    if (!error || typeof error !== 'object' || !('message' in error) || typeof error.message !== 'string') return undefined;
    if ('details' in error && Array.isArray(error.details)) {
        const details = error.details.filter((value): value is string => typeof value === 'string');
        if (details.length) return details.join(', ');
    }
    return error.message;
}
