'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { logAuditEvent } from '@/lib/audit'
import { generateInstallationId } from '@/lib/licensing/ecdsa-license'
import {
    getVerifiedPlatformAdmin,
    requirePlatformAdminAction,
} from '@/lib/auth/require-platform-admin'
import {
    adminCouponInputSchema,
    adminPlanInputSchema,
    computeAdminOverviewMetrics,
    extendClinicSubscriptionSchema,
    getPlatformEnvReadiness,
    updateClinicSubscriptionStatusSchema,
    type AdminCouponInput,
    type AdminOverviewMetrics,
    type AdminPlanInput,
    type ClinicSubscriptionStatusValue,
    type ExtendClinicSubscriptionInput,
    type PlatformEnvReadinessItem,
    type UpdateClinicSubscriptionStatusInput,
} from '@/lib/licensing/saas-admin-schema'

const CLINICS_LIMIT = 200
const ORDERS_LIMIT = 200
const AUDIT_LIMIT = 200
const DAY_MS = 86_400_000
const uuidSchema = z.string().trim().uuid('Invalid identifier')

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

function revalidateAdminPaths() {
    revalidatePath('/admin')
    revalidatePath('/admin/subscriptions')
    revalidatePath('/admin/clinics')
    revalidatePath('/admin/plans')
    revalidatePath('/admin/coupons')
    revalidatePath('/admin/audit')
    revalidatePath('/pricing')
    revalidatePath('/settings/subscription')
}

export async function verifyPlatformAdminAccess(): Promise<{ authorized: boolean }> {
    const admin = await getVerifiedPlatformAdmin()
    return { authorized: Boolean(admin) }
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
    metadataSummary: string
    createdAt: string
}

export interface AdminOverviewData {
    metrics: AdminOverviewMetrics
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
    const guard = await requirePlatformAdminAction()
    if (!guard.ok) return { success: false, error: guard.error }
    const { serviceSupabase } = guard.context

    const [
        clinicsRes,
        subsRes,
        plansRes,
        ordersRes,
        licensesRes,
        auditRes,
    ] = await Promise.all([
        serviceSupabase.from('clinics').select('id, name').limit(CLINICS_LIMIT),
        serviceSupabase
            .from('clinic_subscriptions')
            .select('clinic_id, plan_id, status, expires_at')
            .limit(CLINICS_LIMIT),
        serviceSupabase
            .from('subscription_plans')
            .select('id, name, base_price, duration_days'),
        serviceSupabase
            .from('subscription_orders')
            .select('id, order_number, clinic_id, plan_id, total_amount, currency, status, reviewed_at, created_at')
            .order('created_at', { ascending: false })
            .limit(ORDERS_LIMIT),
        serviceSupabase
            .from('clinic_licenses')
            .select('id', { count: 'exact', head: true })
            .is('revoked_at', null),
        serviceSupabase
            .from('audit_logs')
            .select('id, clinic_id, action, resource_type, resource_id, metadata, created_at')
            .order('created_at', { ascending: false })
            .limit(12),
    ])

    if (clinicsRes.error) {
        logSaasAdminError('admin_overview_clinics_failed', clinicsRes.error.code)
        return { success: false, error: 'Failed to load clinic overview metrics' }
    }
    if (subsRes.error || plansRes.error || ordersRes.error) {
        logSaasAdminError(
            'admin_overview_billing_failed',
            subsRes.error?.code || plansRes.error?.code || ordersRes.error?.code,
        )
        return { success: false, error: 'Failed to load subscription overview metrics' }
    }

    const clinicNameById = new Map<string, string>()
    for (const row of clinicsRes.data ?? []) {
        clinicNameById.set(String(row.id), String(row.name ?? 'Clinic'))
    }

    const planById = new Map<string, { name: string; basePrice: number; durationDays: number }>()
    for (const row of plansRes.data ?? []) {
        planById.set(String(row.id), {
            name: String(row.name ?? 'Plan'),
            basePrice: toNumber(row.base_price),
            durationDays: toNumber(row.duration_days, 30),
        })
    }

