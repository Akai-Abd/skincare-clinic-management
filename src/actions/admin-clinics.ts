'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { logAuditEvent } from '@/lib/audit'
import {
    collectUnresolvedAuditActorIds,
    fetchAllRows,
    isMissingRelationError,
    isMissingRpcError,
    resolveActorEmailsById,
    resolveAuditActorEmail,
} from '@/lib/auth/admin-query-helpers'
import { resolveAdminRolePermission } from '@/lib/auth/admin-rbac'
import { requirePlatformAdminAction } from '@/lib/auth/require-platform-admin'
import {
    adminClinicNoteSchema,
    adminOffboardClinicSchema,
    getEffectiveSubscriptionStatus,
    isSubscriptionStatusDrifted,
    type AdminClinicNoteInput,
    type AdminOffboardClinicInput,
    type ClinicSubscriptionStatusValue,
} from '@/lib/licensing/saas-admin-schema'
import { chunkIds } from '@/lib/notifications/reminder-dispatcher'

const MAX_FETCH_ROWS = 2_000
const FETCH_PAGE_SIZE = 500
const DOCTOR_CHUNK_SIZE = 50
const LICENSE_META_CHUNK_SIZE = 50
const AUDIT_LIMIT = 50
const NOTES_LIMIT = 100
const ORDERS_LIMIT = 100
const LICENSES_LIMIT = 100

const uuidSchema = z.string().trim().uuid('Invalid identifier')

const ALLOWED_AUDIT_SUMMARY_KEYS = [
    'plan_slug',
    'status',
    'previous_status',
    'new_status',
    'add_days',
    'key_id',
    'transfer_policy',
    'coupon_code',
    'code',
    'clinic_slug',
    'tag_count',
    'patient_count',
    'deleted_owner_count',
    'allow_with_patients',
] as const

type ActionResult<T> = { success: true; data: T } | { success: false; error: string }

export interface AdminClinicProfileDTO {
    id: string
    name: string
    slug: string | null
    logoUrl: string | null
    address: string | null
    city: string | null
    state: string | null
    postalCode: string | null
    countryCode: string
    phone: string | null
    email: string | null
    website: string | null
    timezone: string
    locale: string
    currency: string
    defaultDialCode: string
    taxLabel: string
    taxNumber: string | null
    enabledSpecialties: string[]
    createdAt: string
    updatedAt: string
}

export interface AdminClinicOwnerDTO {
    userId: string
    fullName: string | null
    email: string | null
    phone: string | null
    primarySpecialty: string | null
    licensingBody: string | null
}

export interface AdminClinicMemberDTO {
    id: string
    userId: string
    fullName: string | null
    email: string | null
    phone: string | null
    role: string
    isProvider: boolean
    status: string
    specialtyKeys: string[]
    createdAt: string
}

export interface AdminClinicInvitationDTO {
    id: string
    email: string
    role: string
    isProvider: boolean
    specialtyKeys: string[]
    createdAt: string
    expiresAt: string
    isExpired: boolean
}

export interface AdminClinicQuotaUsageDTO {
    providersUsed: number | null
    maxProviders: number | null
    staffUsed: number | null
    maxStaff: number | null
    locationsUsed: number | null
    maxLocations: number | null
    specialtiesUsed: number
    maxSpecialties: number | null
    patientCount: number | null
}

export interface AdminClinicSubscriptionDTO {
    id: string
    planId: string
    planSlug: string | null
    planName: string | null
    status: ClinicSubscriptionStatusValue | null
    effectiveStatus: ClinicSubscriptionStatusValue | null
    isDrifted: boolean
    installationId: string
    startedAt: string
    expiresAt: string
    lastRemindedBucket: number | null
    lastRemindedAt: string | null
    updatedAt: string
}

export interface AdminClinicOrderDTO {
    id: string
    orderNumber: string
    planId: string
    planName: string | null
    baseAmount: number
    discountAmount: number
    taxableAmount: number
    gstPercent: number
    gstAmount: number
    totalAmount: number
    currency: string
    status: string
    hasUtrSubmitted: boolean
    utrSubmittedAt: string | null
    reviewedByEmail: string | null
    reviewedAt: string | null
    rejectionReason: string | null
    createdAt: string
}

export interface AdminClinicLicenseHistoryDTO {
    id: string
    subscriptionId: string | null
    orderId: string | null
    installationId: string
    keyId: string
    planSlug: string | null
    licenseType: 'order' | 'manual' | 'transfer'
    replacedLicenseId: string | null
    issuedByEmail: string | null
    issuedAt: string
    expiresAt: string
    isExpired: boolean
    revokedAt: string | null
    revokedReason: string | null
}

export interface AdminClinicAuditEntryDTO {
    id: string
    action: string
    resourceType: string
    resourceId: string | null
    actorEmail: string | null
    metadataSummary: string
    createdAt: string
}

export interface AdminClinicNoteDTO {
    id: string
    clinicId: string
    authorEmail: string
    note: string
    tags: string[]
    createdAt: string
}

export interface AdminClinicPlanOptionDTO {
    id: string
    name: string
    durationDays: number
    isActive: boolean
}

export interface AdminClinicDetailDTO {
    clinic: AdminClinicProfileDTO
    owner: AdminClinicOwnerDTO | null
    members: AdminClinicMemberDTO[]
    invitations: AdminClinicInvitationDTO[]
    quotaUsage: AdminClinicQuotaUsageDTO
    subscription: AdminClinicSubscriptionDTO | null
    orders: AdminClinicOrderDTO[]
    licenses: AdminClinicLicenseHistoryDTO[]
    auditLogs: AdminClinicAuditEntryDTO[]
    notes: AdminClinicNoteDTO[]
    notesTableAvailable: boolean
    plans: AdminClinicPlanOptionDTO[]
    warnings: string[]
}

