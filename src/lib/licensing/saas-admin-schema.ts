import { z } from 'zod'
import { evaluateSubscriptionAccess } from './subscription-policy.ts'

const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const COUPON_CODE_REGEX = /^[A-Z0-9_-]+$/
const KEY_ID_REGEX = /^[A-Za-z0-9._-]+$/
const DAY_MS = 86_400_000

export type ClinicSubscriptionStatusValue =
    | 'trial'
    | 'active'
    | 'grace_read_only'
    | 'expired'
    | 'suspended'

export const CLINIC_SUBSCRIPTION_STATUSES: readonly ClinicSubscriptionStatusValue[] = [
    'trial',
    'active',
    'grace_read_only',
    'expired',
    'suspended',
] as const

export function buildSafeAdminNextPath(rawNext: string | null | undefined): string {
    if (typeof rawNext !== 'string') return '/admin'
    const trimmed = rawNext.trim()
    if (!trimmed) return '/admin'
    if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) {
        return '/admin'
    }
    const pathOnly = trimmed.split('?')[0]?.split('#')[0] ?? ''
    if (pathOnly !== '/admin' && !pathOnly.startsWith('/admin/')) {
        return '/admin'
    }
    if (pathOnly === '/admin/login' || pathOnly.startsWith('/admin/login/')) {
        return '/admin'
    }
    return trimmed
}

export const adminPlanInputSchema = z.object({
    id: z.string().trim().uuid().optional(),
    slug: z
        .string()
        .trim()
        .toLowerCase()
        .min(2, 'Slug must be at least 2 characters')
        .max(64, 'Slug must be 64 characters or fewer')
        .regex(SLUG_REGEX, 'Slug must use lowercase letters, numbers, and hyphens'),
    name: z.string().trim().min(2, 'Plan name is required').max(100),
    description: z.string().trim().max(500).default(''),
    billingInterval: z.enum(['monthly', 'half_yearly', 'yearly']),
    durationDays: z.number().int().min(1, 'Duration must be at least 1 day').max(3650),
    basePrice: z.number().finite().min(0, 'Base price cannot be negative').max(10_000_000),
    currency: z
        .string()
        .trim()
        .toUpperCase()
        .length(3, 'Use a 3-letter currency code')
        .default('INR'),
    gstPercent: z.number().finite().min(0).max(100, 'GST cannot exceed 100%').default(18),
    features: z.array(z.string().trim().min(1).max(200)).max(30).default([]),
    maxProviders: z.number().int().min(1).max(10_000),
    maxStaff: z.number().int().min(1).max(50_000),
    maxLocations: z.number().int().min(1).max(1_000),
    maxSpecialties: z.number().int().min(1).max(200),
    maxTransfers: z.number().int().min(0).max(1_000).default(1),
    isHighlighted: z.boolean().default(false),
    isActive: z.boolean().default(true),
    sortOrder: z.number().int().min(0).max(10_000).default(0),
})

export type AdminPlanInput = z.infer<typeof adminPlanInputSchema>

const optionalIsoDateSchema = z
    .string()
    .trim()
    .refine((value) => !Number.isNaN(Date.parse(value)), 'Invalid date/time')
    .nullable()
    .optional()

export const adminCouponInputSchema = z
    .object({
        id: z.string().trim().uuid().optional(),
        code: z
            .string()
            .trim()
            .toUpperCase()
            .min(2, 'Coupon code must be at least 2 characters')
            .max(40, 'Coupon code must be 40 characters or fewer')
            .regex(COUPON_CODE_REGEX, 'Use letters, numbers, hyphens, or underscores'),
        discountType: z.enum(['percent', 'flat']),
        discountValue: z.number().finite().positive('Discount value must be greater than 0').max(10_000_000),
        maxRedemptions: z.number().int().positive().max(1_000_000).nullable().optional(),
        minBaseAmount: z.number().finite().min(0).max(10_000_000).default(0),
        validFrom: optionalIsoDateSchema,
        validUntil: optionalIsoDateSchema,
        isActive: z.boolean().default(true),
    })
    .superRefine((value, ctx) => {
        if (value.discountType === 'percent' && value.discountValue > 100) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['discountValue'],
                message: 'Percentage discount cannot exceed 100%',
            })
        }
        if (value.validFrom && value.validUntil) {
            const fromMs = Date.parse(value.validFrom)
            const untilMs = Date.parse(value.validUntil)
            if (untilMs < fromMs) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ['validUntil'],
                    message: 'Expiry date must be on or after start date',
                })
            }
        }
    })

