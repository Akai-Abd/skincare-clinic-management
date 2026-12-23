'use server'

import { randomBytes } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { createClient as createSupabaseClient, type SupabaseClient } from '@supabase/supabase-js'
import { requireClinicContext } from '@/lib/auth/clinic-context'
import { getAuthUser } from '@/lib/supabase/server'
import { logAuditEvent } from '@/lib/audit'
import {
    createKeyringLicenseVerifier,
    createLocalLicenseVerifier,
    generateInstallationId,
    parseLicenseToken,
    type LicenseVerificationKeyEntry,
    type LicenseVerifier,
} from '@/lib/licensing/ecdsa-license'
import { isMissingRelationError } from '@/lib/auth/admin-query-helpers'
import {
    calculateOrderPricing,
    evaluateSubscriptionAccess,
    type CouponRule,
    type SubscriptionStatus,
} from '@/lib/licensing/subscription-policy'
import {
    activateLicenseKeySchema,
    createSubscriptionOrderSchema,
    maskUtrLast4,
    requestLicenseTransferSchema,
    submitOrderUtrSchema,
    validateCouponSchema,
    type ActivateLicenseKeyInput,
    type ClinicLicenseDTO,
    type ClinicSubscriptionDTO,
    type ClinicSubscriptionSummaryDTO,
    type CreateSubscriptionOrderInput,
    type RequestLicenseTransferInput,
    type SubmitOrderUtrInput,
    type SubscriptionBillingInterval,
    type SubscriptionOrderDTO,
    type SubscriptionOrderStatus,
    type SubscriptionPlanOptionDTO,
    type UpiConfigDTO,
} from '@/lib/licensing/subscription-schema'
import { buildWhatsAppLink, normalizeDialCode } from '@/lib/whatsapp'

const TRIAL_INIT_DAYS = 14
const ORDERS_LIMIT = 50
const LICENSES_LIMIT = 25
const DEFAULT_LICENSE_KEY_ID = 'dpro-key-1'

