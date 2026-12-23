'use server'

import { revalidatePath } from 'next/cache'
import { createClient as createSupabaseClient, type SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { getAuthUser } from '@/lib/supabase/server'
import { isPlatformAdminEmail } from '@/lib/auth/platform-admin'
import { logAuditEvent } from '@/lib/audit'
import {
    formatLicenseToken,
    signLicensePayload,
    type LicensePayload,
} from '@/lib/licensing/ecdsa-license'
import type { SubscriptionOrderStatus } from '@/lib/licensing/subscription-schema'

const QUEUE_LIMIT = 100
const DEFAULT_LICENSE_KEY_ID = 'dpro-key-1'
const EXPIRY_DRIFT_TOLERANCE_MS = 5_000
const DAY_MS = 86_400_000

const uuidSchema = z.string().trim().uuid('Invalid identifier')
const reasonSchema = z
    .string()
    .trim()
    .min(3, 'Reason must be at least 3 characters')
    .max(500, 'Reason must be 500 characters or fewer')

export interface AdminSubscriptionOrderDTO {
    id: string
    orderNumber: string
    clinicId: string
    clinicName: string
    clinicSlug: string | null
    planId: string
    planSlug: string | null
    planName: string | null
    planDurationDays: number | null
    totalAmount: number
    currency: string
    status: SubscriptionOrderStatus
    utrNumber: string | null
    utrSubmittedAt: string | null
    contactWhatsapp: string | null
    billingName: string
    reviewedByEmail: string | null
    reviewedAt: string | null
    rejectionReason: string | null
    createdAt: string
}

export interface AdminClinicLicenseDTO {
    id: string
    clinicId: string
    clinicName: string
    clinicSlug: string | null
    orderId: string | null
    installationId: string
    keyId: string
    planSlug: string | null
    issuedAt: string
    expiresAt: string
    revokedAt: string | null
    revokedReason: string | null
}

export interface AdminSubscriptionQueueData {
    orders: AdminSubscriptionOrderDTO[]
    licenses: AdminClinicLicenseDTO[]
}

export type ApproveOrderResult =
    | {
          success: true
          orderId: string
          licenseId: string | null
          subscriptionId: string
          licenseToken: string
          expiresAt: string
          dbExpiresAt: string | null
          expiryWarning: string | null
      }
    | { success: false; error: string }

interface PlatformAdminGuardSuccess {
    ok: true
    userId: string
    email: string
    serviceSupabase: SupabaseClient
}

interface PlatformAdminGuardFailure {
    ok: false
    error: string
}

function normalizePemEnv(raw: string | undefined): string {
    if (!raw) return ''
    return raw.trim().replace(/\\n/g, '\n')
}

function logPlatformAdminError(event: string, code?: string | null) {
    console.error(JSON.stringify({ level: 'error', event, code: code ?? null }))
}

function getServiceSupabaseClient(): SupabaseClient | null {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
    if (!supabaseUrl || !serviceRoleKey) {
        return null
    }
    return createSupabaseClient(supabaseUrl, serviceRoleKey, {
        auth: {
            persistSession: false,
            autoRefreshToken: false,
        },
    })
}

async function requirePlatformAdmin(): Promise<PlatformAdminGuardSuccess | PlatformAdminGuardFailure> {
    const user = await getAuthUser()
    if (
        !user ||
        !user.email ||
        !user.email_confirmed_at ||
        !isPlatformAdminEmail(user.email, process.env.PLATFORM_ADMIN_EMAILS)
    ) {
        return { ok: false, error: 'Unauthorized' }
    }

    const serviceSupabase = getServiceSupabaseClient()
    if (!serviceSupabase) {
        return { ok: false, error: 'Platform admin service is not configured' }
    }

    return {
        ok: true,
        userId: user.id,
        email: user.email.trim().toLowerCase(),
        serviceSupabase,
    }
}

/**
 * Lists pending `utr_submitted` subscription orders alongside recent orders and issued licenses
 * for the platform operator approval console. Bounded to prevent unbounded reads.
 */
export async function listPendingSubscriptionOrders(): Promise<
    { success: true; data: AdminSubscriptionQueueData } | { success: false; error: string }
> {
    const guard = await requirePlatformAdmin()
    if (!guard.ok) {
        return { success: false, error: guard.error }
    }

    const { serviceSupabase } = guard

    const [pendingOrdersRes, recentOrdersRes, licensesRes] = await Promise.all([
        serviceSupabase
            .from('subscription_orders')
            .select(
                'id, order_number, clinic_id, plan_id, total_amount, currency, status, utr_number, utr_submitted_at, contact_whatsapp, billing_name, reviewed_by_email, reviewed_at, rejection_reason, created_at',
            )
            .eq('status', 'utr_submitted')
            .order('utr_submitted_at', { ascending: true })
            .limit(QUEUE_LIMIT),
        serviceSupabase
            .from('subscription_orders')
            .select(
                'id, order_number, clinic_id, plan_id, total_amount, currency, status, utr_number, utr_submitted_at, contact_whatsapp, billing_name, reviewed_by_email, reviewed_at, rejection_reason, created_at',
            )
            .neq('status', 'utr_submitted')
            .order('created_at', { ascending: false })
            .limit(QUEUE_LIMIT),
        serviceSupabase
            .from('clinic_licenses')
            .select('id, clinic_id, order_id, installation_id, key_id, payload, issued_at, expires_at, revoked_at, revoked_reason')
            .order('issued_at', { ascending: false })
            .limit(QUEUE_LIMIT),
    ])

    if (pendingOrdersRes.error || recentOrdersRes.error || licensesRes.error) {
        logPlatformAdminError(
            'admin_subscription_queue_load_failed',
            pendingOrdersRes.error?.code || recentOrdersRes.error?.code || licensesRes.error?.code,
        )
        return { success: false, error: 'Unable to load subscription approval queue' }
    }

    const rawOrders = [...(pendingOrdersRes.data ?? []), ...(recentOrdersRes.data ?? [])]
    const rawLicenses = licensesRes.data ?? []

    const clinicIds = new Set<string>()
    const planIds = new Set<string>()

    for (const row of rawOrders) {
        if (row.clinic_id) clinicIds.add(String(row.clinic_id))
        if (row.plan_id) planIds.add(String(row.plan_id))
    }
    for (const row of rawLicenses) {
        if (row.clinic_id) clinicIds.add(String(row.clinic_id))
    }

    const [clinicsRes, plansRes] = await Promise.all([
        clinicIds.size > 0
            ? serviceSupabase
                  .from('clinics')
                  .select('id, name, slug')
                  .in('id', Array.from(clinicIds))
            : Promise.resolve({ data: [], error: null }),
        planIds.size > 0
            ? serviceSupabase
                  .from('subscription_plans')
                  .select('id, slug, name, duration_days')
                  .in('id', Array.from(planIds))
            : Promise.resolve({ data: [], error: null }),
    ])

    if (clinicsRes.error || plansRes.error) {
        logPlatformAdminError(
            'admin_subscription_refs_load_failed',
            clinicsRes.error?.code || plansRes.error?.code,
        )
        return { success: false, error: 'Unable to load clinic or plan details' }
    }

    const clinicById = new Map<string, { name: string; slug: string | null }>()
    for (const row of clinicsRes.data ?? []) {
        clinicById.set(String(row.id), {
            name: typeof row.name === 'string' && row.name.trim() ? row.name : 'Unnamed Clinic',
            slug: typeof row.slug === 'string' && row.slug.trim() ? row.slug : null,
        })
    }

    const planById = new Map<string, { slug: string; name: string; durationDays: number }>()
    for (const row of plansRes.data ?? []) {
        planById.set(String(row.id), {
            slug: String(row.slug),
            name: String(row.name),
            durationDays: Number(row.duration_days),
        })
    }

    const orders: AdminSubscriptionOrderDTO[] = rawOrders.map((row) => {
        const clinic = clinicById.get(String(row.clinic_id))
        const plan = planById.get(String(row.plan_id))
        return {
            id: String(row.id),
            orderNumber: String(row.order_number),
            clinicId: String(row.clinic_id),
            clinicName: clinic?.name ?? 'Unknown Clinic',
            clinicSlug: clinic?.slug ?? null,
            planId: String(row.plan_id),
            planSlug: plan?.slug ?? null,
            planName: plan?.name ?? null,
            planDurationDays: plan ? plan.durationDays : null,
            totalAmount: Number(row.total_amount),
            currency: typeof row.currency === 'string' ? row.currency : 'INR',
            status: row.status as SubscriptionOrderStatus,
            utrNumber: row.utr_number ? String(row.utr_number) : null,
            utrSubmittedAt: row.utr_submitted_at ? String(row.utr_submitted_at) : null,
            contactWhatsapp: row.contact_whatsapp ? String(row.contact_whatsapp) : null,
            billingName: typeof row.billing_name === 'string' ? row.billing_name : '',
            reviewedByEmail: row.reviewed_by_email ? String(row.reviewed_by_email) : null,
            reviewedAt: row.reviewed_at ? String(row.reviewed_at) : null,
            rejectionReason: row.rejection_reason ? String(row.rejection_reason) : null,
            createdAt: String(row.created_at),
        }
    })

    const licenses: AdminClinicLicenseDTO[] = rawLicenses.map((row) => {
        const clinic = clinicById.get(String(row.clinic_id))
        const payloadObj =
            row.payload && typeof row.payload === 'object' && !Array.isArray(row.payload)
                ? (row.payload as Record<string, unknown>)
                : null
        return {
            id: String(row.id),
            clinicId: String(row.clinic_id),
            clinicName: clinic?.name ?? 'Unknown Clinic',
            clinicSlug: clinic?.slug ?? null,
            orderId: row.order_id ? String(row.order_id) : null,
            installationId: String(row.installation_id),
            keyId: String(row.key_id),
            planSlug: typeof payloadObj?.planSlug === 'string' ? payloadObj.planSlug : null,
            issuedAt: String(row.issued_at),
            expiresAt: String(row.expires_at),
            revokedAt: row.revoked_at ? String(row.revoked_at) : null,
            revokedReason: row.revoked_reason ? String(row.revoked_reason) : null,
        }
    })

    return { success: true, data: { orders, licenses } }
}

/**
 * Approves a `utr_submitted` subscription order, signs an ECDSA P-256 license token,
 * and atomically persists order approval, subscription extension, coupon redemption,
 * and license record via `approve_subscription_order_atomic`.
 */
export async function approveSubscriptionOrder(orderId: string): Promise<ApproveOrderResult> {
    const guard = await requirePlatformAdmin()
    if (!guard.ok) {
        return { success: false, error: guard.error }
    }

    const parsedOrderId = uuidSchema.safeParse(orderId)
    if (!parsedOrderId.success) {
        return { success: false, error: 'Invalid order ID' }
    }

    const privateKeyPem = normalizePemEnv(process.env.LICENSE_SIGNING_PRIVATE_KEY_PEM)
    if (!privateKeyPem) {
        return { success: false, error: 'License signing key is not configured on this server' }
    }

    const { serviceSupabase } = guard

    const { data: order, error: orderError } = await serviceSupabase
        .from('subscription_orders')
        .select('id, clinic_id, plan_id, order_number, status')
        .eq('id', parsedOrderId.data)
        .maybeSingle()

    if (orderError) {
        logPlatformAdminError('admin_approve_order_lookup_failed', orderError.code)
        return { success: false, error: 'Unable to load subscription order' }
    }
    if (!order) {
        return { success: false, error: 'Subscription order not found' }
    }
    if (order.status !== 'utr_submitted') {
        return { success: false, error: 'Only orders with submitted UTR can be approved' }
    }

    const [planRes, subRes] = await Promise.all([
        serviceSupabase
            .from('subscription_plans')
            .select(
                'id, slug, duration_days, max_providers, max_staff, max_locations, max_specialties, max_transfers',
            )
            .eq('id', order.plan_id)
            .maybeSingle(),
        serviceSupabase
            .from('clinic_subscriptions')
            .select('id, installation_id, expires_at')
            .eq('clinic_id', order.clinic_id)
            .maybeSingle(),
    ])

    if (planRes.error || subRes.error) {
        logPlatformAdminError(
            'admin_approve_refs_lookup_failed',
            planRes.error?.code || subRes.error?.code,
        )
        return { success: false, error: 'Unable to load plan or clinic installation details' }
    }

    const plan = planRes.data
    if (!plan) {
        return { success: false, error: 'Subscription plan not found' }
    }

    const installationId = subRes.data?.installation_id
        ? String(subRes.data.installation_id).trim()
        : ''
    if (!installationId) {
        return {
            success: false,
            error: 'Clinic Subscription ID is missing; cannot issue a signed license key',
        }
    }

    const nowMs = Date.now()
    const issuedAt = new Date(nowMs).toISOString()
    const existingExpiresMs = subRes.data?.expires_at
        ? Date.parse(String(subRes.data.expires_at))
        : Number.NaN
    const baseMs = Number.isFinite(existingExpiresMs) ? Math.max(nowMs, existingExpiresMs) : nowMs
    const durationDays = Number(plan.duration_days)
    if (!Number.isFinite(durationDays) || durationDays <= 0) {
        return { success: false, error: 'Subscription plan duration is invalid' }
    }
    const expiresAt = new Date(baseMs + durationDays * DAY_MS).toISOString()
    const keyId = process.env.LICENSE_KEY_ID?.trim() || DEFAULT_LICENSE_KEY_ID

    const payload: LicensePayload = {
        version: 1,
        keyId,
        clinicId: String(order.clinic_id),
        installationId,
        planSlug: String(plan.slug),
        issuedAt,
        expiresAt,
        quotas: {
            maxProviders: Number(plan.max_providers),
            maxStaff: Number(plan.max_staff),
            maxLocations: Number(plan.max_locations),
            maxSpecialties: Number(plan.max_specialties),
            maxTransfers: Number(plan.max_transfers),
        },
    }

    let signatureB64Url: string
    let licenseToken: string
    try {
        signatureB64Url = signLicensePayload(payload, privateKeyPem)
        licenseToken = formatLicenseToken(payload, signatureB64Url)
    } catch {
        logPlatformAdminError('admin_license_signing_failed')
        return { success: false, error: 'Failed to sign license token' }
    }

    // Store the exact base64url signature emitted in segment 3 of `licenseToken` so
    // `activateLicenseKey` revocation lookup (`eq('signature_b64', parsedToken.signatureB64Url)`) matches verbatim.
    const { data: rpcData, error: rpcError } = await serviceSupabase.rpc(
        'approve_subscription_order_atomic',
        {
            p_order_id: parsedOrderId.data,
            p_actor_email: guard.email,
            p_key_id: keyId,
            p_payload: payload,
            p_signature_b64: signatureB64Url,
        },
    )

    if (rpcError) {
        logPlatformAdminError('admin_approve_rpc_failed', rpcError.code)
        return { success: false, error: 'Unable to approve subscription order' }
    }

    const rpcResult =
        rpcData && typeof rpcData === 'object' && !Array.isArray(rpcData)
            ? (rpcData as Record<string, unknown>)
            : null

    if (!rpcResult || rpcResult.success !== true) {
        const rpcMessage =
            typeof rpcResult?.error === 'string' && rpcResult.error.trim().length > 0
                ? rpcResult.error
                : 'Unable to approve subscription order'
        return { success: false, error: rpcMessage }
    }

    const dbExpiresAt =
        typeof rpcResult.expires_at === 'string' && rpcResult.expires_at.trim().length > 0
            ? rpcResult.expires_at
            : null
    const dbExpiresMs = dbExpiresAt ? Date.parse(dbExpiresAt) : Number.NaN
    const signedExpiresMs = Date.parse(expiresAt)
    const hasExpiryDrift =
        Number.isFinite(dbExpiresMs) &&
        Number.isFinite(signedExpiresMs) &&
        Math.abs(dbExpiresMs - signedExpiresMs) > EXPIRY_DRIFT_TOLERANCE_MS
    const expiryWarning = hasExpiryDrift
        ? `Signed token expiry (${expiresAt}) differs from database expiry (${dbExpiresAt}). Review before sharing or re-issue if needed.`
        : null

    const licenseId =
        typeof rpcResult.license_id === 'string' && rpcResult.license_id.trim().length > 0
            ? rpcResult.license_id
            : null

    await logAuditEvent(serviceSupabase, {
        clinicId: String(order.clinic_id),
        actorUserId: guard.userId,
        action: 'update',
        resourceType: 'subscription_order_approval',
        resourceId: parsedOrderId.data,
        metadata: {
            order_number: String(order.order_number),
            actor_email: guard.email,
            key_id: keyId,
            plan_slug: String(plan.slug),
            license_id: licenseId,
            has_expiry_drift: hasExpiryDrift,
        },
    })

    revalidatePath('/admin/subscriptions')
    revalidatePath('/settings/subscription')

    return {
        success: true,
        orderId: parsedOrderId.data,
        licenseId,
        subscriptionId: installationId,
        licenseToken,
        expiresAt,
        dbExpiresAt,
        expiryWarning,
    }
}

/**
 * Rejects a `utr_submitted` subscription order with a mandatory operator reason.
 */
export async function rejectSubscriptionOrder(
    orderId: string,
    reason: string,
): Promise<{ success: true; orderId: string } | { success: false; error: string }> {
    const guard = await requirePlatformAdmin()
    if (!guard.ok) {
        return { success: false, error: guard.error }
    }

    const parsedOrderId = uuidSchema.safeParse(orderId)
    if (!parsedOrderId.success) {
        return { success: false, error: 'Invalid order ID' }
    }
    const parsedReason = reasonSchema.safeParse(reason)
    if (!parsedReason.success) {
        return {
            success: false,
            error: parsedReason.error.issues[0]?.message || 'Enter a valid rejection reason',
        }
    }

    const { serviceSupabase } = guard
    const nowIso = new Date().toISOString()

    const { data: updated, error: updateError } = await serviceSupabase
        .from('subscription_orders')
        .update({
            status: 'rejected',
            rejection_reason: parsedReason.data,
            reviewed_by_email: guard.email,
            reviewed_at: nowIso,
        })
        .eq('id', parsedOrderId.data)
        .eq('status', 'utr_submitted')
        .select('id, clinic_id, order_number')
        .maybeSingle()

    if (updateError) {
        logPlatformAdminError('admin_reject_order_failed', updateError.code)
        return { success: false, error: 'Failed to reject subscription order' }
    }
    if (!updated) {
        return { success: false, error: 'Only orders with submitted UTR can be rejected' }
    }

    await logAuditEvent(serviceSupabase, {
        clinicId: String(updated.clinic_id),
        actorUserId: guard.userId,
        action: 'update',
        resourceType: 'subscription_order_rejection',
        resourceId: parsedOrderId.data,
        metadata: {
            order_number: String(updated.order_number),
            actor_email: guard.email,
            reason_length: parsedReason.data.length,
        },
    })

    revalidatePath('/admin/subscriptions')
    revalidatePath('/settings/subscription')

    return { success: true, orderId: parsedOrderId.data }
}

/**
 * Revokes an active clinic license record so future activation attempts fail revocation checks.
 */
export async function revokeClinicLicense(
    licenseId: string,
    reason: string,
): Promise<{ success: true; licenseId: string } | { success: false; error: string }> {
    const guard = await requirePlatformAdmin()
    if (!guard.ok) {
        return { success: false, error: guard.error }
    }

    const parsedLicenseId = uuidSchema.safeParse(licenseId)
    if (!parsedLicenseId.success) {
        return { success: false, error: 'Invalid license ID' }
    }
    const parsedReason = reasonSchema.safeParse(reason)
    if (!parsedReason.success) {
        return {
            success: false,
            error: parsedReason.error.issues[0]?.message || 'Enter a valid revocation reason',
        }
    }

    const { serviceSupabase } = guard
    const nowIso = new Date().toISOString()

    const { data: updated, error: updateError } = await serviceSupabase
        .from('clinic_licenses')
        .update({
            revoked_at: nowIso,
            revoked_reason: parsedReason.data,
        })
        .eq('id', parsedLicenseId.data)
        .is('revoked_at', null)
        .select('id, clinic_id, key_id')
        .maybeSingle()

    if (updateError) {
        logPlatformAdminError('admin_revoke_license_failed', updateError.code)
        return { success: false, error: 'Failed to revoke clinic license' }
    }
    if (!updated) {
        return { success: false, error: 'License not found or already revoked' }
    }

    await logAuditEvent(serviceSupabase, {
        clinicId: String(updated.clinic_id),
        actorUserId: guard.userId,
        action: 'update',
        resourceType: 'clinic_license_revocation',
        resourceId: parsedLicenseId.data,
        metadata: {
            actor_email: guard.email,
            key_id: String(updated.key_id),
            reason_length: parsedReason.data.length,
        },
    })

    revalidatePath('/admin/subscriptions')
    revalidatePath('/settings/subscription')

    return { success: true, licenseId: parsedLicenseId.data }
}
