import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import {
    adminCouponInputSchema,
    adminPlanInputSchema,
    buildSafeAdminNextPath,
    computeAdminOverviewMetrics,
    extendClinicSubscriptionSchema,
    getPlatformEnvReadiness,
    isStaleServerActionError,
    updateClinicSubscriptionStatusSchema,
} from '../src/lib/licensing/saas-admin-schema.ts'

function readRepoFile(relPath: string): string {
    return fs.readFileSync(path.join(process.cwd(), relPath), 'utf8')
}

describe('buildSafeAdminNextPath', () => {
    it('allows /admin and nested /admin paths', () => {
        assert.equal(buildSafeAdminNextPath('/admin'), '/admin')
        assert.equal(buildSafeAdminNextPath('/admin/subscriptions'), '/admin/subscriptions')
        assert.equal(buildSafeAdminNextPath('/admin/clinics?status=trial'), '/admin/clinics?status=trial')
    })

    it('rejects open redirects, non-admin paths, and /admin/login loops', () => {
        assert.equal(buildSafeAdminNextPath(null), '/admin')
        assert.equal(buildSafeAdminNextPath(''), '/admin')
        assert.equal(buildSafeAdminNextPath('//evil.com/admin'), '/admin')
        assert.equal(buildSafeAdminNextPath('/admin\\evil'), '/admin')
        assert.equal(buildSafeAdminNextPath('https://evil.com/admin'), '/admin')
        assert.equal(buildSafeAdminNextPath('/dashboard'), '/admin')
        assert.equal(buildSafeAdminNextPath('/admin/login'), '/admin')
        assert.equal(buildSafeAdminNextPath('/admin/login?next=/admin'), '/admin')
        assert.equal(buildSafeAdminNextPath('/administrator'), '/admin')
    })
})

describe('adminPlanInputSchema', () => {
    const validPlan = {
        slug: 'clinic-pro-monthly',
        name: 'Clinic Pro Monthly',
        description: 'Monthly tier for growing clinics',
        billingInterval: 'monthly' as const,
        durationDays: 30,
        basePrice: 1999,
        currency: 'INR',
        gstPercent: 18,
        features: ['Core EHR', 'Billing'],
        maxProviders: 5,
        maxStaff: 15,
        maxLocations: 2,
        maxSpecialties: 10,
        maxTransfers: 2,
        isHighlighted: false,
        isActive: true,
        sortOrder: 1,
    }

    it('accepts valid plan input and normalizes slug & currency', () => {
        const parsed = adminPlanInputSchema.parse({
            ...validPlan,
            slug: '  Clinic-Pro-Monthly  ',
            currency: 'inr',
        })
        assert.equal(parsed.slug, 'clinic-pro-monthly')
        assert.equal(parsed.currency, 'INR')
    })

    it('rejects negative price, zero duration/quotas, GST > 100, and invalid slug', () => {
        assert.equal(adminPlanInputSchema.safeParse({ ...validPlan, basePrice: -1 }).success, false)
        assert.equal(adminPlanInputSchema.safeParse({ ...validPlan, durationDays: 0 }).success, false)
        assert.equal(adminPlanInputSchema.safeParse({ ...validPlan, maxProviders: 0 }).success, false)
        assert.equal(adminPlanInputSchema.safeParse({ ...validPlan, gstPercent: 101 }).success, false)
        assert.equal(adminPlanInputSchema.safeParse({ ...validPlan, slug: 'bad slug!' }).success, false)
    })
})

