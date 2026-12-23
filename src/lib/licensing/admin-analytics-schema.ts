import { z } from 'zod'
import {
    getEffectiveSubscriptionStatus,
    type ClinicSubscriptionStatusValue,
} from './saas-admin-schema.ts'

export const analyticsMonthsSchema = z.number().int().min(1).max(36).default(12)

export type BillingIntervalValue = 'monthly' | 'half_yearly' | 'yearly'

export interface AnalyticsOrderInput {
    id: string
    clinicId: string
    planId: string
    couponId: string | null
    status: string
    baseAmount: number
    discountAmount: number
    taxableAmount: number | null
    gstAmount: number | null
    totalAmount: number
    currency: string | null
    reviewedAt: string | null
    createdAt: string
}

export interface AnalyticsSubscriptionInput {
    clinicId: string
    planId: string
    status: string
    expiresAt: string | null
    basePrice: number
    durationDays: number
    currency: string | null
}

export interface AnalyticsPlanInput {
    id: string
    name: string
    billingInterval: BillingIntervalValue
    currency: string | null
    basePrice: number
    durationDays: number
    isActive: boolean
}

export interface AnalyticsCouponInput {
    id: string
    code: string
    redemptionsCount: number
    isActive: boolean
}

export interface MonthlyRevenuePoint {
    month: string
    currency: string
    baseAmount: number
    gstAmount: number
    totalAmount: number
    orderCount: number
}

export interface PlanRevenueRow {
    planId: string
    planName: string
    billingInterval: BillingIntervalValue
    currency: string
    orderCount: number
    baseAmount: number
    gstAmount: number
    totalAmount: number
}

export interface MonthlyGstSummaryRow {
    month: string
    currency: string
    orderCount: number
    taxableAmount: number
    gstAmount: number
    totalAmount: number
}

export interface AnalyticsOrderStatusCounts {
    pendingPayment: number
    utrSubmitted: number
    approved: number
    rejected: number
    cancelled: number
}

export interface AnalyticsGlobalKpis {
    totalClinics: number
    totalPaidClinics: number
    trialToPaidConversionPct: number
    activeCount: number
    trialCount: number
    graceCount: number
    expiredCount: number
    suspendedCount: number
    churnedOrExpiredCount: number
}

export interface CurrencyAnalyticsBreakdown {
    currency: string
    approvedOrderCount: number
    totalBaseRevenue: number
    totalGstRevenue: number
    totalGrossRevenue: number
    activePaidClinics: number
    estimatedMrrBase: number
    arpuBase: number
    couponOrdersCount: number
    couponRevenueTotal: number
    totalDiscountGiven: number
    monthlyRevenue: MonthlyRevenuePoint[]
    planBreakdown: PlanRevenueRow[]
    gstSummary: MonthlyGstSummaryRow[]
}

export interface AdminAnalyticsInput {
    now: Date
    monthsBack: number
    totalClinics: number
    orders: ReadonlyArray<AnalyticsOrderInput>
    subscriptions: ReadonlyArray<AnalyticsSubscriptionInput>
    plans: ReadonlyArray<AnalyticsPlanInput>
    coupons?: ReadonlyArray<AnalyticsCouponInput>
}

export interface AdminAnalyticsResult {
    monthsBack: number
    months: string[]
    currencies: string[]
    orderStatusCounts: AnalyticsOrderStatusCounts
    kpis: AnalyticsGlobalKpis
    monthlyRevenue: MonthlyRevenuePoint[]
    planBreakdown: PlanRevenueRow[]
    gstSummary: MonthlyGstSummaryRow[]
    byCurrency: Record<string, CurrencyAnalyticsBreakdown>
}

function roundCurrency(value: number): number {
    return Math.round((value + Number.EPSILON) * 100) / 100
}

function normalizeCurrencyCode(raw: string | null | undefined): string {
    const normalized = typeof raw === 'string' ? raw.trim().toUpperCase() : ''
    return normalized.length === 3 ? normalized : 'INR'
}

function clampMonthsBack(monthsBack: number): number {
    if (!Number.isFinite(monthsBack)) return 12
    return Math.max(1, Math.min(36, Math.trunc(monthsBack)))
}

function toUtcMonthKey(iso: string | null | undefined): string | null {
    if (typeof iso !== 'string' || iso.trim().length === 0) return null
    const date = new Date(iso)
    if (Number.isNaN(date.getTime())) return null
    const year = date.getUTCFullYear()
    const month = String(date.getUTCMonth() + 1).padStart(2, '0')
    return `${year}-${month}`
}

