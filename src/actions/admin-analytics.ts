'use server'

import { fetchAllRows } from '@/lib/auth/admin-query-helpers'
import { requirePlatformAdminAction } from '@/lib/auth/require-platform-admin'
import {
    analyticsMonthsSchema,
    computeAdminAnalytics,
    type AdminAnalyticsResult,
    type BillingIntervalValue,
} from '@/lib/licensing/admin-analytics-schema'

const MAX_FETCH_ROWS = 10_000
const FETCH_PAGE_SIZE = 500

type ActionResult<T> = { success: true; data: T } | { success: false; error: string }

export interface AdminAnalyticsPayload {
    generatedAtIso: string
    analytics: AdminAnalyticsResult
    warnings: string[]
    hasTruncatedData: boolean
}

function logAdminAnalyticsError(event: string, code?: string | null): void {
    console.error(
        JSON.stringify({
            level: 'error',
            event,
            code: code ?? null,
        }),
    )
}

function toNumber(raw: unknown, fallback = 0): number {
    const parsed = Number(raw)
    return Number.isFinite(parsed) ? parsed : fallback
}

function toNullableNumber(raw: unknown): number | null {
    if (raw === null || raw === undefined || raw === '') return null
    const parsed = Number(raw)
    return Number.isFinite(parsed) ? parsed : null
}

function toBillingInterval(raw: unknown): BillingIntervalValue {
    if (raw === 'half_yearly' || raw === 'yearly') return raw
    return 'monthly'
}

/**
 * Loads revenue, plan breakdown, conversion/retention KPIs, and monthly GST filing
 * summaries across the last `monthsBack` UTC months. Separates currencies cleanly and
 * never selects payment UTR numbers or patient PHI.
 */
