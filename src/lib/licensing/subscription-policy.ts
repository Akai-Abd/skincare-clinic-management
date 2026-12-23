export const GRACE_PERIOD_DAYS = 7
export const RENEWAL_PROMPT_DAYS = 7

const MS_PER_DAY = 24 * 60 * 60 * 1000

export type SubscriptionStatus = 'trial' | 'active' | 'grace_read_only' | 'expired' | 'suspended'

export interface CouponRule {
    discountType: 'percent' | 'flat'
    discountValue: number
    minBaseAmount?: number
    maxRedemptions?: number | null
    redemptionsCount?: number
    validFrom?: string | null
    validUntil?: string | null
    isActive?: boolean
}

export interface OrderPricing {
    baseAmount: number
    discountAmount: number
    taxableAmount: number
    gstAmount: number
    totalAmount: number
}

export interface SubscriptionSnapshot {
    status: SubscriptionStatus
    expiresAt: string | null
}

export interface SubscriptionAccess {
    state: SubscriptionStatus
    canWrite: boolean
    canRead: boolean
    daysRemaining: number | null
    shouldPromptRenewal: boolean
}

function roundCurrency(value: number): number {
    return Math.round((value + Number.EPSILON) * 100) / 100
}

function isCouponApplicable(coupon: CouponRule, baseAmount: number, nowMs: number): boolean {
    if (coupon.isActive === false) {
        return false
    }

    if (!Number.isFinite(coupon.discountValue) || coupon.discountValue <= 0) {
        return false
    }

    if (coupon.minBaseAmount !== undefined) {
        if (!Number.isFinite(coupon.minBaseAmount) || baseAmount < coupon.minBaseAmount) {
            return false
        }
    }

    if (coupon.maxRedemptions !== undefined && coupon.maxRedemptions !== null) {
        const used = coupon.redemptionsCount ?? 0
        if (!Number.isFinite(used) || used >= coupon.maxRedemptions) {
            return false
        }
    }

    if (coupon.validFrom) {
        const validFromMs = Date.parse(coupon.validFrom)
        if (!Number.isFinite(validFromMs) || nowMs < validFromMs) {
            return false
        }
    }

    if (coupon.validUntil) {
        const validUntilMs = Date.parse(coupon.validUntil)
        if (!Number.isFinite(validUntilMs) || nowMs > validUntilMs) {
            return false
        }
    }

    return true
}

/**
 * Computes subscription order pricing with optional coupon clamping and 2-decimal currency rounding.
 * Throws `RangeError` for non-finite numeric inputs or GST outside `[0, 100]`.
 */
export function calculateOrderPricing(
    basePrice: number,
    gstPercent: number,
    coupon?: CouponRule | null,
    nowIso?: string,
): OrderPricing {
    if (!Number.isFinite(basePrice)) {
        throw new RangeError('basePrice must be a finite number')
    }

    if (!Number.isFinite(gstPercent) || gstPercent < 0 || gstPercent > 100) {
        throw new RangeError('gstPercent must be a finite number between 0 and 100')
    }

    const nowMs = nowIso === undefined ? Date.now() : Date.parse(nowIso)
    if (!Number.isFinite(nowMs)) {
        throw new RangeError('nowIso must be a valid ISO timestamp')
    }

    const baseAmount = roundCurrency(Math.max(0, basePrice))
    let rawDiscount = 0

    if (coupon && isCouponApplicable(coupon, baseAmount, nowMs)) {
        if (coupon.discountType === 'percent') {
            const clampedPercent = Math.min(100, Math.max(0, coupon.discountValue))
            rawDiscount = baseAmount * (clampedPercent / 100)
        } else {
            rawDiscount = coupon.discountValue
        }
    }

    const discountAmount = roundCurrency(Math.min(baseAmount, Math.max(0, rawDiscount)))
    const taxableAmount = roundCurrency(Math.max(0, baseAmount - discountAmount))
    const gstAmount = roundCurrency(taxableAmount * (gstPercent / 100))
    const totalAmount = roundCurrency(taxableAmount + gstAmount)

    return {
        baseAmount,
        discountAmount,
        taxableAmount,
        gstAmount,
        totalAmount,
    }
}

/**
 * Evaluates clinic read/write access based on subscription status and expiry timestamp.
 * Existing clinics without a subscription row remain usable on a trial prompt so rollouts
 * never cause hard lockouts, and clinical reads remain enabled across grace/expired/suspended states.
 */
export function evaluateSubscriptionAccess(
    sub: SubscriptionSnapshot | null,
    nowIso?: string,
): SubscriptionAccess {
    const nowMs = nowIso === undefined ? Date.now() : Date.parse(nowIso)
    if (!Number.isFinite(nowMs)) {
        throw new RangeError('nowIso must be a valid ISO timestamp')
    }

    if (sub === null) {
        return {
            state: 'trial',
            canWrite: true,
            canRead: true,
            daysRemaining: null,
            shouldPromptRenewal: true,
        }
    }

    if (sub.expiresAt === null) {
        if (sub.status === 'suspended') {
            return {
                state: 'suspended',
                canWrite: false,
                canRead: true,
                daysRemaining: null,
                shouldPromptRenewal: true,
            }
        }
        if (sub.status === 'grace_read_only') {
            return {
                state: 'grace_read_only',
                canWrite: false,
                canRead: true,
                daysRemaining: 0,
                shouldPromptRenewal: true,
            }
        }
        if (sub.status === 'expired') {
            return {
                state: 'expired',
                canWrite: false,
                canRead: true,
                daysRemaining: 0,
                shouldPromptRenewal: true,
            }
        }
        return {
            state: sub.status,
            canWrite: true,
            canRead: true,
            daysRemaining: null,
            shouldPromptRenewal: sub.status === 'trial',
        }
    }

    const expiresMs = Date.parse(sub.expiresAt)
    if (!Number.isFinite(expiresMs)) {
        return {
            state: sub.status === 'suspended' ? 'suspended' : 'expired',
            canWrite: false,
            canRead: true,
            daysRemaining: 0,
            shouldPromptRenewal: true,
        }
    }

    const diffMs = expiresMs - nowMs
    const daysRemaining = diffMs > 0 ? Math.ceil(diffMs / MS_PER_DAY) : 0

    if (sub.status === 'suspended') {
        return {
            state: 'suspended',
            canWrite: false,
            canRead: true,
            daysRemaining,
            shouldPromptRenewal: true,
        }
    }

    if (diffMs <= 0) {
        const graceEndMs = expiresMs + GRACE_PERIOD_DAYS * MS_PER_DAY
        if (sub.status === 'expired' || nowMs > graceEndMs) {
            return {
                state: 'expired',
                canWrite: false,
                canRead: true,
                daysRemaining: 0,
                shouldPromptRenewal: true,
            }
        }
        return {
            state: 'grace_read_only',
            canWrite: false,
            canRead: true,
            daysRemaining: 0,
            shouldPromptRenewal: true,
        }
    }

    if (sub.status === 'grace_read_only') {
        return {
            state: 'grace_read_only',
            canWrite: false,
            canRead: true,
            daysRemaining,
            shouldPromptRenewal: true,
        }
    }

    if (sub.status === 'expired') {
        return {
            state: 'expired',
            canWrite: false,
            canRead: true,
            daysRemaining: 0,
            shouldPromptRenewal: true,
        }
    }

    return {
        state: sub.status,
        canWrite: true,
        canRead: true,
        daysRemaining,
        shouldPromptRenewal: daysRemaining <= RENEWAL_PROMPT_DAYS,
    }
}
