'use server'

import { revalidatePath } from 'next/cache'
import { logAuditEvent } from '@/lib/audit'
import { fetchAllRows, isMissingRelationError } from '@/lib/auth/admin-query-helpers'
import { requirePlatformAdminAction } from '@/lib/auth/require-platform-admin'
import {
    buildOnboardingRadar,
    buildRenewalsQueue,
    markRenewalReminderSchema,
    STUCK_INVITE_AGE_MS,
    STUCK_ZERO_PATIENTS_AGE_MS,
    type MarkRenewalReminderInput,
    type OnboardingRadarItem,
    type OnboardingSignal,
    type ReminderBucketValue,
    type ReminderChannel,
    type RenewalBucket,
    type RenewalQueueItem,
} from '@/lib/licensing/admin-renewals-schema'
import { chunkIds } from '@/lib/notifications/reminder-dispatcher'

const MAX_FETCH_ROWS = 5_000
const MAX_AUDIT_ROWS = 2_000
const FETCH_PAGE_SIZE = 500
const DOCTOR_CHUNK_SIZE = 50
const MAX_PATIENT_CHECK_CLINICS = 100
const PATIENT_CHECK_CONCURRENCY = 8

type ActionResult<T> = { success: true; data: T } | { success: false; error: string }

export interface AdminRenewalsAndRadarData {
    generatedAtIso: string
    renewals: RenewalQueueItem[]
    radar: OnboardingRadarItem[]
    bucketCounts: Record<RenewalBucket, number>
    signalCounts: Record<OnboardingSignal, number>
    patientsCheckTruncated: boolean
    patientsCheckSkippedCount: number
    warnings: string[]
}

export interface MarkRenewalReminderResult {
    clinicId: string
    bucket: ReminderBucketValue
    channel: ReminderChannel
    lastRemindedAt: string
}

function logAdminRenewalsError(event: string, code?: string | null): void {
    console.error(
        JSON.stringify({
            level: 'error',
            event,
            code: code ?? null,
        }),
    )
}

function normalizeNullableString(value: unknown): string | null {
    if (typeof value !== 'string') return null
    const trimmed = value.trim()
    return trimmed.length > 0 ? trimmed : null
}

function toStringArray(value: unknown): string[] {
    if (!Array.isArray(value)) return []
    return value
        .filter((item): item is string => typeof item === 'string')
        .map((item) => item.trim())
        .filter((item) => item.length > 0)
}

function toNullableNumber(value: unknown): number | null {
    if (value === null || value === undefined || value === '') return null
    const num = Number(value)
    return Number.isFinite(num) ? num : null
}

/**
 * Loads the paginated Renewals & Dunning queue and the Onboarding / Stuck-Clinic Radar.
 * Never selects patient PHI rows — patient emptiness is verified strictly via `head: true` count checks.
 */