export interface ClinicOffboardPrecheckDTO {
    clinicId: string
    clinicName: string
    clinicSlug: string | null
    hasValidSlug: boolean
    patientCount: number
    memberCount: number
    ownerCount: number
    signedConsentFormsCount: number | null
    encounterAddendaCount: number | null
    inventoryMovementsCount: number | null
    signedEncountersCount: number | null
    hasImmutableRecords: boolean
    immutableCheckIncomplete: boolean
    canSafeDelete: boolean
    warnings: string[]
}

export interface OffboardClinicResultDTO {
    clinicId: string
    clinicName: string
    patientCount: number
    deletedOwnerCount: number
}

function logAdminClinicsError(event: string, code?: string | null) {
    console.error(JSON.stringify({ level: 'error', event, code: code ?? null }))
}

function toNumber(raw: unknown, fallback = 0): number {
    const parsed = Number(raw)
    return Number.isFinite(parsed) ? parsed : fallback
}

function toStringArray(raw: unknown): string[] {
    if (!Array.isArray(raw)) return []
    return raw.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
}

function normalizeNullableString(raw: unknown): string | null {
    if (typeof raw !== 'string') return null
    const trimmed = raw.trim()
    return trimmed.length > 0 ? trimmed : null
}

function normalizeTags(tags: readonly string[]): string[] {
    const seen = new Set<string>()
    const normalized: string[] = []
    for (const rawTag of tags) {
        const tag = rawTag.trim().toLowerCase()
        if (!tag || seen.has(tag)) continue
        seen.add(tag)
        normalized.push(tag)
    }
    return normalized
}

function normalizeLicenseType(raw: unknown): 'order' | 'manual' | 'transfer' {
    if (raw === 'manual' || raw === 'transfer' || raw === 'order') {
        return raw
    }
    return 'order'
}

function extractPlanSlugFromPayload(raw: unknown): string | null {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
    const obj = raw as Record<string, unknown>
    return normalizeNullableString(obj.plan_slug) ?? normalizeNullableString(obj.planSlug)
}

function formatAuditMetadataSummary(raw: unknown): string {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return '—'
    const obj = raw as Record<string, unknown>
    const parts: string[] = []
    for (const key of ALLOWED_AUDIT_SUMMARY_KEYS) {
        const value = obj[key]
        if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
            parts.push(`${key}: ${String(value)}`)
        }
    }
    return parts.length > 0 ? parts.join(' · ') : '—'
}

function revalidateClinicPaths(clinicId?: string) {
    revalidatePath('/admin')
    revalidatePath('/admin/clinics')
    if (clinicId) {
        revalidatePath(`/admin/clinics/${clinicId}`)
    }
}

function mapOffboardRpcError(params: { code?: string | null; rpcReason?: string }): string {
    const code = params.code ?? ''
    if (code === 'P0001') {
        return 'Offboarding blocked: immutable clinical, consent, or ledger records (or hospital owner protection policy) prevented automatic deletion.'
    }
    if (code === '23503') {
        return 'Offboarding blocked: dependent records prevented automatic hospital deletion.'
    }
    if (code === '22P02') {
        return 'Invalid hospital identifier provided for offboarding.'
    }

    const msg = (params.rpcReason ?? '').toLowerCase()
    if (msg.includes('consent form') && msg.includes('immutable')) {
        return 'Offboarding blocked: signed consent forms are legally immutable and cannot be automatically deleted.'
    }
    if (msg.includes('encounter_addenda') || msg.includes('inventory_movements') || msg.includes('append-only')) {
        return 'Offboarding blocked: append-only clinical or inventory ledger records prevent automatic cascade deletion.'
    }
    if (msg.includes('immutable')) {
        return 'Offboarding blocked: immutable clinical or compliance records prevent automatic deletion.'
    }
    if (msg.includes('patient record')) {
        return 'This hospital has patient records. Confirm deletion of patient data before proceeding.'
    }
    if (msg.includes('last active clinic owner')) {
        return 'Offboarding blocked by the hospital owner protection policy.'
    }
    if (msg.includes('not found')) {
        return 'Hospital was not found or has already been removed.'
    }
    return 'Unable to offboard hospital due to a database constraint or trigger policy. Contact engineering with the hospital ID.'
}

