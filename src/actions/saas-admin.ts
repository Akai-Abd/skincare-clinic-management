'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { logAuditEvent } from '@/lib/audit'
import {
    collectUnresolvedAuditActorIds,
    fetchAllRows,
    formatAuditActorLabel,
    isMissingRelationError,
    isMissingRpcError,
    resolveActorEmailsWithMeta,
    resolveAuditActorEmail,
    type ResolveActorEmailsResult,
} from '@/lib/auth/admin-query-helpers'
import { generateInstallationId } from '@/lib/licensing/ecdsa-license'
import { checkEcdsaKeyPairMatch } from '@/lib/licensing/key-pair-check'
import { chunkIds } from '@/lib/notifications/reminder-dispatcher'
import {
    getVerifiedPlatformAdmin,
    requirePlatformAdminAction,
} from '@/lib/auth/require-platform-admin'
import { resolveAdminRolePermission } from '@/lib/auth/admin-rbac'
import {
    adminAuditFilterSchema,
    adminCouponInputSchema,
    adminPaginationSchema,
    adminPlanInputSchema,
    CLINIC_SUBSCRIPTION_STATUSES,
    computeAdminOverviewMetrics,
    extendClinicSubscriptionSchema,
    getEffectiveSubscriptionStatus,
    getPlatformEnvReadiness,
    isSubscriptionStatusDrifted,
    updateClinicSubscriptionStatusSchema,
    type AdminAuditFilterInput,
    type AdminCouponInput,
    type AdminCurrencyMrrMetric,
    type AdminCurrencyRevenueMetric,
    type AdminOverviewMetrics,
    type AdminPlanInput,
    type ClinicSubscriptionStatusValue,
    type ExtendClinicSubscriptionInput,
    type PlatformEnvReadinessItem,
    type UpdateClinicSubscriptionStatusInput,
} from '@/lib/licensing/saas-admin-schema'

const DAY_MS = 86_400_000
const GRACE_PERIOD_MS = 7 * DAY_MS
const MAX_FETCH_ROWS = 10_000
const FETCH_PAGE_SIZE = 500
const UPDATE_CHUNK_SIZE = 50
const AUDIT_SEARCH_MAX_ROWS = 2_000
const AUDIT_CSV_MAX_ROWS = 5_000
const STUCK_INVITE_AGE_MS = 48 * 60 * 60 * 1000
const STUCK_SOLO_CLINIC_AGE_MS = 3 * DAY_MS
const uuidSchema = z.string().trim().uuid('Invalid identifier')
const SUBSCRIPTION_STATUS_SET = new Set<string>(CLINIC_SUBSCRIPTION_STATUSES)
const VALID_CLINIC_STATUS_FILTERS = new Set<string>([
    'all',
    'none',
    'drift',
    ...CLINIC_SUBSCRIPTION_STATUSES,
])

type ActionResult<T> = { success: true; data: T } | { success: false; error: string }

function logSaasAdminError(event: string, code?: string | null) {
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

function revalidateAdminPaths(clinicId?: string) {
    revalidatePath('/admin')
    revalidatePath('/admin/subscriptions')
    revalidatePath('/admin/clinics')
    if (clinicId) {
        revalidatePath(`/admin/clinics/${clinicId}`)
    }
    revalidatePath('/admin/plans')
    revalidatePath('/admin/coupons')
    revalidatePath('/admin/audit')
    revalidatePath('/admin/renewals')
    revalidatePath('/admin/analytics')
    revalidatePath('/admin/settings')
    revalidatePath('/pricing')
    revalidatePath('/settings/subscription')
}

function roundCurrency(value: number): number {
    return Math.round((value + Number.EPSILON) * 100) / 100
}

function toSafeScalarRecord(raw: unknown): Record<string, number | string | boolean | null> {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return {}
    }
    const result: Record<string, number | string | boolean | null> = {}
    for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
        if (
            typeof value === 'number' ||
            typeof value === 'string' ||
            typeof value === 'boolean' ||
            value === null
        ) {
            result[key] = value
        }
    }
    return result
}

function normalizeOptionalFilterValue(raw: string | undefined | null): string | undefined {
    if (typeof raw !== 'string') return undefined
    const trimmed = raw.trim()
    return trimmed.length > 0 ? trimmed : undefined
}

function normalizeAuditDateBound(raw: string, bound: 'start' | 'end'): string {
    const trimmed = raw.trim()
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
        return bound === 'start' ? `${trimmed}T00:00:00.000Z` : `${trimmed}T23:59:59.999Z`
    }
    return new Date(trimmed).toISOString()
}

function mapAuditRow(
    row: Record<string, unknown>,
    clinicNameById: ReadonlyMap<string, string>,
    actorEmailById?: ReadonlyMap<string, string>,
): AdminAuditEntryDTO {
    const meta =
        row.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata)
            ? (row.metadata as Record<string, unknown>)
            : {}
    const clinicId = row.clinic_id ? String(row.clinic_id) : null
    return {
        id: String(row.id),
        clinicId,
        clinicName: clinicId ? clinicNameById.get(clinicId) ?? null : null,
        action: String(row.action ?? ''),
        resourceType: String(row.resource_type ?? ''),
        resourceId: row.resource_id ? String(row.resource_id) : null,
        actorEmail: actorEmailById
            ? resolveAuditActorEmail(meta.actor_email, row.actor_user_id, actorEmailById)
            : typeof meta.actor_email === 'string'
              ? meta.actor_email
              : null,
        hasActorUser: typeof row.actor_user_id === 'string' && row.actor_user_id.trim().length > 0,
        metadataSummary: formatAuditMetadataSummary(meta),
        createdAt: String(row.created_at),
    }
}

function mapCronRunRow(row: Record<string, unknown>): AdminCronRunDTO {
    const rawStatus = String(row.status ?? '')
    const status: AdminCronRunDTO['status'] =
        rawStatus === 'ok' || rawStatus === 'partial_error' || rawStatus === 'error'
            ? rawStatus
            : 'error'
    return {
        id: String(row.id),
        jobName: String(row.job_name ?? 'unknown'),
        status,
        startedAt: String(row.started_at),
        finishedAt: row.finished_at ? String(row.finished_at) : null,
        durationMs: row.duration_ms === null || row.duration_ms === undefined ? null : toNumber(row.duration_ms, 0),
        metrics: toSafeScalarRecord(row.metrics),
        errorSummary: typeof row.error_summary === 'string' ? row.error_summary : null,
    }
}

function parseRpcOverviewMetrics(raw: unknown): AdminOverviewMetrics | null {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return null
    }
    const obj = raw as Record<string, unknown>
    const rawRevenue = Array.isArray(obj.revenue_by_currency) ? obj.revenue_by_currency : []
    const rawMrr = Array.isArray(obj.mrr_by_currency) ? obj.mrr_by_currency : []

    const revenueByCurrency: AdminCurrencyRevenueMetric[] = rawRevenue
        .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
        .map((item) => ({
            currency: String(item.currency ?? 'INR').trim().toUpperCase() || 'INR',
            baseAmount: roundCurrency(toNumber(item.base_amount)),
            gstAmount: roundCurrency(toNumber(item.gst_amount)),
            totalAmount: roundCurrency(toNumber(item.total_amount)),
            orderCount: Math.max(0, Math.trunc(toNumber(item.order_count))),
        }))

    const mrrByCurrency: AdminCurrencyMrrMetric[] = rawMrr
        .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
        .map((item) => ({
            currency: String(item.currency ?? 'INR').trim().toUpperCase() || 'INR',
            estimatedMrrBase: roundCurrency(toNumber(item.estimated_mrr_base)),
            estimatedArrBase: roundCurrency(toNumber(item.estimated_arr_base)),
        }))

    let revenueThisMonth = 0
    let revenueThisMonthBase = 0
    let revenueThisMonthGst = 0
    for (const item of revenueByCurrency) {
        revenueThisMonth += item.totalAmount
        revenueThisMonthBase += item.baseAmount
        revenueThisMonthGst += item.gstAmount
    }
    let estimatedMrr = 0
    for (const item of mrrByCurrency) {
        estimatedMrr += item.estimatedMrrBase
    }

    return {
        totalClinics: Math.max(0, Math.trunc(toNumber(obj.total_clinics))),
        noSubscriptionCount: Math.max(0, Math.trunc(toNumber(obj.no_subscription_count))),
        activeCount: Math.max(0, Math.trunc(toNumber(obj.active_count))),
        trialCount: Math.max(0, Math.trunc(toNumber(obj.trial_count))),
        graceCount: Math.max(0, Math.trunc(toNumber(obj.grace_count))),
        expiredCount: Math.max(0, Math.trunc(toNumber(obj.expired_count))),
        suspendedCount: Math.max(0, Math.trunc(toNumber(obj.suspended_count))),
        statusDriftCount: Math.max(0, Math.trunc(toNumber(obj.status_drift_count))),
        expiringIn7DaysCount: Math.max(0, Math.trunc(toNumber(obj.expiring_in_7d_count))),
        expiringIn14DaysCount: Math.max(0, Math.trunc(toNumber(obj.expiring_in_14d_count))),
        pendingOrdersCount: Math.max(0, Math.trunc(toNumber(obj.pending_orders_count))),
        activeLicensesCount: Math.max(0, Math.trunc(toNumber(obj.active_licenses_count))),
        revenueThisMonth: roundCurrency(revenueThisMonth),
        revenueThisMonthBase: roundCurrency(revenueThisMonthBase),
        revenueThisMonthGst: roundCurrency(revenueThisMonthGst),
        estimatedMrr: roundCurrency(estimatedMrr),
        revenueByCurrency,
        mrrByCurrency,
    }
}

function countStuckClinics(params: {
    clinics: ReadonlyArray<{ id: string; enabledSpecialties: string[]; createdAt: string }>
    subscribedClinicIds: ReadonlySet<string>
    nonOwnerStaffClinicIds: ReadonlySet<string>
    staleInviteClinicIds: ReadonlySet<string>
    nowMs: number
}): number {
    let count = 0
    for (const clinic of params.clinics) {
        const createdMs = Date.parse(clinic.createdAt)
        const isOlderThan3d = Number.isFinite(createdMs) && params.nowMs - createdMs > STUCK_SOLO_CLINIC_AGE_MS
        const noSubscription = !params.subscribedClinicIds.has(clinic.id)
        const noSpecialty = clinic.enabledSpecialties.length === 0
        const hasStaleInvite = params.staleInviteClinicIds.has(clinic.id)
        const zeroStaffBesidesOwner = isOlderThan3d && !params.nonOwnerStaffClinicIds.has(clinic.id)
        if (noSubscription || noSpecialty || hasStaleInvite || zeroStaffBesidesOwner) {
            count += 1
        }
    }
    return count
}

