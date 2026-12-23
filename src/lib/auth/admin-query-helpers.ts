export interface PostgrestErrorLike {
    code?: string | null
    message?: string | null
}

const MISSING_RELATION_CODES = new Set(['42P01', 'PGRST205'])
const MISSING_RPC_CODES = new Set(['42883', 'PGRST202'])

/** Returns true when a PostgREST/Postgres error indicates a table/view does not exist yet. */
export function isMissingRelationError(error: PostgrestErrorLike | null | undefined): boolean {
    return typeof error?.code === 'string' && MISSING_RELATION_CODES.has(error.code)
}

/** Returns true when a PostgREST/Postgres error indicates an RPC function does not exist yet. */
export function isMissingRpcError(error: PostgrestErrorLike | null | undefined): boolean {
    return typeof error?.code === 'string' && MISSING_RPC_CODES.has(error.code)
}

export interface FetchAllRowsOptions {
    pageSize?: number
    maxRows?: number
}

export interface FetchAllRowsResult<T> {
    data: T[]
    error: PostgrestErrorLike | null
    truncated: boolean
}

/**
 * Fetches paginated rows via `.range(from, to)` until exhausted or `maxRows` is reached.
 * Avoids silent PostgREST/app-level 200-row caps while keeping memory bounded.
 */
export async function fetchAllRows<T>(
    fetchPage: (
        from: number,
        to: number,
    ) => PromiseLike<{
        data: T[] | null
        error: PostgrestErrorLike | null
    }>,
    options?: FetchAllRowsOptions,
): Promise<FetchAllRowsResult<T>> {
    const rawPageSize = options?.pageSize
    const safePageSize =
        typeof rawPageSize === 'number' && Number.isFinite(rawPageSize) && rawPageSize > 0
            ? Math.trunc(rawPageSize)
            : 500
    const rawMaxRows = options?.maxRows
    const safeMaxRows =
        typeof rawMaxRows === 'number' && Number.isFinite(rawMaxRows) && rawMaxRows > 0
            ? Math.trunc(rawMaxRows)
            : 10_000
    const pageSize = Math.max(1, Math.min(safePageSize, 1000))
    const maxRows = Math.max(1, safeMaxRows)
    const rows: T[] = []
    let from = 0
    let truncated = false

    while (rows.length < maxRows) {
        const to = from + pageSize - 1
        const { data, error } = await fetchPage(from, to)
        if (error) {
            return { data: rows, error, truncated: false }
        }

        const page = data ?? []
        if (page.length === 0) {
            break
        }

        const remaining = maxRows - rows.length
        if (page.length > remaining) {
            rows.push(...page.slice(0, remaining))
            truncated = true
            break
        }

        rows.push(...page)
        if (page.length < pageSize) {
            break
        }
        if (rows.length >= maxRows) {
            // Check whether at least one row exists beyond the cap before flagging truncation.
            const { data: probe, error: probeError } = await fetchPage(rows.length, rows.length)
            if (probeError) {
                console.warn(
                    JSON.stringify({
                        level: 'warn',
                        event: 'fetch_all_rows_probe_failed',
                        code: probeError.code ?? null,
                    }),
                )
                truncated = true
            } else if ((probe?.length ?? 0) > 0) {
                truncated = true
            }
            break
        }
        from += page.length
    }

    return { data: rows, error: null, truncated }
}

export const REDACTED_EMAIL_MARKER = '[REDACTED_EMAIL]'

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_ACTOR_EMAIL_LOOKUPS = 50
const ACTOR_EMAIL_LOOKUP_CONCURRENCY = 5

export interface AdminAuthLookupClientLike {
    auth?: {
        admin?: {
            getUserById?: (
                id: string,
            ) => PromiseLike<{
                data?: { user?: { email?: string | null } | null } | null
                error?: unknown
            }>
        }
    }
}

function normalizeResolvedEmail(raw: unknown): string | null {
    if (typeof raw !== 'string') return null
    const trimmed = raw.trim()
    if (!trimmed || trimmed === REDACTED_EMAIL_MARKER) return null
    return trimmed.toLowerCase()
}

export interface ResolveActorEmailsResult {
    emails: Map<string, string>
    truncated: boolean
}

/**
 * Resolves display emails for audit `actor_user_id` values without weakening PHI scrubbing.
 * Checks `fallbackDoctorEmails` first, deduplicates valid UUIDs, caps remote Auth admin
 * lookups to 50 unique IDs per call, runs them with bounded concurrency of 5, and reports
 * `truncated: true` when additional unique unresolved IDs exceeded the lookup cap.
 */