    const metrics = computeAdminOverviewMetrics({
        now: new Date(),
        totalClinics: clinicsRes.data?.length ?? 0,
        subscriptions: (subsRes.data ?? []).map((sub) => {
            const plan = planById.get(String(sub.plan_id))
            return {
                status: String(sub.status ?? ''),
                expiresAt: sub.expires_at ? String(sub.expires_at) : null,
                basePrice: plan?.basePrice ?? 0,
                durationDays: plan?.durationDays ?? 30,
            }
        }),
        orders: (ordersRes.data ?? []).map((order) => ({
            status: String(order.status ?? ''),
            totalAmount: toNumber(order.total_amount),
            reviewedAt: order.reviewed_at ? String(order.reviewed_at) : null,
        })),
        activeLicensesCount: licensesRes.count ?? 0,
    })

    const recentOrders: AdminRecentOrderDTO[] = (ordersRes.data ?? []).slice(0, 6).map((order) => ({
        id: String(order.id),
        orderNumber: String(order.order_number ?? ''),
        clinicName: clinicNameById.get(String(order.clinic_id)) ?? 'Clinic',
        planName: planById.get(String(order.plan_id))?.name ?? 'Plan',
        totalAmount: toNumber(order.total_amount),
        currency: String(order.currency ?? 'INR'),
        status: String(order.status ?? 'pending_payment'),
        createdAt: String(order.created_at),
    }))

    const recentAudit: AdminAuditEntryDTO[] = (auditRes.data ?? []).map((row) => {
        const meta =
            row.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata)
                ? (row.metadata as Record<string, unknown>)
                : {}
        return {
            id: String(row.id),
            clinicId: row.clinic_id ? String(row.clinic_id) : null,
            clinicName: row.clinic_id ? clinicNameById.get(String(row.clinic_id)) ?? null : null,
            action: String(row.action ?? ''),
            resourceType: String(row.resource_type ?? ''),
            resourceId: row.resource_id ? String(row.resource_id) : null,
            actorEmail: typeof meta.actor_email === 'string' ? meta.actor_email : null,
            metadataSummary: formatAuditMetadataSummary(meta),
            createdAt: String(row.created_at),
        }
    })

    const readiness = getPlatformEnvReadiness(process.env)
    const missingRequiredEnvCount = readiness.filter((item) => item.required && !item.configured).length

    return {
        success: true,
        data: {
            metrics,
            recentOrders,
            recentAudit,
            missingRequiredEnvCount,
        },
    }
}

export interface AdminClinicDirectoryRow {
    id: string
    name: string
    slug: string
    city: string | null
    phone: string | null
    email: string | null
    createdAt: string
    providerCount: number
    staffCount: number
    subscriptionId: string | null
    installationId: string | null
    planId: string | null
    planName: string | null
    status: ClinicSubscriptionStatusValue | null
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
}

export interface AdminClinicsData {
    clinics: AdminClinicDirectoryRow[]
    plans: Pick<AdminPlanDTO, 'id' | 'name' | 'durationDays' | 'isActive'>[]
}