export async function verifyPlatformAdminAccess(): Promise<{ authorized: boolean }> {
    const admin = await getVerifiedPlatformAdmin()
    return { authorized: Boolean(admin) }
}

export interface AdminCronRunDTO {
    id: string
    jobName: string
    status: 'ok' | 'partial_error' | 'error'
    startedAt: string
    finishedAt: string | null
    durationMs: number | null
    metrics: Record<string, number | string | boolean | null>
    errorSummary: string | null
}

export interface AdminOverviewCurrencyBreakdowns {
    revenueByCurrency: AdminCurrencyRevenueMetric[]
    mrrByCurrency: AdminCurrencyMrrMetric[]
}

export interface AdminRecentOrderDTO {
    id: string
    orderNumber: string
    clinicName: string
    planName: string
    totalAmount: number
    currency: string
    status: string
    createdAt: string
}

export interface AdminAuditEntryDTO {
    id: string
    clinicId: string | null
    clinicName: string | null
    action: string
    resourceType: string
    resourceId: string | null
    actorEmail: string | null
    hasActorUser?: boolean
    metadataSummary: string
    createdAt: string
}

export interface AdminOverviewData {
    metrics: AdminOverviewMetrics
    currencyBreakdowns: AdminOverviewCurrencyBreakdowns
    statusDriftCount: number
    expiringIn14DaysCount: number
    lastCronRun: AdminCronRunDTO | null
    stuckClinicsCount: number | null
    recentOrders: AdminRecentOrderDTO[]
    recentAudit: AdminAuditEntryDTO[]
    missingRequiredEnvCount: number
}

function formatAuditMetadataSummary(raw: unknown): string {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return '—'
    const obj = raw as Record<string, unknown>
    const allowedKeys = [
        'plan_slug',
        'status',
        'previous_status',
        'new_status',
        'add_days',
        'key_id',
        'transfer_policy',
        'coupon_code',
        'code',
    ]
    const parts: string[] = []
    for (const key of allowedKeys) {
        const value = obj[key]
        if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
            parts.push(`${key}: ${String(value)}`)
        }
    }
    return parts.length > 0 ? parts.join(' · ') : '—'
}