export async function resolveActorEmailsWithMeta(
    serviceSupabase: AdminAuthLookupClientLike,
    userIds: ReadonlyArray<string | null | undefined>,
    fallbackDoctorEmails?: ReadonlyMap<string, string>,
): Promise<ResolveActorEmailsResult> {
    const resolved = new Map<string, string>()
    const lookupIds: string[] = []
    const seen = new Set<string>()
    let truncated = false

    for (const rawId of userIds) {
        if (typeof rawId !== 'string') continue
        const trimmed = rawId.trim()
        if (!trimmed || !UUID_REGEX.test(trimmed)) continue
        const key = trimmed.toLowerCase()
        if (seen.has(key)) continue
        seen.add(key)

        const fallback =
            normalizeResolvedEmail(fallbackDoctorEmails?.get(trimmed)) ??
            normalizeResolvedEmail(fallbackDoctorEmails?.get(key))
        if (fallback) {
            resolved.set(key, fallback)
            continue
        }

        if (lookupIds.length < MAX_ACTOR_EMAIL_LOOKUPS) {
            lookupIds.push(trimmed)
        } else {
            truncated = true
        }
    }

    const getUserById = serviceSupabase.auth?.admin?.getUserById
    if (lookupIds.length === 0 || typeof getUserById !== 'function') {
        return { emails: resolved, truncated }
    }

    for (let i = 0; i < lookupIds.length; i += ACTOR_EMAIL_LOOKUP_CONCURRENCY) {
        const batch = lookupIds.slice(i, i + ACTOR_EMAIL_LOOKUP_CONCURRENCY)
        const results = await Promise.all(
            batch.map(async (id) => {
                try {
                    const { data, error } = await getUserById.call(serviceSupabase.auth?.admin, id)
                    if (error) return null
                    const email = normalizeResolvedEmail(data?.user?.email)
                    return email ? { key: id.toLowerCase(), email } : null
                } catch {
                    return null
                }
            }),
        )
        for (const item of results) {
            if (item) {
                resolved.set(item.key, item.email)
            }
        }
    }

    return { emails: resolved, truncated }
}

/**
 * Convenience wrapper returning only the resolved email map.
 */
export async function resolveActorEmailsById(
    serviceSupabase: AdminAuthLookupClientLike,
    userIds: ReadonlyArray<string | null | undefined>,
    fallbackDoctorEmails?: ReadonlyMap<string, string>,
): Promise<Map<string, string>> {
    const result = await resolveActorEmailsWithMeta(serviceSupabase, userIds, fallbackDoctorEmails)
    return result.emails
}

/**
 * Formats an audit log actor label without misattributing unresolved human actors to System.
 */
export function formatAuditActorLabel(
    actorEmail: string | null | undefined,
    hasActorUser?: boolean,
): string {
    if (typeof actorEmail === 'string' && actorEmail.trim().length > 0) {
        return actorEmail.trim()
    }
    return hasActorUser ? 'Unknown actor' : 'System'
}

/**
 * Returns the stored `meta.actor_email` when it is present and not redacted;
 * otherwise falls back to the resolved Auth/doctor email for `actor_user_id`.
 */
export function resolveAuditActorEmail(
    rawMetaEmail: unknown,
    actorUserId: unknown,
    resolvedEmails: ReadonlyMap<string, string>,
): string | null {
    if (typeof rawMetaEmail === 'string') {
        const trimmed = rawMetaEmail.trim()
        if (trimmed.length > 0 && trimmed !== REDACTED_EMAIL_MARKER) {
            return trimmed
        }
    }
    if (typeof actorUserId === 'string') {
        const key = actorUserId.trim().toLowerCase()
        if (key) {
            return resolvedEmails.get(key) ?? null
        }
    }
    return null
}

/**
 * Returns deduplicated `actor_user_id` values whose audit metadata lacks a non-redacted email.
 */
export function collectUnresolvedAuditActorIds(
    rows: ReadonlyArray<Record<string, unknown>>,
): string[] {
    const ids: string[] = []
    for (const row of rows) {
        const meta =
            row.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata)
                ? (row.metadata as Record<string, unknown>)
                : {}
        const rawEmail = typeof meta.actor_email === 'string' ? meta.actor_email.trim() : ''
        if (rawEmail.length > 0 && rawEmail !== REDACTED_EMAIL_MARKER) {
            continue
        }
        if (typeof row.actor_user_id === 'string' && row.actor_user_id.trim().length > 0) {
            ids.push(row.actor_user_id.trim())
        }
    }
    return ids
}