export async function listAdminClinics(): Promise<ActionResult<AdminClinicsData>> {
    const guard = await requirePlatformAdminAction()
    if (!guard.ok) return { success: false, error: guard.error }
    const { serviceSupabase } = guard.context

    const [clinicsRes, subsRes, plansRes, membersRes] = await Promise.all([
        serviceSupabase
            .from('clinics')
            .select('id, name, slug, city, phone, email, created_at')
            .order('created_at', { ascending: false })
            .limit(CLINICS_LIMIT),
        serviceSupabase
            .from('clinic_subscriptions')
            .select('id, clinic_id, plan_id, status, installation_id, expires_at')
            .limit(CLINICS_LIMIT),
        serviceSupabase
            .from('subscription_plans')
            .select('id, name, duration_days, is_active')
            .order('sort_order', { ascending: true }),
        serviceSupabase
            .from('clinic_memberships')
            .select('clinic_id, is_provider, status')
            .eq('status', 'active'),
    ])

    if (clinicsRes.error || subsRes.error || plansRes.error) {
        logSaasAdminError(
            'admin_clinics_list_failed',
            clinicsRes.error?.code || subsRes.error?.code || plansRes.error?.code,
        )
        return { success: false, error: 'Failed to load clinics directory' }
    }

    const planNameById = new Map<string, string>()
    const plans = (plansRes.data ?? []).map((row) => {
        const id = String(row.id)
        const name = String(row.name ?? 'Plan')
        planNameById.set(id, name)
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
    for (const row of subsRes.data ?? []) {
        subByClinicId.set(String(row.clinic_id), {
            id: String(row.id),
            planId: String(row.plan_id),
            status: String(row.status) as ClinicSubscriptionStatusValue,
            installationId: String(row.installation_id),
            expiresAt: row.expires_at ? String(row.expires_at) : null,
        })
    }

    const countsByClinicId = new Map<string, { providers: number; staff: number }>()
    for (const row of membersRes.data ?? []) {
        const clinicId = String(row.clinic_id)
        const current = countsByClinicId.get(clinicId) ?? { providers: 0, staff: 0 }
        if (row.is_provider) {
            current.providers += 1
        } else {
            current.staff += 1
        }
        countsByClinicId.set(clinicId, current)
    }

    const clinics: AdminClinicDirectoryRow[] = (clinicsRes.data ?? []).map((row) => {
        const id = String(row.id)
        const sub = subByClinicId.get(id)
        const counts = countsByClinicId.get(id) ?? { providers: 0, staff: 0 }
        return {
            id,
            name: String(row.name ?? 'Clinic'),
            slug: String(row.slug ?? ''),
            city: row.city ? String(row.city) : null,
            phone: row.phone ? String(row.phone) : null,
            email: row.email ? String(row.email) : null,
            createdAt: String(row.created_at),
            providerCount: counts.providers,
            staffCount: counts.staff,
            subscriptionId: sub?.id ?? null,
            installationId: sub?.installationId ?? null,
            planId: sub?.planId ?? null,
            planName: sub ? planNameById.get(sub.planId) ?? null : null,
            status: sub?.status ?? null,
            expiresAt: sub?.expiresAt ?? null,
        }
    })

    return { success: true, data: { clinics, plans } }
}

export async function extendClinicSubscription(
    rawInput: ExtendClinicSubscriptionInput,
): Promise<ActionResult<{ expiresAt: string; status: ClinicSubscriptionStatusValue }>> {
    const guard = await requirePlatformAdminAction()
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
            return { success: false, error: 'Failed to extend clinic subscription' }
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
            return { success: false, error: 'Failed to create clinic subscription' }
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

    revalidateAdminPaths()
    return { success: true, data: { expiresAt: nextExpiresAt, status: nextStatus } }
}

export async function setClinicSubscriptionStatus(
    rawInput: UpdateClinicSubscriptionStatusInput,
): Promise<ActionResult<{ status: ClinicSubscriptionStatusValue }>> {
    const guard = await requirePlatformAdminAction()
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
        return { success: false, error: 'No subscription record exists for this clinic yet' }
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

    revalidateAdminPaths()
    return { success: true, data: { status: input.status } }
}

export async function listAdminPlans(): Promise<ActionResult<AdminPlanDTO[]>> {
    const guard = await requirePlatformAdminAction()
    if (!guard.ok) return { success: false, error: guard.error }
    const { serviceSupabase } = guard.context

    const { data, error } = await serviceSupabase
        .from('subscription_plans')
        .select('*')
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true })

    if (error) {
        logSaasAdminError('admin_plans_list_failed', error.code)
        return { success: false, error: 'Failed to load subscription plans' }
    }

    const plans: AdminPlanDTO[] = (data ?? []).map((row) => ({
        id: String(row.id),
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
    }))

    return { success: true, data: plans }
}

