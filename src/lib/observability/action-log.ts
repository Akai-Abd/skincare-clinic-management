/**
 * PHI-safe structured error logger for Server Actions.
 * Emits single-line JSON with only `{ level, event, code }` so raw database,
 * storage, or auth error objects (`message`, `details`, `hint`) never leak
 * patient data or schema details into logs.
 */
function normalizeCodeValue(value: unknown, allowFiniteNumber: boolean): string | null {
    if (typeof value === 'string') {
        const trimmed = value.trim()
        return trimmed.length > 0 ? trimmed : null
    }
    if (allowFiniteNumber && typeof value === 'number' && Number.isFinite(value)) {
        return String(value)
    }
    return null
}

function extractErrorCode(error: unknown): string | null {
    if (!error || typeof error !== 'object') {
        return null
    }
    if ('code' in error) {
        const code = normalizeCodeValue((error as { code?: unknown }).code, false)
        if (code !== null) {
            return code
        }
    }
    if ('statusCode' in error) {
        return normalizeCodeValue((error as { statusCode?: unknown }).statusCode, true)
    }
    return null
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
