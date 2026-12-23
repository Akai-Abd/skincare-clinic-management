import { z } from 'zod'
import type { SubscriptionAccess, SubscriptionStatus } from './subscription-policy.ts'

export const UTR_REGEX = /^[A-Z0-9]{8,22}$/

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const PLAN_SLUG_REGEX = /^[a-z0-9][a-z0-9-]{0,63}$/

export type SubscriptionOrderStatus =
    | 'pending_payment'
    | 'utr_submitted'
    | 'approved'
    | 'rejected'
    | 'cancelled'

export type SubscriptionBillingInterval = 'monthly' | 'half_yearly' | 'yearly'

export function normalizeUtr(raw: string): string {
    return raw.trim().toUpperCase()
}

export function normalizeCouponCode(raw: string): string {
    return raw.trim().toUpperCase()
}

export function maskUtrLast4(utr: string): string {
    const clean = normalizeUtr(utr)
    if (clean.length <= 4) return '****'
    return `****${clean.slice(-4)}`
}

export const validateCouponSchema = z.object({
    code: z.preprocess(
        (val) => (typeof val === 'string' ? normalizeCouponCode(val) : val),
        z.string().min(1, 'Enter a coupon code').max(64, 'Coupon code is too long'),
    ),
    planSlug: z
        .preprocess(
            (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
            z.string().trim().regex(PLAN_SLUG_REGEX, 'Invalid plan selected').optional(),
        ),
})

export type ValidateCouponInput = z.input<typeof validateCouponSchema>

export const createSubscriptionOrderSchema = z.object({
    planSlug: z.string().trim().regex(PLAN_SLUG_REGEX, 'Select a valid subscription plan'),
    couponCode: z.preprocess(
        (val) => {
            if (typeof val !== 'string') return undefined
            const trimmed = normalizeCouponCode(val)
            return trimmed === '' ? undefined : trimmed
        },
        z.string().max(64, 'Coupon code is too long').optional(),
    ),
    contactWhatsapp: z
        .string()
        .trim()
        .min(7, 'Enter a valid WhatsApp number')
        .max(24, 'WhatsApp number is too long')
        .refine(
            (val) => {
                const digits = val.replace(/\D/g, '')
                return digits.length >= 7 && digits.length <= 15
            },
            { message: 'Enter a valid WhatsApp number (7–15 digits)' },
        ),
    billingName: z
        .string()
        .trim()
        .min(2, 'Billing name must be at least 2 characters')
        .max(120, 'Billing name is too long'),
    billingAddress: z
        .string()
        .trim()
        .max(400, 'Billing address is too long')
        .optional()
        .transform((val) => (val && val.length > 0 ? val : '')),
})

export type CreateSubscriptionOrderInput = z.input<typeof createSubscriptionOrderSchema>

export const submitOrderUtrSchema = z.object({
    orderId: z.string().trim().regex(UUID_REGEX, 'Invalid order ID'),
    utrNumber: z.preprocess(
        (val) => (typeof val === 'string' ? normalizeUtr(val) : val),
        z.string().regex(UTR_REGEX, 'UTR must be 8–22 letters or digits with no spaces'),
    ),
})

export type SubmitOrderUtrInput = z.input<typeof submitOrderUtrSchema>

export const activateLicenseKeySchema = z.object({
    licenseKey: z
        .string()
        .trim()
        .min(20, 'Enter a valid license activation key')
        .max(4096, 'License activation key is too long'),
})

export type ActivateLicenseKeyInput = z.input<typeof activateLicenseKeySchema>

export const requestLicenseTransferSchema = z.object({
    reason: z
        .string()
        .trim()
        .min(5, 'Please provide a brief reason (at least 5 characters)')
        .max(500, 'Reason must be 500 characters or fewer'),
})

export type RequestLicenseTransferInput = z.input<typeof requestLicenseTransferSchema>

export interface UpiPaymentUriParams {
    vpa: string
    payeeName: string
    amount: number
    currency?: string
    note: string
}

/**
 * Builds a percent-encoded UPI deep link (`upi://pay?pa=...&pn=...&am=...&cu=INR&tn=...`).
 * Returns an empty string when VPA is missing or amount is not positive/finite.
 */
export function buildUpiPaymentUri(params: UpiPaymentUriParams): string {
    const vpa = params.vpa.trim()
    if (!vpa || !Number.isFinite(params.amount) || params.amount <= 0) {
        return ''
    }
    const payeeName = params.payeeName.trim() || "Doctor's Pro"
    const currency = (params.currency?.trim() || 'INR').toUpperCase()
    const note = params.note.trim()

    return (
        `upi://pay?pa=${encodeURIComponent(vpa)}` +
        `&pn=${encodeURIComponent(payeeName)}` +
        `&am=${params.amount.toFixed(2)}` +
        `&cu=${encodeURIComponent(currency)}` +
        `&tn=${encodeURIComponent(note)}`
    )
}

export interface SubscriptionPlanOptionDTO {
    id: string
    slug: string
    name: string
    description: string
    billingInterval: SubscriptionBillingInterval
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
}

export interface ClinicSubscriptionDTO {
    id: string
    planId: string
    planSlug: string | null
    planName: string | null
    status: SubscriptionStatus
    installationId: string
    startedAt: string
    expiresAt: string
}

export interface SubscriptionOrderDTO {
    id: string
    orderNumber: string
    planId: string
    planSlug: string | null
    planName: string | null
    baseAmount: number
    discountAmount: number
    taxableAmount: number
    gstPercent: number
    gstAmount: number
    totalAmount: number
    currency: string
    status: SubscriptionOrderStatus
    utrNumber: string | null
    utrSubmittedAt: string | null
    reviewedAt: string | null
    rejectionReason: string | null
    createdAt: string
}

export interface ClinicLicenseDTO {
    id: string
    orderId: string | null
    installationId: string
    keyId: string
    planSlug: string | null
    issuedAt: string
    expiresAt: string
    revokedAt: string | null
    revokedReason: string | null
}

export interface UpiConfigDTO {
    configured: boolean
    vpa?: string
    payeeName?: string
    supportWhatsApp?: string
}

export interface ClinicSubscriptionSummaryDTO {
    clinicName: string
    subscription: ClinicSubscriptionDTO | null
    access: SubscriptionAccess
    plans: SubscriptionPlanOptionDTO[]
    orders: SubscriptionOrderDTO[]
    licenses: ClinicLicenseDTO[]
    upiConfig: UpiConfigDTO
}