export type AdminCouponInput = z.infer<typeof adminCouponInputSchema>

export const extendClinicSubscriptionSchema = z.object({
    clinicId: z.string().trim().uuid('Invalid hospital ID'),
    planId: z.string().trim().uuid('Invalid plan ID'),
    addDays: z.number().int().min(1, 'Add at least 1 day').max(3650, 'Maximum 3650 days'),
    status: z.enum(['trial', 'active']).optional(),
    reason: z.string().trim().min(3, 'Reason must be at least 3 characters').max(500),
})

export type ExtendClinicSubscriptionInput = z.infer<typeof extendClinicSubscriptionSchema>

export const updateClinicSubscriptionStatusSchema = z.object({
    clinicId: z.string().trim().uuid('Invalid hospital ID'),
    status: z.enum(['trial', 'active', 'grace_read_only', 'expired', 'suspended']),
    reason: z.string().trim().min(3, 'Reason must be at least 3 characters').max(500),
})

export type UpdateClinicSubscriptionStatusInput = z.infer<
    typeof updateClinicSubscriptionStatusSchema
>

export const adminClinicNoteSchema = z.object({
    clinicId: z.string().trim().uuid('Invalid hospital ID'),
    note: z.string().trim().min(1, 'Note cannot be empty').max(2000, 'Note must be 2000 characters or fewer'),
    tags: z.array(z.string().trim().min(1, 'Tag cannot be empty').max(40, 'Tag must be 40 characters or fewer')).max(20).default([]),
})

export type AdminClinicNoteInput = z.infer<typeof adminClinicNoteSchema>

export const adminClinicTagsSchema = z.object({
    noteId: z.string().trim().uuid('Invalid note ID').optional(),
    clinicId: z.string().trim().uuid('Invalid hospital ID'),
    tags: z
        .array(z.string().trim().min(1, 'Tag cannot be empty').max(40, 'Tag must be 40 characters or fewer'))
        .max(20, 'Maximum 20 tags allowed'),
})

export type AdminClinicTagsInput = z.infer<typeof adminClinicTagsSchema>

export const adminOffboardClinicSchema = z.object({
    clinicId: z.string().trim().uuid('Invalid hospital ID'),
    confirmSlug: z.string().trim().min(1, 'Confirmation slug is required').max(120),
    allowWithPatients: z.boolean().default(false),
    reason: z.string().trim().min(5, 'Reason must be at least 5 characters').max(500),
})

export type AdminOffboardClinicInput = z.infer<typeof adminOffboardClinicSchema>

export const platformAdminRoleSchema = z.enum(['super_admin', 'billing_desk', 'support'])

export const upsertPlatformAdminSchema = z.object({
    id: z.string().trim().uuid('Invalid admin ID').optional(),
    email: z.string().trim().toLowerCase().email('Enter a valid email address').max(254),
    role: platformAdminRoleSchema,
    requireAal2: z.boolean().default(false),
    isActive: z.boolean().default(true),
    notes: z.string().trim().max(500).optional().default(''),
})

export type UpsertPlatformAdminInput = z.infer<typeof upsertPlatformAdminSchema>

export const registerPublicKeySchema = z.object({
    keyId: z
        .string()
        .trim()
        .min(2, 'Key ID must be at least 2 characters')
        .max(80, 'Key ID must be 80 characters or fewer')
        .regex(KEY_ID_REGEX, 'Use letters, numbers, dots, underscores, or hyphens'),
    publicKeyPem: z
        .string()
        .trim()
        .min(64, 'Public key PEM is required')
        .max(4096, 'Public key PEM is too long')
        .refine(
            (value) =>
                value.includes('-----BEGIN PUBLIC KEY-----') &&
                value.includes('-----END PUBLIC KEY-----'),
            'Provide a valid PEM-encoded SPKI public key',
        )
        .refine(
            (value) => !/private\s+key/i.test(value),
            'Private keys are not allowed; provide a public key PEM only',
        ),
    label: z.string().trim().max(120).optional().default(''),
})

export type RegisterPublicKeyInput = z.infer<typeof registerPublicKeySchema>

export const updateKeyStatusSchema = z.object({
    keyId: z
        .string()
        .trim()
        .min(2, 'Key ID must be at least 2 characters')
        .max(80, 'Key ID must be 80 characters or fewer')
        .regex(KEY_ID_REGEX, 'Invalid key ID'),
    status: z.enum(['active', 'retiring', 'retired']),
})