function getServiceSupabase(): SupabaseClient | null {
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

function logSubError(event: string, code?: string | null) {
    console.error(JSON.stringify({ level: 'error', event, code: code ?? null }))
}

function normalizePemEnv(raw: string | undefined): string {
    if (!raw) return ''
    return raw.trim().replace(/\\n/g, '\n')
}

function resolveLicenseVerifier():
    | { ok: true; verifier: LicenseVerifier }
    | { ok: false; error: string } {
    const mode = (process.env.LICENSE_VERIFIER_MODE || 'local').trim().toLowerCase()
    if (mode === 'ars') {
        return { ok: false, error: 'External ARS license verifier is not configured' }
    }
    if (mode !== 'local') {
        return { ok: false, error: 'License verification mode is not configured' }
    }
    const publicKeyPem = normalizePemEnv(process.env.LICENSE_SIGNING_PUBLIC_KEY_PEM)
    return { ok: true, verifier: createLocalLicenseVerifier(publicKeyPem) }
}

function isValidKeyStatus(value: unknown): value is 'active' | 'retiring' | 'retired' {
    return value === 'active' || value === 'retiring' || value === 'retired'
}

/**
 * Loads the DB `license_signing_keys` keyring (including explicitly `retired` entries
 * so env fallback can never resurrect a retired key_id), merges env
 * `LICENSE_SIGNING_PUBLIC_KEY_PEM` when its key_id is absent from DB, and returns a
 * rotation-aware verifier. Gracefully skips when the table is not yet migrated.
 */
async function resolveLicenseVerifierWithKeyring(
    serviceSupabase: SupabaseClient,
): Promise<{ ok: true; verifier: LicenseVerifier } | { ok: false; error: string }> {
    const base = resolveLicenseVerifier()
    if (!base.ok) {
        return base
    }

    const envPublicKeyPem = normalizePemEnv(process.env.LICENSE_SIGNING_PUBLIC_KEY_PEM)
    const envKeyId = process.env.LICENSE_KEY_ID?.trim() || DEFAULT_LICENSE_KEY_ID

    const keyring: LicenseVerificationKeyEntry[] = []
    const seenKeyIds = new Set<string>()
    let dbReadSucceeded = false

    try {
        const { data, error } = await serviceSupabase
            .from('license_signing_keys')
            .select('key_id, public_key_pem, status')
            .in('status', ['active', 'retiring', 'retired'])

        if (error) {
            if (!isMissingRelationError(error)) {
                logSubError('license_keyring_load_failed', error.code)
            }
        } else {
            dbReadSucceeded = true
            for (const row of data ?? []) {
                const keyId = typeof row.key_id === 'string' ? row.key_id.trim() : ''
                const publicKeyPem =
                    typeof row.public_key_pem === 'string' ? normalizePemEnv(row.public_key_pem) : ''
                const status = isValidKeyStatus(row.status) ? row.status : null
                if (!keyId || !status) continue
                seenKeyIds.add(keyId)
                keyring.push({
                    keyId,
                    publicKeyPem,
                    status,
                })
            }
        }
    } catch {
        logSubError('license_keyring_load_exception')
    }

    if (envPublicKeyPem && !seenKeyIds.has(envKeyId)) {
        keyring.push({
            keyId: envKeyId,
            publicKeyPem: envPublicKeyPem,
            status: 'active',
        })
    }

    if (keyring.length === 0 && !dbReadSucceeded) {
        return base
    }

    return { ok: true, verifier: createKeyringLicenseVerifier(keyring) }
}

function getUpiConfig(): UpiConfigDTO {
    const vpa = process.env.SAAS_UPI_VPA?.trim() || ''
    const payeeName = process.env.SAAS_UPI_PAYEE_NAME?.trim() || ''
    const supportWhatsApp = process.env.SAAS_SUPPORT_WHATSAPP?.trim() || ''
    return {
        configured: Boolean(vpa),
        ...(vpa ? { vpa } : {}),
        ...(payeeName ? { payeeName } : {}),
        ...(supportWhatsApp ? { supportWhatsApp } : {}),
    }
}

interface RawCouponRow {
    id: string
    code: string
    discount_type: string
    discount_value: number | string
    max_redemptions: number | null
    redemptions_count: number
    min_base_amount: number | string
    valid_from: string | null
    valid_until: string | null
    is_active: boolean
}

function evaluateCouponRow(
    row: RawCouponRow,
    nowMs: number,
    planBasePrice?: number,
):
    | { ok: true; publicRule: CouponRule; fullRule: CouponRule }
    | { ok: false; error: string } {
    if (!row.is_active) {
        return { ok: false, error: 'This coupon code is no longer active' }
    }

    if (row.valid_from) {
        const fromMs = Date.parse(row.valid_from)
        if (!Number.isFinite(fromMs) || nowMs < fromMs) {
            return { ok: false, error: 'This coupon code is not active yet' }
        }
    }

    if (row.valid_until) {
        const untilMs = Date.parse(row.valid_until)
        if (!Number.isFinite(untilMs) || nowMs > untilMs) {
            return { ok: false, error: 'This coupon code has expired' }
        }
    }

    if (row.max_redemptions !== null && row.redemptions_count >= row.max_redemptions) {
        return { ok: false, error: 'This coupon code has reached its redemption limit' }
    }

    const discountType = row.discount_type === 'flat' ? 'flat' : 'percent'
    const discountValue = Number(row.discount_value)
    const minBaseAmount = Number(row.min_base_amount ?? 0)

    if (!Number.isFinite(discountValue) || discountValue <= 0) {
        return { ok: false, error: 'This coupon code is invalid' }
    }

    if (planBasePrice !== undefined && Number.isFinite(minBaseAmount) && planBasePrice < minBaseAmount) {
        return { ok: false, error: 'This coupon code requires a higher plan amount' }
    }

    const publicRule: CouponRule = {
        discountType,
        discountValue,
        minBaseAmount: Number.isFinite(minBaseAmount) ? minBaseAmount : 0,
        validFrom: row.valid_from,
        validUntil: row.valid_until,
        isActive: true,
    }

    const fullRule: CouponRule = {
        ...publicRule,
        maxRedemptions: row.max_redemptions,
        redemptionsCount: row.redemptions_count,
    }

    return { ok: true, publicRule, fullRule }
}

function mapPlanRow(row: Record<string, unknown>): SubscriptionPlanOptionDTO {
    const rawInterval = row.billing_interval
    const billingInterval: SubscriptionBillingInterval =
        rawInterval === 'monthly' || rawInterval === 'half_yearly' || rawInterval === 'yearly'
            ? rawInterval
            : 'monthly'
    return {
        id: String(row.id),
        slug: String(row.slug),
        name: String(row.name),
        description: typeof row.description === 'string' ? row.description : '',
        billingInterval,
        durationDays: Number(row.duration_days),
        basePrice: Number(row.base_price),
        currency: typeof row.currency === 'string' ? row.currency : 'INR',
        gstPercent: Number(row.gst_percent),
        features: Array.isArray(row.features)
            ? row.features.filter((item): item is string => typeof item === 'string')
            : [],
        maxProviders: Number(row.max_providers),
        maxStaff: Number(row.max_staff),
        maxLocations: Number(row.max_locations),
        maxSpecialties: Number(row.max_specialties),
        maxTransfers: Number(row.max_transfers),
        isHighlighted: Boolean(row.is_highlighted),
    }
}

function generateOrderNumber(): string {
    const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '')
    const randomPart = randomBytes(3).toString('hex').toUpperCase()
    return `DPRO-ORD-${datePart}-${randomPart}`
}