function resolveOrderAmounts(order: AnalyticsOrderInput): {
    base: number
    gst: number
    total: number
    discount: number
} {
    const total = Number.isFinite(order.totalAmount) ? Math.max(0, order.totalAmount) : 0
    const discount = Number.isFinite(order.discountAmount) ? Math.max(0, order.discountAmount) : 0
    const hasTaxable =
        typeof order.taxableAmount === 'number' && Number.isFinite(order.taxableAmount)
    const hasGst = typeof order.gstAmount === 'number' && Number.isFinite(order.gstAmount)

    let base: number
    let gst: number
    if (hasTaxable) {
        base = Math.max(0, order.taxableAmount as number)
        gst = hasGst ? Math.max(0, order.gstAmount as number) : Math.max(0, total - base)
    } else if (hasGst) {
        gst = Math.max(0, order.gstAmount as number)
        base = Math.max(0, total - gst)
    } else {
        base = total
        gst = 0
    }

    return { base, gst, total, discount }
}

function getRevenueMonthKey(order: AnalyticsOrderInput): string | null {
    return toUtcMonthKey(order.reviewedAt) ?? toUtcMonthKey(order.createdAt)
}

function isBillingInterval(value: unknown): value is BillingIntervalValue {
    return value === 'monthly' || value === 'half_yearly' || value === 'yearly'
}

/**
 * Generates the ordered list of the last `monthsBack` UTC month keys (`YYYY-MM`),
 * ending with the UTC month of `now`.
 */
export function buildRecentUtcMonths(now: Date, monthsBack: number): string[] {
    const count = clampMonthsBack(monthsBack)
    const endYear = now.getUTCFullYear()
    const endMonth = now.getUTCMonth()
    const result: string[] = []
    for (let offset = count - 1; offset >= 0; offset -= 1) {
        const d = new Date(Date.UTC(endYear, endMonth - offset, 1))
        const year = d.getUTCFullYear()
        const month = String(d.getUTCMonth() + 1).padStart(2, '0')
        result.push(`${year}-${month}`)
    }
    return result
}

/**
 * Builds monthly revenue points separated strictly by currency across all `months`,
 * filling zero-value buckets so trend charts never skip quiet months.
 */
export function buildMonthlyRevenueTrend(
    orders: ReadonlyArray<AnalyticsOrderInput>,
    months: ReadonlyArray<string>,
    currencies: ReadonlyArray<string>,
): MonthlyRevenuePoint[] {
    const monthSet = new Set(months)
    const bucketMap = new Map<
        string,
        { baseAmount: number; gstAmount: number; totalAmount: number; orderCount: number }
    >()

    for (const order of orders) {
        if (order.status !== 'approved') continue
        const monthKey = getRevenueMonthKey(order)
        if (!monthKey || !monthSet.has(monthKey)) continue
        const currency = normalizeCurrencyCode(order.currency)
        const key = `${currency}|${monthKey}`
        const { base, gst, total } = resolveOrderAmounts(order)
        const existing = bucketMap.get(key) ?? {
            baseAmount: 0,
            gstAmount: 0,
            totalAmount: 0,
            orderCount: 0,
        }
        existing.baseAmount += base
        existing.gstAmount += gst
        existing.totalAmount += total
        existing.orderCount += 1
        bucketMap.set(key, existing)
    }

    const sortedCurrencies = [...currencies].sort((a, b) => a.localeCompare(b))
    const points: MonthlyRevenuePoint[] = []
    for (const currency of sortedCurrencies) {
        for (const month of months) {
            const acc = bucketMap.get(`${currency}|${month}`)
            points.push({
                month,
                currency,
                baseAmount: roundCurrency(acc?.baseAmount ?? 0),
                gstAmount: roundCurrency(acc?.gstAmount ?? 0),
                totalAmount: roundCurrency(acc?.totalAmount ?? 0),
                orderCount: acc?.orderCount ?? 0,
            })
        }
    }
    return points
}

/**
 * Aggregates approved order revenue by `(planId, billingInterval, currency)`.
 * Never sums different currencies together.
 */
