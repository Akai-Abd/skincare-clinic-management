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

export interface ReminderDispatchResult {
    dispatched: number
}

export interface ReminderDispatcher {
    dispatch(batch: DueReminderBatch): Promise<ReminderDispatchResult>
}

const BEARER_PREFIX = 'Bearer '
const EXCLUDED_APPOINTMENT_STATUSES = new Set(['cancelled', 'no-show', 'completed'])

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

/** Default no-op dispatcher until an outbound WhatsApp/SMS/email provider is configured. */
export const noopReminderDispatcher: ReminderDispatcher = {
    async dispatch(): Promise<ReminderDispatchResult> {
        return { dispatched: 0 }
    },
}