/**
 * Validates a coupon code server-side using service_role without exposing internal redemption counts
 * or allowing client-side access to `subscription_coupons`.
 */
export async function validateCouponPublic(
    code: string,
    planSlug?: string,
): Promise<{ ok: true; code: string; coupon: CouponRule } | { ok: false; error: string }> {
    const parsed = validateCouponSchema.safeParse({ code, planSlug })
    if (!parsed.success) {
        return {
            ok: false,
            error: parsed.error.issues[0]?.message || 'Enter a valid coupon code',
        }
    }

    const serviceSupabase = getServiceSupabase()
    if (!serviceSupabase) {
        return { ok: false, error: 'Coupon validation is temporarily unavailable' }
    }

    let planBasePrice: number | undefined
    if (parsed.data.planSlug) {
        const { data: plan, error: planError } = await serviceSupabase
            .from('subscription_plans')
            .select('base_price')
            .eq('slug', parsed.data.planSlug)
            .eq('is_active', true)
            .maybeSingle()

        if (planError) {
            logSubError('coupon_plan_lookup_failed', planError.code)
            return { ok: false, error: 'Unable to validate coupon right now' }
        }
        if (!plan) {
            return { ok: false, error: 'Selected plan is unavailable' }
        }
        planBasePrice = Number(plan.base_price)
    }

    const { data: couponRow, error: couponError } = await serviceSupabase
        .from('subscription_coupons')
        .select(
            'id, code, discount_type, discount_value, max_redemptions, redemptions_count, min_base_amount, valid_from, valid_until, is_active',
        )
        .eq('code', parsed.data.code)
        .maybeSingle()

    if (couponError) {
        logSubError('coupon_lookup_failed', couponError.code)
        return { ok: false, error: 'Unable to validate coupon right now' }
    }

    if (!couponRow) {
        return { ok: false, error: 'Invalid coupon code' }
    }

    const evaluated = evaluateCouponRow(couponRow as RawCouponRow, Date.now(), planBasePrice)
    if (!evaluated.ok) {
        return evaluated
    }

    return {
        ok: true,
        code: String(couponRow.code),
        coupon: evaluated.publicRule,
    }
}

/**
 * Loads the active clinic's subscription state, active plans, order history, issued licenses,
 * and server-only UPI configuration status for `/settings/subscription`.
 */
export async function getClinicSubscriptionSummary(): Promise<
    | { success: true; data: ClinicSubscriptionSummaryDTO }
    | { success: false; error: string }