export async function getAdminAnalyticsData(
    monthsBack = 12,
): Promise<ActionResult<AdminAnalyticsPayload>> {
    const guard = await requirePlatformAdminAction('analytics:read')
    if (!guard.ok) {
        return { success: false, error: guard.error }
    }

    const parsedMonths = analyticsMonthsSchema.safeParse(monthsBack)
    if (!parsedMonths.success) {
        return {
            success: false,
            error: parsedMonths.error.issues[0]?.message ?? 'Invalid months window',
        }
    }

    const { serviceSupabase } = guard.context
    const now = new Date()
    const warnings: string[] = []

    const [clinicsCountRes, subsRes, ordersRes, plansRes, couponsRes] = await Promise.all([
        serviceSupabase.from('clinics').select('id', { count: 'exact', head: true }),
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
        fetchAllRows<{
            id: string
            clinic_id: string
            plan_id: string
            coupon_id: string | null
            status: string
            base_amount: number | string | null
            discount_amount: number | string | null
            taxable_amount: number | string | null
            gst_amount: number | string | null
            total_amount: number | string | null
            currency: string | null
            reviewed_at: string | null
            created_at: string
        }>(
            (from, to) =>
                serviceSupabase
                    .from('subscription_orders')
                    .select(
                        'id, clinic_id, plan_id, coupon_id, status, base_amount, discount_amount, taxable_amount, gst_amount, total_amount, currency, reviewed_at, created_at',
                    )
                    .order('id', { ascending: true })
                    .range(from, to),
            { pageSize: FETCH_PAGE_SIZE, maxRows: MAX_FETCH_ROWS },
        ),
        fetchAllRows<{
            id: string
            name: string
            billing_interval: string
            currency: string | null
            base_price: number | string | null
            duration_days: number | string | null
            is_active: boolean | null
        }>(
            (from, to) =>
                serviceSupabase
                    .from('subscription_plans')
                    .select('id, name, billing_interval, currency, base_price, duration_days, is_active')
                    .order('sort_order', { ascending: true })
                    .order('id', { ascending: true })
                    .range(from, to),
            { pageSize: FETCH_PAGE_SIZE, maxRows: MAX_FETCH_ROWS },
        ),
        fetchAllRows<{
            id: string
            code: string
            redemptions_count: number | string | null
            is_active: boolean | null
        }>(
            (from, to) =>
                serviceSupabase
                    .from('subscription_coupons')
                    .select('id, code, redemptions_count, is_active')
                    .order('id', { ascending: true })
                    .range(from, to),
            { pageSize: FETCH_PAGE_SIZE, maxRows: MAX_FETCH_ROWS },
        ),
    ])

    if (clinicsCountRes.error) {
        logAdminAnalyticsError('admin_analytics_clinics_count_failed', clinicsCountRes.error.code)
        return { success: false, error: 'Failed to load clinic count for analytics' }
    }
    if (subsRes.error) {
        logAdminAnalyticsError('admin_analytics_subscriptions_failed', subsRes.error.code)
        return { success: false, error: 'Failed to load subscriptions for analytics' }
    }
    if (ordersRes.error) {
        logAdminAnalyticsError('admin_analytics_orders_failed', ordersRes.error.code)
        return { success: false, error: 'Failed to load orders for analytics' }
    }
    if (plansRes.error) {
        logAdminAnalyticsError('admin_analytics_plans_failed', plansRes.error.code)
        return { success: false, error: 'Failed to load subscription plans for analytics' }
    }
    if (couponsRes.error) {
        logAdminAnalyticsError('admin_analytics_coupons_failed', couponsRes.error.code)
        warnings.push('Coupon metadata could not be loaded; discount totals come from orders.')
    }

    const hasTruncatedData =
        subsRes.truncated || ordersRes.truncated || plansRes.truncated || couponsRes.truncated
    if (hasTruncatedData) {
        warnings.push(
            `Dataset exceeded ${MAX_FETCH_ROWS.toLocaleString('en-IN')} rows in one or more tables; totals may be partial.`,
        )
    }

    const plans = plansRes.data.map((row) => ({
        id: String(row.id),
        name: String(row.name ?? 'Plan'),
        billingInterval: toBillingInterval(row.billing_interval),
        currency: row.currency ? String(row.currency) : 'INR',
        basePrice: toNumber(row.base_price),
        durationDays: Math.max(1, Math.trunc(toNumber(row.duration_days, 30))),
        isActive: Boolean(row.is_active),
    }))
    const planById = new Map(plans.map((plan) => [plan.id, plan]))

    const subscriptions = subsRes.data.map((row) => {
        const plan = planById.get(String(row.plan_id))
        return {
            clinicId: String(row.clinic_id),
            planId: String(row.plan_id),
            status: String(row.status ?? ''),
            expiresAt: row.expires_at ? String(row.expires_at) : null,
            basePrice: plan?.basePrice ?? 0,
            durationDays: plan?.durationDays ?? 30,
            currency: plan?.currency ?? 'INR',
        }
    })

    const orders = ordersRes.data.map((row) => ({
        id: String(row.id),
        clinicId: String(row.clinic_id),
        planId: String(row.plan_id),
        couponId: row.coupon_id ? String(row.coupon_id) : null,
        status: String(row.status ?? 'pending_payment'),
        baseAmount: toNumber(row.base_amount),
        discountAmount: toNumber(row.discount_amount),
        taxableAmount: toNullableNumber(row.taxable_amount),
        gstAmount: toNullableNumber(row.gst_amount),
        totalAmount: toNumber(row.total_amount),
        currency: row.currency ? String(row.currency) : 'INR',
        reviewedAt: row.reviewed_at ? String(row.reviewed_at) : null,
        createdAt: String(row.created_at),
    }))

    const coupons = couponsRes.error
        ? []
        : couponsRes.data.map((row) => ({
              id: String(row.id),
              code: String(row.code),
              redemptionsCount: Math.max(0, Math.trunc(toNumber(row.redemptions_count, 0))),
              isActive: Boolean(row.is_active),
          }))

    const analytics = computeAdminAnalytics({
        now,
        monthsBack: parsedMonths.data,
        totalClinics: clinicsCountRes.count ?? 0,
        orders,
        subscriptions,
        plans,
        coupons,
    })

    return {
        success: true,
        data: {
            generatedAtIso: now.toISOString(),
            analytics,
            warnings,
            hasTruncatedData,
        },
    }
}