export type UpdateKeyStatusInput = z.infer<typeof updateKeyStatusSchema>

export const adminPaginationSchema = z.object({
    page: z.number().int().min(1).default(1),
    pageSize: z.number().int().min(1).max(100).default(25),
})

export type AdminPaginationInput = z.infer<typeof adminPaginationSchema>

export const adminAuditFilterSchema = z
    .object({
        page: z.number().int().min(1).default(1),
        pageSize: z.number().int().min(1).max(100).default(25),
        search: z.string().trim().max(120).optional(),
        action: z.string().trim().max(120).optional(),
        resourceType: z.string().trim().max(80).optional(),
        clinicId: z.string().trim().uuid('Invalid hospital ID').optional(),
        dateFrom: optionalIsoDateSchema,
        dateTo: optionalIsoDateSchema,
    })
    .superRefine((value, ctx) => {
        if (value.dateFrom && value.dateTo) {
            if (Date.parse(value.dateTo) < Date.parse(value.dateFrom)) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ['dateTo'],
                    message: 'End date must be on or after start date',
                })
            }
        }
    })

export type AdminAuditFilterInput = z.infer<typeof adminAuditFilterSchema>

const SUBSCRIPTION_STATUS_SET = new Set<string>(CLINIC_SUBSCRIPTION_STATUSES)

function roundCurrency(value: number): number {
    return Math.round((value + Number.EPSILON) * 100) / 100
}

function normalizeCurrencyCode(raw: string | null | undefined): string {
    const normalized = typeof raw === 'string' ? raw.trim().toUpperCase() : ''
    return normalized.length === 3 ? normalized : 'INR'
}

/**
 * Computes the effective subscription status using the shared 7-day grace period
 * rule from `subscription-policy.ts`. Returns `null` when status is missing or invalid.
 */
export function getEffectiveSubscriptionStatus(
    status: string | null,
    expiresAt: string | null,
    nowMs: number,
): ClinicSubscriptionStatusValue | null {
    if (!status || !SUBSCRIPTION_STATUS_SET.has(status)) {
        return null
    }
    const typedStatus = status as ClinicSubscriptionStatusValue
    if (!Number.isFinite(nowMs)) {
        return typedStatus
    }
    const normalizedExpiresAt =
        typeof expiresAt === 'string' && expiresAt.trim().length > 0 ? expiresAt : null
    return evaluateSubscriptionAccess(
        { status: typedStatus, expiresAt: normalizedExpiresAt },
        new Date(nowMs).toISOString(),
    ).state
}

/**
 * Returns true when a stored subscription status differs from its effective
 * time-evaluated status (e.g. stored `active` past expiry or past grace window).
 */
export function isSubscriptionStatusDrifted(
    storedStatus: string | null,
    expiresAt: string | null,
    nowMs: number,
): boolean {
    if (!storedStatus) {
        return false
    }
    const effective = getEffectiveSubscriptionStatus(storedStatus, expiresAt, nowMs)
    return effective !== null && effective !== storedStatus
}

export interface AdminCurrencyRevenueMetric {
    currency: string
    baseAmount: number
    gstAmount: number
    totalAmount: number
    orderCount: number
}

export interface AdminCurrencyMrrMetric {
    currency: string
    estimatedMrrBase: number
    estimatedArrBase: number
}

export interface AdminOverviewMetricsInput {
    now: Date
    totalClinics: number
    subscriptions: ReadonlyArray<{
        status: string
        expiresAt: string | null
        basePrice: number
        durationDays: number
        currency?: string | null
    }>
    orders: ReadonlyArray<{
        status: string
        totalAmount: number
        reviewedAt: string | null
        taxableAmount?: number | null
        gstAmount?: number | null
        currency?: string | null
    }>
    activeLicensesCount: number
}

export interface AdminOverviewMetrics {
    totalClinics: number
    noSubscriptionCount: number
    activeCount: number
    trialCount: number
    graceCount: number
    expiredCount: number
    suspendedCount: number
    statusDriftCount: number
    expiringIn7DaysCount: number
    expiringIn14DaysCount: number
    pendingOrdersCount: number
    activeLicensesCount: number
    revenueThisMonth: number
    revenueThisMonthBase: number
    revenueThisMonthGst: number
    estimatedMrr: number
    revenueByCurrency: AdminCurrencyRevenueMetric[]
    mrrByCurrency: AdminCurrencyMrrMetric[]
}