> {
    const guard = await requireClinicContext('clinic:manage')
    if (!guard.ok) {
        return { success: false, error: guard.error }
    }

    const serviceSupabase = getServiceSupabase()
    const readClient = serviceSupabase ?? guard.supabase

    const [user, subRes, plansRes, ordersRes, licensesRes] = await Promise.all([
        getAuthUser(),
        readClient
            .from('clinic_subscriptions')
            .select('id, plan_id, status, installation_id, started_at, expires_at')
            .eq('clinic_id', guard.ctx.clinicId)
            .maybeSingle(),
        readClient
            .from('subscription_plans')
            .select(
                'id, slug, name, description, billing_interval, duration_days, base_price, currency, gst_percent, features, max_providers, max_staff, max_locations, max_specialties, max_transfers, is_highlighted, sort_order',
            )
            .eq('is_active', true)
            .order('sort_order', { ascending: true }),
        readClient
            .from('subscription_orders')
            .select(
                'id, order_number, plan_id, contact_whatsapp, billing_name, billing_address, base_amount, discount_amount, taxable_amount, gst_percent, gst_amount, total_amount, currency, status, utr_number, utr_submitted_at, reviewed_at, rejection_reason, created_at',
            )
            .eq('clinic_id', guard.ctx.clinicId)
            .order('created_at', { ascending: false })
            .limit(ORDERS_LIMIT),
        readClient
            .from('clinic_licenses')
            .select('id, order_id, installation_id, key_id, payload, issued_at, expires_at, revoked_at, revoked_reason')
            .eq('clinic_id', guard.ctx.clinicId)
            .order('issued_at', { ascending: false })
            .limit(LICENSES_LIMIT),
    ])

    if (subRes.error || plansRes.error || ordersRes.error || licensesRes.error) {
        logSubError(
            'subscription_summary_load_failed',
            subRes.error?.code || plansRes.error?.code || ordersRes.error?.code || licensesRes.error?.code,
        )
        return { success: false, error: 'Unable to load subscription details right now' }
    }

    const plans = (plansRes.data ?? []).map((row) => mapPlanRow(row as Record<string, unknown>))
    const planById = new Map(plans.map((plan) => [plan.id, plan]))

    let subscription: ClinicSubscriptionDTO | null = null
    if (subRes.data) {
        const subPlan = planById.get(String(subRes.data.plan_id))
        subscription = {
            id: String(subRes.data.id),
            planId: String(subRes.data.plan_id),
            planSlug: subPlan?.slug ?? null,
            planName: subPlan?.name ?? null,
            status: subRes.data.status as SubscriptionStatus,
            installationId: String(subRes.data.installation_id),
            startedAt: String(subRes.data.started_at),
            expiresAt: String(subRes.data.expires_at),
        }
    }

    const access = evaluateSubscriptionAccess(
        subscription
            ? { status: subscription.status, expiresAt: subscription.expiresAt }
            : null,
    )

    const orders: SubscriptionOrderDTO[] = (ordersRes.data ?? []).map((row) => {
        const orderPlan = planById.get(String(row.plan_id))
        return {
            id: String(row.id),
            orderNumber: String(row.order_number),
            planId: String(row.plan_id),
            planSlug: orderPlan?.slug ?? null,
            planName: orderPlan?.name ?? null,
            planDurationDays: orderPlan?.durationDays ?? null,
            contactWhatsapp: row.contact_whatsapp ? String(row.contact_whatsapp) : null,
            billingName: typeof row.billing_name === 'string' ? row.billing_name : '',
            billingAddress: typeof row.billing_address === 'string' ? row.billing_address : '',
            baseAmount: Number(row.base_amount),
            discountAmount: Number(row.discount_amount),
            taxableAmount: Number(row.taxable_amount),
            gstPercent: Number(row.gst_percent),
            gstAmount: Number(row.gst_amount),
            totalAmount: Number(row.total_amount),
            currency: typeof row.currency === 'string' ? row.currency : 'INR',
            status: row.status as SubscriptionOrderStatus,
            utrNumber: row.utr_number ? String(row.utr_number) : null,
            utrSubmittedAt: row.utr_submitted_at ? String(row.utr_submitted_at) : null,
            reviewedAt: row.reviewed_at ? String(row.reviewed_at) : null,
            rejectionReason: row.rejection_reason ? String(row.rejection_reason) : null,
            createdAt: String(row.created_at),
        }
    })

    const licenses: ClinicLicenseDTO[] = (licensesRes.data ?? []).map((row) => {
        const payloadObj =
            row.payload && typeof row.payload === 'object' && !Array.isArray(row.payload)
                ? (row.payload as Record<string, unknown>)
                : null
        return {
            id: String(row.id),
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

    const accountHolderName =
        typeof user?.user_metadata?.full_name === 'string' && user.user_metadata.full_name.trim()
            ? user.user_metadata.full_name.trim()
            : null
    const accountEmail = user?.email ? String(user.email) : null

    return {
        success: true,
        data: {
            clinicName: guard.ctx.clinic.name,
            accountHolderName,
            accountEmail,
            subscription,
            access,
            plans,
            orders,
            licenses,
            upiConfig: getUpiConfig(),
        },
    }
}

/**
 * Creates a pending subscription order using strictly server-computed pricing and GST.
 * Initializes `clinic_subscriptions` with a generated `installation_id` if missing.
 */
export async function createSubscriptionOrder(raw: CreateSubscriptionOrderInput) {
    const guard = await requireClinicContext('clinic:manage')
    if (!guard.ok) {
        return { success: false as const, error: guard.error }
    }

    const parsed = createSubscriptionOrderSchema.safeParse(raw)
    if (!parsed.success) {
        return {
            success: false as const,
            error: parsed.error.issues[0]?.message || 'Invalid subscription order details',
        }
    }

    const serviceSupabase = getServiceSupabase()
    if (!serviceSupabase) {
        return { success: false as const, error: 'Subscription ordering is temporarily unavailable' }
    }

    const { data: plan, error: planError } = await serviceSupabase
        .from('subscription_plans')
        .select('id, slug, name, duration_days, base_price, gst_percent, currency, is_active')
        .eq('slug', parsed.data.planSlug)
        .eq('is_active', true)
        .maybeSingle()

    if (planError) {
        logSubError('order_plan_lookup_failed', planError.code)
        return { success: false as const, error: 'Unable to load the selected plan' }
    }
    if (!plan) {
        return { success: false as const, error: 'Selected subscription plan is not available' }
    }

    const basePrice = Number(plan.base_price)
    const gstPercent = Number(plan.gst_percent)
    const nowIso = new Date().toISOString()
    const nowMs = Date.parse(nowIso)

    let couponId: string | null = null
    let appliedCoupon: CouponRule | null = null

    if (parsed.data.couponCode) {
        const { data: couponRow, error: couponError } = await serviceSupabase
            .from('subscription_coupons')
            .select(
                'id, code, discount_type, discount_value, max_redemptions, redemptions_count, min_base_amount, valid_from, valid_until, is_active',
            )
            .eq('code', parsed.data.couponCode)
            .maybeSingle()

        if (couponError) {
            logSubError('order_coupon_lookup_failed', couponError.code)
            return { success: false as const, error: 'Unable to validate coupon code' }
        }
        if (!couponRow) {
            return { success: false as const, error: 'Invalid coupon code' }
        }

        const evaluated = evaluateCouponRow(couponRow as RawCouponRow, nowMs, basePrice)
        if (!evaluated.ok) {
            return { success: false as const, error: evaluated.error }
        }
        couponId = String(couponRow.id)
        appliedCoupon = evaluated.fullRule
    }

    const pricing = calculateOrderPricing(basePrice, gstPercent, appliedCoupon, nowIso)

    // Ensure clinic has a clinic_subscriptions row with an installation_id (never overwrite existing rows)
    const { data: existingSub, error: subCheckError } = await serviceSupabase
        .from('clinic_subscriptions')
        .select('id, installation_id')
        .eq('clinic_id', guard.ctx.clinicId)
        .maybeSingle()

    if (subCheckError) {
        logSubError('order_sub_lookup_failed', subCheckError.code)
        return { success: false as const, error: 'Unable to initialize hospital subscription' }
    }

    let installationId = existingSub?.installation_id ? String(existingSub.installation_id) : ''

    if (!installationId) {
        const generatedId = generateInstallationId()
        const trialExpiresAt = new Date(nowMs + TRIAL_INIT_DAYS * 86_400_000).toISOString()
        const { error: initError } = await serviceSupabase
            .from('clinic_subscriptions')
            .insert({
                clinic_id: guard.ctx.clinicId,
                plan_id: plan.id,
                status: 'trial',
                installation_id: generatedId,
                started_at: nowIso,
                expires_at: trialExpiresAt,
            })

        if (initError && initError.code !== '23505') {
            logSubError('order_sub_init_failed', initError.code)
            return { success: false as const, error: 'Unable to initialize hospital Subscription ID' }
        }

        if (initError?.code === '23505') {
            const { data: refetched, error: refetchError } = await serviceSupabase
                .from('clinic_subscriptions')
                .select('installation_id')
                .eq('clinic_id', guard.ctx.clinicId)
                .maybeSingle()
            if (refetchError || !refetched?.installation_id) {
                logSubError('order_sub_refetch_failed', refetchError?.code)
                return {
                    success: false as const,
                    error: 'Failed to initialize hospital subscription. Please retry.',
                }
            }
            installationId = String(refetched.installation_id)
        } else {
            installationId = generatedId
        }
    }

    const defaultDial = normalizeDialCode(guard.ctx.clinic.default_dial_code || '91') || '91'
    const contactDigits = parsed.data.contactWhatsapp.replace(/\D/g, '')
    const normalizedWhatsapp =
        contactDigits.length === 10 ? `+${defaultDial}${contactDigits}` : `+${contactDigits}`

    const orderNumber = generateOrderNumber()
    const { data: insertedOrder, error: insertError } = await serviceSupabase
        .from('subscription_orders')
        .insert({
            clinic_id: guard.ctx.clinicId,
            plan_id: plan.id,
            coupon_id: couponId,
            order_number: orderNumber,
            created_by: guard.ctx.userId,
            contact_whatsapp: normalizedWhatsapp,
            billing_name: parsed.data.billingName,
            billing_address: parsed.data.billingAddress,
            base_amount: pricing.baseAmount,
            discount_amount: pricing.discountAmount,
            taxable_amount: pricing.taxableAmount,
            gst_percent: gstPercent,
            gst_amount: pricing.gstAmount,
            total_amount: pricing.totalAmount,
            currency: typeof plan.currency === 'string' ? plan.currency : 'INR',
            status: 'pending_payment',
        })
        .select('id, order_number, total_amount, currency, status')
        .single()

    if (insertError || !insertedOrder) {
        logSubError('subscription_order_create_failed', insertError?.code)
        return { success: false as const, error: 'Failed to create subscription order' }
    }

    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'create',
        resourceType: 'subscription_order',
        resourceId: String(insertedOrder.id),
        metadata: {
            order_number: orderNumber,
            plan_slug: String(plan.slug),
            has_coupon: Boolean(couponId),
            total_amount: pricing.totalAmount,
            currency: typeof plan.currency === 'string' ? plan.currency : 'INR',
        },
    })

    revalidatePath('/settings/subscription')

    return {
        success: true as const,
        orderId: String(insertedOrder.id),
        orderNumber: String(insertedOrder.order_number),
        totalAmount: Number(insertedOrder.total_amount),
        baseAmount: pricing.baseAmount,
        discountAmount: pricing.discountAmount,
        gstAmount: pricing.gstAmount,
        gstPercent,
        currency: typeof plan.currency === 'string' ? plan.currency : 'INR',
        planName: String(plan.name),
        durationDays: Number(plan.duration_days),
        couponCode: couponId ? (parsed.data.couponCode ?? null) : null,
        contactWhatsapp: normalizedWhatsapp,
        billingName: parsed.data.billingName,
        billingAddress: parsed.data.billingAddress,
        installationId,
        subscriptionId: installationId,
    }
}

/**
 * Submits a normalized UTR reference for a clinic-owned `pending_payment` subscription order.
 * Duplicate UTRs are rejected by the partial unique index and mapped to a sanitized message.
 */
export async function submitOrderUtr(raw: SubmitOrderUtrInput) {
    const guard = await requireClinicContext('clinic:manage')
    if (!guard.ok) {
        return { success: false as const, error: guard.error }
    }

    const parsed = submitOrderUtrSchema.safeParse(raw)
    if (!parsed.success) {
        return {
            success: false as const,
            error: parsed.error.issues[0]?.message || 'Enter a valid UTR number',
        }
    }

    const serviceSupabase = getServiceSupabase()
    if (!serviceSupabase) {
        return { success: false as const, error: 'UTR submission is temporarily unavailable' }
    }

    const { data: order, error: lookupError } = await serviceSupabase
        .from('subscription_orders')
        .select('id, order_number, status')
        .eq('id', parsed.data.orderId)
        .eq('clinic_id', guard.ctx.clinicId)
        .maybeSingle()

    if (lookupError) {
        logSubError('utr_order_lookup_failed', lookupError.code)
        return { success: false as const, error: 'Unable to verify subscription order' }
    }
    if (!order) {
        return { success: false as const, error: 'Subscription order not found' }
    }
    if (order.status !== 'pending_payment') {
        return { success: false as const, error: 'UTR can only be submitted for orders awaiting payment' }
    }

    const nowIso = new Date().toISOString()
    const { data: updated, error: updateError } = await serviceSupabase
        .from('subscription_orders')
        .update({
            utr_number: parsed.data.utrNumber,
            utr_submitted_at: nowIso,
            status: 'utr_submitted',
        })
        .eq('id', parsed.data.orderId)
        .eq('clinic_id', guard.ctx.clinicId)
        .eq('status', 'pending_payment')
        .select('id, order_number, status')
        .maybeSingle()

    if (updateError) {
        if (updateError.code === '23505') {
            return { success: false as const, error: 'This UTR has already been submitted' }
        }
        logSubError('utr_submit_failed', updateError.code)
        return { success: false as const, error: 'Failed to submit UTR reference' }
    }
    if (!updated) {
        return { success: false as const, error: 'Order status changed before UTR could be saved' }
    }

    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'update',
        resourceType: 'subscription_order',
        resourceId: String(updated.id),
        metadata: {
            order_number: String(updated.order_number),
            status: 'utr_submitted',
            utr_last4: maskUtrLast4(parsed.data.utrNumber),
        },
    })

    revalidatePath('/settings/subscription')

    return {
        success: true as const,
        orderId: String(updated.id),
        status: 'utr_submitted' as const,
    }
}

