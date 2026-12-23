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