export async function getAdminOverviewData(): Promise<ActionResult<AdminOverviewData>> {
    const guard = await requirePlatformAdminAction('overview:read')
    if (!guard.ok) return { success: false, error: guard.error }
    const { serviceSupabase } = guard.context
    const now = new Date()
    const nowIso = now.toISOString()
    const nowMs = now.getTime()

    const [
        rpcRes,
        clinicsRes,
        subsRes,
        plansRes,
        membersRes,
        invitesRes,
        recentOrdersRes,
        auditRes,
        cronRes,
    ] = await Promise.all([
        serviceSupabase.rpc('get_admin_overview_metrics_v2', { p_now: nowIso }),
        fetchAllRows<{
            id: string
            name: string | null
            enabled_specialties: string[] | null
            created_at: string
        }>(
            (from, to) =>
                serviceSupabase
                    .from('clinics')
                    .select('id, name, enabled_specialties, created_at')
                    .order('id', { ascending: true })
                    .range(from, to),
            { pageSize: FETCH_PAGE_SIZE, maxRows: MAX_FETCH_ROWS },
        ),
        fetchAllRows<{
            clinic_id: string
            plan_id: string
            status: string
            expires_at: string | null
        }>(
            (from, to) =>
                serviceSupabase
                    .from('clinic_subscriptions')
                    .select('clinic_id, plan_id, status, expires_at')
                    .order('id', { ascending: true })
                    .range(from, to),
            { pageSize: FETCH_PAGE_SIZE, maxRows: MAX_FETCH_ROWS },
        ),
        serviceSupabase
            .from('subscription_plans')
            .select('id, name, base_price, duration_days, currency'),
        fetchAllRows<{ clinic_id: string; role: string }>(
            (from, to) =>
                serviceSupabase
                    .from('clinic_memberships')
                    .select('clinic_id, role')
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
        serviceSupabase
            .from('subscription_orders')
            .select('id, order_number, clinic_id, plan_id, total_amount, currency, status, created_at')
            .order('created_at', { ascending: false })
            .limit(6),
        serviceSupabase
            .from('audit_logs')
            .select('id, clinic_id, actor_user_id, action, resource_type, resource_id, metadata, created_at')
            .order('created_at', { ascending: false })
            .limit(12),
        serviceSupabase
            .from('cron_runs')
            .select('id, job_name, status, started_at, finished_at, duration_ms, metrics, error_summary')
            .order('started_at', { ascending: false })
            .limit(1),
    ])

    if (clinicsRes.error) {
        logSaasAdminError('admin_overview_clinics_failed', clinicsRes.error.code)
        return { success: false, error: 'Failed to load hospital overview metrics' }
    }
    if (subsRes.error || plansRes.error || recentOrdersRes.error) {
        logSaasAdminError(
            'admin_overview_billing_failed',
            subsRes.error?.code || plansRes.error?.code || recentOrdersRes.error?.code,
        )
        return { success: false, error: 'Failed to load subscription overview metrics' }
    }
    if (auditRes.error) {
        logSaasAdminError('admin_overview_audit_failed', auditRes.error.code)
        return { success: false, error: 'Failed to load recent audit activity' }
    }

    if (clinicsRes.truncated || subsRes.truncated || membersRes.truncated || invitesRes.truncated) {
        console.warn(
            JSON.stringify({
                level: 'warn',
                event: 'admin_overview_rows_truncated',
                maxRows: MAX_FETCH_ROWS,
                clinics: clinicsRes.truncated,
                subscriptions: subsRes.truncated,
                members: membersRes.truncated,
                invites: invitesRes.truncated,
            }),
        )
    }

    const clinicNameById = new Map<string, string>()
    const clinicsForRadar: Array<{ id: string; enabledSpecialties: string[]; createdAt: string }> = []
    for (const row of clinicsRes.data) {
        const id = String(row.id)
        clinicNameById.set(id, String(row.name ?? 'Hospital'))
        clinicsForRadar.push({
            id,
            enabledSpecialties: toStringArray(row.enabled_specialties),
            createdAt: String(row.created_at),
        })
    }

    const planById = new Map<string, { name: string; basePrice: number; durationDays: number; currency: string }>()
    for (const row of plansRes.data ?? []) {
        planById.set(String(row.id), {
            name: String(row.name ?? 'Plan'),
            basePrice: toNumber(row.base_price),
            durationDays: toNumber(row.duration_days, 30),
            currency: String(row.currency ?? 'INR'),
        })
    }

    let metrics: AdminOverviewMetrics | null = null
    if (!rpcRes.error) {
        metrics = parseRpcOverviewMetrics(rpcRes.data)
    } else if (!isMissingRpcError(rpcRes.error)) {
        logSaasAdminError('admin_overview_rpc_failed', rpcRes.error.code)
    }

    if (!metrics) {
        const [allOrdersRes, licensesRes] = await Promise.all([
            fetchAllRows<{
                status: string
                total_amount: number | string | null
                taxable_amount: number | string | null
                gst_amount: number | string | null
                currency: string | null
                reviewed_at: string | null
            }>(
                (from, to) =>
                    serviceSupabase
                        .from('subscription_orders')
                        .select('status, total_amount, taxable_amount, gst_amount, currency, reviewed_at')
                        .order('id', { ascending: true })
                        .range(from, to),
                { pageSize: FETCH_PAGE_SIZE, maxRows: MAX_FETCH_ROWS },
            ),
            serviceSupabase
                .from('clinic_licenses')
                .select('id', { count: 'exact', head: true })
                .is('revoked_at', null)
                .gt('expires_at', nowIso),
        ])

        if (allOrdersRes.error) {
            logSaasAdminError('admin_overview_orders_fallback_failed', allOrdersRes.error.code)
            return { success: false, error: 'Failed to load subscription overview metrics' }
        }
        if (licensesRes.error) {
            logSaasAdminError('admin_overview_licenses_fallback_failed', licensesRes.error.code)
            return { success: false, error: 'Failed to load license overview metrics' }
        }
        if (allOrdersRes.truncated) {
            console.warn(JSON.stringify({ level: 'warn', event: 'admin_overview_orders_truncated', maxRows: MAX_FETCH_ROWS }))
        }

        metrics = computeAdminOverviewMetrics({
            now,
            totalClinics: clinicsRes.data.length,
            subscriptions: subsRes.data.map((sub) => {
                const plan = planById.get(String(sub.plan_id))
                return {
                    status: String(sub.status ?? ''),
                    expiresAt: sub.expires_at ? String(sub.expires_at) : null,
                    basePrice: plan?.basePrice ?? 0,
                    durationDays: plan?.durationDays ?? 30,
                    currency: plan?.currency ?? 'INR',
                }
            }),
            orders: allOrdersRes.data.map((order) => ({
                status: String(order.status ?? ''),
                totalAmount: toNumber(order.total_amount),
                taxableAmount: order.taxable_amount === null || order.taxable_amount === undefined ? null : toNumber(order.taxable_amount),
                gstAmount: order.gst_amount === null || order.gst_amount === undefined ? null : toNumber(order.gst_amount),
                currency: order.currency ? String(order.currency) : 'INR',
                reviewedAt: order.reviewed_at ? String(order.reviewed_at) : null,
            })),
            activeLicensesCount: licensesRes.count ?? 0,
        })
    }

    const subscribedClinicIds = new Set(subsRes.data.map((row) => String(row.clinic_id)))
    const nonOwnerStaffClinicIds = new Set<string>()
    let radarQueryFailed = false
    if (membersRes.error) {
        logSaasAdminError('admin_overview_members_failed', membersRes.error.code)
        radarQueryFailed = true
    } else {
        for (const row of membersRes.data) {
            if (row.role !== 'clinic_owner') {
                nonOwnerStaffClinicIds.add(String(row.clinic_id))
            }
        }
    }
    const staleInviteClinicIds = new Set<string>()
    if (!invitesRes.error) {
        for (const row of invitesRes.data) {
            const createdMs = Date.parse(String(row.created_at))
            const expiresMs = row.expires_at ? Date.parse(String(row.expires_at)) : NaN
            const isExpired = Number.isFinite(expiresMs) && expiresMs <= nowMs
            const isPendingTooLong = Number.isFinite(createdMs) && nowMs - createdMs > STUCK_INVITE_AGE_MS
            if (isExpired || isPendingTooLong) {
                staleInviteClinicIds.add(String(row.clinic_id))
            }
        }
    } else if (!isMissingRelationError(invitesRes.error)) {
        logSaasAdminError('admin_overview_invites_failed', invitesRes.error.code)
        radarQueryFailed = true
    }

    const stuckClinicsCount = radarQueryFailed
        ? null
        : countStuckClinics({
              clinics: clinicsForRadar,
              subscribedClinicIds,
              nonOwnerStaffClinicIds,
              staleInviteClinicIds,
              nowMs,
          })

    let lastCronRun: AdminCronRunDTO | null = null
    if (!cronRes.error && cronRes.data?.[0]) {
        lastCronRun = mapCronRunRow(cronRes.data[0] as Record<string, unknown>)
    } else if (cronRes.error && !isMissingRelationError(cronRes.error)) {
        logSaasAdminError('admin_overview_cron_failed', cronRes.error.code)
    }

    const recentOrders: AdminRecentOrderDTO[] = (recentOrdersRes.data ?? []).map((order) => ({
        id: String(order.id),
        orderNumber: String(order.order_number ?? ''),
        clinicName: clinicNameById.get(String(order.clinic_id)) ?? 'Hospital',
        planName: planById.get(String(order.plan_id))?.name ?? 'Plan',
        totalAmount: toNumber(order.total_amount),
        currency: String(order.currency ?? 'INR'),
        status: String(order.status ?? 'pending_payment'),
        createdAt: String(order.created_at),
    }))

    const auditRows = (auditRes.data ?? []) as Record<string, unknown>[]
    const overviewActorEmails = await resolveAuditRowActorEmails(serviceSupabase, auditRows)
    const recentAudit: AdminAuditEntryDTO[] = auditRows.map((row) =>
        mapAuditRow(row, clinicNameById, overviewActorEmails.emails),
    )

    const readiness = getPlatformEnvReadiness(process.env)
    const missingRequiredEnvCount = readiness.filter((item) => item.required && !item.configured).length

    return {
        success: true,
        data: {
            metrics,
            currencyBreakdowns: {
                revenueByCurrency: metrics.revenueByCurrency,
                mrrByCurrency: metrics.mrrByCurrency,
            },
            statusDriftCount: metrics.statusDriftCount,
            expiringIn14DaysCount: metrics.expiringIn14DaysCount,
            lastCronRun,
            stuckClinicsCount,
            recentOrders,
            recentAudit,
            missingRequiredEnvCount,
        },
    }
}

export interface AdminClinicQuotas {
    maxProviders: number
    maxStaff: number
    maxLocations: number
    maxSpecialties: number
    maxTransfers: number
}

export interface AdminClinicDirectoryRow {
    id: string
    name: string
    slug: string
    city: string | null
    phone: string | null
    email: string | null
    ownerEmail: string | null
    createdAt: string
    providerCount: number
    staffCount: number
    locationsCount: number
    specialtiesCount: number
    subscriptionId: string | null
    installationId: string | null
    planId: string | null
    planName: string | null
    quotas: AdminClinicQuotas | null
    status: ClinicSubscriptionStatusValue | null
    effectiveStatus: ClinicSubscriptionStatusValue | null
    isDrifted: boolean
    expiresAt: string | null
}

export interface AdminPlanDTO {
    id: string
    slug: string
    name: string
    description: string
    billingInterval: 'monthly' | 'half_yearly' | 'yearly'
    durationDays: number
    basePrice: number
    currency: string
    gstPercent: number
    features: string[]
    maxProviders: number
    maxStaff: number
    maxLocations: number
    maxSpecialties: number
    maxTransfers: number
    isHighlighted: boolean
    isActive: boolean
    sortOrder: number
    subscriberCount: number | null
    totalSubscriptionCount: number | null
    orderCount: number | null
    countsError?: string | null
}

export interface ListAdminClinicsParams {
    page?: number
    pageSize?: number
    search?: string
    statusFilter?: string
}

export interface AdminClinicsData {
    clinics: AdminClinicDirectoryRow[]
    plans: Pick<AdminPlanDTO, 'id' | 'name' | 'durationDays' | 'isActive'>[]
    totalCount: number
    page: number
    pageSize: number
    totalPages: number
    hasTruncatedData?: boolean
}

async function resolveAuditRowActorEmails(
    serviceSupabase: Parameters<typeof logAuditEvent>[0],
    rows: ReadonlyArray<Record<string, unknown>>,
): Promise<ResolveActorEmailsResult> {
    const unresolvedActorIds = collectUnresolvedAuditActorIds(rows)
    if (unresolvedActorIds.length === 0) {
        return { emails: new Map<string, string>(), truncated: false }
    }
    const doctorEmails = await fetchDoctorEmailsById(serviceSupabase, unresolvedActorIds)
    return resolveActorEmailsWithMeta(serviceSupabase, unresolvedActorIds, doctorEmails)
}

async function fetchDoctorEmailsById(
    serviceSupabase: Parameters<typeof logAuditEvent>[0],
    userIds: ReadonlyArray<string>,
): Promise<Map<string, string>> {
    const uniqueIds = Array.from(new Set(userIds.filter((id) => id.trim().length > 0)))
    const emailById = new Map<string, string>()
    if (uniqueIds.length === 0) {
        return emailById
    }
    for (const chunk of chunkIds(uniqueIds, 200)) {
        const { data, error } = await serviceSupabase
            .from('doctors')
            .select('id, email')
            .in('id', chunk)
        if (error) {
            if (!isMissingRelationError(error)) {
                logSaasAdminError('admin_doctor_emails_failed', error.code)
            }
            continue
        }
        for (const row of data ?? []) {
            if (typeof row.email === 'string' && row.email.trim().length > 0) {
                emailById.set(String(row.id), row.email.trim().toLowerCase())
            }
        }
    }
    return emailById
}

export async function listAdminClinics(
    params?: ListAdminClinicsParams,
): Promise<ActionResult<AdminClinicsData>> {
    const guard = await requirePlatformAdminAction('clinics:read')
    if (!guard.ok) return { success: false, error: guard.error }
    const { serviceSupabase } = guard.context

    const pagination = adminPaginationSchema.safeParse({
        page: params?.page ?? 1,
        pageSize: params?.pageSize ?? 25,
    })
    if (!pagination.success) {
        return { success: false, error: pagination.error.issues[0]?.message ?? 'Invalid pagination parameters' }
    }
    const { page, pageSize } = pagination.data
    const needle = normalizeOptionalFilterValue(params?.search)?.toLowerCase() ?? ''
    const statusFilter = normalizeOptionalFilterValue(params?.statusFilter) ?? 'all'
    if (!VALID_CLINIC_STATUS_FILTERS.has(statusFilter)) {
        return { success: false, error: 'Invalid status filter' }
    }
    const nowMs = Date.now()

    const [clinicsRes, subsRes, plansRes, membersRes, locationsRes] = await Promise.all([
        fetchAllRows<{
            id: string
            name: string | null
            slug: string | null
            city: string | null
            phone: string | null
            email: string | null
            enabled_specialties: string[] | null
            created_at: string
        }>(
            (from, to) =>
                serviceSupabase
                    .from('clinics')
                    .select('id, name, slug, city, phone, email, enabled_specialties, created_at')
                    .order('created_at', { ascending: false })
                    .order('id', { ascending: true })
                    .range(from, to),
            { pageSize: FETCH_PAGE_SIZE, maxRows: MAX_FETCH_ROWS },
        ),
        fetchAllRows<{
            id: string
            clinic_id: string
            plan_id: string
            status: string
            installation_id: string
            expires_at: string | null
        }>(
            (from, to) =>
                serviceSupabase
                    .from('clinic_subscriptions')
                    .select('id, clinic_id, plan_id, status, installation_id, expires_at')
                    .order('id', { ascending: true })
                    .range(from, to),
            { pageSize: FETCH_PAGE_SIZE, maxRows: MAX_FETCH_ROWS },
        ),
        serviceSupabase
            .from('subscription_plans')
            .select('id, name, duration_days, is_active, max_providers, max_staff, max_locations, max_specialties, max_transfers')
            .order('sort_order', { ascending: true }),
        fetchAllRows<{
            clinic_id: string
            user_id: string
            role: string
            is_provider: boolean
        }>(
            (from, to) =>
                serviceSupabase
                    .from('clinic_memberships')
                    .select('clinic_id, user_id, role, is_provider')
                    .eq('status', 'active')
                    .order('id', { ascending: true })
                    .range(from, to),
            { pageSize: FETCH_PAGE_SIZE, maxRows: MAX_FETCH_ROWS },
        ),
        fetchAllRows<{ clinic_id: string }>(
            (from, to) =>
                serviceSupabase
                    .from('clinic_locations')
                    .select('clinic_id')
                    .order('id', { ascending: true })
                    .range(from, to),
            { pageSize: FETCH_PAGE_SIZE, maxRows: MAX_FETCH_ROWS },
        ),
    ])

    if (clinicsRes.error || subsRes.error || plansRes.error) {
        logSaasAdminError(
            'admin_clinics_list_failed',
            clinicsRes.error?.code || subsRes.error?.code || plansRes.error?.code,
        )
        return { success: false, error: 'Failed to load hospitals directory' }
    }
    if (membersRes.error) {
        logSaasAdminError('admin_clinics_members_failed', membersRes.error.code)
    }
    if (locationsRes.error && !isMissingRelationError(locationsRes.error)) {
        logSaasAdminError('admin_clinics_locations_failed', locationsRes.error.code)
    }
    const hasTruncatedData =
        clinicsRes.truncated || subsRes.truncated || membersRes.truncated || locationsRes.truncated
    if (hasTruncatedData) {
        console.warn(
            JSON.stringify({
                level: 'warn',
                event: 'admin_clinics_rows_truncated',
                maxRows: MAX_FETCH_ROWS,
                clinics: clinicsRes.truncated,
                subscriptions: subsRes.truncated,
                members: membersRes.truncated,
                locations: locationsRes.truncated,
            }),
        )
    }

    const planById = new Map<string, { name: string; quotas: AdminClinicQuotas }>()
    const plans = (plansRes.data ?? []).map((row) => {
        const id = String(row.id)
        const name = String(row.name ?? 'Plan')
        planById.set(id, {
            name,
            quotas: {
                maxProviders: toNumber(row.max_providers, 1),
                maxStaff: toNumber(row.max_staff, 1),
                maxLocations: toNumber(row.max_locations, 1),
                maxSpecialties: toNumber(row.max_specialties, 1),
                maxTransfers: toNumber(row.max_transfers, 1),
            },
        })
        return {
            id,
            name,
            durationDays: toNumber(row.duration_days, 30),
            isActive: Boolean(row.is_active),
        }
    })

    const subByClinicId = new Map<
        string,
        {
            id: string
            planId: string
            status: ClinicSubscriptionStatusValue
            installationId: string
            expiresAt: string | null
        }
    >()
    for (const row of subsRes.data) {
        subByClinicId.set(String(row.clinic_id), {
            id: String(row.id),
            planId: String(row.plan_id),
            status: String(row.status) as ClinicSubscriptionStatusValue,
            installationId: String(row.installation_id),
            expiresAt: row.expires_at ? String(row.expires_at) : null,
        })
    }

    const countsByClinicId = new Map<string, { providers: number; staff: number }>()
    const ownerUserIdByClinicId = new Map<string, string>()
    for (const row of membersRes.data) {
        const clinicId = String(row.clinic_id)
        const current = countsByClinicId.get(clinicId) ?? { providers: 0, staff: 0 }
        if (row.is_provider) {
            current.providers += 1
        } else {
            current.staff += 1
        }
        countsByClinicId.set(clinicId, current)
        if (row.role === 'clinic_owner' && !ownerUserIdByClinicId.has(clinicId)) {
            ownerUserIdByClinicId.set(clinicId, String(row.user_id))
        }
    }

    const locationsCountByClinicId = new Map<string, number>()
    if (!locationsRes.error) {
        for (const row of locationsRes.data) {
            const clinicId = String(row.clinic_id)
            locationsCountByClinicId.set(clinicId, (locationsCountByClinicId.get(clinicId) ?? 0) + 1)
        }
    }

    const preloadedOwnerEmails = needle
        ? await fetchDoctorEmailsById(serviceSupabase, Array.from(ownerUserIdByClinicId.values()))
        : new Map<string, string>()

    const allClinics: AdminClinicDirectoryRow[] = clinicsRes.data.map((row) => {
        const id = String(row.id)
        const sub = subByClinicId.get(id)
        const plan = sub ? planById.get(sub.planId) : undefined
        const counts = countsByClinicId.get(id) ?? { providers: 0, staff: 0 }
        const ownerUserId = ownerUserIdByClinicId.get(id)
        const storedStatus = sub?.status ?? null
        const expiresAt = sub?.expiresAt ?? null
        const effectiveStatus = getEffectiveSubscriptionStatus(storedStatus, expiresAt, nowMs)
        const isDrifted = isSubscriptionStatusDrifted(storedStatus, expiresAt, nowMs)
        return {
            id,
            name: String(row.name ?? 'Hospital'),
            slug: String(row.slug ?? ''),
            city: row.city ? String(row.city) : null,
            phone: row.phone ? String(row.phone) : null,
            email: row.email ? String(row.email) : null,
            ownerEmail: ownerUserId ? preloadedOwnerEmails.get(ownerUserId) ?? null : null,
            createdAt: String(row.created_at),
            providerCount: counts.providers,
            staffCount: counts.staff,
            locationsCount: locationsCountByClinicId.get(id) ?? 0,
            specialtiesCount: toStringArray(row.enabled_specialties).length,
            subscriptionId: sub?.id ?? null,
            installationId: sub?.installationId ?? null,
            planId: sub?.planId ?? null,
            planName: plan?.name ?? null,
            quotas: plan?.quotas ?? null,
            status: storedStatus,
            effectiveStatus,
            isDrifted,
            expiresAt,
        }
    })

    const filtered = allClinics.filter((clinic) => {
        if (statusFilter !== 'all') {
            if (statusFilter === 'none') {
                if (clinic.status !== null) return false
            } else if (statusFilter === 'drift') {
                if (!clinic.isDrifted) return false
            } else if (SUBSCRIPTION_STATUS_SET.has(statusFilter)) {
                if (clinic.effectiveStatus !== statusFilter) return false
            }
        }
        if (!needle) return true
        return (
            clinic.name.toLowerCase().includes(needle) ||
            clinic.slug.toLowerCase().includes(needle) ||
            (clinic.email?.toLowerCase().includes(needle) ?? false) ||
            (clinic.ownerEmail?.toLowerCase().includes(needle) ?? false) ||
            (clinic.installationId?.toLowerCase().includes(needle) ?? false)
        )
    })

    const totalCount = filtered.length
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize))
    const safePage = Math.min(page, totalPages)
    const startIdx = (safePage - 1) * pageSize
    const pageClinics = filtered.slice(startIdx, startIdx + pageSize)

    if (!needle && pageClinics.length > 0) {
        const pageOwnerIds = pageClinics
            .map((clinic) => ownerUserIdByClinicId.get(clinic.id))
            .filter((uid): uid is string => Boolean(uid))
        const pageOwnerEmails = await fetchDoctorEmailsById(serviceSupabase, pageOwnerIds)
        for (const clinic of pageClinics) {
            const ownerUserId = ownerUserIdByClinicId.get(clinic.id)
            if (ownerUserId) {
                clinic.ownerEmail = pageOwnerEmails.get(ownerUserId) ?? null
            }
        }
    }

    return {
        success: true,
        data: {
            clinics: pageClinics,
            plans,
            totalCount,
            page: safePage,
            pageSize,
            totalPages,
            hasTruncatedData,
        },
    }
}