/**
 * Verifies and activates an ECDSA-signed license token scoped strictly to the active clinic
 * and its persisted `installation_id`. Rejects forged, expired, mismatched, and revoked keys.
 */
export async function activateLicenseKey(raw: ActivateLicenseKeyInput) {
    const guard = await requireClinicContext('clinic:manage')
    if (!guard.ok) {
        return { success: false as const, error: guard.error }
    }

    const parsed = activateLicenseKeySchema.safeParse(raw)
    if (!parsed.success) {
        return {
            success: false as const,
            error: parsed.error.issues[0]?.message || 'Enter a valid license key',
        }
    }

    const baseVerifierResolution = resolveLicenseVerifier()
    if (!baseVerifierResolution.ok) {
        return { success: false as const, error: baseVerifierResolution.error }
    }

    const serviceSupabase = getServiceSupabase()
    if (!serviceSupabase) {
        return { success: false as const, error: 'License activation is temporarily unavailable' }
    }

    const verifierResolution = await resolveLicenseVerifierWithKeyring(serviceSupabase)
    if (!verifierResolution.ok) {
        return { success: false as const, error: verifierResolution.error }
    }

    const { data: subscription, error: subError } = await serviceSupabase
        .from('clinic_subscriptions')
        .select('id, plan_id, installation_id, status, expires_at')
        .eq('clinic_id', guard.ctx.clinicId)
        .maybeSingle()

    if (subError) {
        logSubError('license_sub_lookup_failed', subError.code)
        return { success: false as const, error: 'Unable to load hospital installation details' }
    }
    if (!subscription?.installation_id) {
        return {
            success: false as const,
            error: 'No Subscription ID found yet. Create a subscription order or contact support first.',
        }
    }
    if (subscription.status === 'suspended') {
        return {
            success: false as const,
            error: 'This subscription is suspended. Please contact support to reactivate.',
        }
    }

    const expectedInstallationId = String(subscription.installation_id)
    const result = await verifierResolution.verifier.verify(
        parsed.data.licenseKey,
        expectedInstallationId,
    )

    if (!result.ok) {
        const messageByReason = {
            missing_key: 'License verification is not configured on this server',
            invalid_format: 'Invalid license key format',
            invalid_signature: 'License key signature verification failed',
            installation_mismatch: 'This license key does not match this hospital Subscription ID',
            expired: 'This license key has expired',
            invalid_payload: 'Invalid license key payload',
        } as const
        return { success: false as const, error: messageByReason[result.reason] }
    }

    if (result.payload.clinicId !== guard.ctx.clinicId) {
        return {
            success: false as const,
            error: 'This license key belongs to a different hospital account',
        }
    }

    if (result.payload.installationId.trim().toLowerCase() !== expectedInstallationId.trim().toLowerCase()) {
        return {
            success: false as const,
            error: 'This license key does not match this hospital Subscription ID',
        }
    }

    const parsedToken = parseLicenseToken(parsed.data.licenseKey)
    if (parsedToken.ok) {
        const { data: revokedMatch, error: revokedError } = await serviceSupabase
            .from('clinic_licenses')
            .select('id')
            .eq('clinic_id', guard.ctx.clinicId)
            .eq('signature_b64', parsedToken.signatureB64Url)
            .not('revoked_at', 'is', null)
            .maybeSingle()

        if (revokedError) {
            logSubError('license_revocation_check_failed', revokedError.code)
            return { success: false as const, error: 'Unable to verify license revocation status' }
        }
        if (revokedMatch) {
            return { success: false as const, error: 'This license key has been revoked' }
        }
    }

    const existingExpiresMs = subscription.expires_at ? Date.parse(String(subscription.expires_at)) : Number.NaN
    const newExpiresMs = Date.parse(result.payload.expiresAt)
    if (
        Number.isFinite(existingExpiresMs) &&
        Number.isFinite(newExpiresMs) &&
        newExpiresMs < existingExpiresMs
    ) {
        return {
            success: false as const,
            error: 'A newer active license is already applied for this hospital.',
        }
    }

    const { data: planMatch, error: planMatchError } = await serviceSupabase
        .from('subscription_plans')
        .select('id')
        .eq('slug', result.payload.planSlug)
        .maybeSingle()

    if (planMatchError) {
        logSubError('license_plan_lookup_failed', planMatchError.code)
        return { success: false as const, error: 'Unable to resolve subscription plan for this license' }
    }
    if (!planMatch?.id) {
        return { success: false as const, error: 'Subscription plan for this license was not found' }
    }
    const nextPlanId = String(planMatch.id)

    const { data: updatedSub, error: updateError } = await serviceSupabase
        .from('clinic_subscriptions')
        .update({
            plan_id: nextPlanId,
            status: 'active',
            expires_at: result.payload.expiresAt,
            last_reminded_bucket: null,
            last_reminded_at: null,
        })
        .eq('clinic_id', guard.ctx.clinicId)
        .neq('status', 'suspended')
        .or(`expires_at.is.null,expires_at.lte.${result.payload.expiresAt}`)
        .select('id')
        .maybeSingle()

    if (updateError) {
        logSubError('license_activate_update_failed', updateError.code)
        return { success: false as const, error: 'Failed to activate license key' }
    }
    if (!updatedSub) {
        return {
            success: false as const,
            error: 'Unable to activate license: subscription is suspended or a newer license is already active.',
        }
    }

    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'update',
        resourceType: 'clinic_license_activation',
        resourceId: String(subscription.id),
        metadata: {
            key_id: result.payload.keyId,
            plan_slug: result.payload.planSlug,
            expires_at: result.payload.expiresAt,
        },
    })

    revalidatePath('/settings/subscription')
    revalidatePath('/dashboard')

    return {
        success: true as const,
        planSlug: result.payload.planSlug,
        expiresAt: result.payload.expiresAt,
    }
}