describe('adminCouponInputSchema', () => {
    it('uppercases valid coupon codes and accepts flat/percent discounts', () => {
        const pct = adminCouponInputSchema.parse({
            code: '  launch20 ',
            discountType: 'percent',
            discountValue: 20,
            maxRedemptions: 100,
            minBaseAmount: 999,
            validFrom: '2026-12-01T00:00:00.000Z',
            validUntil: '2026-12-31T23:59:59.000Z',
            isActive: true,
        })
        assert.equal(pct.code, 'LAUNCH20')

        const flat = adminCouponInputSchema.parse({
            code: 'FLAT500',
            discountType: 'flat',
            discountValue: 500,
            maxRedemptions: null,
            minBaseAmount: 1000,
            validFrom: null,
            validUntil: null,
            isActive: true,
        })
        assert.equal(flat.discountValue, 500)
    })

    it('rejects percent > 100, zero/negative value, and inverted validity window', () => {
        assert.equal(
            adminCouponInputSchema.safeParse({
                code: 'TOO_HIGH',
                discountType: 'percent',
                discountValue: 101,
                minBaseAmount: 0,
                isActive: true,
            }).success,
            false,
        )
        assert.equal(
            adminCouponInputSchema.safeParse({
                code: 'ZERO',
                discountType: 'flat',
                discountValue: 0,
                minBaseAmount: 0,
                isActive: true,
            }).success,
            false,
        )
        assert.equal(
            adminCouponInputSchema.safeParse({
                code: 'INVERTED',
                discountType: 'flat',
                discountValue: 100,
                minBaseAmount: 0,
                validFrom: '2026-12-31T00:00:00.000Z',
                validUntil: '2026-12-01T00:00:00.000Z',
                isActive: true,
            }).success,
            false,
        )
    })
})

describe('subscription mutation schemas', () => {
    it('validates extendClinicSubscriptionSchema and updateClinicSubscriptionStatusSchema', () => {
        const clinicId = '11111111-1111-4111-8111-111111111111'
        const planId = '22222222-2222-4222-8222-222222222222'
        assert.equal(
            extendClinicSubscriptionSchema.safeParse({
                clinicId,
                planId,
                addDays: 30,
                reason: 'Manual renewal verified',
            }).success,
            true,
        )
        assert.equal(
            extendClinicSubscriptionSchema.safeParse({
                clinicId,
                planId,
                addDays: 0,
                reason: 'Bad days',
            }).success,
            false,
        )
        assert.equal(
            extendClinicSubscriptionSchema.safeParse({
                clinicId,
                planId,
                addDays: 30,
                reason: 'x',
            }).success,
            false,
        )
        assert.equal(
            updateClinicSubscriptionStatusSchema.safeParse({
                clinicId,
                status: 'suspended',
                reason: 'Chargeback reported',
            }).success,
            true,
        )
        assert.equal(
            updateClinicSubscriptionStatusSchema.safeParse({
                clinicId,
                status: 'deleted',
                reason: 'Invalid status',
            }).success,
            false,
        )
    })
})

describe('computeAdminOverviewMetrics', () => {
    it('computes clinic status buckets, expiring-in-7d count, revenue this month, and MRR', () => {
        const now = new Date('2026-12-23T12:00:00.000Z')
        const metrics = computeAdminOverviewMetrics({
            now,
            totalClinics: 5,
            subscriptions: [
                { status: 'active', expiresAt: '2026-12-28T12:00:00.000Z', basePrice: 999, durationDays: 30 },
                { status: 'active', expiresAt: '2027-06-23T12:00:00.000Z', basePrice: 8999, durationDays: 365 },
                { status: 'trial', expiresAt: '2026-12-25T12:00:00.000Z', basePrice: 999, durationDays: 30 },
                { status: 'suspended', expiresAt: '2026-12-10T12:00:00.000Z', basePrice: 4999, durationDays: 183 },
            ],
            orders: [
                { status: 'utr_submitted', totalAmount: 1178.82, reviewedAt: null },
                { status: 'approved', totalAmount: 1178.82, reviewedAt: '2026-12-05T10:00:00.000Z' },
                { status: 'approved', totalAmount: 5898.82, reviewedAt: '2026-11-28T10:00:00.000Z' },
                { status: 'rejected', totalAmount: 1178.82, reviewedAt: '2026-12-06T10:00:00.000Z' },
            ],
            activeLicensesCount: 2,
        })

        assert.equal(metrics.totalClinics, 5)
        assert.equal(metrics.activeCount, 2)
        assert.equal(metrics.trialCount, 1)
        assert.equal(metrics.suspendedCount, 1)
        assert.equal(metrics.expiringIn7DaysCount, 2)
        assert.equal(metrics.pendingOrdersCount, 1)
        assert.equal(metrics.activeLicensesCount, 2)
        assert.equal(metrics.revenueThisMonth, 1178.82)
        assert.equal(metrics.estimatedMrr, Math.round((999 + (8999 * 30) / 365) * 100) / 100)
    })
})

