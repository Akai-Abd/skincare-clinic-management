'use server'

import { createPublicKey } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { createClient as createSupabaseClient, type SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { getAuthUser } from '@/lib/supabase/server'
import { isPlatformAdminEmail } from '@/lib/auth/platform-admin'
import { logAuditEvent } from '@/lib/audit'
import {
    formatLicenseToken,
    parseLicenseToken,
    signLicensePayload,
    verifyLocalLicense,
    type LicensePayload,
} from '@/lib/licensing/ecdsa-license'
import {
    computeManualExpiryIso,
    computeTransferredExpiryIso,
    issueManualLicenseSchema,
    transferLicenseSchema,
    type IssueManualLicenseInput,
    type LicenseRecordType,
    type TransferLicenseInput,
} from '@/lib/licensing/admin-issuer-schema'
import type { SubscriptionOrderStatus } from '@/lib/licensing/subscription-schema'

const QUEUE_LIMIT = 100
const CLINIC_PICKER_LIMIT = 200
const DEFAULT_LICENSE_KEY_ID = 'dpro-key-1'
const EXPIRY_DRIFT_TOLERANCE_MS = 5_000
const DAY_MS = 86_400_000

const uuidSchema = z.string().trim().uuid('Invalid identifier')
const reasonSchema = z
    .string()
    .trim()
    .min(3, 'Reason must be at least 3 characters')
    .max(500, 'Reason must be 500 characters or fewer')

export interface AdminLicenseClientMetadata {
    planName?: string
    clinicName?: string
    clientName?: string
    phone?: string
    payment?: string
    address?: string
    notes?: string
}

export interface AdminClinicOptionDTO {
    id: string
    name: string
    slug: string | null
    installationId: string | null
    status: string | null
    expiresAt: string | null
    planSlug: string | null
}

export interface AdminPlanOptionDTO {
    id: string
    slug: string
    name: string
    durationDays: number
}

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
    orderNumber: string | null
    installationId: string
    keyId: string
    planSlug: string | null
    issuedAt: string
    expiresAt: string
    revokedAt: string | null
    revokedReason: string | null
    licenseType: LicenseRecordType
    clientMetadata: AdminLicenseClientMetadata
    replacedLicenseId: string | null
    contactWhatsapp: string | null
}

