import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import {
    analyticsMonthsSchema,
    buildMonthlyGstSummary,
    buildMonthlyRevenueTrend,
    buildPlanRevenueBreakdown,
    buildRecentUtcMonths,
    computeAdminAnalytics,
    type AnalyticsOrderInput,
    type AnalyticsPlanInput,
    type AnalyticsSubscriptionInput,
} from '../src/lib/licensing/admin-analytics-schema.ts'

function readRepoFile(relPath: string): string {
    return fs.readFileSync(path.join(process.cwd(), relPath), 'utf8')
}

describe('buildRecentUtcMonths', () => {
    it('returns contiguous UTC month keys ending at now', () => {
        const now = new Date('2026-02-15T23:59:59.000Z')
        assert.deepEqual(buildRecentUtcMonths(now, 4), [
            '2025-11',
            '2025-12',
            '2026-01',
            '2026-02',
        ])
    })

    it('clamps monthsBack and validates analyticsMonthsSchema', () => {
        assert.equal(analyticsMonthsSchema.safeParse(12).success, true)
        assert.equal(analyticsMonthsSchema.safeParse(0).success, false)
        assert.equal(analyticsMonthsSchema.safeParse(37).success, false)
        assert.equal(analyticsMonthsSchema.safeParse(6.5).success, false)
    })
})