describe('getPlatformEnvReadiness', () => {
    it('returns boolean flags only and never leaks env values', () => {
        const fakeSecret = 'super-secret-value-do-not-leak'
        const items = getPlatformEnvReadiness({
            NEXT_PUBLIC_SUPABASE_URL: 'https://example.supabase.co',
            NEXT_PUBLIC_SUPABASE_ANON_KEY: fakeSecret,
            SUPABASE_SERVICE_ROLE_KEY: fakeSecret,
            PLATFORM_ADMIN_EMAILS: 'admin@example.com',
            LICENSE_SIGNING_PRIVATE_KEY_PEM: '',
            LICENSE_SIGNING_PUBLIC_KEY_PEM: '   ',
            LICENSE_KEY_ID: 'dpro-key-1',
            SAAS_UPI_VPA: undefined,
            SAAS_SUPPORT_WHATSAPP: '919999999999',
        })

        const serialized = JSON.stringify(items)
        assert.doesNotMatch(serialized, /super-secret-value-do-not-leak/)
        assert.doesNotMatch(serialized, /admin@example\.com/)
        assert.doesNotMatch(serialized, /919999999999/)

        const byKey = new Map(items.map((item) => [item.key, item.configured]))
        assert.equal(byKey.get('SUPABASE_SERVICE_ROLE_KEY'), true)
        assert.equal(byKey.get('LICENSE_SIGNING_PRIVATE_KEY_PEM'), false)
        assert.equal(byKey.get('LICENSE_SIGNING_PUBLIC_KEY_PEM'), false)
        assert.equal(byKey.get('SAAS_UPI_VPA'), false)
    })
})