export function computeAdminOverviewMetrics(
    input: AdminOverviewMetricsInput,
): AdminOverviewMetrics {
    const nowMs = input.now.getTime()
    const sevenDaysMs = nowMs + 7 * DAY_MS
    const fourteenDaysMs = nowMs + 14 * DAY_MS
    const monthYear = input.now.getUTCFullYear()
    const monthIndex = input.now.getUTCMonth()

    let activeCount = 0
    let trialCount = 0
    let graceCount = 0
    let expiredCount = 0
    let suspendedCount = 0
    let statusDriftCount = 0
    let expiringIn7DaysCount = 0
    let expiringIn14DaysCount = 0
    let estimatedMrr = 0
    const mrrRawByCurrency = new Map<string, number>()

    for (const sub of input.subscriptions) {
        const effectiveStatus = getEffectiveSubscriptionStatus(sub.status, sub.expiresAt, nowMs)
        if (effectiveStatus !== null && effectiveStatus !== sub.status) {
            statusDriftCount += 1
        }

        if (effectiveStatus === 'active') {
            activeCount += 1
            if (sub.durationDays > 0 && Number.isFinite(sub.basePrice) && sub.basePrice >= 0) {
                const subMrr = (sub.basePrice * 30) / sub.durationDays
                estimatedMrr += subMrr
                const currency = normalizeCurrencyCode(sub.currency)
                mrrRawByCurrency.set(currency, (mrrRawByCurrency.get(currency) ?? 0) + subMrr)
            }
        } else if (effectiveStatus === 'trial') {
            trialCount += 1
        } else if (effectiveStatus === 'grace_read_only') {
            graceCount += 1
        } else if (effectiveStatus === 'expired') {
            expiredCount += 1
        } else if (effectiveStatus === 'suspended') {
            suspendedCount += 1
        }

        if ((effectiveStatus === 'active' || effectiveStatus === 'trial') && sub.expiresAt) {
            const expMs = Date.parse(sub.expiresAt)
            if (!Number.isNaN(expMs) && expMs >= nowMs) {
                if (expMs <= sevenDaysMs) {
                    expiringIn7DaysCount += 1
                }
                if (expMs <= fourteenDaysMs) {
                    expiringIn14DaysCount += 1
                }
            }
        }
    }

    let pendingOrdersCount = 0
    let revenueThisMonth = 0
    let revenueThisMonthBase = 0
    let revenueThisMonthGst = 0
    const revenueAccumulator = new Map<
        string,
        { baseAmount: number; gstAmount: number; totalAmount: number; orderCount: number }
    >()

    for (const order of input.orders) {
        if (order.status === 'utr_submitted') {
            pendingOrdersCount += 1
        }
        if (order.status === 'approved' && order.reviewedAt) {
            const reviewedDate = new Date(order.reviewedAt)
            if (
                !Number.isNaN(reviewedDate.getTime()) &&
                reviewedDate.getUTCFullYear() === monthYear &&
                reviewedDate.getUTCMonth() === monthIndex
            ) {
                const total = Number.isFinite(order.totalAmount) ? order.totalAmount : 0
                const hasTaxable =
                    typeof order.taxableAmount === 'number' && Number.isFinite(order.taxableAmount)
                const hasGst =
                    typeof order.gstAmount === 'number' && Number.isFinite(order.gstAmount)

                let base: number
                let gst: number
                if (hasTaxable) {
                    base = order.taxableAmount as number
                    gst = hasGst ? (order.gstAmount as number) : Math.max(0, total - base)
                } else if (hasGst) {
                    gst = order.gstAmount as number
                    base = Math.max(0, total - gst)
                } else {
                    base = total
                    gst = 0
                }

                revenueThisMonth += total
                revenueThisMonthBase += base
                revenueThisMonthGst += gst

                const currency = normalizeCurrencyCode(order.currency)
                const existing = revenueAccumulator.get(currency) ?? {
                    baseAmount: 0,
                    gstAmount: 0,
                    totalAmount: 0,
                    orderCount: 0,
                }
                existing.baseAmount += base
                existing.gstAmount += gst
                existing.totalAmount += total
                existing.orderCount += 1
                revenueAccumulator.set(currency, existing)
            }
        }
    }

    const revenueByCurrency: AdminCurrencyRevenueMetric[] = Array.from(revenueAccumulator.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([currency, totals]) => ({
            currency,
            baseAmount: roundCurrency(totals.baseAmount),
            gstAmount: roundCurrency(totals.gstAmount),
            totalAmount: roundCurrency(totals.totalAmount),
            orderCount: totals.orderCount,
        }))

    const mrrByCurrency: AdminCurrencyMrrMetric[] = Array.from(mrrRawByCurrency.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([currency, rawMrr]) => ({
            currency,
            estimatedMrrBase: roundCurrency(rawMrr),
            estimatedArrBase: roundCurrency(rawMrr * 12),
        }))

    return {
        totalClinics: input.totalClinics,
        noSubscriptionCount: Math.max(0, input.totalClinics - input.subscriptions.length),
        activeCount,
        trialCount,
        graceCount,
        expiredCount,
        suspendedCount,
        statusDriftCount,
        expiringIn7DaysCount,
        expiringIn14DaysCount,
        pendingOrdersCount,
        activeLicensesCount: input.activeLicensesCount,
        revenueThisMonth: roundCurrency(revenueThisMonth),
        revenueThisMonthBase: roundCurrency(revenueThisMonthBase),
        revenueThisMonthGst: roundCurrency(revenueThisMonthGst),
        estimatedMrr: roundCurrency(estimatedMrr),
        revenueByCurrency,
        mrrByCurrency,
    }
}