describe('computeAdminAnalytics', () => {
    const now = new Date('2026-12-23T12:00:00.000Z')
    const plans: AnalyticsPlanInput[] = [
        {
            id: 'plan-monthly',
            name: 'Starter Monthly',
            billingInterval: 'monthly',
            currency: 'INR',
            basePrice: 1000,
            durationDays: 30,
            isActive: true,
        },
        {
            id: 'plan-yearly',
            name: 'Hospital Annual',
            billingInterval: 'yearly',
            currency: 'INR',
            basePrice: 12000,
            durationDays: 365,
            isActive: true,
        },
        {
            id: 'plan-usd',
            name: 'Global Monthly',
            billingInterval: 'monthly',
            currency: 'USD',
            basePrice: 50,
            durationDays: 30,
            isActive: true,
        },
    ]

    const subscriptions: AnalyticsSubscriptionInput[] = [
        {
            clinicId: 'c1',
            planId: 'plan-monthly',
            status: 'active',
            expiresAt: '2027-01-10T00:00:00.000Z',
            basePrice: 1000,
            durationDays: 30,
            currency: 'INR',
        },
        {
            clinicId: 'c2',
            planId: 'plan-yearly',
            status: 'active',
            expiresAt: '2027-06-01T00:00:00.000Z',
            basePrice: 12000,
            durationDays: 365,
            currency: 'INR',
        },
        {
            clinicId: 'c3',
            planId: 'plan-usd',
            status: 'active',
            expiresAt: '2027-01-20T00:00:00.000Z',
            basePrice: 50,
            durationDays: 30,
            currency: 'USD',
        },
        {
            clinicId: 'c4',
            planId: 'plan-monthly',
            status: 'trial',
            expiresAt: '2026-12-30T00:00:00.000Z',
            basePrice: 1000,
            durationDays: 30,
            currency: 'INR',
        },
        {
            clinicId: 'c5',
            planId: 'plan-monthly',
            status: 'active',
            expiresAt: '2026-12-01T00:00:00.000Z', // drifted past 7d grace -> expired
            basePrice: 1000,
            durationDays: 30,
            currency: 'INR',
        },
        {
            clinicId: 'c6',
            planId: 'plan-monthly',
            status: 'suspended',
            expiresAt: '2026-12-20T00:00:00.000Z',
            basePrice: 1000,
            durationDays: 30,
            currency: 'INR',
        },
    ]

    const orders: AnalyticsOrderInput[] = [
        {
            id: 'o1',
            clinicId: 'c1',
            planId: 'plan-monthly',
            couponId: 'coup-1',
            status: 'approved',
            baseAmount: 1000,
            discountAmount: 200,
            taxableAmount: 800,
            gstAmount: 144,
            totalAmount: 944,
            currency: 'INR',
            reviewedAt: '2026-12-10T10:00:00.000Z',
            createdAt: '2026-12-09T10:00:00.000Z',
        },
        {
            id: 'o2',
            clinicId: 'c2',
            planId: 'plan-yearly',
            couponId: null,
            status: 'approved',
            baseAmount: 12000,
            discountAmount: 0,
            taxableAmount: null, // fallback: total - gst
            gstAmount: 2160,
            totalAmount: 14160,
            currency: 'INR',
            reviewedAt: '2026-10-15T10:00:00.000Z',
            createdAt: '2026-10-14T10:00:00.000Z',
        },
        {
            id: 'o3',
            clinicId: 'c3',
            planId: 'plan-usd',
            couponId: null,
            status: 'approved',
            baseAmount: 50,
            discountAmount: 0,
            taxableAmount: 50,
            gstAmount: 0,
            totalAmount: 50,
            currency: 'USD',
            reviewedAt: '2026-12-05T10:00:00.000Z',
            createdAt: '2026-12-05T09:00:00.000Z',
        },
        {
            id: 'o4',
            clinicId: 'c4',
            planId: 'plan-monthly',
            couponId: null,
            status: 'utr_submitted',
            baseAmount: 1000,
            discountAmount: 0,
            taxableAmount: 1000,
            gstAmount: 180,
            totalAmount: 1180,
            currency: 'INR',
            reviewedAt: null,
            createdAt: '2026-12-20T10:00:00.000Z',
        },
        {
            id: 'o5',
            clinicId: 'c5',
            planId: 'plan-monthly',
            couponId: null,
            status: 'rejected',
            baseAmount: 1000,
            discountAmount: 0,
            taxableAmount: 1000,
            gstAmount: 180,
            totalAmount: 1180,
            currency: 'INR',
            reviewedAt: '2026-12-11T10:00:00.000Z',
            createdAt: '2026-12-11T09:00:00.000Z',
        },
        {
            id: 'o6',
            clinicId: 'c1',
            planId: 'plan-monthly',
            couponId: null,
            status: 'approved',
            baseAmount: 1000,
            discountAmount: 0,
            taxableAmount: 1000,
            gstAmount: 180,
            totalAmount: 1180,
            currency: 'INR',
            reviewedAt: '2026-08-01T10:00:00.000Z', // outside 3m window
            createdAt: '2026-08-01T09:00:00.000Z',
        },
    ]

    it('separates currencies strictly, fills 0-value months, and ignores unapproved orders', () => {
        const result = computeAdminAnalytics({
            now,
            monthsBack: 3,
            totalClinics: 8,
            orders,
            subscriptions,
            plans,
        })

        assert.deepEqual(result.months, ['2026-10', '2026-11', '2026-12'])
        assert.deepEqual(result.currencies, ['INR', 'USD'])

        const inr = result.byCurrency.INR
        assert.equal(inr.approvedOrderCount, 2)
        assert.equal(inr.totalBaseRevenue, 12800)
        assert.equal(inr.totalGstRevenue, 2304)
        assert.equal(inr.totalGrossRevenue, 15104)
        assert.equal(inr.couponOrdersCount, 1)
        assert.equal(inr.couponRevenueTotal, 944)
        assert.equal(inr.totalDiscountGiven, 200)
        assert.equal(inr.monthlyRevenue.length, 3)
        assert.equal(inr.monthlyRevenue[1].month, '2026-11')
        assert.equal(inr.monthlyRevenue[1].totalAmount, 0)
        assert.equal(inr.monthlyRevenue[1].orderCount, 0)

        const usd = result.byCurrency.USD
        assert.equal(usd.approvedOrderCount, 1)
        assert.equal(usd.totalBaseRevenue, 50)
        assert.equal(usd.totalGstRevenue, 0)
        assert.equal(usd.totalGrossRevenue, 50)
        assert.equal(usd.activePaidClinics, 1)
        assert.equal(usd.arpuBase, 50)
        assert.equal(usd.couponOrdersCount, 0)

        const expectedInrMrr = 1000 + (12000 * 30) / 365
        assert.equal(inr.activePaidClinics, 2)
        assert.equal(inr.estimatedMrrBase, Math.round(expectedInrMrr * 100) / 100)
        assert.equal(inr.arpuBase, Math.round((expectedInrMrr / 2) * 100) / 100)
    })

    it('computes effective status counts, conversion %, and order status counts', () => {
        const result = computeAdminAnalytics({
            now,
            monthsBack: 3,
            totalClinics: 8,
            orders,
            subscriptions,
            plans,
        })

        assert.equal(result.kpis.totalClinics, 8)
        assert.equal(result.kpis.totalPaidClinics, 3)
        assert.equal(result.kpis.trialToPaidConversionPct, 50) // 3 paid / 6 observed clinics
        assert.equal(result.kpis.activeCount, 3)
        assert.equal(result.kpis.trialCount, 1)
        assert.equal(result.kpis.expiredCount, 1)
        assert.equal(result.kpis.suspendedCount, 1)
        assert.equal(result.kpis.churnedOrExpiredCount, 2)
        assert.deepEqual(result.orderStatusCounts, {
            pendingPayment: 0,
            utrSubmitted: 1,
            approved: 4,
            rejected: 1,
            cancelled: 0,
        })
    })

    it('produces separated GST filing summaries sorted newest-first per currency', () => {
        const months = buildRecentUtcMonths(now, 3)
        const trend = buildMonthlyRevenueTrend(orders, months, ['INR', 'USD'])
        const gstRows = buildMonthlyGstSummary(trend)
        const inrRows = gstRows.filter((row) => row.currency === 'INR')
        assert.deepEqual(
            inrRows.map((row) => row.month),
            ['2026-12', '2026-11', '2026-10'],
        )
        assert.equal(inrRows[0].taxableAmount, 800)
        assert.equal(inrRows[0].gstAmount, 144)
        assert.equal(inrRows[0].totalAmount, 944)
        assert.equal(inrRows[1].totalAmount, 0)
        assert.equal(inrRows[2].taxableAmount, 12000)

        const planRows = buildPlanRevenueBreakdown(orders, plans, new Set(months))
        assert.equal(planRows.length, 3)
        assert.equal(planRows[0].currency, 'INR')
        assert.equal(planRows[0].planName, 'Hospital Annual')
        assert.equal(planRows[0].billingInterval, 'yearly')
        assert.equal(planRows[2].currency, 'USD')
        assert.equal(planRows[2].planName, 'Global Monthly')
    })

    it('defaults missing order currency to INR in buildPlanRevenueBreakdown consistently with trend and KPIs', () => {
        const months = buildRecentUtcMonths(now, 3)
        const nullCurrencyOrder: AnalyticsOrderInput = {
            id: 'o-null-curr',
            clinicId: 'c3',
            planId: 'plan-usd',
            couponId: null,
            status: 'approved',
            baseAmount: 100,
            discountAmount: 0,
            taxableAmount: 100,
            gstAmount: 18,
            totalAmount: 118,
            currency: null,
            reviewedAt: '2026-12-12T10:00:00.000Z',
            createdAt: '2026-12-12T09:00:00.000Z',
        }
        const breakdown = buildPlanRevenueBreakdown([nullCurrencyOrder], plans, new Set(months))
        const trend = buildMonthlyRevenueTrend([nullCurrencyOrder], months, ['INR', 'USD'])
        assert.equal(breakdown.length, 1)
        assert.equal(breakdown[0].currency, 'INR')
        const inrTrendDec = trend.find((point) => point.currency === 'INR' && point.month === '2026-12')
        assert.equal(inrTrendDec?.totalAmount, 118)
    })

    it('handles empty datasets cleanly with zero KPIs and default INR currency', () => {
        const result = computeAdminAnalytics({
            now,
            monthsBack: 6,
            totalClinics: 0,
            orders: [],
            subscriptions: [],
            plans: [],
        })
        assert.deepEqual(result.currencies, ['INR'])
        assert.equal(result.months.length, 6)
        assert.equal(result.kpis.trialToPaidConversionPct, 0)
        assert.equal(result.byCurrency.INR.arpuBase, 0)
        assert.equal(result.byCurrency.INR.totalGrossRevenue, 0)
    })
})