export async function upsertAdminPlan(
    rawInput: AdminPlanInput,
): Promise<ActionResult<{ id: string }>> {
    const guard = await requirePlatformAdminAction()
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
    minBaseAmount: number
    validFrom: string | null
    validUntil: string | null
    isActive: boolean
    createdAt: string
}

export async function listAdminCoupons(): Promise<ActionResult<AdminCouponDTO[]>> {
    const guard = await requirePlatformAdminAction()
    if (!guard.ok) return { success: false, error: guard.error }
    const { serviceSupabase } = guard.context

    const { data, error } = await serviceSupabase
        .from('subscription_coupons')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(100)

    if (error) {
        logSaasAdminError('admin_coupons_list_failed', error.code)
        return { success: false, error: 'Failed to load coupons' }
    }

    const coupons: AdminCouponDTO[] = (data ?? []).map((row) => ({
        id: String(row.id),
        code: String(row.code),
        discountType: row.discount_type === 'percent' ? 'percent' : 'flat',
        discountValue: toNumber(row.discount_value),
        maxRedemptions: row.max_redemptions === null || row.max_redemptions === undefined ? null : toNumber(row.max_redemptions),
        redemptionsCount: toNumber(row.redemptions_count, 0),
        minBaseAmount: toNumber(row.min_base_amount, 0),
        validFrom: row.valid_from ? String(row.valid_from) : null,
        validUntil: row.valid_until ? String(row.valid_until) : null,
        isActive: Boolean(row.is_active),
        createdAt: String(row.created_at),
    }))

    return { success: true, data: coupons }
}

export async function upsertAdminCoupon(
    rawInput: AdminCouponInput,
): Promise<ActionResult<{ id: string }>> {
    const guard = await requirePlatformAdminAction()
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
    const guard = await requirePlatformAdminAction()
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
    envReadiness: PlatformEnvReadinessItem[]
}

export async function listAdminAuditAndHealth(): Promise<ActionResult<AdminAuditAndHealthData>> {
    const envReadiness = getPlatformEnvReadiness(process.env)
    const guard = await requirePlatformAdminAction()
    if (!guard.ok) {
        // Still allow platform admin to see env readiness even when SUPABASE_SERVICE_ROLE_KEY is missing
        const admin = await getVerifiedPlatformAdmin()
        if (admin) {
            return {
                success: true,
                data: { auditLogs: [], envReadiness },
            }
        }
        return { success: false, error: guard.error }
    }

    const { serviceSupabase } = guard.context
    const [auditRes, clinicsRes] = await Promise.all([
        serviceSupabase
            .from('audit_logs')
            .select('id, clinic_id, action, resource_type, resource_id, metadata, created_at')
            .order('created_at', { ascending: false })
            .limit(AUDIT_LIMIT),
        serviceSupabase.from('clinics').select('id, name').limit(CLINICS_LIMIT),
    ])

    if (auditRes.error) {
        logSaasAdminError('admin_audit_list_failed', auditRes.error.code)
        return { success: false, error: 'Failed to load audit log entries' }
    }

    const clinicNameById = new Map<string, string>()
    for (const row of clinicsRes.data ?? []) {
        clinicNameById.set(String(row.id), String(row.name ?? 'Clinic'))
    }

    const auditLogs: AdminAuditEntryDTO[] = (auditRes.data ?? []).map((row) => {
        const meta =
            row.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata)
                ? (row.metadata as Record<string, unknown>)
                : {}
        return {
            id: String(row.id),
            clinicId: row.clinic_id ? String(row.clinic_id) : null,
            clinicName: row.clinic_id ? clinicNameById.get(String(row.clinic_id)) ?? null : null,
            action: String(row.action ?? ''),
            resourceType: String(row.resource_type ?? ''),
            resourceId: row.resource_id ? String(row.resource_id) : null,
            actorEmail: typeof meta.actor_email === 'string' ? meta.actor_email : null,
            metadataSummary: formatAuditMetadataSummary(meta),
            createdAt: String(row.created_at),
        }
    })

    return {
        success: true,
        data: { auditLogs, envReadiness },
    }
}