export async function reconcileDriftedSubscriptionStatuses(): Promise<
    ActionResult<{
        updatedCount: number
        toGraceCount: number
        toExpiredCount: number
        failedCount: number
        hasTruncatedData: boolean
    }>
> {
    const guard = await requirePlatformAdminAction('clinics:manage')
    if (!guard.ok) return { success: false, error: guard.error }
    const { serviceSupabase, userId, email } = guard.context

    const nowMs = Date.now()
    const nowIso = new Date(nowMs).toISOString()
    const graceCutoffIso = new Date(nowMs - GRACE_PERIOD_MS).toISOString()

    const subsRes = await fetchAllRows<{
        id: string
        status: string
        expires_at: string | null
    }>(
        (from, to) =>
            serviceSupabase
                .from('clinic_subscriptions')
                .select('id, status, expires_at')
                .in('status', ['active', 'trial', 'grace_read_only'])
                .not('expires_at', 'is', null)
                .lte('expires_at', nowIso)
                .order('id', { ascending: true })
                .range(from, to),
        { pageSize: FETCH_PAGE_SIZE, maxRows: MAX_FETCH_ROWS },
    )

    if (subsRes.error) {
        logSaasAdminError('admin_reconcile_drift_fetch_failed', subsRes.error.code)
        return { success: false, error: 'Failed to inspect drifted subscriptions' }
    }
    if (subsRes.truncated) {
        console.warn(
            JSON.stringify({
                level: 'warn',
                event: 'admin_reconcile_drift_truncated',
                maxRows: MAX_FETCH_ROWS,
            }),
        )
    }

    const buckets = new Map<string, { from: ClinicSubscriptionStatusValue; to: 'grace_read_only' | 'expired'; ids: string[] }>()
    for (const row of subsRes.data) {
        const storedStatus = String(row.status)
        const expiresAt = row.expires_at ? String(row.expires_at) : null
        const effective = getEffectiveSubscriptionStatus(storedStatus, expiresAt, nowMs)
        if (!effective || effective === storedStatus) continue
        if (effective !== 'grace_read_only' && effective !== 'expired') continue
        if (storedStatus !== 'active' && storedStatus !== 'trial' && storedStatus !== 'grace_read_only') continue

        const key = `${storedStatus}->${effective}`
        const existing = buckets.get(key) ?? {
            from: storedStatus,
            to: effective,
            ids: [],
        }
        existing.ids.push(String(row.id))
        buckets.set(key, existing)
    }

    let toGraceCount = 0
    let toExpiredCount = 0
    let failedCount = 0

    for (const bucket of buckets.values()) {
        for (const idChunk of chunkIds(bucket.ids, UPDATE_CHUNK_SIZE)) {
            let query = serviceSupabase
                .from('clinic_subscriptions')
                .update({ status: bucket.to })
                .in('id', idChunk)
                .eq('status', bucket.from)

            if (bucket.to === 'grace_read_only') {
                query = query.lte('expires_at', nowIso).gte('expires_at', graceCutoffIso)
            } else {
                query = query.lt('expires_at', graceCutoffIso)
            }

            const { data, error } = await query.select('id')
            if (error) {
                failedCount += idChunk.length
                logSaasAdminError('admin_reconcile_drift_update_failed', error.code)
                continue
            }
            const changed = data?.length ?? 0
            if (bucket.to === 'grace_read_only') {
                toGraceCount += changed
            } else {
                toExpiredCount += changed
            }
        }
    }

    const updatedCount = toGraceCount + toExpiredCount

    await logAuditEvent(serviceSupabase, {
        clinicId: null,
        actorUserId: userId,
        action: 'update',
        resourceType: 'clinic_subscription_status_reconcile',
        resourceId: null,
        metadata: {
            actor_email: email,
            updated_count: updatedCount,
            to_grace_count: toGraceCount,
            to_expired_count: toExpiredCount,
            failed_count: failedCount,
            truncated: subsRes.truncated,
        },
    })

    revalidateAdminPaths()
    return {
        success: true,
        data: {
            updatedCount,
            toGraceCount,
            toExpiredCount,
            failedCount,
            hasTruncatedData: subsRes.truncated,
        },
    }
}

