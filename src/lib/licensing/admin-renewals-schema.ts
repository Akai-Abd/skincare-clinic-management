import { z } from 'zod'
import {
    getEffectiveSubscriptionStatus,
    isSubscriptionStatusDrifted,
    type ClinicSubscriptionStatusValue,
} from './saas-admin-schema.ts'

export const DAY_MS = 86_400_000
export const STUCK_INVITE_AGE_MS = 48 * 3_600_000
export const STUCK_SOLO_CLINIC_AGE_MS = 3 * DAY_MS
export const STUCK_ZERO_PATIENTS_AGE_MS = 7 * DAY_MS

export const RENEWAL_BUCKETS = [
    'grace_read_only',
    'expired',
    'd1',
    'd3',
    'd7',
    'd14',
] as const

export type RenewalBucket = (typeof RENEWAL_BUCKETS)[number]

export const REMINDER_BUCKET_VALUES = [1, 3, 7, 14] as const
export type ReminderBucketValue = (typeof REMINDER_BUCKET_VALUES)[number]

export const REMINDER_CHANNELS = ['whatsapp', 'email', 'phone', 'manual'] as const
export type ReminderChannel = (typeof REMINDER_CHANNELS)[number]

export const ONBOARDING_SIGNALS = [
    'no_subscription',
    'no_specialty',
    'unaccepted_invites',
    'zero_staff_besides_owner',
    'zero_patients',
] as const

export type OnboardingSignal = (typeof ONBOARDING_SIGNALS)[number]

export const markRenewalReminderSchema = z.object({
    clinicId: z.string().trim().uuid('Invalid hospital ID'),
    bucket: z
        .number()
        .int('Reminder bucket must be a whole number')
        .refine(
            (value): value is ReminderBucketValue =>
                value === 1 || value === 3 || value === 7 || value === 14,
            'Reminder bucket must be 1, 3, 7, or 14',
        ),
    channel: z.enum(REMINDER_CHANNELS),
})

export type MarkRenewalReminderInput = z.infer<typeof markRenewalReminderSchema>

const RENEWAL_BUCKET_RANK: Readonly<Record<RenewalBucket, number>> = {
    grace_read_only: 0,
    expired: 1,
    d1: 2,
    d3: 3,
    d7: 4,
    d14: 5,
}

export interface RenewalClassification {
    bucket: RenewalBucket
    effectiveStatus: ClinicSubscriptionStatusValue
    daysRemaining: number
    statusDrifted: boolean
}

/**
 * Classifies a subscription row into the operator renewals & dunning queue.
 * Excludes suspended, invalid, perpetual (null expiry), and >14d-out rows.
 */
export function classifyRenewalBucket(
    storedStatus: string | null,
    expiresAt: string | null,
    nowMs: number,
): RenewalClassification | null {
    if (!Number.isFinite(nowMs)) {
        return null
    }
    const effectiveStatus = getEffectiveSubscriptionStatus(storedStatus, expiresAt, nowMs)
    if (!effectiveStatus || effectiveStatus === 'suspended') {
        return null
    }

    const statusDrifted = isSubscriptionStatusDrifted(storedStatus, expiresAt, nowMs)
    const expiresMs = expiresAt ? Date.parse(expiresAt) : NaN
    const hasValidExpiry = Number.isFinite(expiresMs)

    if (effectiveStatus === 'expired') {
        return {
            bucket: 'expired',
            effectiveStatus,
            daysRemaining: 0,
            statusDrifted,
        }
    }

    if (effectiveStatus === 'grace_read_only') {
        const diffMs = hasValidExpiry ? expiresMs - nowMs : 0
        return {
            bucket: 'grace_read_only',
            effectiveStatus,
            daysRemaining: diffMs > 0 ? Math.ceil(diffMs / DAY_MS) : 0,
            statusDrifted,
        }
    }

    if (!hasValidExpiry) {
        return null
    }

    const diffMs = expiresMs - nowMs
    if (diffMs <= 0) {
        return null
    }

    const daysRemaining = Math.ceil(diffMs / DAY_MS)
    if (daysRemaining <= 1) {
        return { bucket: 'd1', effectiveStatus, daysRemaining, statusDrifted }
    }
    if (daysRemaining <= 3) {
        return { bucket: 'd3', effectiveStatus, daysRemaining, statusDrifted }
    }
    if (daysRemaining <= 7) {
        return { bucket: 'd7', effectiveStatus, daysRemaining, statusDrifted }
    }
    if (daysRemaining <= 14) {
        return { bucket: 'd14', effectiveStatus, daysRemaining, statusDrifted }
    }
    return null
}