describe('SaaS Admin portal security & routing contracts', () => {
    it('redirects unauthenticated /admin/* requests to /admin/login?next=...', () => {
        const middleware = readRepoFile('src/lib/supabase/middleware.ts')
        assert.match(middleware, /'\/admin\/login'/)
        assert.match(middleware, /\/admin\/login\?next=/)
    })

    it('guards admin console layout and every page with requirePlatformAdminPage()', () => {
        const guardedFiles = [
            'src/app/admin/(console)/layout.tsx',
            'src/app/admin/(console)/page.tsx',
            'src/app/admin/(console)/clinics/page.tsx',
            'src/app/admin/(console)/plans/page.tsx',
            'src/app/admin/(console)/coupons/page.tsx',
            'src/app/admin/(console)/audit/page.tsx',
        ]
        for (const file of guardedFiles) {
            const content = readRepoFile(file)
            assert.match(content, /requirePlatformAdminPage\(\)/, `Expected guard in ${file}`)
            assert.match(content, /export const dynamic = ['"]force-dynamic['"]/, `Expected force-dynamic in ${file}`)
        }
    })

    it('does not expose server secrets in any new admin client component', () => {
        const clientFiles = [
            'src/components/admin/AdminLoginClient.tsx',
            'src/components/admin/AdminShell.tsx',
            'src/components/admin/ClinicsAdminClient.tsx',
            'src/components/admin/PlansAdminClient.tsx',
            'src/components/admin/CouponsAdminClient.tsx',
            'src/components/admin/AuditHealthClient.tsx',
        ]
        for (const file of clientFiles) {
            const content = readRepoFile(file)
            assert.doesNotMatch(
                content,
                /SUPABASE_SERVICE_ROLE_KEY|LICENSE_SIGNING_PRIVATE_KEY_PEM|PLATFORM_ADMIN_EMAILS|process\.env\./,
                `Found secret/env reference in ${file}`,
            )
        }
    })

    it('supports native project dark/light theme with ModeToggle and fast navigation config', () => {
        const shell = readRepoFile('src/components/admin/AdminShell.tsx')
        const globals = readRepoFile('src/app/globals.css')
        const vercel = readRepoFile('vercel.json')
        const nextConfig = readRepoFile('next.config.ts')
        assert.doesNotMatch(shell, /data-admin-surface="light"/)
        assert.match(shell, /ModeToggle/)
        assert.match(shell, /bg-background/)
        assert.match(shell, /bg-sidebar/)
        assert.match(globals, /@custom-variant dark \(&:is\(\.dark \*\)\);/)
        assert.match(vercel, /"regions":\s*\["bom1"\]/)
        assert.match(nextConfig, /staleTimes/)
        assert.equal(fs.existsSync(path.join(process.cwd(), 'src/app/admin/(console)/loading.tsx')), true)
        assert.equal(fs.existsSync(path.join(process.cwd(), 'src/app/admin/subscriptions/loading.tsx')), true)
    })

    it('avoids literal backticks in plans copy and keeps subscription badge on one line', () => {
        const plans = readRepoFile('src/components/admin/PlansAdminClient.tsx')
        const subscriptionsPage = readRepoFile('src/app/admin/subscriptions/page.tsx')
        assert.doesNotMatch(plans, /`\/pricing`/)
        assert.match(subscriptionsPage, /whitespace-nowrap[^>]*>[\s\S]*Access Protected · Supabase Synced/)
    })

    it('allows Cloudflare Web Analytics beacon in CSP', () => {
        const middleware = readRepoFile('src/lib/supabase/middleware.ts')
        assert.match(middleware, /https:\/\/static\.cloudflareinsights\.com/)
        assert.match(middleware, /https:\/\/cloudflareinsights\.com/)
    })

    it('detects stale Server Action deployment-skew errors cleanly', () => {
        assert.equal(isStaleServerActionError({ name: 'UnrecognizedActionError', message: 'oops' }), true)
        assert.equal(
            isStaleServerActionError(new Error('Failed to find Server Action "deadbeef". This request might be from an older or newer deployment.')),
            true,
        )
        assert.equal(isStaleServerActionError(new Error('Server action "x" was not found on the server.')), true)
        assert.equal(isStaleServerActionError(new Error('Invalid login credentials')), false)
        assert.equal(isStaleServerActionError(null), false)
        assert.equal(isStaleServerActionError('string error'), false)
    })

    it('navigates with full reload on admin login and recovers from stale Server Action errors', () => {
        const loginClient = readRepoFile('src/components/admin/AdminLoginClient.tsx')
        assert.match(loginClient, /window\.location\.assign\(/)
        assert.doesNotMatch(loginClient, /router\.push\(/)
        assert.doesNotMatch(loginClient, /router\.refresh\(/)
        assert.match(loginClient, /isStaleServerActionError\(/)
        assert.match(loginClient, /A new version was deployed\. Please refresh the page and try again\./)
        assert.match(loginClient, /if \(!redirecting\)/)
    })

    it('navigates with full reload on admin sign-out and clinic login', () => {
        const shell = readRepoFile('src/components/admin/AdminShell.tsx')
        assert.match(shell, /window\.location\.assign\('\/admin\/login'\)/)
        assert.doesNotMatch(shell, /router\.push\(/)
        assert.doesNotMatch(shell, /router\.refresh\(/)

        const loginPage = readRepoFile('src/app/login/page.tsx')
        assert.match(loginPage, /window\.location\.assign\(/)
        assert.doesNotMatch(loginPage, /router\.push\(/)
        assert.doesNotMatch(loginPage, /router\.refresh\(/)
        assert.match(loginPage, /isStaleServerActionError\(/)
    })
})