export function buildPlanRevenueBreakdown(
    orders: ReadonlyArray<AnalyticsOrderInput>,
    plans: ReadonlyArray<AnalyticsPlanInput>,
    months?: ReadonlySet<string>,
): PlanRevenueRow[] {
    const planById = new Map<string, AnalyticsPlanInput>()
    for (const plan of plans) {
        planById.set(plan.id, plan)
    }

    const accMap = new Map<string, PlanRevenueRow>()
    for (const order of orders) {
        if (order.status !== 'approved') continue
        if (months) {
            const monthKey = getRevenueMonthKey(order)
            if (!monthKey || !months.has(monthKey)) continue
        }
        const plan = planById.get(order.planId)
        const planName = plan?.name ?? 'Unknown Plan'
        const billingInterval: BillingIntervalValue =
            plan && isBillingInterval(plan.billingInterval) ? plan.billingInterval : 'monthly'
        const currency = normalizeCurrencyCode(order.currency ?? plan?.currency)
        const key = `${order.planId}|${billingInterval}|${currency}`
        const { base, gst, total } = resolveOrderAmounts(order)
        const existing = accMap.get(key) ?? {
            planId: order.planId,
            planName,
            billingInterval,
            currency,
            orderCount: 0,
            baseAmount: 0,
            gstAmount: 0,
            totalAmount: 0,
        }
        existing.orderCount += 1
        existing.baseAmount += base
        existing.gstAmount += gst
        existing.totalAmount += total
        accMap.set(key, existing)
    }

    return Array.from(accMap.values())
        .map((row) => ({
            ...row,
            baseAmount: roundCurrency(row.baseAmount),
            gstAmount: roundCurrency(row.gstAmount),
            totalAmount: roundCurrency(row.totalAmount),
        }))
        .sort((a, b) => {
            const currencyCmp = a.currency.localeCompare(b.currency)
            if (currencyCmp !== 0) return currencyCmp
            if (b.totalAmount !== a.totalAmount) return b.totalAmount - a.totalAmount
            return a.planName.localeCompare(b.planName)
        })
}

/**
 * Converts monthly revenue trend rows into GST filing summary rows sorted
 * newest-month-first per currency.
 */
export function buildMonthlyGstSummary(
    monthlyRevenue: ReadonlyArray<MonthlyRevenuePoint>,
): MonthlyGstSummaryRow[] {
    return [...monthlyRevenue]
        .map((point) => ({
            month: point.month,
            currency: point.currency,
            orderCount: point.orderCount,
            taxableAmount: point.baseAmount,
            gstAmount: point.gstAmount,
            totalAmount: point.totalAmount,
        }))
        .sort((a, b) => {
            const currencyCmp = a.currency.localeCompare(b.currency)
            if (currencyCmp !== 0) return currencyCmp
            return b.month.localeCompare(a.month)
        })
}

/**
 * Computes full revenue, plan breakdown, GST filing summary, conversion, and retention
 * metrics while keeping every currency strictly separated.
 */