/**
 * Maps a queue bucket to the numeric `clinic_subscriptions.last_reminded_bucket` value.
 */
export function getRecommendedReminderBucket(bucket: RenewalBucket): ReminderBucketValue {
    if (bucket === 'd14') return 14
    if (bucket === 'd7') return 7
    if (bucket === 'd3') return 3
    return 1
}

export interface RenewalCandidateInput {
    clinicId: string
    clinicName: string
    clinicSlug: string | null
    planName: string
    storedStatus: string | null
    expiresAt: string | null
    installationId: string
    lastRemindedBucket: number | null
    lastRemindedAt: string | null
    contactPhone: string | null
    defaultDialCode: string
    contactEmail: string | null
    lastActivityAt: string | null
}

export interface RenewalQueueItem extends RenewalCandidateInput {
    bucket: RenewalBucket
    effectiveStatus: ClinicSubscriptionStatusValue
    daysRemaining: number
    statusDrifted: boolean
}

/**
 * Builds and sorts the renewals & dunning queue by urgency bucket, earliest expiry, then name.
 */
export function buildRenewalsQueue(
    candidates: readonly RenewalCandidateInput[],
    nowMs: number,
): RenewalQueueItem[] {
    const items: RenewalQueueItem[] = []
    for (const candidate of candidates) {
        const classification = classifyRenewalBucket(
            candidate.storedStatus,
            candidate.expiresAt,
            nowMs,
        )
        if (!classification) continue
        items.push({
            ...candidate,
            bucket: classification.bucket,
            effectiveStatus: classification.effectiveStatus,
            daysRemaining: classification.daysRemaining,
            statusDrifted: classification.statusDrifted,
        })
    }

    items.sort((a, b) => {
        const rankDiff = RENEWAL_BUCKET_RANK[a.bucket] - RENEWAL_BUCKET_RANK[b.bucket]
        if (rankDiff !== 0) return rankDiff
        const aRaw = a.expiresAt ? Date.parse(a.expiresAt) : Number.NaN
        const bRaw = b.expiresAt ? Date.parse(b.expiresAt) : Number.NaN
        const aExp = Number.isFinite(aRaw) ? aRaw : Number.POSITIVE_INFINITY
        const bExp = Number.isFinite(bRaw) ? bRaw : Number.POSITIVE_INFINITY
        if (aExp !== bExp) {
            return aExp - bExp
        }
        return a.clinicName.localeCompare(b.clinicName)
    })

    return items
}

export interface OnboardingClinicInput {
    clinicId: string
    clinicName: string
    clinicSlug: string | null
    createdAt: string
    enabledSpecialties: readonly string[]
    /** `null` when subscription query truncated; never triggers `no_subscription`. */
    hasSubscription: boolean | null
    /** `-1` when membership query errored or truncated; never triggers `zero_staff_besides_owner`. */
    nonOwnerStaffCount: number
    /** `-1` when invitation query errored, missing, or truncated; never triggers `unaccepted_invites`. */
    staleInviteCount: number
    /** Strict boolean only when verified via count query; `null` means unknown/skipped/errored. */
    zeroPatients: boolean | null
    contactPhone: string | null
    defaultDialCode: string
    contactEmail: string | null
    lastActivityAt: string | null
}

export interface OnboardingRadarItem {
    clinicId: string
    clinicName: string
    clinicSlug: string | null
    createdAt: string
    ageDays: number
    signals: OnboardingSignal[]
    nonOwnerStaffCount: number
    staleInviteCount: number
    /** `true` only when verified 0 patients for a clinic older than 7 days; never exposes patient PHI. */
    zeroPatients: boolean | null
    contactPhone: string | null
    defaultDialCode: string
    contactEmail: string | null
    lastActivityAt: string | null
}

/**
 * Evaluates onboarding friction signals for a single clinic.
 * Returns only confirmed signals; `zeroPatients: null` never triggers `zero_patients`.
 */