export interface AdminSubscriptionQueueData {
    orders: AdminSubscriptionOrderDTO[]
    licenses: AdminClinicLicenseDTO[]
    clinics: AdminClinicOptionDTO[]
    plans: AdminPlanOptionDTO[]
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

export type IssueManualLicenseResult =
    | {
          success: true
          licenseId: string
          clinicId: string
          clinicName: string
          subscriptionId: string
          planName: string
          licenseToken: string
          expiresAt: string
          contactWhatsapp: string | null
      }
    | { success: false; error: string }

export type TransferLicenseResult =
    | {
          success: true
          licenseId: string
          replacedLicenseId: string
          clinicId: string
          clinicName: string
          oldSubscriptionId: string
          subscriptionId: string
          planName: string
          licenseToken: string
          expiresAt: string
          contactWhatsapp: string | null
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

let cachedPlatformServiceClient: SupabaseClient | null = null
let cachedPlatformServiceFingerprint = ''

function getServiceSupabaseClient(): SupabaseClient | null {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
    if (!supabaseUrl || !serviceRoleKey) {
        return null
    }
    const fingerprint = `${supabaseUrl}:${serviceRoleKey.length}`
    if (!cachedPlatformServiceClient || cachedPlatformServiceFingerprint !== fingerprint) {
        cachedPlatformServiceClient = createSupabaseClient(supabaseUrl, serviceRoleKey, {
            auth: {
                persistSession: false,
                autoRefreshToken: false,
            },
        })
        cachedPlatformServiceFingerprint = fingerprint
    }
    return cachedPlatformServiceClient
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

function isMissingTableError(error: { code?: string | null } | null | undefined): boolean {
    return error?.code === '42P01' || error?.code === 'PGRST205'
}

function parseClientMetadata(raw: unknown): AdminLicenseClientMetadata {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return {}
    }
    const obj = raw as Record<string, unknown>
    const read = (key: keyof AdminLicenseClientMetadata): string | undefined => {
        const val = obj[key]
        return typeof val === 'string' && val.trim().length > 0 ? val.trim() : undefined
    }
    return {
        planName: read('planName'),
        clinicName: read('clinicName'),
        clientName: read('clientName'),
        phone: read('phone'),
        payment: read('payment'),
        address: read('address'),
        notes: read('notes'),
    }
}

function normalizeLicenseType(raw: unknown): LicenseRecordType {
    if (raw === 'manual' || raw === 'transfer' || raw === 'order') {
        return raw
    }
    return 'order'
}

function resolvePublicKeyPem(privateKeyPem: string): string {
    const configured = normalizePemEnv(process.env.LICENSE_SIGNING_PUBLIC_KEY_PEM)
    if (configured) {
        return configured
    }
    return createPublicKey(privateKeyPem).export({ type: 'spki', format: 'pem' }).toString()
}

function buildCompactClientMetadata(
    details: {
        clinicName: string
        clientName: string
        phone: string
        payment: string
        address: string
        notes: string
    },
    planName?: string,
): AdminLicenseClientMetadata {
    const metadata: AdminLicenseClientMetadata = {}
    if (planName?.trim()) metadata.planName = planName.trim()
    if (details.clinicName) metadata.clinicName = details.clinicName
    if (details.clientName) metadata.clientName = details.clientName
    if (details.phone) metadata.phone = details.phone
    if (details.payment) metadata.payment = details.payment
    if (details.address) metadata.address = details.address
    if (details.notes) metadata.notes = details.notes
    return metadata
}

async function saveAdminLicenseRecord(
    serviceSupabase: SupabaseClient,
    params: {
        licenseId: string
        licenseType: LicenseRecordType
        clientMetadata: AdminLicenseClientMetadata
        replacedLicenseId?: string | null
        issuedByEmail: string
    },
) {
    const { error } = await serviceSupabase.from('admin_license_records').upsert({
        license_id: params.licenseId,
        license_type: params.licenseType,
        client_metadata: params.clientMetadata,
        replaced_license_id: params.replacedLicenseId ?? null,
        issued_by_email: params.issuedByEmail,
    })
    if (error && !isMissingTableError(error)) {
        logPlatformAdminError('admin_license_record_write_failed', error.code)
    }
}

/**
 * Lists pending `utr_submitted` subscription orders alongside recent orders, issued licenses,
 * clinic picker options, and active plans for the platform License Issuer Console.
 */
export async function listPendingSubscriptionOrders(): Promise<
    { success: true; data: AdminSubscriptionQueueData } | { success: false; error: string }
> {
    const guard = await requirePlatformAdmin()
    if (!guard.ok) {
        return { success: false, error: guard.error }
    }

    const { serviceSupabase } = guard

    const [
        pendingOrdersRes,
        recentOrdersRes,
        licensesRes,
        allPlansRes,
        clinicSubsRes,
        allClinicsRes,
        adminRecordsRes,
    ] = await Promise.all([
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
        serviceSupabase
            .from('subscription_plans')
            .select('id, slug, name, duration_days, is_active, sort_order')
            .order('sort_order', { ascending: true }),
        serviceSupabase
            .from('clinic_subscriptions')
            .select('clinic_id, plan_id, installation_id, status, expires_at')
            .limit(CLINIC_PICKER_LIMIT),
        serviceSupabase
            .from('clinics')
            .select('id, name, slug')
            .order('name', { ascending: true })
            .limit(CLINIC_PICKER_LIMIT),
        serviceSupabase
            .from('admin_license_records')
            .select('license_id, license_type, client_metadata, replaced_license_id')
            .limit(QUEUE_LIMIT * 2),
    ])

    if (
        pendingOrdersRes.error ||
        recentOrdersRes.error ||
        licensesRes.error ||
        allPlansRes.error ||
        clinicSubsRes.error ||
        allClinicsRes.error
    ) {
        logPlatformAdminError(
            'admin_subscription_queue_load_failed',
            pendingOrdersRes.error?.code ||
                recentOrdersRes.error?.code ||
                licensesRes.error?.code ||
                allPlansRes.error?.code ||
                clinicSubsRes.error?.code ||
                allClinicsRes.error?.code,
        )
        return { success: false, error: 'Unable to load subscription approval queue' }
    }

    if (adminRecordsRes.error && !isMissingTableError(adminRecordsRes.error)) {
        logPlatformAdminError('admin_license_records_load_failed', adminRecordsRes.error.code)
    }

    const rawOrders = [...(pendingOrdersRes.data ?? []), ...(recentOrdersRes.data ?? [])]
    const rawLicenses = licensesRes.data ?? []

    const missingClinicIds = new Set<string>()
    const knownClinicIds = new Set((allClinicsRes.data ?? []).map((row) => String(row.id)))
    for (const row of rawOrders) {
        const cid = row.clinic_id ? String(row.clinic_id) : ''
        if (cid && !knownClinicIds.has(cid)) missingClinicIds.add(cid)
    }
    for (const row of rawLicenses) {
        const cid = row.clinic_id ? String(row.clinic_id) : ''
        if (cid && !knownClinicIds.has(cid)) missingClinicIds.add(cid)
    }

    const extraClinicsRes =
        missingClinicIds.size > 0
            ? await serviceSupabase
                  .from('clinics')
                  .select('id, name, slug')
                  .in('id', Array.from(missingClinicIds))
            : { data: [], error: null }

    if (extraClinicsRes.error) {
        logPlatformAdminError('admin_subscription_refs_load_failed', extraClinicsRes.error.code)
        return { success: false, error: 'Unable to load clinic or plan details' }
    }

    const clinicById = new Map<string, { name: string; slug: string | null }>()
    for (const row of [...(allClinicsRes.data ?? []), ...(extraClinicsRes.data ?? [])]) {
        clinicById.set(String(row.id), {
            name: typeof row.name === 'string' && row.name.trim() ? row.name : 'Unnamed Clinic',
            slug: typeof row.slug === 'string' && row.slug.trim() ? row.slug : null,
        })
    }

    const planById = new Map<string, { slug: string; name: string; durationDays: number }>()
    const plans: AdminPlanOptionDTO[] = []
    for (const row of allPlansRes.data ?? []) {
        const plan = {
            id: String(row.id),
            slug: String(row.slug),
            name: String(row.name),
            durationDays: Number(row.duration_days),
        }
        planById.set(plan.id, { slug: plan.slug, name: plan.name, durationDays: plan.durationDays })
        if (row.is_active !== false) {
            plans.push(plan)
        }
    }

    const subByClinicId = new Map<
        string,
        { installationId: string; status: string; expiresAt: string | null; planSlug: string | null }
    >()
    for (const row of clinicSubsRes.data ?? []) {
        const plan = planById.get(String(row.plan_id))
        subByClinicId.set(String(row.clinic_id), {
            installationId: String(row.installation_id),
            status: String(row.status),
            expiresAt: row.expires_at ? String(row.expires_at) : null,
            planSlug: plan?.slug ?? null,
        })
    }

    const orderById = new Map<string, { orderNumber: string; contactWhatsapp: string | null }>()
    const orders: AdminSubscriptionOrderDTO[] = rawOrders.map((row) => {
        const clinic = clinicById.get(String(row.clinic_id))
        const plan = planById.get(String(row.plan_id))
        const dto: AdminSubscriptionOrderDTO = {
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
        orderById.set(dto.id, {
            orderNumber: dto.orderNumber,
            contactWhatsapp: dto.contactWhatsapp,
        })
        return dto
    })

    const adminRecordByLicenseId = new Map<
        string,
        {
            licenseType: LicenseRecordType
            clientMetadata: AdminLicenseClientMetadata
            replacedLicenseId: string | null
        }
    >()
    if (!adminRecordsRes.error) {
        for (const row of adminRecordsRes.data ?? []) {
            adminRecordByLicenseId.set(String(row.license_id), {
                licenseType: normalizeLicenseType(row.license_type),
                clientMetadata: parseClientMetadata(row.client_metadata),
                replacedLicenseId: row.replaced_license_id ? String(row.replaced_license_id) : null,
            })
        }
    }

    const licenses: AdminClinicLicenseDTO[] = rawLicenses.map((row) => {
        const clinic = clinicById.get(String(row.clinic_id))
        const orderId = row.order_id ? String(row.order_id) : null
        const orderRef = orderId ? orderById.get(orderId) : undefined
        const adminMeta = adminRecordByLicenseId.get(String(row.id))
        const payloadObj =
            row.payload && typeof row.payload === 'object' && !Array.isArray(row.payload)
                ? (row.payload as Record<string, unknown>)
                : null
        const metadata = adminMeta?.clientMetadata ?? {}
        return {
            id: String(row.id),
            clinicId: String(row.clinic_id),
            clinicName: metadata.clinicName || clinic?.name || 'Unknown Clinic',
            clinicSlug: clinic?.slug ?? null,
            orderId,
            orderNumber: orderRef?.orderNumber ?? null,
            installationId: String(row.installation_id),
            keyId: String(row.key_id),
            planSlug: typeof payloadObj?.planSlug === 'string' ? payloadObj.planSlug : null,
            issuedAt: String(row.issued_at),
            expiresAt: String(row.expires_at),
            revokedAt: row.revoked_at ? String(row.revoked_at) : null,
            revokedReason: row.revoked_reason ? String(row.revoked_reason) : null,
            licenseType: adminMeta?.licenseType ?? 'order',
            clientMetadata: metadata,
            replacedLicenseId: adminMeta?.replacedLicenseId ?? null,
            contactWhatsapp: metadata.phone ?? orderRef?.contactWhatsapp ?? null,
        }
    })

    const clinics: AdminClinicOptionDTO[] = (allClinicsRes.data ?? []).map((row) => {
        const cid = String(row.id)
        const sub = subByClinicId.get(cid)
        return {
            id: cid,
            name: typeof row.name === 'string' && row.name.trim() ? row.name : 'Unnamed Clinic',
            slug: typeof row.slug === 'string' && row.slug.trim() ? row.slug : null,
            installationId: sub?.installationId ?? null,
            status: sub?.status ?? null,
            expiresAt: sub?.expiresAt ?? null,
            planSlug: sub?.planSlug ?? null,
        }
    })

    return { success: true, data: { orders, licenses, clinics, plans } }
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

    if (licenseId) {
        await saveAdminLicenseRecord(serviceSupabase, {
            licenseId,
            licenseType: 'order',
            clientMetadata: {},
            issuedByEmail: guard.email,
        })
    }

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

/**
 * Manually issues an ECDSA P-256 signed license key for an existing clinic or Subscription ID,
 * updates the clinic's active subscription window, and records operator-only metadata.
 */
export async function issueManualClinicLicense(
    rawInput: IssueManualLicenseInput,
): Promise<IssueManualLicenseResult> {
    const guard = await requirePlatformAdmin()
    if (!guard.ok) {
        return { success: false, error: guard.error }
    }

    const parsed = issueManualLicenseSchema.safeParse(rawInput)
    if (!parsed.success) {
        return {
            success: false,
            error: parsed.error.issues[0]?.message || 'Check the license issuance fields',
        }
    }

    const privateKeyPem = normalizePemEnv(process.env.LICENSE_SIGNING_PRIVATE_KEY_PEM)
    if (!privateKeyPem) {
        return { success: false, error: 'License signing key is not configured on this server' }
    }

    const { serviceSupabase } = guard
    const input = parsed.data

    const [planRes, subByInstRes, subByClinicRes] = await Promise.all([
        serviceSupabase
            .from('subscription_plans')
            .select(
                'id, slug, name, duration_days, max_providers, max_staff, max_locations, max_specialties, max_transfers',
            )
            .eq('slug', input.planSlug)
            .maybeSingle(),
        serviceSupabase
            .from('clinic_subscriptions')
            .select('id, clinic_id, installation_id, expires_at')
            .eq('installation_id', input.subscriptionId)
            .maybeSingle(),
        input.clinicId
            ? serviceSupabase
                  .from('clinic_subscriptions')
                  .select('id, clinic_id, installation_id, expires_at')
                  .eq('clinic_id', input.clinicId)
                  .maybeSingle()
            : Promise.resolve({ data: null, error: null }),
    ])

    if (planRes.error || subByInstRes.error || subByClinicRes.error) {
        logPlatformAdminError(
            'admin_manual_issue_lookup_failed',
            planRes.error?.code || subByInstRes.error?.code || subByClinicRes.error?.code,
        )
        return { success: false, error: 'Unable to verify clinic or plan details' }
    }

    const plan = planRes.data
    if (!plan) {
        return { success: false, error: 'Selected plan tier was not found' }
    }

    const targetClinicId = input.clinicId || (subByInstRes.data?.clinic_id ? String(subByInstRes.data.clinic_id) : '')
    if (!targetClinicId) {
        return {
            success: false,
            error: 'No clinic matches that Subscription ID. Select a clinic from the list first.',
        }
    }

    if (
        subByInstRes.data &&
        String(subByInstRes.data.clinic_id) !== targetClinicId
    ) {
        return {
            success: false,
            error: 'That Subscription ID is already assigned to another clinic.',
        }
    }

    const { data: clinicRow, error: clinicError } = await serviceSupabase
        .from('clinics')
        .select('id, name')
        .eq('id', targetClinicId)
        .maybeSingle()

    if (clinicError || !clinicRow) {
        logPlatformAdminError('admin_manual_issue_clinic_failed', clinicError?.code)
        return { success: false, error: 'Selected clinic was not found' }
    }

    const existingSub = subByClinicRes.data ?? subByInstRes.data
    const nowIso = new Date().toISOString()
    const expiryCalc = computeManualExpiryIso({
        preset: input.durationPreset,
        customExpiresDate: input.customExpiresDate,
        durationDays: input.durationPreset === 'custom' ? null : Number(plan.duration_days),
        existingExpiresAt: existingSub?.expires_at ? String(existingSub.expires_at) : null,
        stackOnExistingExpiry: input.stackOnExistingExpiry,
        nowIso,
    })

    if (!expiryCalc.ok) {
        return { success: false, error: expiryCalc.error }
    }

    const keyId = process.env.LICENSE_KEY_ID?.trim() || DEFAULT_LICENSE_KEY_ID
    const displayClinicName = input.clientDetails.clinicName || String(clinicRow.name || 'Clinic')
    const displayPlanName = input.planName || String(plan.name || plan.slug)

    const payload: LicensePayload = {
        version: 1,
        keyId,
        clinicId: targetClinicId,
        installationId: input.subscriptionId,
        planSlug: String(plan.slug),
        issuedAt: nowIso,
        expiresAt: expiryCalc.expiresAt,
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
        logPlatformAdminError('admin_manual_license_signing_failed')
        return { success: false, error: 'Failed to sign license token' }
    }

    let subscriptionRowId = existingSub?.id ? String(existingSub.id) : null
    const subWrite = await serviceSupabase
        .from('clinic_subscriptions')
        .upsert(
            {
                clinic_id: targetClinicId,
                plan_id: String(plan.id),
                status: 'active',
                installation_id: input.subscriptionId,
                started_at: existingSub ? undefined : nowIso,
                expires_at: expiryCalc.expiresAt,
                last_reminded_bucket: null,
            },
            { onConflict: 'clinic_id' },
        )
        .select('id')
        .single()

    if (subWrite.error || !subWrite.data) {
        logPlatformAdminError('admin_manual_sub_upsert_failed', subWrite.error?.code)
        return { success: false, error: 'Unable to update clinic subscription record' }
    }
    subscriptionRowId = String(subWrite.data.id)

    const { data: insertedLicense, error: licenseError } = await serviceSupabase
        .from('clinic_licenses')
        .insert({
            clinic_id: targetClinicId,
            subscription_id: subscriptionRowId,
            order_id: null,
            installation_id: input.subscriptionId,
            key_id: keyId,
            payload,
            signature_b64: signatureB64Url,
            issued_at: nowIso,
            expires_at: expiryCalc.expiresAt,
        })
        .select('id')
        .single()

    if (licenseError || !insertedLicense) {
        logPlatformAdminError('admin_manual_license_insert_failed', licenseError?.code)
        return { success: false, error: 'Unable to record issued license key' }
    }

    const licenseId = String(insertedLicense.id)
    const clientMetadata = buildCompactClientMetadata(input.clientDetails, displayPlanName)
    await saveAdminLicenseRecord(serviceSupabase, {
        licenseId,
        licenseType: 'manual',
        clientMetadata,
        issuedByEmail: guard.email,
    })

    await logAuditEvent(serviceSupabase, {
        clinicId: targetClinicId,
        actorUserId: guard.userId,
        action: 'create',
        resourceType: 'clinic_license_manual_issue',
        resourceId: licenseId,
        metadata: {
            actor_email: guard.email,
            key_id: keyId,
            plan_slug: String(plan.slug),
            duration_preset: input.durationPreset,
        },
    })

    revalidatePath('/admin/subscriptions')
    revalidatePath('/settings/subscription')

    return {
        success: true,
        licenseId,
        clinicId: targetClinicId,
        clinicName: displayClinicName,
        subscriptionId: input.subscriptionId,
        planName: displayPlanName,
        licenseToken,
        expiresAt: expiryCalc.expiresAt,
        contactWhatsapp: input.clientDetails.phone || null,
    }
}

/**
 * Transfers an active clinic license to a new Subscription ID, revoking the old key,
 * issuing a replacement ECDSA P-256 token, and recording transfer lineage.
 */
export async function transferClinicLicense(
    rawInput: TransferLicenseInput,
): Promise<TransferLicenseResult> {
    const guard = await requirePlatformAdmin()
    if (!guard.ok) {
        return { success: false, error: guard.error }
    }

    const parsed = transferLicenseSchema.safeParse(rawInput)
    if (!parsed.success) {
        return {
            success: false,
            error: parsed.error.issues[0]?.message || 'Check the license transfer fields',
        }
    }

    const privateKeyPem = normalizePemEnv(process.env.LICENSE_SIGNING_PRIVATE_KEY_PEM)
    if (!privateKeyPem) {
        return { success: false, error: 'License signing key is not configured on this server' }
    }

    const { serviceSupabase } = guard
    const input = parsed.data
    const nowIso = new Date().toISOString()

    let oldLicenseRow: {
        id: string
        clinic_id: string
        subscription_id: string | null
        installation_id: string
        key_id: string
        payload: unknown
        expires_at: string
        revoked_at: string | null
    } | null = null

    if (input.sourceMode === 'existing') {
        const { data, error } = await serviceSupabase
            .from('clinic_licenses')
            .select('id, clinic_id, subscription_id, installation_id, key_id, payload, expires_at, revoked_at')
            .eq('id', input.sourceLicenseId)
            .maybeSingle()

        if (error) {
            logPlatformAdminError('admin_transfer_lookup_failed', error.code)
            return { success: false, error: 'Unable to load source license record' }
        }
        oldLicenseRow = data
    } else {
        const token = input.sourceLicenseToken || ''
        const parsedToken = parseLicenseToken(token)
        if (!parsedToken.ok) {
            return { success: false, error: 'Existing license key format is invalid' }
        }
        const tokenPayloadObj =
            parsedToken.payloadRaw && typeof parsedToken.payloadRaw === 'object' && !Array.isArray(parsedToken.payloadRaw)
                ? (parsedToken.payloadRaw as Record<string, unknown>)
                : null
        const expectedInstId =
            typeof tokenPayloadObj?.installationId === 'string'
                ? tokenPayloadObj.installationId
                : ''

        let publicKeyPem: string
        try {
            publicKeyPem = resolvePublicKeyPem(privateKeyPem)
        } catch {
            return { success: false, error: 'Unable to derive license verification public key' }
        }

        const verified = verifyLocalLicense(token, expectedInstId, publicKeyPem, nowIso)
        if (!verified.ok) {
            const reasonMap: Record<typeof verified.reason, string> = {
                missing_key: 'License verification key is missing on this server',
                invalid_format: 'Existing license key format is invalid',
                invalid_signature: 'Existing license key signature is invalid',
                installation_mismatch: 'Existing license key Subscription ID is invalid',
                expired: 'Cannot transfer an expired license key',
                invalid_payload: 'Existing license key payload is invalid',
            }
            return { success: false, error: reasonMap[verified.reason] }
        }

        const { data, error } = await serviceSupabase
            .from('clinic_licenses')
            .select('id, clinic_id, subscription_id, installation_id, key_id, payload, expires_at, revoked_at')
            .eq('signature_b64', parsedToken.signatureB64Url)
            .maybeSingle()

        if (error) {
            logPlatformAdminError('admin_transfer_token_lookup_failed', error.code)
            return { success: false, error: 'Unable to verify license record in database' }
        }
        oldLicenseRow = data
    }

    if (!oldLicenseRow) {
        return { success: false, error: 'Active source license was not found' }
    }
    if (oldLicenseRow.revoked_at) {
        return { success: false, error: 'That license has already been revoked or transferred' }
    }

    const oldSubscriptionId = String(oldLicenseRow.installation_id)
    if (oldSubscriptionId.toUpperCase() === input.newSubscriptionId.toUpperCase()) {
        return {
            success: false,
            error: 'New Subscription ID must be different from the current Subscription ID',
        }
    }

    const clinicId = String(oldLicenseRow.clinic_id)
    const { data: conflictingSub, error: conflictError } = await serviceSupabase
        .from('clinic_subscriptions')
        .select('clinic_id')
        .eq('installation_id', input.newSubscriptionId)
        .maybeSingle()

    if (conflictError) {
        logPlatformAdminError('admin_transfer_conflict_check_failed', conflictError.code)
        return { success: false, error: 'Unable to verify new Subscription ID availability' }
    }
    if (conflictingSub && String(conflictingSub.clinic_id) !== clinicId) {
        return {
            success: false,
            error: 'New Subscription ID is already assigned to another clinic',
        }
    }

    const expiryCalc = computeTransferredExpiryIso({
        oldExpiresAt: String(oldLicenseRow.expires_at),
        policy: input.transferPolicy,
        nowIso,
    })
    if (!expiryCalc.ok) {
        return { success: false, error: expiryCalc.error }
    }

    const oldPayload =
        oldLicenseRow.payload && typeof oldLicenseRow.payload === 'object' && !Array.isArray(oldLicenseRow.payload)
            ? (oldLicenseRow.payload as Record<string, unknown>)
            : null
    const oldQuotas =
        oldPayload?.quotas && typeof oldPayload.quotas === 'object' && !Array.isArray(oldPayload.quotas)
            ? (oldPayload.quotas as Record<string, unknown>)
            : {}
    const planSlug = typeof oldPayload?.planSlug === 'string' && oldPayload.planSlug.trim()
        ? oldPayload.planSlug.trim()
        : 'starter-monthly'

    const keyId = process.env.LICENSE_KEY_ID?.trim() || DEFAULT_LICENSE_KEY_ID
    const newPayload: LicensePayload = {
        version: 1,
        keyId,
        clinicId,
        installationId: input.newSubscriptionId,
        planSlug,
        issuedAt: nowIso,
        expiresAt: expiryCalc.expiresAt,
        quotas: {
            maxProviders: Number(oldQuotas.maxProviders ?? 1),
            maxStaff: Number(oldQuotas.maxStaff ?? 5),
            maxLocations: Number(oldQuotas.maxLocations ?? 1),
            maxSpecialties: Number(oldQuotas.maxSpecialties ?? 3),
            maxTransfers: Number(oldQuotas.maxTransfers ?? 1),
        },
    }

    let signatureB64Url: string
    let licenseToken: string
    try {
        signatureB64Url = signLicensePayload(newPayload, privateKeyPem)
        licenseToken = formatLicenseToken(newPayload, signatureB64Url)
    } catch {
        logPlatformAdminError('admin_transfer_signing_failed')
        return { success: false, error: 'Failed to sign replacement license token' }
    }

    // Revoke old license with optimistic guard first so concurrent transfers cannot double-issue.
    const { data: revokedOld, error: revokeError } = await serviceSupabase
        .from('clinic_licenses')
        .update({
            revoked_at: nowIso,
            revoked_reason: `Transferred to ${input.newSubscriptionId}`,
        })
        .eq('id', oldLicenseRow.id)
        .is('revoked_at', null)
        .select('id')
        .maybeSingle()

    if (revokeError) {
        logPlatformAdminError('admin_transfer_revoke_old_failed', revokeError.code)
        return { success: false, error: 'Unable to revoke old license during transfer' }
    }
    if (!revokedOld) {
        return { success: false, error: 'Source license was already revoked or transferred' }
    }

    const { data: insertedLicense, error: insertError } = await serviceSupabase
        .from('clinic_licenses')
        .insert({
            clinic_id: clinicId,
            subscription_id: oldLicenseRow.subscription_id,
            order_id: null,
            installation_id: input.newSubscriptionId,
            key_id: keyId,
            payload: newPayload,
            signature_b64: signatureB64Url,
            issued_at: nowIso,
            expires_at: expiryCalc.expiresAt,
        })
        .select('id')
        .single()

    if (insertError || !insertedLicense) {
        // Best-effort rollback of old revocation so the clinic is not left stranded
        await serviceSupabase
            .from('clinic_licenses')
            .update({ revoked_at: null, revoked_reason: null })
            .eq('id', oldLicenseRow.id)
        logPlatformAdminError('admin_transfer_insert_new_failed', insertError?.code)
        return { success: false, error: 'Unable to issue replacement license record' }
    }

    const newLicenseId = String(insertedLicense.id)

    const { error: subUpdateError } = await serviceSupabase
        .from('clinic_subscriptions')
        .update({
            installation_id: input.newSubscriptionId,
            expires_at: expiryCalc.expiresAt,
            status: 'active',
            last_reminded_bucket: null,
        })
        .eq('clinic_id', clinicId)

    if (subUpdateError) {
        logPlatformAdminError('admin_transfer_sub_update_failed', subUpdateError.code)
    }

    const { data: clinicRow } = await serviceSupabase
        .from('clinics')
        .select('name')
        .eq('id', clinicId)
        .maybeSingle()

    const displayClinicName =
        input.clientDetails.clinicName ||
        (clinicRow?.name ? String(clinicRow.name) : 'Clinic')

    const clientMetadata = buildCompactClientMetadata(input.clientDetails, planSlug)
    await saveAdminLicenseRecord(serviceSupabase, {
        licenseId: newLicenseId,
        licenseType: 'transfer',
        clientMetadata,
        replacedLicenseId: String(oldLicenseRow.id),
        issuedByEmail: guard.email,
    })

    await logAuditEvent(serviceSupabase, {
        clinicId,
        actorUserId: guard.userId,
        action: 'update',
        resourceType: 'clinic_license_transfer',
        resourceId: newLicenseId,
        metadata: {
            actor_email: guard.email,
            key_id: keyId,
            replaced_license_id: String(oldLicenseRow.id),
            transfer_policy: input.transferPolicy,
        },
    })

    revalidatePath('/admin/subscriptions')
    revalidatePath('/settings/subscription')

    return {
        success: true,
        licenseId: newLicenseId,
        replacedLicenseId: String(oldLicenseRow.id),
        clinicId,
        clinicName: displayClinicName,
        oldSubscriptionId,
        subscriptionId: input.newSubscriptionId,
        planName: planSlug,
        licenseToken,
        expiresAt: expiryCalc.expiresAt,
        contactWhatsapp: input.clientDetails.phone || null,
    }
}
