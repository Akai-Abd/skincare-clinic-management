import crypto from 'node:crypto'

export type CronAuthResult = { ok: true } | { ok: false; status: 401 | 503 }

export interface RecallCandidate {
    id: string
    clinic_id: string
    due_date: string
    status: string
    reminded_at?: string | null
}

export interface AppointmentCandidate {
    id: string
    clinic_id: string
    appointment_date: string
    status: string | null
}

export interface DueReminderBatch {
    date: string
    recallIds: string[]
    recalls: RecallCandidate[]
    appointmentIds: string[]
    appointments: AppointmentCandidate[]
}

export type ReminderDispatchMode = 'noop' | 'live'

export interface ReminderDispatchResult {
    dispatched: number
    mode: ReminderDispatchMode
    sentRecallIds: string[]
}

export interface ReminderDispatcher {
    readonly mode: ReminderDispatchMode
    dispatch(batch: DueReminderBatch): Promise<ReminderDispatchResult>
}

export type SubscriptionReminderBucket = 7 | 3 | 1

export interface SubscriptionExpiryCandidate {
    id: string
    status: string
    expires_at: string | null
    last_reminded_bucket?: number | null
}

export interface ExpiringSubscriptionMatch {
    id: string
    bucket: SubscriptionReminderBucket
}

const BEARER_PREFIX = 'Bearer '
const MS_PER_DAY = 86_400_000
const EXCLUDED_APPOINTMENT_STATUSES = new Set(['cancelled', 'no-show', 'completed'])
const REMINDABLE_SUBSCRIPTION_STATUSES = new Set(['active', 'trial'])
const EXPIRY_REMINDER_BUCKETS = new Set<number>([7, 3, 1])

function toUtcDateString(value: string): string | null {
    const parsed = new Date(value)
    if (Number.isNaN(parsed.getTime())) {
        return /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : null
    }
    return parsed.toISOString().slice(0, 10)
}

/**
 * Constant-time Bearer token check for cron routes.
 * Fails closed with 503 when CRON_SECRET is unset or blank.
 */
export function verifyCronBearerToken(
    authHeader: string | null,
    expectedSecret: string | undefined
): CronAuthResult {
    if (!expectedSecret || expectedSecret.trim().length === 0) {
        return { ok: false, status: 503 }
    }

    if (!authHeader || !authHeader.startsWith(BEARER_PREFIX)) {
        return { ok: false, status: 401 }
    }

    const providedToken = authHeader.slice(BEARER_PREFIX.length)
    if (providedToken.trim().length === 0) {
        return { ok: false, status: 401 }
    }

    // Hash both inputs to fixed 32-byte SHA-256 digests so timingSafeEqual never leaks length.
    const providedDigest = crypto.createHash('sha256').update(providedToken, 'utf8').digest()
    const expectedDigest = crypto.createHash('sha256').update(expectedSecret, 'utf8').digest()

    if (!crypto.timingSafeEqual(providedDigest, expectedDigest)) {
        return { ok: false, status: 401 }
    }

    return { ok: true }
}

/**
 * Pure reminder batch planner with zero PHI fields.
 * Excludes non-pending or already-reminded-today recalls, and cancelled/no-show/completed appointments.
 */
export function buildDueReminderBatch(
    recalls: RecallCandidate[] | null | undefined,
    appointments: AppointmentCandidate[] | null | undefined,
    nowIso: string
): DueReminderBatch {
    const todayUtc = new Date(nowIso).toISOString().slice(0, 10)

    const dueRecalls = (recalls ?? []).filter(recall => {
        if (recall.status !== 'pending') return false
        if (!recall.due_date) return false
        const dueDateUtc = toUtcDateString(recall.due_date)
        if (!dueDateUtc || dueDateUtc > todayUtc) return false
        if (recall.reminded_at && toUtcDateString(recall.reminded_at) === todayUtc) {
            return false
        }
        return true
    })

    const activeAppointments = (appointments ?? []).filter(appointment => {
        const normalizedStatus = (appointment.status ?? '').trim().toLowerCase()
        return !EXCLUDED_APPOINTMENT_STATUSES.has(normalizedStatus)
    })

    return {
        date: todayUtc,
        recallIds: dueRecalls.map(recall => recall.id),
        recalls: dueRecalls,
        appointmentIds: activeAppointments.map(appointment => appointment.id),
        appointments: activeAppointments,
    }
}

/** Split an array into fixed-size chunks to keep PostgREST query strings bounded. */
export function chunkIds<T>(items: readonly T[], size: number): T[][] {
    if (!Number.isInteger(size) || size <= 0) {
        throw new RangeError('Chunk size must be a positive integer')
    }
    const chunks: T[][] = []
    for (let i = 0; i < items.length; i += size) {
        chunks.push(items.slice(i, i + size))
    }
    return chunks
}

/**
 * Matches active/trial subscriptions expiring in exactly 7, 3, or 1 ceil days.
 * Skips rows already reminded for the matching bucket so repeat cron runs are idempotent.
 */
export function findExpiringSubscriptions(
    subs: readonly SubscriptionExpiryCandidate[] | null | undefined,
    nowIso: string
): ExpiringSubscriptionMatch[] {
    const nowMs = Date.parse(nowIso)
    if (!Number.isFinite(nowMs)) {
        throw new RangeError('nowIso must be a valid ISO timestamp')
    }

    const matches: ExpiringSubscriptionMatch[] = []
    for (const sub of subs ?? []) {
        if (!REMINDABLE_SUBSCRIPTION_STATUSES.has(sub.status)) continue
        if (!sub.expires_at) continue

        const expiresMs = Date.parse(sub.expires_at)
        if (!Number.isFinite(expiresMs)) continue

        const diffMs = expiresMs - nowMs
        if (diffMs <= 0) continue

        const daysRemaining = Math.ceil(diffMs / MS_PER_DAY)
        if (!EXPIRY_REMINDER_BUCKETS.has(daysRemaining)) continue

        const bucket = daysRemaining as SubscriptionReminderBucket
        if (sub.last_reminded_bucket === bucket) continue

        matches.push({ id: sub.id, bucket })
    }

    return matches
}

/** Default no-op dispatcher until an outbound WhatsApp/SMS/email provider is configured. */
export const noopReminderDispatcher: ReminderDispatcher = {
    mode: 'noop',
    async dispatch(): Promise<ReminderDispatchResult> {
        return { dispatched: 0, mode: 'noop', sentRecallIds: [] }
    },
}