export async function getAdminRenewalsAndRadar(): Promise<ActionResult<AdminRenewalsAndRadarData>> {
    const auth = await requirePlatformAdminAction('renewals:read')
    if (!auth.ok) {
        return { success: false, error: auth.error }
    }

    const { serviceSupabase } = auth.context
    const now = new Date()
    const nowIso = now.toISOString()
    const nowMs = now.getTime()
    const warnings: string[] = []

    const [clinicsRes, subsRes, plansRes, membersRes, invitesRes, auditRes] = await Promise.all([
        fetchAllRows<{
            id: string
            name: string
            slug: string | null
            phone: string | null
            email: string | null
            default_dial_code: string | null
            enabled_specialties: string[] | null
            created_at: string
        }>(
            (from, to) =>
                serviceSupabase
                    .from('clinics')
                    .select('id, name, slug, phone, email, default_dial_code, enabled_specialties, created_at')
                    .order('id', { ascending: true })
                    .range(from, to),
            { pageSize: FETCH_PAGE_SIZE, maxRows: MAX_FETCH_ROWS },
        ),
        fetchAllRows<{
            clinic_id: string
            plan_id: string
            status: string
            installation_id: string
            expires_at: string | null
            last_reminded_bucket: number | null
            last_reminded_at: string | null
        }>(
            (from, to) =>
                serviceSupabase
                    .from('clinic_subscriptions')
                    .select(
                        'clinic_id, plan_id, status, installation_id, expires_at, last_reminded_bucket, last_reminded_at',
                    )
                    .order('id', { ascending: true })
                    .range(from, to),
            { pageSize: FETCH_PAGE_SIZE, maxRows: MAX_FETCH_ROWS },
        ),
        serviceSupabase.from('subscription_plans').select('id, name'),
        fetchAllRows<{ clinic_id: string; user_id: string; role: string }>(
            (from, to) =>
                serviceSupabase
                    .from('clinic_memberships')
                    .select('clinic_id, user_id, role')
                    .eq('status', 'active')
                    .order('id', { ascending: true })
                    .range(from, to),
            { pageSize: FETCH_PAGE_SIZE, maxRows: MAX_FETCH_ROWS },
        ),
        fetchAllRows<{ clinic_id: string; created_at: string; expires_at: string | null }>(
            (from, to) =>
                serviceSupabase
                    .from('clinic_invitations')
                    .select('clinic_id, created_at, expires_at')
                    .is('accepted_at', null)
                    .order('id', { ascending: true })
                    .range(from, to),
            { pageSize: FETCH_PAGE_SIZE, maxRows: MAX_FETCH_ROWS },
        ),
        fetchAllRows<{ clinic_id: string | null; created_at: string }>(
            (from, to) =>
                serviceSupabase
                    .from('audit_logs')
                    .select('clinic_id, created_at')
                    .not('clinic_id', 'is', null)
                    .order('created_at', { ascending: false })
                    .order('id', { ascending: false })
                    .range(from, to),
            { pageSize: FETCH_PAGE_SIZE, maxRows: MAX_AUDIT_ROWS },
        ),
    ])

    if (clinicsRes.error) {
        logAdminRenewalsError('admin_renewals_clinics_failed', clinicsRes.error.code)
        return { success: false, error: 'Failed to load hospitals for renewals queue' }
    }
    if (subsRes.error) {
        logAdminRenewalsError('admin_renewals_subscriptions_failed', subsRes.error.code)
        return { success: false, error: 'Failed to load subscriptions for renewals queue' }
    }
    if (plansRes.error) {
        logAdminRenewalsError('admin_renewals_plans_failed', plansRes.error.code)
        return { success: false, error: 'Failed to load subscription plans' }
    }

    if (clinicsRes.truncated || subsRes.truncated) {
        warnings.push('Hospitals or subscriptions exceeded the query limit; results may be partial.')
    }

    const membersUnavailable = Boolean(membersRes.error)
    const membersIncomplete = membersUnavailable || membersRes.truncated
    if (membersRes.error) {
        logAdminRenewalsError('admin_renewals_members_failed', membersRes.error.code)
        warnings.push('Unable to load hospital memberships; solo-hospital checks may be incomplete.')
    } else if (membersRes.truncated) {
        warnings.push('Membership results were truncated; solo-hospital checks may be incomplete.')
    }

    let invitesUnavailable = false
    if (invitesRes.error) {
        if (!isMissingRelationError(invitesRes.error)) {
            logAdminRenewalsError('admin_renewals_invites_failed', invitesRes.error.code)
            warnings.push('Unable to load pending invitations.')
        }
        invitesUnavailable = true
    } else if (invitesRes.truncated) {
        warnings.push('Invitation results were truncated; stale-invite flags may be incomplete.')
    }
    const invitesIncomplete = invitesUnavailable || invitesRes.truncated

    if (auditRes.error) {
        logAdminRenewalsError('admin_renewals_audit_failed', auditRes.error.code)
        warnings.push('Unable to load recent hospital activity timestamps.')
    } else if (auditRes.truncated) {
        warnings.push('Last activity timestamps were scanned from the most recent 2,000 audit events.')
    }

    const planNameById = new Map<string, string>()
    for (const plan of plansRes.data ?? []) {
        planNameById.set(String(plan.id), normalizeNullableString(plan.name) ?? 'Plan')
    }

    const ownerUserIdByClinicId = new Map<string, string>()
    const nonOwnerStaffCountByClinicId = new Map<string, number>()
    if (!membersUnavailable) {
        for (const row of membersRes.data) {
            const clinicId = String(row.clinic_id)
            if (row.role === 'clinic_owner') {
                if (!ownerUserIdByClinicId.has(clinicId)) {
                    ownerUserIdByClinicId.set(clinicId, String(row.user_id))
                }
            } else {
                nonOwnerStaffCountByClinicId.set(
                    clinicId,
                    (nonOwnerStaffCountByClinicId.get(clinicId) ?? 0) + 1,
                )
            }
        }
    }

    // Fetch owner contact fallbacks only for clinics missing phone or email.
    const ownerIdsNeeded = Array.from(
        new Set(
            clinicsRes.data
                .filter((clinic) => !normalizeNullableString(clinic.phone) || !normalizeNullableString(clinic.email))
                .map((clinic) => ownerUserIdByClinicId.get(String(clinic.id)))
                .filter((id): id is string => Boolean(id)),
        ),
    )

    const doctorContactById = new Map<string, { phone: string | null; email: string | null }>()
    if (ownerIdsNeeded.length > 0) {
        let contactFetchFailed = false
        for (const chunk of chunkIds(ownerIdsNeeded, DOCTOR_CHUNK_SIZE)) {
            const { data: doctors, error: doctorsError } = await serviceSupabase
                .from('doctors')
                .select('id, phone, email')
                .in('id', chunk)
            if (doctorsError) {
                logAdminRenewalsError('admin_renewals_owner_contacts_failed', doctorsError.code)
                contactFetchFailed = true
                continue
            }
            for (const doc of doctors ?? []) {
                doctorContactById.set(String(doc.id), {
                    phone: normalizeNullableString(doc.phone),
                    email: normalizeNullableString(doc.email),
                })
            }
        }
        if (contactFetchFailed) {
            warnings.push('Some owner contact fallbacks could not be loaded.')
        }
    }

    const staleInviteCountByClinicId = new Map<string, number>()
    if (!invitesUnavailable) {
        for (const row of invitesRes.data) {
            const createdMs = Date.parse(String(row.created_at))
            const expiresMs = row.expires_at ? Date.parse(String(row.expires_at)) : NaN
            const isExpired = Number.isFinite(expiresMs) && expiresMs <= nowMs
            const isPendingTooLong =
                Number.isFinite(createdMs) && nowMs - createdMs > STUCK_INVITE_AGE_MS
            if (isExpired || isPendingTooLong) {
                const clinicId = String(row.clinic_id)
                staleInviteCountByClinicId.set(
                    clinicId,
                    (staleInviteCountByClinicId.get(clinicId) ?? 0) + 1,
                )
            }
        }
    }

    const lastActivityByClinicId = new Map<string, string>()
    if (!auditRes.error) {
        for (const row of auditRes.data) {
            if (!row.clinic_id) continue
            const clinicId = String(row.clinic_id)
            const createdAt = normalizeNullableString(row.created_at)
            if (!createdAt) continue
            const existing = lastActivityByClinicId.get(clinicId)
            if (!existing || Date.parse(createdAt) > Date.parse(existing)) {
                lastActivityByClinicId.set(clinicId, createdAt)
            }
        }
    }

    const clinicById = new Map<
        string,
        {
            name: string
            slug: string | null
            phone: string | null
            defaultDialCode: string
            email: string | null
            enabledSpecialties: string[]
            createdAt: string
        }
    >()
    for (const clinic of clinicsRes.data) {
        const clinicId = String(clinic.id)
        const ownerUserId = ownerUserIdByClinicId.get(clinicId)
        const ownerContact = ownerUserId ? doctorContactById.get(ownerUserId) : undefined
        clinicById.set(clinicId, {
            name: normalizeNullableString(clinic.name) ?? 'Hospital',
            slug: normalizeNullableString(clinic.slug),
            phone: normalizeNullableString(clinic.phone) ?? ownerContact?.phone ?? null,
            defaultDialCode: normalizeNullableString(clinic.default_dial_code) ?? '91',
            email: normalizeNullableString(clinic.email) ?? ownerContact?.email ?? null,
            enabledSpecialties: toStringArray(clinic.enabled_specialties),
            createdAt: String(clinic.created_at),
        })
    }

    const subscribedClinicIds = new Set<string>()
    const renewalCandidates = subsRes.data.map((sub) => {
        const clinicId = String(sub.clinic_id)
        subscribedClinicIds.add(clinicId)
        const clinic = clinicById.get(clinicId)
        return {
            clinicId,
            clinicName: clinic?.name ?? 'Hospital',
            clinicSlug: clinic?.slug ?? null,
            planName: planNameById.get(String(sub.plan_id)) ?? 'Plan',
            storedStatus: normalizeNullableString(sub.status),
            expiresAt: normalizeNullableString(sub.expires_at),
            installationId: String(sub.installation_id ?? ''),
            lastRemindedBucket: toNullableNumber(sub.last_reminded_bucket),
            lastRemindedAt: normalizeNullableString(sub.last_reminded_at),
            contactPhone: clinic?.phone ?? null,
            defaultDialCode: clinic?.defaultDialCode ?? '91',
            contactEmail: clinic?.email ?? null,
            lastActivityAt: lastActivityByClinicId.get(clinicId) ?? null,
        }
    })

    const renewals = buildRenewalsQueue(renewalCandidates, nowMs)

    // Verify `zero_patients` strictly via bounded `head: true` count queries on clinics >7d old.
    // Check the 100 most recently created >7d-old clinics to prioritize active onboarding cohorts.
    const olderClinicIdsSorted = Array.from(clinicById.entries())
        .filter(([, clinic]) => {
            const createdMs = Date.parse(clinic.createdAt)
            return Number.isFinite(createdMs) && nowMs - createdMs > STUCK_ZERO_PATIENTS_AGE_MS
        })
        .sort(([, a], [, b]) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
        .map(([clinicId]) => clinicId)

    const clinicsToCheck = olderClinicIdsSorted.slice(0, MAX_PATIENT_CHECK_CLINICS)
    const patientsCheckSkippedCount = Math.max(0, olderClinicIdsSorted.length - clinicsToCheck.length)
    const patientsCheckTruncated = patientsCheckSkippedCount > 0
    if (patientsCheckTruncated) {
        warnings.push(
            `Zero-patient checks ran for the ${MAX_PATIENT_CHECK_CLINICS} newest hospitals older than 7 days (${patientsCheckSkippedCount} older hospitals skipped).`,
        )
    }

    const zeroPatientsByClinicId = new Map<string, boolean | null>()
    let patientCountErrorSeen = false
    for (const batch of chunkIds(clinicsToCheck, PATIENT_CHECK_CONCURRENCY)) {
        const results = await Promise.all(
            batch.map(async (clinicId) => {
                const { count, error } = await serviceSupabase
                    .from('patients')
                    .select('id', { count: 'exact', head: true })
                    .eq('clinic_id', clinicId)
                return { clinicId, count, error }
            }),
        )
        for (const res of results) {
            if (res.error || res.count === null) {
                patientCountErrorSeen = true
                if (res.error) {
                    logAdminRenewalsError('admin_renewals_patient_count_failed', res.error.code)
                } else {
                    logAdminRenewalsError('admin_renewals_patient_count_null', null)
                }
                zeroPatientsByClinicId.set(res.clinicId, null)
            } else {
                zeroPatientsByClinicId.set(res.clinicId, res.count === 0)
            }
        }
    }
    if (patientCountErrorSeen) {
        warnings.push(
            'One or more patient count checks failed; affected hospitals are excluded from the zero-patients signal.',
        )
    }

    const radarInputs = Array.from(clinicById.entries()).map(([clinicId, clinic]) => ({
        clinicId,
        clinicName: clinic.name,
        clinicSlug: clinic.slug,
        createdAt: clinic.createdAt,
        enabledSpecialties: clinic.enabledSpecialties,
        hasSubscription: subscribedClinicIds.has(clinicId)
            ? true
            : subsRes.truncated
              ? null
              : false,
        // Avoid falsely flagging solo clinics when memberships failed to load or truncated.
        nonOwnerStaffCount: membersIncomplete
            ? -1
            : (nonOwnerStaffCountByClinicId.get(clinicId) ?? 0),
        // Avoid reporting 0 stale invites when invitations are missing, failed, or truncated.
        staleInviteCount: invitesIncomplete ? -1 : (staleInviteCountByClinicId.get(clinicId) ?? 0),
        zeroPatients: zeroPatientsByClinicId.get(clinicId) ?? null,
        contactPhone: clinic.phone,
        defaultDialCode: clinic.defaultDialCode,
        contactEmail: clinic.email,
        lastActivityAt: lastActivityByClinicId.get(clinicId) ?? null,
    }))

    const radar = buildOnboardingRadar(radarInputs, nowMs)

    const bucketCounts: Record<RenewalBucket, number> = {
        grace_read_only: 0,
        expired: 0,
        d1: 0,
        d3: 0,
        d7: 0,
        d14: 0,
    }
    for (const item of renewals) {
        bucketCounts[item.bucket] += 1
    }

    const signalCounts: Record<OnboardingSignal, number> = {
        no_subscription: 0,
        no_specialty: 0,
        unaccepted_invites: 0,
        zero_staff_besides_owner: 0,
        zero_patients: 0,
    }
    for (const item of radar) {
        for (const signal of item.signals) {
            signalCounts[signal] += 1
        }
    }

    return {
        success: true,
        data: {
            generatedAtIso: nowIso,
            renewals,
            radar,
            bucketCounts,
            signalCounts,
            patientsCheckTruncated,
            patientsCheckSkippedCount,
            warnings,
        },
    }
}

/**
 * Records that an operator sent a manual renewal reminder for a clinic subscription bucket.
 * Requires `clinics:manage` permission and writes an append-only audit event.
 */
export async function markRenewalReminderSent(
    input: MarkRenewalReminderInput,
): Promise<ActionResult<MarkRenewalReminderResult>> {
    const auth = await requirePlatformAdminAction('clinics:manage')
    if (!auth.ok) {
        return { success: false, error: auth.error }
    }

    const parsed = markRenewalReminderSchema.safeParse(input)
    if (!parsed.success) {
        return {
            success: false,
            error: parsed.error.issues[0]?.message ?? 'Invalid reminder request',
        }
    }

    const { clinicId, bucket, channel } = parsed.data
    const { serviceSupabase, userId, email } = auth.context
    const nowIso = new Date().toISOString()

    const { data: updated, error: updateError } = await serviceSupabase
        .from('clinic_subscriptions')
        .update({
            last_reminded_bucket: bucket,
            last_reminded_at: nowIso,
        })
        .eq('clinic_id', clinicId)
        .select('id')
        .maybeSingle()

    if (updateError) {
        logAdminRenewalsError('admin_renewals_mark_sent_failed', updateError.code)
        return { success: false, error: 'Failed to record renewal reminder' }
    }

    if (!updated) {
        return {
            success: false,
            error: 'Hospital does not have a subscription record to mark as reminded.',
        }
    }

    await logAuditEvent(serviceSupabase, {
        clinicId,
        actorUserId: userId,
        action: 'update',
        resourceType: 'clinic_subscription',
        resourceId: String(updated.id),
        metadata: {
            actor_email: email,
            reminder_bucket: bucket,
            reminder_channel: channel,
            detail: 'renewal_reminder_marked_sent',
        },
    })

    revalidatePath('/admin')
    revalidatePath('/admin/renewals')
    revalidatePath(`/admin/clinics/${clinicId}`)

    return {
        success: true,
        data: {
            clinicId,
            bucket,
            channel,
            lastRemindedAt: nowIso,
        },
    }
}
