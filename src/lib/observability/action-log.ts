/**
 * PHI-safe structured error logger for Server Actions.
 * Emits single-line JSON with only `{ level, event, code }` so raw database,
 * storage, or auth error objects (`message`, `details`, `hint`) never leak
 * patient data or schema details into logs.
 */
function extractErrorCode(error: unknown): string | null {
    if (!error || typeof error !== 'object' || !('code' in error)) {
        return null
    }
    const candidate = (error as { code?: unknown }).code
    if (typeof candidate !== 'string') {
        return null
    }
    const trimmed = candidate.trim()
    return trimmed.length > 0 ? trimmed : null
}

export function logActionError(
    event: string,
    error?: { code?: string | null } | unknown,
): void {
    console.error(
        JSON.stringify({
            level: 'error',
            event,
            code: extractErrorCode(error),
        }),
    )
}