describe('Analytics and lifecycle security & UI contracts', () => {
    it('guards /admin/analytics page with force-dynamic, requirePlatformAdminPage(), and analytics:read RBAC', () => {
        const page = readRepoFile('src/app/admin/(console)/analytics/page.tsx')
        assert.match(page, /export const dynamic = ['"]force-dynamic['"]/)
        assert.match(page, /requirePlatformAdminPage\(\)/)
        assert.match(page, /resolveAdminRolePermission\(admin\.role,\s*['"]analytics:read['"]\)/)
        assert.match(page, /notFound\(\)/)
    })

    it('keeps admin-analytics.ts strictly server-only, RBAC-gated, and free of raw UTR selection', () => {
        const action = readRepoFile('src/actions/admin-analytics.ts')
        assert.match(action, /^'use server'/)
        assert.doesNotMatch(action, /^export (?!async function|interface|type)\w+/m)
        assert.match(action, /requirePlatformAdminAction\('analytics:read'\)/)
        assert.doesNotMatch(action, /utr_number/)
        assert.doesNotMatch(action, /subscription_coupons/)
        assert.match(action, /clinicsCountRes\.error \|\| clinicsCountRes\.count === null/)
    })

    it('defines race-free delete_unused_coupon_atomic RPC in migration 20261244 with service_role-only grants', () => {
        const sql = readRepoFile('supabase/migrations/20261244_admin_panel_enhancements.sql')
        const fnMatch = sql.match(
            /CREATE OR REPLACE FUNCTION public\.delete_unused_coupon_atomic\([\s\S]*?\$\$;/,
        )
        assert.ok(fnMatch, 'Expected delete_unused_coupon_atomic RPC definition')
        const fnSql = fnMatch[0]
        assert.match(fnSql, /SECURITY DEFINER/)
        assert.match(fnSql, /SET search_path = public/)
        assert.match(fnSql, /FROM public\.subscription_coupons\s+WHERE id = p_coupon_id\s+FOR UPDATE;/)
        assert.match(fnSql, /redemptions_count > 0/)
        assert.match(fnSql, /FROM public\.subscription_orders\s+WHERE coupon_id = p_coupon_id/)
        assert.match(fnSql, /DELETE FROM public\.subscription_coupons/)
        assert.match(
            sql,
            /REVOKE EXECUTE ON FUNCTION public\.delete_unused_coupon_atomic\(UUID\) FROM PUBLIC, anon, authenticated;/,
        )
        assert.match(
            sql,
            /GRANT EXECUTE ON FUNCTION public\.delete_unused_coupon_atomic\(UUID\) TO service_role;/,
        )
    })

    it('keeps saas-admin.ts strictly use-server compliant with atomic coupon delete, effective plan counts, and no UTR leak', () => {
        const action = readRepoFile('src/actions/saas-admin.ts')
        assert.match(action, /^'use server'/)
        assert.doesNotMatch(action, /^export (?!async function|interface|type)\w+/m)
        assert.match(action, /export async function deleteAdminPlan\(/)
        assert.match(action, /export async function deleteAdminCoupon\(/)
        assert.match(action, /export async function listAdminCouponRedemptions\(/)
        assert.match(action, /subsCountRes\.error \|\| subsCountRes\.count === null/)
        assert.match(action, /ordersCountRes\.error \|\| ordersCountRes\.count === null/)
        const redemptionFnMatch = action.match(
            /export async function listAdminCouponRedemptions[\s\S]*?export async function deleteAdminCoupon/,
        )
        assert.ok(redemptionFnMatch, 'Expected listAdminCouponRedemptions implementation')
        assert.doesNotMatch(redemptionFnMatch[0], /utr_number/)

        const deleteCouponMatch = action.match(
            /export async function deleteAdminCoupon[\s\S]*?export async function upsertAdminCoupon/,
        )
        assert.ok(deleteCouponMatch, 'Expected deleteAdminCoupon implementation')
        assert.match(deleteCouponMatch[0], /rpc\(\s*['"]delete_unused_coupon_atomic['"]/)
        assert.match(deleteCouponMatch[0], /isMissingRpcError\(rpcError\)/)
        assert.doesNotMatch(deleteCouponMatch[0], /\.from\(['"]subscription_coupons['"]\)\s*\.delete\(/)

        const listPlansMatch = action.match(
            /export async function listAdminPlans[\s\S]*?export async function deleteAdminPlan/,
        )
        assert.ok(listPlansMatch, 'Expected listAdminPlans implementation')
        assert.match(listPlansMatch[0], /\.select\(['"]plan_id, status, expires_at['"]\)/)
        assert.match(listPlansMatch[0], /getEffectiveSubscriptionStatus\(/)

        const clinicNamesMatch = action.match(
            /async function fetchClinicNamesMap[\s\S]*?function matchesAuditSearch/,
        )
        assert.ok(clinicNamesMatch, 'Expected fetchClinicNamesMap implementation')
        assert.match(clinicNamesMatch[0], /logSaasAdminError\(['"]admin_clinic_names_chunk_failed['"]/)
        assert.doesNotMatch(clinicNamesMatch[0], /if \(error\) break/)
    })

    it('avoids secrets, process.env, and window.confirm across analytics, plans, and coupons clients', () => {
        const files = [
            'src/components/admin/AdminAnalyticsClient.tsx',
            'src/components/admin/PlansAdminClient.tsx',
            'src/components/admin/CouponsAdminClient.tsx',
        ]
        for (const file of files) {
            const content = readRepoFile(file)
            assert.doesNotMatch(
                content,
                /SUPABASE_SERVICE_ROLE_KEY|LICENSE_SIGNING_PRIVATE_KEY_PEM|PLATFORM_ADMIN_EMAILS|process\.env\./,
                `Found secret/env reference in ${file}`,
            )
            assert.doesNotMatch(content, /window\.confirm\(/, `Found window.confirm in ${file}`)
        }
        const plans = readRepoFile('src/components/admin/PlansAdminClient.tsx')
        const coupons = readRepoFile('src/components/admin/CouponsAdminClient.tsx')
        const analytics = readRepoFile('src/components/admin/AdminAnalyticsClient.tsx')
        assert.match(plans, /AlertDialog/)
        assert.match(plans, /Active subscribers affected/)
        assert.match(plans, /active\/trial/)
        assert.match(coupons, /AlertDialog/)
        assert.match(coupons, /Redemptions/)
        assert.match(coupons, /onClick=\{closeRedemptions\}/)
        assert.match(analytics, /exportToCSV/)
        assert.match(analytics, /ResponsiveContainer/)
        assert.match(analytics, /Export Monthly GST CSV/)
        assert.doesNotMatch(analytics, /ReceiptIndianRupee/)
        assert.match(analytics, /Coupon-Attributed Revenue \(\{analytics\.monthsBack\}m · \{activeCurrency\}\)/)
    })
})