export function evaluateOnboardingSignals(
    clinic: OnboardingClinicInput,
    nowMs: number,
): OnboardingSignal[] {
    const signals: OnboardingSignal[] = []
    if (clinic.hasSubscription === false) {
        signals.push('no_subscription')
    }
    if (clinic.enabledSpecialties.length === 0) {
        signals.push('no_specialty')
    }
    if (clinic.staleInviteCount > 0) {
        signals.push('unaccepted_invites')
    }

    const createdMs = Date.parse(clinic.createdAt)
    const ageMs = Number.isFinite(createdMs) ? nowMs - createdMs : NaN

    if (
        Number.isFinite(ageMs) &&
        ageMs > STUCK_SOLO_CLINIC_AGE_MS &&
        clinic.nonOwnerStaffCount === 0
    ) {
        signals.push('zero_staff_besides_owner')
    }

    if (
        Number.isFinite(ageMs) &&
        ageMs > STUCK_ZERO_PATIENTS_AGE_MS &&
        clinic.zeroPatients === true
    ) {
        signals.push('zero_patients')
    }

    return signals
}

/**
 * Builds the onboarding radar list containing only clinics with at least one confirmed signal.
 * Sorted by signal count descending, then oldest clinics first.
 */
export function buildOnboardingRadar(
    clinics: readonly OnboardingClinicInput[],
    nowMs: number,
): OnboardingRadarItem[] {
    const items: OnboardingRadarItem[] = []
    for (const clinic of clinics) {
        const signals = evaluateOnboardingSignals(clinic, nowMs)
        if (signals.length === 0) continue

        const createdMs = Date.parse(clinic.createdAt)
        const ageDays = Number.isFinite(createdMs)
            ? Math.max(0, Math.floor((nowMs - createdMs) / DAY_MS))
            : 0

        items.push({
            clinicId: clinic.clinicId,
            clinicName: clinic.clinicName,
            clinicSlug: clinic.clinicSlug,
            createdAt: clinic.createdAt,
            ageDays,
            signals,
            nonOwnerStaffCount: clinic.nonOwnerStaffCount,
            staleInviteCount: clinic.staleInviteCount,
            zeroPatients: clinic.zeroPatients,
            contactPhone: clinic.contactPhone,
            defaultDialCode: clinic.defaultDialCode,
            contactEmail: clinic.contactEmail,
            lastActivityAt: clinic.lastActivityAt,
        })
    }

    items.sort((a, b) => {
        if (b.signals.length !== a.signals.length) {
            return b.signals.length - a.signals.length
        }
        if (b.ageDays !== a.ageDays) {
            return b.ageDays - a.ageDays
        }
        return a.clinicName.localeCompare(b.clinicName)
    })

    return items
}

/**
 * Formats a concise WhatsApp renewal reminder message with clinic, plan, expiry, and renewal URL.
 */
export function buildRenewalWhatsAppMessage(params: {
    clinicName: string
    planName: string
    bucket: RenewalBucket
    expiryLabel: string
    renewalUrl: string
}): string {
    const statusPhrase =
        params.bucket === 'expired'
            ? `expired on ${params.expiryLabel}`
            : params.bucket === 'grace_read_only'
              ? `is in grace (read-only) mode after expiring on ${params.expiryLabel}`
              : params.bucket === 'd1'
                ? `is expiring within 24 hours (${params.expiryLabel})`
                : `is expiring on ${params.expiryLabel}`

    return `Hi ${params.clinicName} team, your Doctor's Pro ${params.planName} subscription ${statusPhrase}. To avoid any disruption to hospital operations, please renew here: ${params.renewalUrl} . Reply if you need help with UPI payment or license activation.`
}

/**
 * Formats a friendly WhatsApp onboarding check-in message tailored to flagged clinic signals.
 */
export function buildOnboardingCheckInMessage(params: {
    clinicName: string
    signals: readonly OnboardingSignal[]
}): string {
    const topics: string[] = []
    if (params.signals.includes('no_subscription')) topics.push('plan activation')
    if (params.signals.includes('no_specialty')) topics.push('specialty setup')
    if (params.signals.includes('unaccepted_invites')) topics.push('pending staff invitations')
    if (params.signals.includes('zero_staff_besides_owner')) topics.push('adding team members')
    if (params.signals.includes('zero_patients')) topics.push('getting started with patient records')

    const helpPart =
        topics.length > 0 ? ` with ${topics.join(', ')}` : ' completing your hospital setup'
    return `Hi ${params.clinicName} team, this is the Doctor's Pro onboarding team checking in. Would you like a quick hand${helpPart}? Reply anytime and we will be happy to assist.`
}