export async function getAdminClinicDetail(
    clinicId: string,
): Promise<ActionResult<AdminClinicDetailDTO>> {
    const guard = await requirePlatformAdminAction('clinics:read')
    if (!guard.ok) return { success: false, error: guard.error }

    const parsedId = uuidSchema.safeParse(clinicId)
    if (!parsedId.success) {
        return { success: false, error: 'Invalid identifier' }
    }

    const validClinicId = parsedId.data
    const { serviceSupabase, role } = guard.context
    const canViewBilling = resolveAdminRolePermission(role, 'subscriptions:read')
    const canViewAudit = resolveAdminRolePermission(role, 'audit:read')
    const nowMs = Date.now()
    const warnings: string[] = []

    const { data: clinicRow, error: clinicError } = await serviceSupabase
        .from('clinics')
        .select(
            'id, name, slug, logo_url, address, city, state, postal_code, country_code, phone, email, website, timezone, locale, currency, default_dial_code, tax_label, tax_number, enabled_specialties, created_at, updated_at',
        )
        .eq('id', validClinicId)
        .maybeSingle()

    if (clinicError) {
        logAdminClinicsError('admin_clinic_detail_load_failed', clinicError.code)
        return { success: false, error: 'Failed to load hospital details' }
    }
    if (!clinicRow) {
        return { success: false, error: 'Hospital not found' }
    }

    const [
        membersRes,
        invitesRes,
        locationsCountRes,
        patientsCountRes,
        subscriptionRes,
        plansRes,
        ordersRes,
        licensesRes,
        auditRes,
        notesRes,
    ] = await Promise.all([
        fetchAllRows<{
            id: string
            user_id: string
            role: string
            is_provider: boolean
            status: string
            specialty_keys: string[] | null
            created_at: string
        }>(
            (from, to) =>
                serviceSupabase
                    .from('clinic_memberships')
                    .select('id, user_id, role, is_provider, status, specialty_keys, created_at')
                    .eq('clinic_id', validClinicId)
                    .order('id', { ascending: true })
                    .range(from, to),
            { pageSize: FETCH_PAGE_SIZE, maxRows: MAX_FETCH_ROWS },
        ),
        serviceSupabase
            .from('clinic_invitations')
            .select('id, email, role, is_provider, specialty_keys, created_at, expires_at')
            .eq('clinic_id', validClinicId)
            .is('accepted_at', null)
            .order('created_at', { ascending: false })
            .limit(200),
        serviceSupabase
            .from('clinic_locations')
            .select('id', { count: 'exact', head: true })
            .eq('clinic_id', validClinicId),
        serviceSupabase
            .from('patients')
            .select('id', { count: 'exact', head: true })
            .eq('clinic_id', validClinicId),
        serviceSupabase
            .from('clinic_subscriptions')
            .select(
                'id, plan_id, status, installation_id, started_at, expires_at, last_reminded_bucket, last_reminded_at, updated_at',
            )
            .eq('clinic_id', validClinicId)
            .maybeSingle(),
        serviceSupabase
            .from('subscription_plans')
            .select(
                'id, slug, name, duration_days, is_active, max_providers, max_staff, max_locations, max_specialties',
            )
            .order('sort_order', { ascending: true }),
        canViewBilling
            ? serviceSupabase
                  .from('subscription_orders')
                  .select(
                      'id, order_number, plan_id, base_amount, discount_amount, taxable_amount, gst_percent, gst_amount, total_amount, currency, status, utr_submitted_at, reviewed_by_email, reviewed_at, rejection_reason, created_at',
                  )
                  .eq('clinic_id', validClinicId)
                  .order('created_at', { ascending: false })
                  .limit(ORDERS_LIMIT)
            : Promise.resolve({ data: [], error: null }),
        canViewBilling
            ? serviceSupabase
                  .from('clinic_licenses')
                  .select(
                      'id, subscription_id, order_id, installation_id, key_id, payload, issued_at, expires_at, revoked_at, revoked_reason',
                  )
                  .eq('clinic_id', validClinicId)
                  .order('issued_at', { ascending: false })
                  .limit(LICENSES_LIMIT)
            : Promise.resolve({ data: [], error: null }),
        canViewAudit
            ? serviceSupabase
                  .from('audit_logs')
                  .select('id, actor_user_id, action, resource_type, resource_id, metadata, created_at')
                  .eq('clinic_id', validClinicId)
                  .order('created_at', { ascending: false })
                  .limit(AUDIT_LIMIT)
            : Promise.resolve({ data: [], error: null }),
        serviceSupabase
            .from('admin_clinic_notes')
            .select('id, clinic_id, author_email, note, tags, created_at')
            .eq('clinic_id', validClinicId)
            .order('created_at', { ascending: false })
            .limit(NOTES_LIMIT),
    ])

    if (membersRes.error) {
        logAdminClinicsError('admin_clinic_detail_members_failed', membersRes.error.code)
        warnings.push('Unable to load hospital team memberships.')
    } else if (membersRes.truncated) {
        warnings.push('Team membership list exceeded the scan cap; counts may be partial.')
    }

    if (invitesRes.error) {
        if (!isMissingRelationError(invitesRes.error)) {
            logAdminClinicsError('admin_clinic_detail_invites_failed', invitesRes.error.code)
            warnings.push('Unable to load pending invitations.')
        }
    }

    let locationsUsed: number | null = null
    if (locationsCountRes.error) {
        if (isMissingRelationError(locationsCountRes.error)) {
            locationsUsed = 0
        } else {
            logAdminClinicsError('admin_clinic_detail_locations_failed', locationsCountRes.error.code)
            warnings.push('Unable to verify hospital locations count.')
        }
    } else {
        locationsUsed = locationsCountRes.count ?? 0
    }

    let patientCount: number | null = null
    if (patientsCountRes.error) {
        logAdminClinicsError('admin_clinic_detail_patients_count_failed', patientsCountRes.error.code)
        warnings.push('Unable to load patient count.')
    } else {
        patientCount = patientsCountRes.count ?? 0
    }

    if (subscriptionRes.error) {
        logAdminClinicsError('admin_clinic_detail_subscription_failed', subscriptionRes.error.code)
        warnings.push('Unable to load subscription record.')
    }
    if (plansRes.error) {
        logAdminClinicsError('admin_clinic_detail_plans_failed', plansRes.error.code)
        warnings.push('Unable to load subscription plan limits.')
    }
    if (ordersRes.error) {
        logAdminClinicsError('admin_clinic_detail_orders_failed', ordersRes.error.code)
        warnings.push('Unable to load subscription orders history.')
    }
    if (licensesRes.error) {
        logAdminClinicsError('admin_clinic_detail_licenses_failed', licensesRes.error.code)
        warnings.push('Unable to load license history.')
    }
    if (auditRes.error) {
        logAdminClinicsError('admin_clinic_detail_audit_failed', auditRes.error.code)
        warnings.push('Unable to load hospital audit log.')
    }

    let notesTableAvailable = true
    if (notesRes.error) {
        if (isMissingRelationError(notesRes.error)) {
            notesTableAvailable = false
        } else {
            logAdminClinicsError('admin_clinic_detail_notes_failed', notesRes.error.code)
            warnings.push('Unable to load internal operator notes.')
        }
    }

    const memberRows = membersRes.error ? [] : membersRes.data
    const memberUserIds = Array.from(
        new Set(memberRows.map((row) => String(row.user_id)).filter((id) => id.trim().length > 0)),
    )

    const doctorById = new Map<
        string,
        {
            fullName: string | null
            email: string | null
            phone: string | null
            primarySpecialty: string | null
            licensingBody: string | null
        }
    >()

    for (const chunk of chunkIds(memberUserIds, DOCTOR_CHUNK_SIZE)) {
        const { data: doctors, error: doctorsError } = await serviceSupabase
            .from('doctors')
            .select('id, full_name, email, phone, primary_specialty, licensing_body')
            .in('id', chunk)

        if (doctorsError) {
            logAdminClinicsError('admin_clinic_detail_doctors_failed', doctorsError.code)
            warnings.push('Unable to load some team member contact details.')
            continue
        }
        for (const doc of doctors ?? []) {
            doctorById.set(String(doc.id), {
                fullName: normalizeNullableString(doc.full_name),
                email: normalizeNullableString(doc.email),
                phone: normalizeNullableString(doc.phone),
                primarySpecialty: normalizeNullableString(doc.primary_specialty),
                licensingBody: normalizeNullableString(doc.licensing_body),
            })
        }
    }

    const licenseRows = licensesRes.error ? [] : (licensesRes.data ?? [])
    const licenseIds = licenseRows.map((row) => String(row.id))
    const licenseMetaById = new Map<
        string,
        {
            licenseType: 'order' | 'manual' | 'transfer'
            replacedLicenseId: string | null
            issuedByEmail: string | null
        }
    >()

    if (licenseIds.length > 0) {
        let metaTableMissing = false
        for (const chunk of chunkIds(licenseIds, LICENSE_META_CHUNK_SIZE)) {
            if (metaTableMissing) break
            const { data: metaRows, error: metaError } = await serviceSupabase
                .from('admin_license_records')
                .select('license_id, license_type, replaced_license_id, issued_by_email')
                .in('license_id', chunk)

            if (metaError) {
                if (isMissingRelationError(metaError)) {
                    metaTableMissing = true
                    break
                }
                logAdminClinicsError('admin_clinic_detail_license_meta_failed', metaError.code)
                warnings.push('Unable to load some license lineage records.')
                continue
            }
            for (const meta of metaRows ?? []) {
                licenseMetaById.set(String(meta.license_id), {
                    licenseType: normalizeLicenseType(meta.license_type),
                    replacedLicenseId: normalizeNullableString(meta.replaced_license_id),
                    issuedByEmail: normalizeNullableString(meta.issued_by_email),
                })
            }
        }
    }

    const planById = new Map<
        string,
        {
            slug: string
            name: string
            maxProviders: number
            maxStaff: number
            maxLocations: number
            maxSpecialties: number
        }
    >()
    const plans: AdminClinicPlanOptionDTO[] = (plansRes.data ?? []).map((row) => {
        const id = String(row.id)
        const name = String(row.name ?? 'Plan')
        planById.set(id, {
            slug: String(row.slug ?? ''),
            name,
            maxProviders: toNumber(row.max_providers, 1),
            maxStaff: toNumber(row.max_staff, 1),
            maxLocations: toNumber(row.max_locations, 1),
            maxSpecialties: toNumber(row.max_specialties, 1),
        })
        return {
            id,
            name,
            durationDays: toNumber(row.duration_days, 30),
            isActive: Boolean(row.is_active),
        }
    })

    let providersUsed = 0
    let staffUsed = 0
    const members: AdminClinicMemberDTO[] = memberRows.map((row) => {
        const userId = String(row.user_id)
        const doc = doctorById.get(userId)
        if (row.status === 'active') {
            if (row.is_provider) {
                providersUsed += 1
            } else {
                staffUsed += 1
            }
        }
        return {
            id: String(row.id),
            userId,
            fullName: doc?.fullName ?? null,
            email: doc?.email ?? null,
            phone: doc?.phone ?? null,
            role: String(row.role),
            isProvider: Boolean(row.is_provider),
            status: String(row.status),
            specialtyKeys: toStringArray(row.specialty_keys),
            createdAt: String(row.created_at),
        }
    })

    const ownerMembership =
        members.find((m) => m.role === 'clinic_owner' && m.status === 'active') ??
        members.find((m) => m.role === 'clinic_owner') ??
        null
    const ownerDoc = ownerMembership ? doctorById.get(ownerMembership.userId) : null
    const owner: AdminClinicOwnerDTO | null = ownerMembership
        ? {
              userId: ownerMembership.userId,
              fullName: ownerDoc?.fullName ?? null,
              email: ownerDoc?.email ?? normalizeNullableString(clinicRow.email),
              phone: ownerDoc?.phone ?? normalizeNullableString(clinicRow.phone),
              primarySpecialty: ownerDoc?.primarySpecialty ?? null,
              licensingBody: ownerDoc?.licensingBody ?? null,
          }
        : null

    const invitations: AdminClinicInvitationDTO[] = (invitesRes.error ? [] : (invitesRes.data ?? [])).map(
        (row) => {
            const expiresAt = String(row.expires_at)
            const expMs = Date.parse(expiresAt)
            return {
                id: String(row.id),
                email: String(row.email),
                role: String(row.role),
                isProvider: Boolean(row.is_provider),
                specialtyKeys: toStringArray(row.specialty_keys),
                createdAt: String(row.created_at),
                expiresAt,
                isExpired: Number.isFinite(expMs) && expMs <= nowMs,
            }
        },
    )

    const enabledSpecialties = toStringArray(clinicRow.enabled_specialties)
    const subRow = subscriptionRes.error ? null : subscriptionRes.data
    const activePlan = subRow ? planById.get(String(subRow.plan_id)) ?? null : null
    const storedStatus = subRow?.status ? String(subRow.status) : null
    const expiresAt = subRow?.expires_at ? String(subRow.expires_at) : null
    const effectiveStatus = getEffectiveSubscriptionStatus(storedStatus, expiresAt, nowMs)
    const isDrifted = isSubscriptionStatusDrifted(storedStatus, expiresAt, nowMs)

    const subscription: AdminClinicSubscriptionDTO | null = subRow
        ? {
              id: String(subRow.id),
              planId: String(subRow.plan_id),
              planSlug: activePlan?.slug ?? null,
              planName: activePlan?.name ?? null,
              status: storedStatus as ClinicSubscriptionStatusValue | null,
              effectiveStatus,
              isDrifted,
              installationId: String(subRow.installation_id),
              startedAt: String(subRow.started_at),
              expiresAt: String(subRow.expires_at),
              lastRemindedBucket:
                  subRow.last_reminded_bucket === null || subRow.last_reminded_bucket === undefined
                      ? null
                      : toNumber(subRow.last_reminded_bucket),
              lastRemindedAt: normalizeNullableString(subRow.last_reminded_at),
              updatedAt: String(subRow.updated_at),
          }
        : null

    const orders: AdminClinicOrderDTO[] = (ordersRes.error ? [] : (ordersRes.data ?? [])).map((row) => {
        const planId = String(row.plan_id)
        return {
            id: String(row.id),
            orderNumber: String(row.order_number),
            planId,
            planName: planById.get(planId)?.name ?? null,
            baseAmount: toNumber(row.base_amount),
            discountAmount: toNumber(row.discount_amount),
            taxableAmount: toNumber(row.taxable_amount),
            gstPercent: toNumber(row.gst_percent),
            gstAmount: toNumber(row.gst_amount),
            totalAmount: toNumber(row.total_amount),
            currency: String(row.currency ?? 'INR'),
            status: String(row.status),
            hasUtrSubmitted: Boolean(row.utr_submitted_at),
            utrSubmittedAt: normalizeNullableString(row.utr_submitted_at),
            reviewedByEmail: normalizeNullableString(row.reviewed_by_email),
            reviewedAt: normalizeNullableString(row.reviewed_at),
            rejectionReason: normalizeNullableString(row.rejection_reason),
            createdAt: String(row.created_at),
        }
    })

    const licenses: AdminClinicLicenseHistoryDTO[] = licenseRows.map((row) => {
        const id = String(row.id)
        const meta = licenseMetaById.get(id)
        const licenseExpiresAt = String(row.expires_at)
        const licenseExpMs = Date.parse(licenseExpiresAt)
        return {
            id,
            subscriptionId: normalizeNullableString(row.subscription_id),
            orderId: normalizeNullableString(row.order_id),
            installationId: String(row.installation_id),
            keyId: String(row.key_id),
            planSlug: extractPlanSlugFromPayload(row.payload),
            licenseType: meta?.licenseType ?? 'order',
            replacedLicenseId: meta?.replacedLicenseId ?? null,
            issuedByEmail: meta?.issuedByEmail ?? null,
            issuedAt: String(row.issued_at),
            expiresAt: licenseExpiresAt,
            isExpired: Number.isFinite(licenseExpMs) && licenseExpMs <= nowMs,
            revokedAt: normalizeNullableString(row.revoked_at),
            revokedReason: normalizeNullableString(row.revoked_reason),
        }
    })

    const rawAuditRows = (auditRes.error ? [] : (auditRes.data ?? [])) as Record<string, unknown>[]
    const unresolvedAuditActorIds = collectUnresolvedAuditActorIds(rawAuditRows)
    const fallbackDoctorEmails = new Map<string, string>()
    for (const [docId, doc] of doctorById.entries()) {
        if (doc.email) {
            fallbackDoctorEmails.set(docId, doc.email)
        }
    }
    const resolvedAuditActorEmails =
        unresolvedAuditActorIds.length > 0
            ? await resolveActorEmailsById(
                  serviceSupabase,
                  unresolvedAuditActorIds,
                  fallbackDoctorEmails,
              )
            : new Map<string, string>()

    const auditLogs: AdminClinicAuditEntryDTO[] = rawAuditRows.map((row) => {
        const meta =
            row.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata)
                ? (row.metadata as Record<string, unknown>)
                : {}
        return {
            id: String(row.id),
            action: String(row.action ?? ''),
            resourceType: String(row.resource_type ?? ''),
            resourceId: normalizeNullableString(row.resource_id),
            actorEmail: resolveAuditActorEmail(
                meta.actor_email,
                row.actor_user_id,
                resolvedAuditActorEmails,
            ),
            metadataSummary: formatAuditMetadataSummary(meta),
            createdAt: String(row.created_at),
        }
    })

    const notes: AdminClinicNoteDTO[] = (notesRes.error ? [] : (notesRes.data ?? [])).map((row) => ({
        id: String(row.id),
        clinicId: String(row.clinic_id),
        authorEmail: String(row.author_email),
        note: String(row.note),
        tags: toStringArray(row.tags),
        createdAt: String(row.created_at),
    }))

    return {
        success: true,
        data: {
            clinic: {
                id: String(clinicRow.id),
                name: String(clinicRow.name),
                slug: normalizeNullableString(clinicRow.slug),
                logoUrl: normalizeNullableString(clinicRow.logo_url),
                address: normalizeNullableString(clinicRow.address),
                city: normalizeNullableString(clinicRow.city),
                state: normalizeNullableString(clinicRow.state),
                postalCode: normalizeNullableString(clinicRow.postal_code),
                countryCode: String(clinicRow.country_code ?? 'IN'),
                phone: normalizeNullableString(clinicRow.phone),
                email: normalizeNullableString(clinicRow.email),
                website: normalizeNullableString(clinicRow.website),
                timezone: String(clinicRow.timezone ?? 'Asia/Kolkata'),
                locale: String(clinicRow.locale ?? 'en-IN'),
                currency: String(clinicRow.currency ?? 'INR'),
                defaultDialCode: String(clinicRow.default_dial_code ?? '91'),
                taxLabel: String(clinicRow.tax_label ?? 'GST'),
                taxNumber: normalizeNullableString(clinicRow.tax_number),
                enabledSpecialties,
                createdAt: String(clinicRow.created_at),
                updatedAt: String(clinicRow.updated_at),
            },
            owner,
            members,
            invitations,
            quotaUsage: {
                providersUsed: membersRes.error ? null : providersUsed,
                maxProviders: activePlan?.maxProviders ?? null,
                staffUsed: membersRes.error ? null : staffUsed,
                maxStaff: activePlan?.maxStaff ?? null,
                locationsUsed,
                maxLocations: activePlan?.maxLocations ?? null,
                specialtiesUsed: enabledSpecialties.length,
                maxSpecialties: activePlan?.maxSpecialties ?? null,
                patientCount,
            },
            subscription,
            orders,
            licenses,
            auditLogs,
            notes,
            notesTableAvailable,
            plans,
            warnings,
        },
    }
}

