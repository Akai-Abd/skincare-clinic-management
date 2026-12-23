const PROJECT_ID_SEGMENT_PATTERN = /^\d+$/
const DISALLOWED_DSN_CHARS_PATTERN = /["'\s*]/

/**
 * Validates a raw Sentry DSN string and returns the trimmed DSN only when it matches
 * the standard `https://<publicKey>@<host>/<numericProjectId>` shape.
 * Returns `null` for empty, quoted, whitespace-containing, wildcard, or malformed values
 * so callers skip `Sentry.init()` silently instead of emitting console errors.
 */
export function parseValidSentryDsn(raw: string | undefined | null): string | null {
    if (typeof raw !== 'string') {
        return null
    }

    const trimmed = raw.trim()
    if (!trimmed || DISALLOWED_DSN_CHARS_PATTERN.test(trimmed)) {
        return null
    }

    let parsed: URL
    try {
        parsed = new URL(trimmed)
    } catch {
        return null
    }

    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        return null
    }

    if (!parsed.username || !parsed.hostname) {
        return null
    }

    const segments = parsed.pathname.split('/').filter((segment) => segment.length > 0)
    const projectId = segments.at(-1)
    if (!projectId || !PROJECT_ID_SEGMENT_PATTERN.test(projectId)) {
        return null
    }

    return trimmed
}
