import { z } from 'zod'

const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const COUPON_CODE_REGEX = /^[A-Z0-9_-]+$/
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
    clinicId: z.string().trim().uuid('Invalid clinic ID'),
    planId: z.string().trim().uuid('Invalid plan ID'),
    addDays: z.number().int().min(1, 'Add at least 1 day').max(3650, 'Maximum 3650 days'),
    status: z.enum(['trial', 'active']).optional(),
    reason: z.string().trim().min(3, 'Reason must be at least 3 characters').max(500),
})

export type ExtendClinicSubscriptionInput = z.infer<typeof extendClinicSubscriptionSchema>

export const updateClinicSubscriptionStatusSchema = z.object({
    clinicId: z.string().trim().uuid('Invalid clinic ID'),
    status: z.enum(['trial', 'active', 'grace_read_only', 'expired', 'suspended']),
    reason: z.string().trim().min(3, 'Reason must be at least 3 characters').max(500),
})

export type UpdateClinicSubscriptionStatusInput = z.infer<
    typeof updateClinicSubscriptionStatusSchema
>

export interface AdminOverviewMetricsInput {
    now: Date
    totalClinics: number
    subscriptions: ReadonlyArray<{
        status: string
        expiresAt: string | null
        basePrice: number
        durationDays: number
    }>
    orders: ReadonlyArray<{
        status: string
        totalAmount: number
        reviewedAt: string | null
    }>
    activeLicensesCount: number
}

export interface AdminOverviewMetrics {
    totalClinics: number
    activeCount: number
    trialCount: number
    graceCount: number
    expiredCount: number
    suspendedCount: number
    expiringIn7DaysCount: number
    pendingOrdersCount: number
    activeLicensesCount: number
    revenueThisMonth: number
    estimatedMrr: number
}

export function computeAdminOverviewMetrics(
    input: AdminOverviewMetricsInput,
): AdminOverviewMetrics {
    const nowMs = input.now.getTime()
    const sevenDaysMs = nowMs + 7 * DAY_MS
    const monthYear = input.now.getUTCFullYear()
    const monthIndex = input.now.getUTCMonth()

    let activeCount = 0
    let trialCount = 0
    let graceCount = 0
    let expiredCount = 0
    let suspendedCount = 0
    let expiringIn7DaysCount = 0
    let estimatedMrr = 0

    for (const sub of input.subscriptions) {
        if (sub.status === 'active') {
            activeCount += 1
            if (sub.durationDays > 0 && Number.isFinite(sub.basePrice) && sub.basePrice >= 0) {
                estimatedMrr += (sub.basePrice * 30) / sub.durationDays
            }
        } else if (sub.status === 'trial') {
            trialCount += 1
        } else if (sub.status === 'grace_read_only') {
            graceCount += 1
        } else if (sub.status === 'expired') {
            expiredCount += 1
        } else if (sub.status === 'suspended') {
            suspendedCount += 1
        }

        if ((sub.status === 'active' || sub.status === 'trial') && sub.expiresAt) {
            const expMs = Date.parse(sub.expiresAt)
            if (!Number.isNaN(expMs) && expMs >= nowMs && expMs <= sevenDaysMs) {
                expiringIn7DaysCount += 1
            }
        }
    }

    let pendingOrdersCount = 0
    let revenueThisMonth = 0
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
                revenueThisMonth += Number.isFinite(order.totalAmount) ? order.totalAmount : 0
            }
        }
    }

    return {
        totalClinics: input.totalClinics,
        activeCount,
        trialCount,
        graceCount,
        expiredCount,
        suspendedCount,
        expiringIn7DaysCount,
        pendingOrdersCount,
        activeLicensesCount: input.activeLicensesCount,
        revenueThisMonth: Math.round(revenueThisMonth * 100) / 100,
        estimatedMrr: Math.round(estimatedMrr * 100) / 100,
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