export async function addAdminClinicNote(
    rawInput: AdminClinicNoteInput,
): Promise<ActionResult<AdminClinicNoteDTO>> {
    const guard = await requirePlatformAdminAction('clinics:manage')
    if (!guard.ok) return { success: false, error: guard.error }

    const parsed = adminClinicNoteSchema.safeParse(rawInput)
    if (!parsed.success) {
        return { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid note input' }
    }

    const { serviceSupabase, userId, email } = guard.context
    const normalizedTags = normalizeTags(parsed.data.tags)

    const { data, error } = await serviceSupabase
        .from('admin_clinic_notes')
        .insert({
            clinic_id: parsed.data.clinicId,
            author_email: email,
            note: parsed.data.note,
            tags: normalizedTags,
        })
        .select('id, clinic_id, author_email, note, tags, created_at')
        .single()

    if (error) {
        if (isMissingRelationError(error)) {
            return {
                success: false,
                error: 'Internal notes table is not available yet. Apply migration 20261244 first.',
            }
        }
        if (error.code === '23503') {
            return { success: false, error: 'Hospital not found' }
        }
        logAdminClinicsError('admin_clinic_note_create_failed', error.code)
        return { success: false, error: 'Failed to save operator note' }
    }

    const createdNote: AdminClinicNoteDTO = {
        id: String(data.id),
        clinicId: String(data.clinic_id),
        authorEmail: String(data.author_email),
        note: String(data.note),
        tags: toStringArray(data.tags),
        createdAt: String(data.created_at),
    }

    await logAuditEvent(serviceSupabase, {
        clinicId: parsed.data.clinicId,
        actorUserId: userId,
        action: 'create',
        resourceType: 'admin_clinic_note',
        resourceId: createdNote.id,
        metadata: {
            actor_email: email,
            tag_count: normalizedTags.length,
        },
    })

    revalidateClinicPaths(parsed.data.clinicId)
    return { success: true, data: createdNote }
}

export async function deleteAdminClinicNote(
    noteId: string,
    clinicId: string,
): Promise<ActionResult<{ id: string }>> {
    const guard = await requirePlatformAdminAction('clinics:manage')
    if (!guard.ok) return { success: false, error: guard.error }

    const parsedNoteId = uuidSchema.safeParse(noteId)
    const parsedClinicId = uuidSchema.safeParse(clinicId)
    if (!parsedNoteId.success || !parsedClinicId.success) {
        return { success: false, error: 'Invalid identifier' }
    }

    const { serviceSupabase, userId, email } = guard.context
    const { data, error } = await serviceSupabase
        .from('admin_clinic_notes')
        .delete()
        .eq('id', parsedNoteId.data)
        .eq('clinic_id', parsedClinicId.data)
        .select('id')
        .maybeSingle()

    if (error) {
        if (isMissingRelationError(error)) {
            return {
                success: false,
                error: 'Internal notes table is not available yet. Apply migration 20261244 first.',
            }
        }
        logAdminClinicsError('admin_clinic_note_delete_failed', error.code)
        return { success: false, error: 'Failed to delete operator note' }
    }
    if (!data) {
        return { success: false, error: 'Note not found' }
    }

    await logAuditEvent(serviceSupabase, {
        clinicId: parsedClinicId.data,
        actorUserId: userId,
        action: 'delete',
        resourceType: 'admin_clinic_note',
        resourceId: parsedNoteId.data,
        metadata: {
            actor_email: email,
        },
    })

    revalidateClinicPaths(parsedClinicId.data)
    return { success: true, data: { id: parsedNoteId.data } }
}

export async function getClinicOffboardPrecheck(
    clinicId: string,
): Promise<ActionResult<ClinicOffboardPrecheckDTO>> {
    const guard = await requirePlatformAdminAction('clinics:delete')
    if (!guard.ok) return { success: false, error: guard.error }

    const parsedId = uuidSchema.safeParse(clinicId)
    if (!parsedId.success) {
        return { success: false, error: 'Invalid identifier' }
    }

    const validClinicId = parsedId.data
    const { serviceSupabase } = guard.context

    const { data: clinic, error: clinicError } = await serviceSupabase
        .from('clinics')
        .select('id, name, slug')
        .eq('id', validClinicId)
        .maybeSingle()

    if (clinicError) {
        logAdminClinicsError('admin_offboard_precheck_clinic_failed', clinicError.code)
        return { success: false, error: 'Failed to load hospital for offboarding pre-check' }
    }
    if (!clinic) {
        return { success: false, error: 'Hospital not found' }
    }

    const [
        patientsRes,
        membersRes,
        ownersRes,
        consentFormsRes,
        addendaRes,
        inventoryRes,
        signedEncountersRes,
    ] = await Promise.all([
        serviceSupabase
            .from('patients')
            .select('id', { count: 'exact', head: true })
            .eq('clinic_id', validClinicId),
        serviceSupabase
            .from('clinic_memberships')
            .select('id', { count: 'exact', head: true })
            .eq('clinic_id', validClinicId),
        serviceSupabase
            .from('clinic_memberships')
            .select('id', { count: 'exact', head: true })
            .eq('clinic_id', validClinicId)
            .eq('role', 'clinic_owner'),
        serviceSupabase
            .from('consent_forms')
            .select('id', { count: 'exact', head: true })
            .eq('clinic_id', validClinicId)
            .or('status.eq.signed,signed_at.not.is.null'),
        serviceSupabase
            .from('encounter_addenda')
            .select('id', { count: 'exact', head: true })
            .eq('clinic_id', validClinicId),
        serviceSupabase
            .from('inventory_movements')
            .select('id', { count: 'exact', head: true })
            .eq('clinic_id', validClinicId),
        serviceSupabase
            .from('encounters')
            .select('id', { count: 'exact', head: true })
            .eq('clinic_id', validClinicId)
            .in('status', ['signed', 'amended']),
    ])

    if (patientsRes.error || membersRes.error || ownersRes.error) {
        logAdminClinicsError(
            'admin_offboard_precheck_core_counts_failed',
            patientsRes.error?.code || membersRes.error?.code || ownersRes.error?.code,
        )
        return {
            success: false,
            error: 'Unable to verify patient and membership counts. Offboarding pre-check failed closed.',
        }
    }

    const warnings: string[] = []
    let immutableCheckIncomplete = false

    const resolveImmutableCount = (
        res: { count: number | null; error: { code?: string | null } | null },
        label: string,
        eventName: string,
    ): number | null => {
        if (!res.error) {
            return res.count ?? 0
        }
        if (isMissingRelationError(res.error)) {
            warnings.push(`Table for ${label} is not present in this environment (skipped).`)
            return 0
        }
        logAdminClinicsError(eventName, res.error.code)
        immutableCheckIncomplete = true
        warnings.push(`Could not verify ${label}; safe deletion is blocked until verified.`)
        return null
    }

    const signedConsentFormsCount = resolveImmutableCount(
        consentFormsRes,
        'signed consent forms',
        'admin_offboard_precheck_consent_forms_failed',
    )
    const encounterAddendaCount = resolveImmutableCount(
        addendaRes,
        'encounter addenda',
        'admin_offboard_precheck_addenda_failed',
    )
    const inventoryMovementsCount = resolveImmutableCount(
        inventoryRes,
        'inventory movements',
        'admin_offboard_precheck_inventory_failed',
    )
    const signedEncountersCount = resolveImmutableCount(
        signedEncountersRes,
        'signed/amended encounters',
        'admin_offboard_precheck_encounters_failed',
    )

    const patientCount = patientsRes.count ?? 0
    const memberCount = membersRes.count ?? 0
    const ownerCount = ownersRes.count ?? 0
    const clinicSlug = normalizeNullableString(clinic.slug)
    const hasValidSlug = clinicSlug !== null

    const hasImmutableRecords =
        (signedConsentFormsCount ?? 0) > 0 ||
        (encounterAddendaCount ?? 0) > 0 ||
        (inventoryMovementsCount ?? 0) > 0 ||
        (signedEncountersCount ?? 0) > 0

    if (!hasValidSlug) {
        warnings.push('Hospital has no slug configured; automated offboarding is blocked until a slug is set.')
    }
    if (patientCount > 0) {
        warnings.push(
            `Hospital has ${patientCount} patient record(s). Explicit patient-data deletion confirmation is required.`,
        )
    }
    if ((signedConsentFormsCount ?? 0) > 0) {
        warnings.push(
            `Hospital has ${signedConsentFormsCount} signed consent form(s), which are legally immutable.`,
        )
    }
    if ((encounterAddendaCount ?? 0) > 0) {
        warnings.push(
            `Hospital has ${encounterAddendaCount} encounter addendum record(s), which are append-only.`,
        )
    }
    if ((inventoryMovementsCount ?? 0) > 0) {
        warnings.push(
            `Hospital has ${inventoryMovementsCount} inventory movement record(s), which are append-only.`,
        )
    }
    if ((signedEncountersCount ?? 0) > 0) {
        warnings.push(
            `Hospital has ${signedEncountersCount} signed or amended encounter(s), which are immutable.`,
        )
    }
    if (ownerCount > 0) {
        warnings.push(
            `Up to ${ownerCount} hospital owner auth account(s) without memberships in other hospitals will also be removed.`,
        )
    }

    const canSafeDelete =
        hasValidSlug && !immutableCheckIncomplete && !hasImmutableRecords && patientCount === 0

    return {
        success: true,
        data: {
            clinicId: String(clinic.id),
            clinicName: String(clinic.name),
            clinicSlug,
            hasValidSlug,
            patientCount,
            memberCount,
            ownerCount,
            signedConsentFormsCount,
            encounterAddendaCount,
            inventoryMovementsCount,
            signedEncountersCount,
            hasImmutableRecords,
            immutableCheckIncomplete,
            canSafeDelete,
            warnings,
        },
    }
}

export async function offboardClinic(
    rawInput: AdminOffboardClinicInput,
): Promise<ActionResult<OffboardClinicResultDTO>> {
    const guard = await requirePlatformAdminAction('clinics:delete', { requireStepUp: true })
    if (!guard.ok) return { success: false, error: guard.error }

    const parsed = adminOffboardClinicSchema.safeParse(rawInput)
    if (!parsed.success) {
        return { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid offboarding request' }
    }

    const { serviceSupabase, userId, email } = guard.context
    const input = parsed.data

    const { data: clinic, error: clinicError } = await serviceSupabase
        .from('clinics')
        .select('id, name, slug')
        .eq('id', input.clinicId)
        .maybeSingle()

    if (clinicError) {
        logAdminClinicsError('admin_offboard_clinic_load_failed', clinicError.code)
        return { success: false, error: 'Failed to load hospital for offboarding' }
    }
    if (!clinic) {
        return { success: false, error: 'Hospital not found' }
    }

    const clinicSlug = normalizeNullableString(clinic.slug)
    if (!clinicSlug) {
        return {
            success: false,
            error: 'Hospital has no slug configured; automated offboarding is disabled for safety.',
        }
    }
    if (input.confirmSlug !== clinicSlug) {
        return {
            success: false,
            error: 'Confirmation slug does not match this hospital.',
        }
    }

    const { count: patientCountRaw, error: patientsCountError } = await serviceSupabase
        .from('patients')
        .select('id', { count: 'exact', head: true })
        .eq('clinic_id', input.clinicId)

    if (patientsCountError) {
        logAdminClinicsError('admin_offboard_clinic_patients_count_failed', patientsCountError.code)
        return {
            success: false,
            error: 'Unable to verify patient record count. Offboarding aborted.',
        }
    }

    const patientCount = patientCountRaw ?? 0
    if (patientCount > 0 && !input.allowWithPatients) {
        return {
            success: false,
            error: 'This hospital has patient records. Confirm deletion of patient data before proceeding.',
        }
    }

    // Audit the offboarding attempt BEFORE calling the destructive RPC so the trail persists
    // even if the clinic row and owner auth account are deleted or the RPC rolls back.
    await logAuditEvent(serviceSupabase, {
        clinicId: input.clinicId,
        actorUserId: userId,
        action: 'delete',
        resourceType: 'clinic_offboard_attempt',
        resourceId: input.clinicId,
        metadata: {
            actor_email: email,
            clinic_slug: clinicSlug,
            allow_with_patients: input.allowWithPatients,
            patient_count: patientCount,
            reason_length: input.reason.length,
        },
    })

    const { data: rpcData, error: rpcError } = await serviceSupabase.rpc(
        'admin_delete_clinic_and_owner',
        {
            p_clinic_id: input.clinicId,
            p_allow_with_patients: input.allowWithPatients,
        },
    )

    if (rpcError) {
        if (isMissingRpcError(rpcError)) {
            return {
                success: false,
                error: 'Offboarding RPC is not available in this database environment.',
            }
        }
        logAdminClinicsError('admin_offboard_clinic_rpc_failed', rpcError.code)
        return {
            success: false,
            error: mapOffboardRpcError({ code: rpcError.code }),
        }
    }

    if (!rpcData || typeof rpcData !== 'object' || Array.isArray(rpcData)) {
        logAdminClinicsError('admin_offboard_clinic_invalid_response', null)
        return { success: false, error: 'Offboarding RPC returned an unexpected response.' }
    }

    const payload = rpcData as Record<string, unknown>
    if (payload.success !== true) {
        const rawErr = typeof payload.error === 'string' ? payload.error : ''
        return { success: false, error: mapOffboardRpcError({ rpcReason: rawErr }) }
    }

    const deletedOwnerIds = Array.isArray(payload.deleted_owner_ids) ? payload.deleted_owner_ids : []

    await logAuditEvent(serviceSupabase, {
        clinicId: input.clinicId,
        actorUserId: userId,
        action: 'delete',
        resourceType: 'clinic_offboarded',
        resourceId: input.clinicId,
        metadata: {
            actor_email: email,
            clinic_slug: clinicSlug,
            deleted_owner_count: deletedOwnerIds.length,
            patient_count: patientCount,
        },
    })

    revalidatePath('/admin')
    revalidatePath('/admin/clinics')
    revalidatePath('/admin/subscriptions')
    revalidatePath('/admin/renewals')
    revalidatePath('/admin/analytics')
    revalidatePath('/admin/audit')

    return {
        success: true,
        data: {
            clinicId: input.clinicId,
            clinicName: String(payload.clinic_name ?? clinic.name),
            patientCount: toNumber(payload.patient_count, patientCount),
            deletedOwnerCount: deletedOwnerIds.length,
        },
    }
}