export function computeAdminAnalytics(input: AdminAnalyticsInput): AdminAnalyticsResult {
    const monthsBack = clampMonthsBack(input.monthsBack)
    const months = buildRecentUtcMonths(input.now, monthsBack)
    const monthSet = new Set(months)
    const nowMs = input.now.getTime()

    const currencySet = new Set<string>()
    for (const plan of input.plans) {
        if (plan.currency) {
            currencySet.add(normalizeCurrencyCode(plan.currency))
        }
    }
    for (const sub of input.subscriptions) {
        if (sub.currency) {
            currencySet.add(normalizeCurrencyCode(sub.currency))
        }
    }
    for (const order of input.orders) {
        if (order.status === 'approved') {
            currencySet.add(normalizeCurrencyCode(order.currency))
        }
    }
    if (currencySet.size === 0) {
        currencySet.add('INR')
    }
    const currencies = Array.from(currencySet).sort((a, b) => a.localeCompare(b))

    const statusCounts: Record<ClinicSubscriptionStatusValue, number> = {
        trial: 0,
        active: 0,
        grace_read_only: 0,
        expired: 0,
        suspended: 0,
    }
    const observedClinicIds = new Set<string>()
    const activeClinicsByCurrency = new Map<string, Set<string>>()
    const mrrBaseByCurrency = new Map<string, number>()

    for (const sub of input.subscriptions) {
        observedClinicIds.add(sub.clinicId)
        const effective = getEffectiveSubscriptionStatus(sub.status, sub.expiresAt, nowMs)
        if (!effective) continue
        statusCounts[effective] += 1
        if (effective === 'active') {
            const currency = normalizeCurrencyCode(sub.currency)
            const clinicSet = activeClinicsByCurrency.get(currency) ?? new Set<string>()
            clinicSet.add(sub.clinicId)
            activeClinicsByCurrency.set(currency, clinicSet)

            if (sub.durationDays > 0 && Number.isFinite(sub.basePrice) && sub.basePrice >= 0) {
                const subMrr = (sub.basePrice * 30) / sub.durationDays
                mrrBaseByCurrency.set(currency, (mrrBaseByCurrency.get(currency) ?? 0) + subMrr)
            }
        }
    }

    const paidClinicIdsAllTime = new Set<string>()
    const orderStatusCounts: AnalyticsOrderStatusCounts = {
        pendingPayment: 0,
        utrSubmitted: 0,
        approved: 0,
        rejected: 0,
        cancelled: 0,
    }

    const couponStatsByCurrency = new Map<
        string,
        { ordersCount: number; revenueTotal: number; discountGiven: number }
    >()
    const totalsByCurrency = new Map<
        string,
        { approvedOrderCount: number; base: number; gst: number; gross: number }
    >()

    for (const order of input.orders) {
        if (order.status === 'pending_payment') orderStatusCounts.pendingPayment += 1
        else if (order.status === 'utr_submitted') orderStatusCounts.utrSubmitted += 1
        else if (order.status === 'approved') orderStatusCounts.approved += 1
        else if (order.status === 'rejected') orderStatusCounts.rejected += 1
        else if (order.status === 'cancelled') orderStatusCounts.cancelled += 1

        if (order.status !== 'approved') continue
        paidClinicIdsAllTime.add(order.clinicId)
        observedClinicIds.add(order.clinicId)

        const monthKey = getRevenueMonthKey(order)
        if (!monthKey || !monthSet.has(monthKey)) continue

        const currency = normalizeCurrencyCode(order.currency)
        const { base, gst, total, discount } = resolveOrderAmounts(order)

        const revAcc = totalsByCurrency.get(currency) ?? {
            approvedOrderCount: 0,
            base: 0,
            gst: 0,
            gross: 0,
        }
        revAcc.approvedOrderCount += 1
        revAcc.base += base
        revAcc.gst += gst
        revAcc.gross += total
        totalsByCurrency.set(currency, revAcc)

        if (order.couponId || discount > 0) {
            const cAcc = couponStatsByCurrency.get(currency) ?? {
                ordersCount: 0,
                revenueTotal: 0,
                discountGiven: 0,
            }
            cAcc.ordersCount += 1
            cAcc.revenueTotal += total
            cAcc.discountGiven += discount
            couponStatsByCurrency.set(currency, cAcc)
        }
    }

    const monthlyRevenue = buildMonthlyRevenueTrend(input.orders, months, currencies)
    const planBreakdown = buildPlanRevenueBreakdown(input.orders, input.plans, monthSet)
    const gstSummary = buildMonthlyGstSummary(monthlyRevenue)

    const byCurrency: Record<string, CurrencyAnalyticsBreakdown> = {}
    for (const currency of currencies) {
        const revAcc = totalsByCurrency.get(currency)
        const cAcc = couponStatsByCurrency.get(currency)
        const activePaidClinics = activeClinicsByCurrency.get(currency)?.size ?? 0
        const rawMrr = mrrBaseByCurrency.get(currency) ?? 0
        const estimatedMrrBase = roundCurrency(rawMrr)
        const arpuBase = activePaidClinics > 0 ? roundCurrency(rawMrr / activePaidClinics) : 0

        byCurrency[currency] = {
            currency,
            approvedOrderCount: revAcc?.approvedOrderCount ?? 0,
            totalBaseRevenue: roundCurrency(revAcc?.base ?? 0),
            totalGstRevenue: roundCurrency(revAcc?.gst ?? 0),
            totalGrossRevenue: roundCurrency(revAcc?.gross ?? 0),
            activePaidClinics,
            estimatedMrrBase,
            arpuBase,
            couponOrdersCount: cAcc?.ordersCount ?? 0,
            couponRevenueTotal: roundCurrency(cAcc?.revenueTotal ?? 0),
            totalDiscountGiven: roundCurrency(cAcc?.discountGiven ?? 0),
            monthlyRevenue: monthlyRevenue.filter((point) => point.currency === currency),
            planBreakdown: planBreakdown.filter((row) => row.currency === currency),
            gstSummary: gstSummary.filter((row) => row.currency === currency),
        }
    }

    const conversionDenom = observedClinicIds.size
    const trialToPaidConversionPct =
        conversionDenom > 0
            ? Math.round((paidClinicIdsAllTime.size / conversionDenom) * 1000) / 10
            : 0

    return {
        monthsBack,
        months,
        currencies,
        orderStatusCounts,
        kpis: {
            totalClinics: Math.max(0, input.totalClinics),
            totalPaidClinics: paidClinicIdsAllTime.size,
            trialToPaidConversionPct,
            activeCount: statusCounts.active,
            trialCount: statusCounts.trial,
            graceCount: statusCounts.grace_read_only,
            expiredCount: statusCounts.expired,
            suspendedCount: statusCounts.suspended,
            churnedOrExpiredCount: statusCounts.expired + statusCounts.suspended,
        },
        monthlyRevenue,
        planBreakdown,
        gstSummary,
        byCurrency,
    }
}