export async function extendClinicSubscription(
    rawInput: ExtendClinicSubscriptionInput,
): Promise<ActionResult<{ expiresAt: string; status: ClinicSubscriptionStatusValue }>> {
    const guard = await requirePlatformAdminAction('clinics:manage')
    if (!guard.ok) return { success: false, error: guard.error }

    const parsed = extendClinicSubscriptionSchema.safeParse(rawInput)
    if (!parsed.success) {
        return { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid input' }
    }

    const { serviceSupabase, userId, email } = guard.context
    const input = parsed.data

    const [planRes, existingRes] = await Promise.all([
        serviceSupabase
            .from('subscription_plans')
            .select('id, slug')
            .eq('id', input.planId)
            .maybeSingle(),
        serviceSupabase
            .from('clinic_subscriptions')
            .select('id, status, expires_at, installation_id')
            .eq('clinic_id', input.clinicId)
            .maybeSingle(),
    ])

    if (planRes.error || !planRes.data) {
        return { success: false, error: 'Selected subscription plan was not found' }
    }

    const nowMs = Date.now()
    const existingExpMs = existingRes.data?.expires_at ? Date.parse(String(existingRes.data.expires_at)) : NaN
    const baseMs = !Number.isNaN(existingExpMs) && existingExpMs > nowMs ? existingExpMs : nowMs
    const nextExpiresAt = new Date(baseMs + input.addDays * DAY_MS).toISOString()
    const nextStatus: ClinicSubscriptionStatusValue = input.status ?? 'active'

    if (existingRes.data) {
        const { error } = await serviceSupabase
            .from('clinic_subscriptions')
            .update({
                plan_id: input.planId,
                status: nextStatus,
                expires_at: nextExpiresAt,
                last_reminded_bucket: null,
            })
            .eq('id', existingRes.data.id)

        if (error) {
            logSaasAdminError('admin_extend_subscription_failed', error.code)
            return { success: false, error: 'Failed to extend hospital subscription' }
        }
    } else {
        const { error } = await serviceSupabase.from('clinic_subscriptions').insert({
            clinic_id: input.clinicId,
            plan_id: input.planId,
            status: nextStatus,
            installation_id: generateInstallationId(),
            started_at: new Date(nowMs).toISOString(),
            expires_at: nextExpiresAt,
        })

        if (error) {
            logSaasAdminError('admin_create_subscription_failed', error.code)
            return { success: false, error: 'Failed to create hospital subscription' }
        }
    }

    await logAuditEvent(serviceSupabase, {
        clinicId: input.clinicId,
        actorUserId: userId,
        action: 'update',
        resourceType: 'clinic_subscription',
        resourceId: existingRes.data ? String(existingRes.data.id) : input.clinicId,
        metadata: {
            actor_email: email,
            plan_slug: String(planRes.data.slug),
            add_days: input.addDays,
            new_status: nextStatus,
            reason: input.reason,
        },
    })

    revalidateAdminPaths(input.clinicId)
    return { success: true, data: { expiresAt: nextExpiresAt, status: nextStatus } }
}

export async function setClinicSubscriptionStatus(
    rawInput: UpdateClinicSubscriptionStatusInput,
): Promise<ActionResult<{ status: ClinicSubscriptionStatusValue }>> {
    const guard = await requirePlatformAdminAction('clinics:manage')
    if (!guard.ok) return { success: false, error: guard.error }

    const parsed = updateClinicSubscriptionStatusSchema.safeParse(rawInput)
    if (!parsed.success) {
        return { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid input' }
    }

    const { serviceSupabase, userId, email } = guard.context
    const input = parsed.data

    const { data: existing, error: fetchError } = await serviceSupabase
        .from('clinic_subscriptions')
        .select('id, status')
        .eq('clinic_id', input.clinicId)
        .maybeSingle()

    if (fetchError || !existing) {
        return { success: false, error: 'No subscription record exists for this hospital yet' }
    }

    const { error } = await serviceSupabase
        .from('clinic_subscriptions')
        .update({ status: input.status })
        .eq('id', existing.id)

    if (error) {
        logSaasAdminError('admin_update_subscription_status_failed', error.code)
        return { success: false, error: 'Failed to update subscription status' }
    }

    await logAuditEvent(serviceSupabase, {
        clinicId: input.clinicId,
        actorUserId: userId,
        action: 'update',
        resourceType: 'clinic_subscription_status',
        resourceId: String(existing.id),
        metadata: {
            actor_email: email,
            previous_status: String(existing.status),
            new_status: input.status,
            reason: input.reason,
        },
    })

    revalidateAdminPaths(input.clinicId)
    return { success: true, data: { status: input.status } }
}

export async function listAdminPlans(): Promise<ActionResult<AdminPlanDTO[]>> {
    const guard = await requirePlatformAdminAction('plans:manage')
    if (!guard.ok) return { success: false, error: guard.error }
    const { serviceSupabase } = guard.context

    const [plansRes, subsRes, ordersRes] = await Promise.all([
        serviceSupabase
            .from('subscription_plans')
            .select('*')
            .order('sort_order', { ascending: true })
            .order('created_at', { ascending: true }),
        fetchAllRows<{ plan_id: string; status: string; expires_at: string | null }>(
            (from, to) =>
                serviceSupabase
                    .from('clinic_subscriptions')
                    .select('plan_id, status, expires_at')
                    .order('id', { ascending: true })
                    .range(from, to),
            { pageSize: FETCH_PAGE_SIZE, maxRows: MAX_FETCH_ROWS },
        ),
        fetchAllRows<{ plan_id: string }>(
            (from, to) =>
                serviceSupabase
                    .from('subscription_orders')
                    .select('plan_id')
                    .order('id', { ascending: true })
                    .range(from, to),
            { pageSize: FETCH_PAGE_SIZE, maxRows: MAX_FETCH_ROWS },
        ),
    ])

    if (plansRes.error) {
        logSaasAdminError('admin_plans_list_failed', plansRes.error.code)
        return { success: false, error: 'Failed to load subscription plans' }
    }

    const subsUnavailable = Boolean(subsRes.error) || subsRes.truncated
    const ordersUnavailable = Boolean(ordersRes.error) || ordersRes.truncated
    if (subsRes.error) {
        logSaasAdminError('admin_plans_subs_count_failed', subsRes.error.code)
    } else if (subsRes.truncated) {
        logSaasAdminError('admin_plans_subs_count_truncated', null)
    }
    if (ordersRes.error) {
        logSaasAdminError('admin_plans_orders_count_failed', ordersRes.error.code)
    } else if (ordersRes.truncated) {
        logSaasAdminError('admin_plans_orders_count_truncated', null)
    }

    const countErrorMessages: string[] = []
    if (subsUnavailable) countErrorMessages.push('subscriber counts unavailable')
    if (ordersUnavailable) countErrorMessages.push('order counts unavailable')
    const countsError =
        countErrorMessages.length > 0
            ? `Unable to verify exact plan usage (${countErrorMessages.join(', ')}); plan deletion is temporarily disabled.`
            : null

    const nowMs = Date.now()
    const activeSubsByPlan = new Map<string, number>()
    const totalSubsByPlan = new Map<string, number>()
    if (!subsUnavailable) {
        for (const row of subsRes.data) {
            const planId = String(row.plan_id)
            totalSubsByPlan.set(planId, (totalSubsByPlan.get(planId) ?? 0) + 1)
            const effectiveStatus = getEffectiveSubscriptionStatus(
                row.status,
                row.expires_at ? String(row.expires_at) : null,
                nowMs,
            )
            if (
                effectiveStatus === 'active' ||
                effectiveStatus === 'trial' ||
                effectiveStatus === 'grace_read_only'
            ) {
                activeSubsByPlan.set(planId, (activeSubsByPlan.get(planId) ?? 0) + 1)
            }
        }
    }

    const ordersByPlan = new Map<string, number>()
    if (!ordersUnavailable) {
        for (const row of ordersRes.data) {
            const planId = String(row.plan_id)
            ordersByPlan.set(planId, (ordersByPlan.get(planId) ?? 0) + 1)
        }
    }

    const plans: AdminPlanDTO[] = (plansRes.data ?? []).map((row) => {
        const id = String(row.id)
        return {
            id,
            slug: String(row.slug),
            name: String(row.name),
            description: String(row.description ?? ''),
            billingInterval: String(row.billing_interval) as AdminPlanDTO['billingInterval'],
            durationDays: toNumber(row.duration_days, 30),
            basePrice: toNumber(row.base_price),
            currency: String(row.currency ?? 'INR'),
            gstPercent: toNumber(row.gst_percent, 18),
            features: toStringArray(row.features),
            maxProviders: toNumber(row.max_providers, 1),
            maxStaff: toNumber(row.max_staff, 1),
            maxLocations: toNumber(row.max_locations, 1),
            maxSpecialties: toNumber(row.max_specialties, 1),
            maxTransfers: toNumber(row.max_transfers, 1),
            isHighlighted: Boolean(row.is_highlighted),
            isActive: Boolean(row.is_active),
            sortOrder: toNumber(row.sort_order, 0),
            subscriberCount: subsUnavailable ? null : (activeSubsByPlan.get(id) ?? 0),
            totalSubscriptionCount: subsUnavailable ? null : (totalSubsByPlan.get(id) ?? 0),
            orderCount: ordersUnavailable ? null : (ordersByPlan.get(id) ?? 0),
            countsError,
        }
    })

    return { success: true, data: plans }
}

export async function deleteAdminPlan(planId: string): Promise<ActionResult<{ id: string }>> {
    const guard = await requirePlatformAdminAction('plans:manage')
    if (!guard.ok) return { success: false, error: guard.error }

    const parsedId = uuidSchema.safeParse(planId)
    if (!parsedId.success) {
        return { success: false, error: 'Invalid plan ID' }
    }

    const { serviceSupabase, userId, email } = guard.context
    const [planRes, subsCountRes, ordersCountRes] = await Promise.all([
        serviceSupabase
            .from('subscription_plans')
            .select('id, slug')
            .eq('id', parsedId.data)
            .maybeSingle(),
        serviceSupabase
            .from('clinic_subscriptions')
            .select('id', { count: 'exact', head: true })
            .eq('plan_id', parsedId.data),
        serviceSupabase
            .from('subscription_orders')
            .select('id', { count: 'exact', head: true })
            .eq('plan_id', parsedId.data),
    ])

    if (planRes.error) {
        logSaasAdminError('admin_plan_delete_lookup_failed', planRes.error.code)
        return { success: false, error: 'Failed to verify plan before deleting' }
    }
    if (!planRes.data) {
        return { success: false, error: 'Subscription plan was not found' }
    }
    if (subsCountRes.error || subsCountRes.count === null) {
        logSaasAdminError('admin_plan_delete_subs_count_failed', subsCountRes.error?.code)
        return { success: false, error: 'Unable to verify plan subscribers before deletion' }
    }
    if (ordersCountRes.error || ordersCountRes.count === null) {
        logSaasAdminError('admin_plan_delete_orders_count_failed', ordersCountRes.error?.code)
        return { success: false, error: 'Unable to verify plan orders before deletion' }
    }
    if (subsCountRes.count > 0 || ordersCountRes.count > 0) {
        return {
            success: false,
            error: `Cannot delete plan while ${subsCountRes.count} subscription(s) and ${ordersCountRes.count} order(s) reference it. Hide the plan instead.`,
        }
    }

    const { data: deleted, error: deleteError } = await serviceSupabase
        .from('subscription_plans')
        .delete()
        .eq('id', parsedId.data)
        .select('id')
        .maybeSingle()

    if (deleteError) {
        logSaasAdminError('admin_plan_delete_failed', deleteError.code)
        return {
            success: false,
            error:
                deleteError.code === '23503'
                    ? 'Cannot delete plan because subscriptions or orders still reference it.'
                    : 'Failed to delete subscription plan',
        }
    }
    if (!deleted) {
        return { success: false, error: 'Subscription plan was already removed' }
    }

    await logAuditEvent(serviceSupabase, {
        clinicId: null,
        actorUserId: userId,
        action: 'delete',
        resourceType: 'subscription_plan',
        resourceId: String(deleted.id),
        metadata: {
            actor_email: email,
            plan_slug: String(planRes.data.slug),
        },
    })

    revalidateAdminPaths()
    return { success: true, data: { id: String(deleted.id) } }
}

export async function upsertAdminPlan(
    rawInput: AdminPlanInput,
): Promise<ActionResult<{ id: string }>> {
    const guard = await requirePlatformAdminAction('plans:manage')
    if (!guard.ok) return { success: false, error: guard.error }

    const parsed = adminPlanInputSchema.safeParse(rawInput)
    if (!parsed.success) {
        return { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid plan data' }
    }

    const { serviceSupabase, userId, email } = guard.context
    const input = parsed.data
    const payload = {
        slug: input.slug,
        name: input.name,
        description: input.description,
        billing_interval: input.billingInterval,
        duration_days: input.durationDays,
        base_price: input.basePrice,
        currency: input.currency,
        gst_percent: input.gstPercent,
        features: input.features,
        max_providers: input.maxProviders,
        max_staff: input.maxStaff,
        max_locations: input.maxLocations,
        max_specialties: input.maxSpecialties,
        max_transfers: input.maxTransfers,
        is_highlighted: input.isHighlighted,
        is_active: input.isActive,
        sort_order: input.sortOrder,
    }

    let savedId = input.id ?? ''
    if (input.id) {
        const { data, error } = await serviceSupabase
            .from('subscription_plans')
            .update(payload)
            .eq('id', input.id)
            .select('id')
            .single()

        if (error || !data) {
            logSaasAdminError('admin_plan_update_failed', error?.code)
            return {
                success: false,
                error: error?.code === '23505' ? 'A plan with that slug already exists' : 'Failed to update plan',
            }
        }
        savedId = String(data.id)
    } else {
        const { data, error } = await serviceSupabase
            .from('subscription_plans')
            .insert(payload)
            .select('id')
            .single()

        if (error || !data) {
            logSaasAdminError('admin_plan_create_failed', error?.code)
            return {
                success: false,
                error: error?.code === '23505' ? 'A plan with that slug already exists' : 'Failed to create plan',
            }
        }
        savedId = String(data.id)
    }

    await logAuditEvent(serviceSupabase, {
        clinicId: null,
        actorUserId: userId,
        action: input.id ? 'update' : 'create',
        resourceType: 'subscription_plan',
        resourceId: savedId,
        metadata: {
            actor_email: email,
            plan_slug: input.slug,
            is_active: input.isActive,
        },
    })

    revalidateAdminPaths()
    return { success: true, data: { id: savedId } }
}

export interface AdminCouponDTO {
    id: string
    code: string
    discountType: 'percent' | 'flat'
    discountValue: number
    maxRedemptions: number | null
    redemptionsCount: number
    orderCount: number | null
    countsError?: string | null
    minBaseAmount: number
    validFrom: string | null
    validUntil: string | null
    isActive: boolean
    createdAt: string
}

export interface AdminCouponRedemptionDTO {
    orderId: string
    orderNumber: string
    clinicId: string
    clinicName: string
    status: string
    baseAmount: number
    discountAmount: number
    totalAmount: number
    currency: string
    createdAt: string
}

export interface AdminCouponRedemptionsResult {
    redemptions: AdminCouponRedemptionDTO[]
    truncated: boolean
}

export async function listAdminCoupons(): Promise<ActionResult<AdminCouponDTO[]>> {
    const guard = await requirePlatformAdminAction('coupons:manage')
    if (!guard.ok) return { success: false, error: guard.error }
    const { serviceSupabase } = guard.context

    const [couponsRes, ordersRes] = await Promise.all([
        serviceSupabase
            .from('subscription_coupons')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(100),
        fetchAllRows<{ coupon_id: string | null }>(
            (from, to) =>
                serviceSupabase
                    .from('subscription_orders')
                    .select('coupon_id')
                    .not('coupon_id', 'is', null)
                    .order('id', { ascending: true })
                    .range(from, to),
            { pageSize: FETCH_PAGE_SIZE, maxRows: MAX_FETCH_ROWS },
        ),
    ])

    if (couponsRes.error) {
        logSaasAdminError('admin_coupons_list_failed', couponsRes.error.code)
        return { success: false, error: 'Failed to load coupons' }
    }

    const ordersUnavailable = Boolean(ordersRes.error) || ordersRes.truncated
    if (ordersRes.error) {
        logSaasAdminError('admin_coupons_orders_count_failed', ordersRes.error.code)
    } else if (ordersRes.truncated) {
        logSaasAdminError('admin_coupons_orders_count_truncated', null)
    }
    const countsError = ordersUnavailable
        ? 'Unable to verify exact coupon order usage; coupon deletion is temporarily disabled.'
        : null

    const ordersByCoupon = new Map<string, number>()
    if (!ordersUnavailable) {
        for (const row of ordersRes.data) {
            if (!row.coupon_id) continue
            const couponId = String(row.coupon_id)
            ordersByCoupon.set(couponId, (ordersByCoupon.get(couponId) ?? 0) + 1)
        }
    }

    const coupons: AdminCouponDTO[] = (couponsRes.data ?? []).map((row) => {
        const id = String(row.id)
        return {
            id,
            code: String(row.code),
            discountType: row.discount_type === 'percent' ? 'percent' : 'flat',
            discountValue: toNumber(row.discount_value),
            maxRedemptions:
                row.max_redemptions === null || row.max_redemptions === undefined
                    ? null
                    : toNumber(row.max_redemptions),
            redemptionsCount: toNumber(row.redemptions_count, 0),
            orderCount: ordersUnavailable ? null : (ordersByCoupon.get(id) ?? 0),
            countsError,
            minBaseAmount: toNumber(row.min_base_amount, 0),
            validFrom: row.valid_from ? String(row.valid_from) : null,
            validUntil: row.valid_until ? String(row.valid_until) : null,
            isActive: Boolean(row.is_active),
            createdAt: String(row.created_at),
        }
    })

    return { success: true, data: coupons }
}

export async function listAdminCouponRedemptions(
    couponId: string,
): Promise<ActionResult<AdminCouponRedemptionsResult>> {
    const guard = await requirePlatformAdminAction('coupons:manage')
    if (!guard.ok) return { success: false, error: guard.error }

    const parsedId = uuidSchema.safeParse(couponId)
    if (!parsedId.success) {
        return { success: false, error: 'Invalid coupon ID' }
    }

    const { serviceSupabase } = guard.context
    const ordersRes = await fetchAllRows<{
        id: string
        order_number: string | null
        clinic_id: string
        status: string | null
        base_amount: number | string | null
        discount_amount: number | string | null
        total_amount: number | string | null
        currency: string | null
        created_at: string
    }>(
        (from, to) =>
            serviceSupabase
                .from('subscription_orders')
                .select(
                    'id, order_number, clinic_id, status, base_amount, discount_amount, total_amount, currency, created_at',
                )
                .eq('coupon_id', parsedId.data)
                .order('created_at', { ascending: false })
                .order('id', { ascending: true })
                .range(from, to),
        { pageSize: 200, maxRows: 1_000 },
    )

    if (ordersRes.error) {
        logSaasAdminError('admin_coupon_redemptions_failed', ordersRes.error.code)
        return { success: false, error: 'Failed to load coupon redemption history' }
    }

    const clinicIds = ordersRes.data
        .map((row) => String(row.clinic_id))
        .filter((id) => id.trim().length > 0)
    const clinicNameById = await fetchClinicNamesMap(serviceSupabase, clinicIds)

    const redemptions: AdminCouponRedemptionDTO[] = ordersRes.data.map((row) => {
        const clinicId = String(row.clinic_id)
        return {
            orderId: String(row.id),
            orderNumber: String(row.order_number ?? ''),
            clinicId,
            clinicName: clinicNameById.get(clinicId) ?? 'Hospital',
            status: String(row.status ?? 'pending_payment'),
            baseAmount: toNumber(row.base_amount),
            discountAmount: toNumber(row.discount_amount),
            totalAmount: toNumber(row.total_amount),
            currency: String(row.currency ?? 'INR'),
            createdAt: String(row.created_at),
        }
    })

    return {
        success: true,
        data: {
            redemptions,
            truncated: ordersRes.truncated,
        },
    }
}

export async function deleteAdminCoupon(couponId: string): Promise<ActionResult<{ id: string }>> {
    const guard = await requirePlatformAdminAction('coupons:manage')
    if (!guard.ok) return { success: false, error: guard.error }

    const parsedId = uuidSchema.safeParse(couponId)
    if (!parsedId.success) {
        return { success: false, error: 'Invalid coupon ID' }
    }

    const { serviceSupabase, userId, email } = guard.context
    const { data: rpcData, error: rpcError } = await serviceSupabase.rpc(
        'delete_unused_coupon_atomic',
        { p_coupon_id: parsedId.data },
    )

    if (rpcError) {
        logSaasAdminError('admin_coupon_delete_rpc_failed', rpcError.code)
        if (isMissingRpcError(rpcError)) {
            return {
                success: false,
                error: 'Atomic coupon deletion requires database migration 20261244_admin_panel_enhancements.sql.',
            }
        }
        return { success: false, error: 'Failed to delete coupon' }
    }

    const result =
        rpcData && typeof rpcData === 'object' && !Array.isArray(rpcData)
            ? (rpcData as Record<string, unknown>)
            : null
    if (!result || result.success !== true || typeof result.id !== 'string') {
        const errorMessage =
            typeof result?.error === 'string' && result.error.trim().length > 0
                ? result.error
                : 'Coupon could not be deleted (it may have just been referenced by an order)'
        return { success: false, error: errorMessage }
    }

    const deletedId = result.id
    const couponCode = typeof result.code === 'string' ? result.code : ''

    await logAuditEvent(serviceSupabase, {
        clinicId: null,
        actorUserId: userId,
        action: 'delete',
        resourceType: 'subscription_coupon',
        resourceId: deletedId,
        metadata: {
            actor_email: email,
            coupon_code: couponCode,
        },
    })

    revalidateAdminPaths()
    return { success: true, data: { id: deletedId } }
}

export async function upsertAdminCoupon(
    rawInput: AdminCouponInput,
): Promise<ActionResult<{ id: string }>> {
    const guard = await requirePlatformAdminAction('coupons:manage')
    if (!guard.ok) return { success: false, error: guard.error }

    const parsed = adminCouponInputSchema.safeParse(rawInput)
    if (!parsed.success) {
        return { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid coupon data' }
    }

    const { serviceSupabase, userId, email } = guard.context
    const input = parsed.data
    const payload = {
        code: input.code,
        discount_type: input.discountType,
        discount_value: input.discountValue,
        max_redemptions: input.maxRedemptions ?? null,
        min_base_amount: input.minBaseAmount,
        valid_from: input.validFrom ?? null,
        valid_until: input.validUntil ?? null,
        is_active: input.isActive,
    }

    let savedId = input.id ?? ''
    if (input.id) {
        const { data, error } = await serviceSupabase
            .from('subscription_coupons')
            .update(payload)
            .eq('id', input.id)
            .select('id')
            .single()

        if (error || !data) {
            logSaasAdminError('admin_coupon_update_failed', error?.code)
            return {
                success: false,
                error: error?.code === '23505' ? 'A coupon with that code already exists' : 'Failed to update coupon',
            }
        }
        savedId = String(data.id)
    } else {
        const { data, error } = await serviceSupabase
            .from('subscription_coupons')
            .insert(payload)
            .select('id')
            .single()

        if (error || !data) {
            logSaasAdminError('admin_coupon_create_failed', error?.code)
            return {
                success: false,
                error: error?.code === '23505' ? 'A coupon with that code already exists' : 'Failed to create coupon',
            }
        }
        savedId = String(data.id)
    }

    await logAuditEvent(serviceSupabase, {
        clinicId: null,
        actorUserId: userId,
        action: input.id ? 'update' : 'create',
        resourceType: 'subscription_coupon',
        resourceId: savedId,
        metadata: {
            actor_email: email,
            coupon_code: input.code,
            is_active: input.isActive,
        },
    })

    revalidateAdminPaths()
    return { success: true, data: { id: savedId } }
}

export async function toggleAdminCouponActive(
    couponId: string,
    isActive: boolean,
): Promise<ActionResult<{ id: string; isActive: boolean }>> {
    const guard = await requirePlatformAdminAction('coupons:manage')
    if (!guard.ok) return { success: false, error: guard.error }

    const parsedId = uuidSchema.safeParse(couponId)
    if (!parsedId.success) {
        return { success: false, error: 'Invalid coupon ID' }
    }

    const { serviceSupabase, userId, email } = guard.context
    const { data, error } = await serviceSupabase
        .from('subscription_coupons')
        .update({ is_active: Boolean(isActive) })
        .eq('id', parsedId.data)
        .select('id, code, is_active')
        .single()

    if (error || !data) {
        logSaasAdminError('admin_coupon_toggle_failed', error?.code)
        return { success: false, error: 'Failed to update coupon status' }
    }

    await logAuditEvent(serviceSupabase, {
        clinicId: null,
        actorUserId: userId,
        action: 'update',
        resourceType: 'subscription_coupon',
        resourceId: String(data.id),
        metadata: {
            actor_email: email,
            coupon_code: String(data.code),
            is_active: Boolean(data.is_active),
        },
    })

    revalidateAdminPaths()
    return { success: true, data: { id: String(data.id), isActive: Boolean(data.is_active) } }
}

export interface AdminAuditAndHealthData {
    auditLogs: AdminAuditEntryDTO[]
    totalCount: number
    page: number
    pageSize: number
    totalPages: number
    envReadiness: PlatformEnvReadinessItem[]
    dbConnected: boolean
    dbPingMs: number | null
    keyPairStatus: { configured: boolean; matches: boolean | null }
    statusDriftCount: number | null
    recentCronRuns: AdminCronRunDTO[]
    auditSearchTruncated?: boolean
    actorLookupTruncated?: boolean
}

export interface AdminAuditCsvRow {
    createdAt: string
    action: string
    resourceType: string
    resourceId: string
    clinicName: string
    actorEmail: string
    metadataSummary: string
}

export interface AdminAuditCsvExportData {
    filename: string
    rows: AdminAuditCsvRow[]
    truncated: boolean
    actorLookupTruncated?: boolean
}

function parseAuditFilters(rawFilters?: Partial<AdminAuditFilterInput>) {
    return adminAuditFilterSchema.safeParse({
        page: rawFilters?.page ?? 1,
        pageSize: rawFilters?.pageSize ?? 25,
        search: normalizeOptionalFilterValue(rawFilters?.search),
        action: normalizeOptionalFilterValue(rawFilters?.action),
        resourceType: normalizeOptionalFilterValue(rawFilters?.resourceType),
        clinicId: normalizeOptionalFilterValue(rawFilters?.clinicId),
        dateFrom: normalizeOptionalFilterValue(rawFilters?.dateFrom),
        dateTo: normalizeOptionalFilterValue(rawFilters?.dateTo),
    })
}

async function fetchClinicNamesMap(
    serviceSupabase: Parameters<typeof logAuditEvent>[0],
    clinicIds?: ReadonlyArray<string>,
): Promise<Map<string, string>> {
    const clinicNameById = new Map<string, string>()
    if (clinicIds) {
        const uniqueIds = Array.from(new Set(clinicIds.filter((id) => id.trim().length > 0)))
        for (const chunk of chunkIds(uniqueIds, 200)) {
            const { data, error } = await serviceSupabase
                .from('clinics')
                .select('id, name')
                .in('id', chunk)
            if (error) {
                logSaasAdminError('admin_clinic_names_chunk_failed', error.code)
                continue
            }
            for (const row of data ?? []) {
                clinicNameById.set(String(row.id), String(row.name ?? 'Hospital'))
            }
        }
        return clinicNameById
    }

    const res = await fetchAllRows<{ id: string; name: string | null }>(
        (from, to) =>
            serviceSupabase
                .from('clinics')
                .select('id, name')
                .order('id', { ascending: true })
                .range(from, to),
        { pageSize: FETCH_PAGE_SIZE, maxRows: MAX_FETCH_ROWS },
    )
    if (!res.error) {
        for (const row of res.data) {
            clinicNameById.set(String(row.id), String(row.name ?? 'Hospital'))
        }
    }
    return clinicNameById
}

function matchesAuditSearch(entry: AdminAuditEntryDTO, needle: string): boolean {
    return (
        entry.action.toLowerCase().includes(needle) ||
        entry.resourceType.toLowerCase().includes(needle) ||
        (entry.resourceId?.toLowerCase().includes(needle) ?? false) ||
        (entry.clinicName?.toLowerCase().includes(needle) ?? false) ||
        (entry.actorEmail?.toLowerCase().includes(needle) ?? false) ||
        entry.metadataSummary.toLowerCase().includes(needle)
    )
}

export async function listAdminAuditAndHealth(
    rawFilters?: Partial<AdminAuditFilterInput>,
): Promise<ActionResult<AdminAuditAndHealthData>> {
    const guard = await requirePlatformAdminAction('audit:read')
    if (!guard.ok) {
        // Still allow verified audit-permitted admins to view env readiness when service key is unset.
        const admin = await getVerifiedPlatformAdmin()
        if (
            admin &&
            resolveAdminRolePermission(admin.role, 'audit:read') &&
            guard.error.includes('SUPABASE_SERVICE_ROLE_KEY')
        ) {
            return {
                success: true,
                data: {
                    auditLogs: [],
                    totalCount: 0,
                    page: 1,
                    pageSize: 25,
                    totalPages: 1,
                    envReadiness: getPlatformEnvReadiness(process.env),
                    dbConnected: false,
                    dbPingMs: null,
                    keyPairStatus: checkEcdsaKeyPairMatch(
                        process.env.LICENSE_SIGNING_PRIVATE_KEY_PEM,
                        process.env.LICENSE_SIGNING_PUBLIC_KEY_PEM,
                    ),
                    statusDriftCount: null,
                    recentCronRuns: [],
                    auditSearchTruncated: false,
                },
            }
        }
        return { success: false, error: guard.error }
    }

    const envReadiness = getPlatformEnvReadiness(process.env)
    const keyPairStatus = checkEcdsaKeyPairMatch(
        process.env.LICENSE_SIGNING_PRIVATE_KEY_PEM,
        process.env.LICENSE_SIGNING_PUBLIC_KEY_PEM,
    )

    const parsed = parseAuditFilters(rawFilters)
    if (!parsed.success) {
        return { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid audit filters' }
    }
    const filters = parsed.data
    const needle = filters.search?.toLowerCase() ?? ''
    const { serviceSupabase } = guard.context
    const nowMs = Date.now()
    const nowIso = new Date(nowMs).toISOString()
    const graceCutoffIso = new Date(nowMs - GRACE_PERIOD_MS).toISOString()

    const pingStart = performance.now()
    const [pingRes, pastDueRes, pastGraceRes, cronRes] = await Promise.all([
        serviceSupabase.from('clinics').select('id', { count: 'exact', head: true }),
        serviceSupabase
            .from('clinic_subscriptions')
            .select('id', { count: 'exact', head: true })
            .in('status', ['active', 'trial'])
            .lte('expires_at', nowIso),
        serviceSupabase
            .from('clinic_subscriptions')
            .select('id', { count: 'exact', head: true })
            .eq('status', 'grace_read_only')
            .lt('expires_at', graceCutoffIso),
        serviceSupabase
            .from('cron_runs')
            .select('id, job_name, status, started_at, finished_at, duration_ms, metrics, error_summary')
            .order('started_at', { ascending: false })
            .limit(20),
    ])
    const dbPingMs = pingRes.error ? null : Math.max(0, Math.round(performance.now() - pingStart))
    const dbConnected = !pingRes.error

    let statusDriftCount: number | null = null
    if (pastDueRes.error || pastGraceRes.error) {
        logSaasAdminError(
            'admin_health_drift_count_failed',
            pastDueRes.error?.code || pastGraceRes.error?.code,
        )
    } else {
        statusDriftCount = (pastDueRes.count ?? 0) + (pastGraceRes.count ?? 0)
    }

    let recentCronRuns: AdminCronRunDTO[] = []
    if (!cronRes.error) {
        recentCronRuns = (cronRes.data ?? []).map((row) =>
            mapCronRunRow(row as Record<string, unknown>),
        )
    } else if (!isMissingRelationError(cronRes.error)) {
        logSaasAdminError('admin_cron_runs_list_failed', cronRes.error.code)
    }

    const buildAuditQuery = (useExactCount: boolean) => {
        let query = serviceSupabase
            .from('audit_logs')
            .select(
                'id, clinic_id, actor_user_id, action, resource_type, resource_id, metadata, created_at',
                useExactCount ? { count: 'exact' } : undefined,
            )
            .order('created_at', { ascending: false })
            .order('id', { ascending: true })
        if (filters.action) {
            query = query.eq('action', filters.action)
        }
        if (filters.resourceType) {
            query = query.eq('resource_type', filters.resourceType)
        }
        if (filters.clinicId) {
            query = query.eq('clinic_id', filters.clinicId)
        }
        if (filters.dateFrom) {
            query = query.gte('created_at', normalizeAuditDateBound(filters.dateFrom, 'start'))
        }
        if (filters.dateTo) {
            query = query.lte('created_at', normalizeAuditDateBound(filters.dateTo, 'end'))
        }
        return query
    }

    let auditLogs: AdminAuditEntryDTO[] = []
    let totalCount = 0
    let safePage = filters.page
    let totalPages = 1
    let auditSearchTruncated = false
    let actorLookupTruncated = false

    if (!needle) {
        const from = (filters.page - 1) * filters.pageSize
        const to = from + filters.pageSize - 1
        const auditRes = await buildAuditQuery(true).range(from, to)
        if (auditRes.error) {
            logSaasAdminError('admin_audit_list_failed', auditRes.error.code)
            return { success: false, error: 'Failed to load audit log entries' }
        }
        totalCount = auditRes.count ?? (auditRes.data?.length ?? 0)
        totalPages = Math.max(1, Math.ceil(totalCount / filters.pageSize))
        safePage = Math.min(filters.page, totalPages)
        let rawRows = (auditRes.data ?? []) as Record<string, unknown>[]
        if (filters.page > totalPages && totalCount > 0) {
            const clampedFrom = (safePage - 1) * filters.pageSize
            const clampedTo = clampedFrom + filters.pageSize - 1
            const clampedRes = await buildAuditQuery(false).range(clampedFrom, clampedTo)
            if (clampedRes.error) {
                logSaasAdminError('admin_audit_list_failed', clampedRes.error.code)
                return { success: false, error: 'Failed to load audit log entries' }
            }
            rawRows = (clampedRes.data ?? []) as Record<string, unknown>[]
        }
        const clinicIds = rawRows
            .map((row) => (row.clinic_id ? String(row.clinic_id) : ''))
            .filter((id) => id.length > 0)
        const [clinicNameById, actorEmailRes] = await Promise.all([
            fetchClinicNamesMap(serviceSupabase, clinicIds),
            resolveAuditRowActorEmails(serviceSupabase, rawRows),
        ])
        actorLookupTruncated = actorEmailRes.truncated
        auditLogs = rawRows.map((row) => mapAuditRow(row, clinicNameById, actorEmailRes.emails))
    } else {
        const [auditRes, clinicNameById] = await Promise.all([
            fetchAllRows<Record<string, unknown>>(
                (from, to) => buildAuditQuery(false).range(from, to),
                { pageSize: FETCH_PAGE_SIZE, maxRows: AUDIT_SEARCH_MAX_ROWS },
            ),
            fetchClinicNamesMap(serviceSupabase),
        ])
        if (auditRes.error) {
            logSaasAdminError('admin_audit_search_failed', auditRes.error.code)
            return { success: false, error: 'Failed to load audit log entries' }
        }
        if (auditRes.truncated) {
            console.warn(
                JSON.stringify({
                    level: 'warn',
                    event: 'admin_audit_search_truncated',
                    maxRows: AUDIT_SEARCH_MAX_ROWS,
                }),
            )
        }
        auditSearchTruncated = auditRes.truncated
        const actorEmailRes = await resolveAuditRowActorEmails(serviceSupabase, auditRes.data)
        actorLookupTruncated = actorEmailRes.truncated
        const matched = auditRes.data
            .map((row) => mapAuditRow(row, clinicNameById, actorEmailRes.emails))
            .filter((entry) => matchesAuditSearch(entry, needle))
        totalCount = matched.length
        totalPages = Math.max(1, Math.ceil(totalCount / filters.pageSize))
        safePage = Math.min(filters.page, totalPages)
        const startIdx = (safePage - 1) * filters.pageSize
        auditLogs = matched.slice(startIdx, startIdx + filters.pageSize)
    }

    return {
        success: true,
        data: {
            auditLogs,
            totalCount,
            page: safePage,
            pageSize: filters.pageSize,
            totalPages,
            envReadiness,
            dbConnected,
            dbPingMs,
            keyPairStatus,
            statusDriftCount,
            recentCronRuns,
            auditSearchTruncated,
            actorLookupTruncated,
        },
    }
}

export async function exportAdminAuditCsv(
    rawFilters?: Partial<AdminAuditFilterInput>,
): Promise<ActionResult<AdminAuditCsvExportData>> {
    const guard = await requirePlatformAdminAction('audit:read')
    if (!guard.ok) return { success: false, error: guard.error }

    const parsed = parseAuditFilters({ ...rawFilters, page: 1, pageSize: 100 })
    if (!parsed.success) {
        return { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid audit filters' }
    }
    const filters = parsed.data
    const needle = filters.search?.toLowerCase() ?? ''
    const { serviceSupabase, userId, email } = guard.context

    const [auditRes, clinicNameById] = await Promise.all([
        fetchAllRows<Record<string, unknown>>(
            (from, to) => {
                let query = serviceSupabase
                    .from('audit_logs')
                    .select('id, clinic_id, actor_user_id, action, resource_type, resource_id, metadata, created_at')
                    .order('created_at', { ascending: false })
                    .order('id', { ascending: true })
                if (filters.action) query = query.eq('action', filters.action)
                if (filters.resourceType) query = query.eq('resource_type', filters.resourceType)
                if (filters.clinicId) query = query.eq('clinic_id', filters.clinicId)
                if (filters.dateFrom) query = query.gte('created_at', normalizeAuditDateBound(filters.dateFrom, 'start'))
                if (filters.dateTo) query = query.lte('created_at', normalizeAuditDateBound(filters.dateTo, 'end'))
                return query.range(from, to)
            },
            { pageSize: FETCH_PAGE_SIZE, maxRows: AUDIT_CSV_MAX_ROWS },
        ),
        fetchClinicNamesMap(serviceSupabase),
    ])

    if (auditRes.error) {
        logSaasAdminError('admin_audit_export_failed', auditRes.error.code)
        return { success: false, error: 'Failed to export audit logs' }
    }
    if (auditRes.truncated) {
        console.warn(
            JSON.stringify({
                level: 'warn',
                event: 'admin_audit_export_truncated',
                maxRows: AUDIT_CSV_MAX_ROWS,
            }),
        )
    }

    const actorEmailRes = await resolveAuditRowActorEmails(serviceSupabase, auditRes.data)
    const mapped = auditRes.data.map((row) => mapAuditRow(row, clinicNameById, actorEmailRes.emails))
    const filtered = needle ? mapped.filter((entry) => matchesAuditSearch(entry, needle)) : mapped
    const rows: AdminAuditCsvRow[] = filtered.map((entry) => ({
        createdAt: entry.createdAt,
        action: entry.action,
        resourceType: entry.resourceType,
        resourceId: entry.resourceId ?? '',
        clinicName: entry.clinicName ?? 'Platform',
        actorEmail: formatAuditActorLabel(entry.actorEmail, entry.hasActorUser),
        metadataSummary: entry.metadataSummary,
    }))

    const filename = `doctors-pro-audit-logs-${new Date().toISOString().slice(0, 10)}.csv`

    await logAuditEvent(serviceSupabase, {
        clinicId: filters.clinicId ?? null,
        actorUserId: userId,
        action: 'export',
        resourceType: 'audit_log_export',
        resourceId: null,
        metadata: {
            actor_email: email,
            row_count: rows.length,
            truncated: auditRes.truncated,
            actor_lookup_truncated: actorEmailRes.truncated,
        },
    })

    return {
        success: true,
        data: {
            filename,
            rows,
            truncated: auditRes.truncated,
            actorLookupTruncated: actorEmailRes.truncated,
        },
    }
}