/**
 * Records an audited license transfer / deactivation request and returns a safe support reference
 * with an optional WhatsApp click-to-chat deep link when `SAAS_SUPPORT_WHATSAPP` is configured.
 */
export async function requestLicenseTransfer(raw: RequestLicenseTransferInput) {
    const guard = await requireClinicContext('clinic:manage')
    if (!guard.ok) {
        return { success: false as const, error: guard.error }
    }

    const parsed = requestLicenseTransferSchema.safeParse(raw)
    if (!parsed.success) {
        return {
            success: false as const,
            error: parsed.error.issues[0]?.message || 'Enter a valid transfer reason',
        }
    }

    let installationId = 'Not initialized'
    const serviceSupabase = getServiceSupabase()
    const readClient = serviceSupabase ?? guard.supabase
    const { data: sub } = await readClient
        .from('clinic_subscriptions')
        .select('installation_id')
        .eq('clinic_id', guard.ctx.clinicId)
        .maybeSingle()
    if (sub?.installation_id) {
        installationId = String(sub.installation_id)
    }

    const referenceCode = `DPRO-TRF-${randomBytes(3).toString('hex').toUpperCase()}`

    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'update',
        resourceType: 'license_transfer_request',
        resourceId: guard.ctx.clinicId,
        metadata: {
            reference_code: referenceCode,
            installation_id: installationId,
            reason_length: parsed.data.reason.length,
        },
    })

    const message = [
        `License Transfer Request (${referenceCode})`,
        `Hospital: ${guard.ctx.clinic.name}`,
        `Subscription ID: ${installationId}`,
        `Reason: ${parsed.data.reason}`,
    ].join('\n')

    const supportWhatsApp = process.env.SAAS_SUPPORT_WHATSAPP?.trim() || ''
    const whatsappUrl = supportWhatsApp ? buildWhatsAppLink(supportWhatsApp, message) : ''

    return {
        success: true as const,
        referenceCode,
        message,
        whatsappUrl: whatsappUrl || null,
    }
}