export interface PlatformEnvReadinessItem {
    key: string
    label: string
    category: 'core' | 'licensing' | 'payments' | 'ops'
    required: boolean
    configured: boolean
}

const ENV_READINESS_SPEC: ReadonlyArray<Omit<PlatformEnvReadinessItem, 'configured'>> = [
    { key: 'NEXT_PUBLIC_SUPABASE_URL', label: 'Supabase Project URL', category: 'core', required: true },
    { key: 'NEXT_PUBLIC_SUPABASE_ANON_KEY', label: 'Supabase Anon Key', category: 'core', required: true },
    { key: 'SUPABASE_SERVICE_ROLE_KEY', label: 'Supabase Service Role Key', category: 'core', required: true },
    { key: 'PLATFORM_ADMIN_EMAILS', label: 'Platform Admin Email Allowlist', category: 'core', required: true },
    { key: 'LICENSE_SIGNING_PRIVATE_KEY_PEM', label: 'ECDSA P-256 Private Key', category: 'licensing', required: true },
    { key: 'LICENSE_SIGNING_PUBLIC_KEY_PEM', label: 'ECDSA P-256 Public Key', category: 'licensing', required: true },
    { key: 'LICENSE_KEY_ID', label: 'License Key ID', category: 'licensing', required: false },
    { key: 'LICENSE_VERIFIER_MODE', label: 'License Verifier Mode', category: 'licensing', required: false },
    { key: 'SAAS_UPI_VPA', label: 'Direct UPI VPA', category: 'payments', required: false },
    { key: 'SAAS_UPI_PAYEE_NAME', label: 'UPI Payee Display Name', category: 'payments', required: false },
    { key: 'SAAS_SUPPORT_WHATSAPP', label: 'Support WhatsApp Number', category: 'payments', required: false },
    { key: 'CRON_SECRET', label: 'Reminder Cron Secret', category: 'ops', required: false },
    { key: 'SENTRY_DSN', label: 'Sentry Server DSN', category: 'ops', required: false },
    { key: 'NEXT_PUBLIC_SENTRY_DSN', label: 'Sentry Browser DSN', category: 'ops', required: false },
]

/**
 * Returns boolean configuration status flags for platform env vars.
 * Never returns or logs actual env var values.
 */
export function getPlatformEnvReadiness(
    env: Readonly<Record<string, string | undefined>>,
): PlatformEnvReadinessItem[] {
    return ENV_READINESS_SPEC.map((spec) => ({
        ...spec,
        configured: typeof env[spec.key] === 'string' && env[spec.key]!.trim().length > 0,
    }))
}

/**
 * Detects Next.js deployment-skew errors raised when a client invokes a Server Action
 * ID from a previous build.
 */
export function isStaleServerActionError(error: unknown): boolean {
    if (!error || typeof error !== 'object') return false
    const record = error as { name?: unknown; message?: unknown }
    const name = typeof record.name === 'string' ? record.name : ''
    const message = typeof record.message === 'string' ? record.message : ''
    return (
        name === 'UnrecognizedActionError' ||
        /failed to find server action/i.test(message) ||
        /server action .+ was not found/i.test(message)
    )
}
