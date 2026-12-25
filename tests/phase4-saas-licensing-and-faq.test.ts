import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
    LICENSE_TOKEN_PREFIX,
    canonicalizeLicensePayload,
    createLocalLicenseVerifier,
    formatLicenseToken,
    generateInstallationId,
    parseLicenseToken,
    signLicensePayload,
    verifyLocalLicense,
    type LicensePayload,
} from '../src/lib/licensing/ecdsa-license.ts'
import {
    GRACE_PERIOD_DAYS,
    calculateOrderPricing,
    evaluateSubscriptionAccess,
} from '../src/lib/licensing/subscription-policy.ts'
import {
    FAQ_CATEGORIES,
    buildFaqJsonLd,
    serializeJsonLd,
} from '../src/lib/faq-data.ts'
import {
    PUBLIC_INFO_PAGES,
    PUBLIC_INFO_PATHS,
    isPublicInfoPath,
} from '../src/lib/public-pages.ts'

const root = resolve(import.meta.dirname, '..')
const readRepoFile = (rel: string) => readFileSync(resolve(root, rel), 'utf8')

const MIGRATION_PATH = 'supabase/migrations/20261241_phase4_saas_subscriptions_and_licenses.sql'
const DB_TEST_PATH = 'tests/db-security-integration.sql'

const SAAS_TABLES = [
    'subscription_plans',
    'subscription_coupons',
    'clinic_subscriptions',
    'subscription_orders',
    'clinic_licenses',
] as const

const ADMIN_READ_ARRAY = "ARRAY['clinic_owner', 'clinic_admin']"

function extractFunctionBody(sql: string, fnName: string): string {
    const start = sql.indexOf(`CREATE OR REPLACE FUNCTION public.${fnName}(`)
    assert.notEqual(start, -1, `Expected function public.${fnName} to exist`)
    const end = sql.indexOf('$$;', start)
    assert.notEqual(end, -1, `Expected closing $$; for public.${fnName}`)
    return sql.slice(start, end + 3)
}

function extractPolicyBlock(sql: string, policyName: string): string {
    const start = sql.indexOf(`CREATE POLICY "${policyName}"`)
    assert.notEqual(start, -1, `Expected policy "${policyName}" to exist`)
    const end = sql.indexOf(';', start)
    assert.notEqual(end, -1, `Expected terminating semicolon for policy "${policyName}"`)
    return sql.slice(start, end + 1)
}

describe('migration 20261241: Phase 4 SaaS schema & RLS', () => {
    it('should create all five SaaS tables with RLS enabled', () => {
        const sql = readRepoFile(MIGRATION_PATH)
        for (const table of SAAS_TABLES) {
            assert.match(
                sql,
                new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${table}\\s*\\(`),
                `Missing CREATE TABLE for public.${table}`,
            )
            assert.match(
                sql,
                new RegExp(`ALTER TABLE public\\.${table} ENABLE ROW LEVEL SECURITY;`),
                `Missing ENABLE ROW LEVEL SECURITY for public.${table}`,
            )
        }
    })

    it('should define required columns, checks, and unique normalized UTR partial index', () => {
        const sql = readRepoFile(MIGRATION_PATH)

        assert.match(sql, /billing_interval\s+TEXT NOT NULL CHECK \(billing_interval IN \('monthly', 'half_yearly', 'yearly'\)\)/)
        assert.match(sql, /duration_days\s+INTEGER NOT NULL CHECK \(duration_days > 0\)/)
        assert.match(sql, /base_price\s+NUMERIC(?:\(\d+,\s*\d+\))? NOT NULL CHECK \(base_price >= 0\)/)
        assert.match(sql, /gst_percent\s+NUMERIC(?:\(\d+,\s*\d+\))? NOT NULL DEFAULT 18/)
        assert.match(sql, /discount_type\s+TEXT NOT NULL CHECK \(discount_type IN \('percent', 'flat'\)\)/)
        assert.match(sql, /status\s+TEXT NOT NULL DEFAULT 'trial' CHECK \(status IN \('trial', 'active', 'grace_read_only', 'expired', 'suspended'\)\)/)
        assert.match(sql, /status\s+TEXT NOT NULL DEFAULT 'pending_payment' CHECK \(status IN \('pending_payment', 'utr_submitted', 'approved', 'rejected', 'cancelled'\)\)/)

        // Partial unique index preventing UTR replay regardless of case or whitespace
        assert.match(
            sql,
            /CREATE UNIQUE INDEX IF NOT EXISTS \w+\s+ON public\.subscription_orders\s*\(\s*upper\(btrim\(utr_number\)\)\s*\)\s+WHERE utr_number IS NOT NULL;/i,
        )

        // Lookup / cron indexes
        assert.match(
            sql,
            /CREATE INDEX IF NOT EXISTS \w+\s+ON public\.subscription_orders\s*\(\s*clinic_id,\s*created_at DESC\s*\);/i,
        )
        assert.match(
            sql,
            /CREATE INDEX IF NOT EXISTS \w+\s+ON public\.clinic_subscriptions\s*\(\s*status,\s*expires_at\s*\);/i,
        )
    })

    it('should seed the 3 starter subscription plans idempotently', () => {
        const sql = readRepoFile(MIGRATION_PATH)
        assert.match(sql, /INSERT INTO public\.subscription_plans/)
        assert.match(sql, /'starter-monthly'[\s\S]*?'monthly'[\s\S]*?30[\s\S]*?999/)
        assert.match(sql, /'growth-6-month'[\s\S]*?'half_yearly'[\s\S]*?183[\s\S]*?4999/)
        assert.match(sql, /'clinic-annual'[\s\S]*?'yearly'[\s\S]*?365[\s\S]*?8999/)
        assert.match(sql, /ON CONFLICT \(slug\) DO NOTHING;/)
    })

    it('should allow public SELECT on active plans only and keep subscription_coupons service_role-only', () => {
        const sql = readRepoFile(MIGRATION_PATH)

        const plansRead = extractPolicyBlock(sql, 'Public read active subscription plans')
        assert.match(plansRead, /ON public\.subscription_plans FOR SELECT/)
        assert.match(plansRead, /TO anon, authenticated/)
        assert.match(plansRead, /USING \(is_active = true\)/)

        // No client write policies on subscription_plans
        assert.doesNotMatch(
            sql,
            /CREATE POLICY "[^"]+"[^;]*?ON public\.subscription_plans FOR (?:ALL|INSERT|UPDATE|DELETE)/,
        )
        // No policies whatsoever for anon/authenticated on subscription_coupons
        assert.doesNotMatch(
            sql,
            /CREATE POLICY "[^"]+"[^;]*?ON public\.subscription_coupons\b/,
        )
        assert.match(
            sql,
            /REVOKE ALL ON public\.subscription_coupons FROM PUBLIC, anon, authenticated;/,
        )
        assert.match(
            sql,
            /REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public\.subscription_plans FROM PUBLIC, anon, authenticated;/,
        )
    })

    it('should restrict clinic_subscriptions, subscription_orders, and clinic_licenses reads to owner/admin with zero client writes', () => {
        const sql = readRepoFile(MIGRATION_PATH)

        const clinicTables = [
            { table: 'clinic_subscriptions', policy: 'Clinic admins read clinic subscriptions' },
            { table: 'subscription_orders', policy: 'Clinic admins read subscription orders' },
            { table: 'clinic_licenses', policy: 'Clinic admins read clinic licenses' },
        ] as const

        for (const { table, policy } of clinicTables) {
            const readPolicy = extractPolicyBlock(sql, policy)
            assert.match(readPolicy, new RegExp(`ON public\\.${table} FOR SELECT`))
            assert.match(readPolicy, /TO authenticated/)
            assert.ok(readPolicy.includes(`public.has_clinic_role(clinic_id, ${ADMIN_READ_ARRAY})`))
            assert.doesNotMatch(
                sql,
                new RegExp(`CREATE POLICY "[^"]+"[^;]*?ON public\\.${table} FOR (?:ALL|INSERT|UPDATE|DELETE)`),
            )
            assert.match(
                sql,
                new RegExp(`REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public\\.${table} FROM PUBLIC, anon, authenticated;`),
            )
            assert.match(
                sql,
                new RegExp(`REVOKE SELECT ON public\\.${table} FROM PUBLIC, anon;`),
            )
        }
    })

    it('should define service_role-only approve_subscription_order_atomic with row locking and expiry stacking', () => {
        const sql = readRepoFile(MIGRATION_PATH)
        const fn = extractFunctionBody(sql, 'approve_subscription_order_atomic')

        assert.match(fn, /p_order_id\s+UUID/)
        assert.match(fn, /p_actor_email\s+TEXT/)
        assert.match(fn, /p_key_id\s+TEXT/)
        assert.match(fn, /p_payload\s+JSONB/)
        assert.match(fn, /p_signature_b64\s+TEXT/)
        assert.match(fn, /SECURITY DEFINER/)
        assert.match(fn, /SET search_path = public/)
        assert.match(fn, /FROM public\.subscription_orders[\s\S]*?FOR UPDATE/)
        assert.match(fn, /status <> 'utr_submitted'/)
        assert.match(fn, /FROM public\.subscription_plans[\s\S]*?FOR UPDATE/)
        assert.match(fn, /FROM public\.subscription_coupons[\s\S]*?FOR UPDATE/)
        assert.match(fn, /max_redemptions IS NULL OR [\w.]*redemptions_count < [\w.]*max_redemptions/)
        assert.match(fn, /GREATEST\([\s\S]*?expires/)
        assert.doesNotMatch(fn, /v_existing\./)
        assert.match(fn, /make_interval\(days => /)
        assert.match(fn, /INSERT INTO public\.clinic_subscriptions/)
        assert.match(fn, /last_reminded_bucket = NULL/)
        assert.match(fn, /UPDATE public\.subscription_orders/)
        assert.match(fn, /status = 'approved'/)
        assert.match(fn, /INSERT INTO public\.clinic_licenses/)

        assert.match(
            sql,
            /REVOKE EXECUTE ON FUNCTION public\.approve_subscription_order_atomic\(UUID, TEXT, TEXT, JSONB, TEXT\) FROM PUBLIC, anon, authenticated;/,
        )
        assert.match(
            sql,
            /GRANT EXECUTE ON FUNCTION public\.approve_subscription_order_atomic\(UUID, TEXT, TEXT, JSONB, TEXT\) TO service_role;/,
        )
    })

    it('should attach handle_updated_at triggers on mutable SaaS tables', () => {
        const sql = readRepoFile(MIGRATION_PATH)
        for (const table of ['subscription_plans', 'subscription_coupons', 'clinic_subscriptions', 'subscription_orders']) {
            assert.match(
                sql,
                new RegExp(`ON public\\.${table}[\\s\\S]*?EXECUTE FUNCTION public\\.handle_updated_at\\(\\);`),
                `Missing updated_at trigger on public.${table}`,
            )
        }
    })

    it('should cover Phase 4 SaaS RLS, UTR replay, and anti-self-approval checks in db-security-integration.sql', () => {
        const dbTest = readRepoFile(DB_TEST_PATH)
        assert.match(dbTest, /-- 14\. Phase 4:/)
        assert.match(dbTest, /subscription_coupons/)
        assert.match(dbTest, /subscription_orders/)
        assert.match(dbTest, /clinic_licenses/)
        assert.match(dbTest, /approve_subscription_order_atomic/)
        assert.match(dbTest, /utr-p4-dup1/i)
        assert.match(dbTest, /has_function_privilege\('anon', 'public\.approve_subscription_order_atomic/)
        assert.match(dbTest, /has_function_privilege\('authenticated', 'public\.approve_subscription_order_atomic/)
        assert.match(dbTest, /has_function_privilege\('service_role', 'public\.approve_subscription_order_atomic/)
    })
})

describe('ECDSA P-256 license engine', () => {
    const { privateKey, publicKey } = generateKeyPairSync('ec', {
        namedCurve: 'prime256v1',
        publicKeyEncoding: { type: 'spki', format: 'pem' },
        privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    })
    const otherKeyPair = generateKeyPairSync('ec', {
        namedCurve: 'prime256v1',
        publicKeyEncoding: { type: 'spki', format: 'pem' },
        privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    })

    const basePayload: LicensePayload = {
        version: 1,
        keyId: 'key-2026-01',
        clinicId: '11111111-1111-4111-8111-111111111111',
        installationId: 'DPRO-INST-ABCD-1234-EF56',
        planSlug: 'clinic-annual',
        issuedAt: '2026-12-01T00:00:00.000Z',
        expiresAt: '2027-12-01T00:00:00.000Z',
        quotas: {
            maxProviders: 15,
            maxStaff: 50,
            maxLocations: 5,
            maxSpecialties: 20,
            maxTransfers: 5,
        },
    }

    it('should canonicalize payload keys deterministically regardless of insertion order', () => {
        const reordered: LicensePayload = {
            quotas: {
                maxTransfers: 5,
                maxSpecialties: 20,
                maxLocations: 5,
                maxStaff: 50,
                maxProviders: 15,
            },
            expiresAt: basePayload.expiresAt,
            issuedAt: basePayload.issuedAt,
            planSlug: basePayload.planSlug,
            installationId: basePayload.installationId,
            clinicId: basePayload.clinicId,
            keyId: basePayload.keyId,
            version: 1,
        }

        assert.equal(canonicalizeLicensePayload(basePayload), canonicalizeLicensePayload(reordered))
    })

    it('should round-trip sign and verify a valid ECDSA P-256 license token', async () => {
        const signature = signLicensePayload(basePayload, privateKey)
        const token = formatLicenseToken(basePayload, signature)
        assert.ok(token.startsWith(`${LICENSE_TOKEN_PREFIX}.`))

        const parsed = parseLicenseToken(token)
        assert.equal(parsed.ok, true)

        const result = verifyLocalLicense(
            token,
            '  dpro-inst-abcd-1234-ef56  ',
            publicKey,
            '2026-12-23T09:00:00.000Z',
        )
        assert.deepEqual(result, { ok: true, payload: basePayload })

        const verifier = createLocalLicenseVerifier(publicKey)
        const viaAdapter = await verifier.verify(token, basePayload.installationId)
        assert.equal(viaAdapter.ok, true)
    })

    it('should reject tampered payload, wrong key, wrong installationId, and expired tokens', () => {
        const signature = signLicensePayload(basePayload, privateKey)
        const token = formatLicenseToken(basePayload, signature)

        // Tamper payload (bump maxProviders)
        const tamperedPayload: LicensePayload = {
            ...basePayload,
            quotas: { ...basePayload.quotas, maxProviders: 99 },
        }
        const tamperedToken = formatLicenseToken(tamperedPayload, signature)
        assert.deepEqual(
            verifyLocalLicense(tamperedToken, basePayload.installationId, publicKey, '2026-12-23T09:00:00.000Z'),
            { ok: false, reason: 'invalid_signature' },
        )

        // Verify with wrong public key
        assert.deepEqual(
            verifyLocalLicense(token, basePayload.installationId, otherKeyPair.publicKey, '2026-12-23T09:00:00.000Z'),
            { ok: false, reason: 'invalid_signature' },
        )

        // Wrong installationId
        assert.deepEqual(
            verifyLocalLicense(token, 'DPRO-INST-0000-0000-0000', publicKey, '2026-12-23T09:00:00.000Z'),
            { ok: false, reason: 'installation_mismatch' },
        )

        // Empty installationId
        assert.deepEqual(
            verifyLocalLicense(token, '   ', publicKey, '2026-12-23T09:00:00.000Z'),
            { ok: false, reason: 'installation_mismatch' },
        )

        // Expired at exact expiry timestamp and after
        assert.deepEqual(
            verifyLocalLicense(token, basePayload.installationId, publicKey, basePayload.expiresAt),
            { ok: false, reason: 'expired' },
        )
        assert.deepEqual(
            verifyLocalLicense(token, basePayload.installationId, publicKey, '2028-01-01T00:00:00.000Z'),
            { ok: false, reason: 'expired' },
        )
    })

    it('should fail closed on missing public key, malformed token, and invalid payload', () => {
        const signature = signLicensePayload(basePayload, privateKey)
        const token = formatLicenseToken(basePayload, signature)

        assert.deepEqual(verifyLocalLicense(token, basePayload.installationId, ''), {
            ok: false,
            reason: 'missing_key',
        })
        assert.deepEqual(verifyLocalLicense(token, basePayload.installationId, '   '), {
            ok: false,
            reason: 'missing_key',
        })

        for (const badToken of ['', 'not-a-token', 'DPRO0.abc.def', 'DPRO1.not!b64.abc', 'DPRO1.e30.']) {
            assert.deepEqual(
                verifyLocalLicense(badToken, basePayload.installationId, publicKey),
                { ok: false, reason: 'invalid_format' },
            )
        }

        // Validly signed invalid JSON shape
        const badPayload = { version: 2, keyId: '' } as unknown as LicensePayload
        const badPayloadSig = signLicensePayload(badPayload, privateKey)
        const badPayloadToken = formatLicenseToken(badPayload, badPayloadSig)
        assert.deepEqual(
            verifyLocalLicense(badPayloadToken, basePayload.installationId, publicKey),
            { ok: false, reason: 'invalid_payload' },
        )
    })

    it('should generate unique installation IDs matching DPRO-INST-XXXX-XXXX-XXXX', () => {
        const id1 = generateInstallationId()
        const id2 = generateInstallationId()
        assert.match(id1, /^DPRO-INST-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/)
        assert.match(id2, /^DPRO-INST-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/)
        assert.notEqual(id1, id2)
    })
})

describe('subscription pricing math & grace policy', () => {
    it('should calculate ₹999 + 18% GST = ₹1,178.82 exactly', () => {
        assert.deepEqual(calculateOrderPricing(999, 18), {
            baseAmount: 999,
            discountAmount: 0,
            taxableAmount: 999,
            gstAmount: 179.82,
            totalAmount: 1178.82,
        })
    })

    it('should clamp percent and flat coupons so taxableAmount never goes below zero', () => {
        // 10% off ₹999 = ₹99.90 discount, taxable ₹899.10, GST ₹161.84, total ₹1060.94
        assert.deepEqual(
            calculateOrderPricing(999, 18, { discountType: 'percent', discountValue: 10 }),
            {
                baseAmount: 999,
                discountAmount: 99.9,
                taxableAmount: 899.1,
                gstAmount: 161.84,
                totalAmount: 1060.94,
            },
        )

        // Flat coupon exceeding base amount clamps to baseAmount
        assert.deepEqual(
            calculateOrderPricing(999, 18, { discountType: 'flat', discountValue: 5000 }),
            {
                baseAmount: 999,
                discountAmount: 999,
                taxableAmount: 0,
                gstAmount: 0,
                totalAmount: 0,
            },
        )

        // Percent > 100 clamps to 100%
        assert.deepEqual(
            calculateOrderPricing(999, 18, { discountType: 'percent', discountValue: 150 }),
            {
                baseAmount: 999,
                discountAmount: 999,
                taxableAmount: 0,
                gstAmount: 0,
                totalAmount: 0,
            },
        )

        // Inactive, maxed, below-minimum, and expired coupons produce zero discount
        assert.equal(
            calculateOrderPricing(999, 18, { discountType: 'flat', discountValue: 100, isActive: false }).discountAmount,
            0,
        )
        assert.equal(
            calculateOrderPricing(999, 18, {
                discountType: 'flat',
                discountValue: 100,
                maxRedemptions: 5,
                redemptionsCount: 5,
            }).discountAmount,
            0,
        )
        assert.equal(
            calculateOrderPricing(999, 18, {
                discountType: 'flat',
                discountValue: 100,
                minBaseAmount: 1000,
            }).discountAmount,
            0,
        )
        assert.equal(
            calculateOrderPricing(
                999,
                18,
                { discountType: 'flat', discountValue: 100, validUntil: '2026-01-01T00:00:00.000Z' },
                '2026-12-23T00:00:00.000Z',
            ).discountAmount,
            0,
        )

        // Rejects non-finite inputs
        assert.throws(() => calculateOrderPricing(Number.NaN, 18), RangeError)
        assert.throws(() => calculateOrderPricing(999, Number.POSITIVE_INFINITY), RangeError)
        assert.throws(() => calculateOrderPricing(999, -1), RangeError)
        assert.throws(() => calculateOrderPricing(999, 101), RangeError)

        // Clamps negative basePrice to 0
        assert.deepEqual(calculateOrderPricing(-50, 18), {
            baseAmount: 0,
            discountAmount: 0,
            taxableAmount: 0,
            gstAmount: 0,
            totalAmount: 0,
        })
    })

    it('should evaluate trial, active, 7-day grace_read_only, expired, and suspended access states', () => {
        assert.equal(GRACE_PERIOD_DAYS, 7)

        // Existing clinic without subscription row stays usable with renewal prompt
        assert.deepEqual(evaluateSubscriptionAccess(null, '2026-12-23T00:00:00.000Z'), {
            state: 'trial',
            canWrite: true,
            canRead: true,
            daysRemaining: null,
            shouldPromptRenewal: true,
        })

        // Active with >7 days left
        assert.deepEqual(
            evaluateSubscriptionAccess(
                { status: 'active', expiresAt: '2027-01-22T00:00:00.000Z' },
                '2026-12-23T00:00:00.000Z',
            ),
            {
                state: 'active',
                canWrite: true,
                canRead: true,
                daysRemaining: 30,
                shouldPromptRenewal: false,
            },
        )

        // Active with 7 days left prompts renewal
        assert.deepEqual(
            evaluateSubscriptionAccess(
                { status: 'active', expiresAt: '2026-12-30T00:00:00.000Z' },
                '2026-12-23T00:00:00.000Z',
            ),
            {
                state: 'active',
                canWrite: true,
                canRead: true,
                daysRemaining: 7,
                shouldPromptRenewal: true,
            },
        )

        // Within 7-day grace window: read-only
        assert.deepEqual(
            evaluateSubscriptionAccess(
                { status: 'active', expiresAt: '2026-12-20T00:00:00.000Z' },
                '2026-12-23T00:00:00.000Z',
            ),
            {
                state: 'grace_read_only',
                canWrite: false,
                canRead: true,
                daysRemaining: 0,
                shouldPromptRenewal: true,
            },
        )

        // Past 7-day grace window: expired, still readable for medico-legal/export access
        assert.deepEqual(
            evaluateSubscriptionAccess(
                { status: 'active', expiresAt: '2026-12-10T00:00:00.000Z' },
                '2026-12-23T00:00:00.000Z',
            ),
            {
                state: 'expired',
                canWrite: false,
                canRead: true,
                daysRemaining: 0,
                shouldPromptRenewal: true,
            },
        )

        // Suspended: write blocked, read retained
        assert.deepEqual(
            evaluateSubscriptionAccess(
                { status: 'suspended', expiresAt: '2027-01-22T00:00:00.000Z' },
                '2026-12-23T00:00:00.000Z',
            ),
            {
                state: 'suspended',
                canWrite: false,
                canRead: true,
                daysRemaining: 30,
                shouldPromptRenewal: true,
            },
        )
    })
})

describe('Task 13: public /pricing, /#pricing, and /faq contracts', () => {
    it('should register /pricing and /faq in PUBLIC_INFO_PAGES for middleware allowlist and footer links', () => {
        assert.ok(PUBLIC_INFO_PATHS.includes('/pricing'), 'Expected /pricing in PUBLIC_INFO_PATHS')
        assert.ok(PUBLIC_INFO_PATHS.includes('/faq'), 'Expected /faq in PUBLIC_INFO_PATHS')
        assert.equal(isPublicInfoPath('/pricing'), true)
        assert.equal(isPublicInfoPath('/faq'), true)
        assert.ok(PUBLIC_INFO_PAGES.some(page => page.href === '/pricing' && page.shortLabel === 'Pricing'))
        assert.ok(PUBLIC_INFO_PAGES.some(page => page.href === '/faq' && page.shortLabel === 'FAQ'))

        const middleware = readRepoFile('src/lib/supabase/middleware.ts')
        assert.match(middleware, /\.\.\.PUBLIC_INFO_PATHS/)

        const footer = readRepoFile('src/components/public/PublicLinksFooter.tsx')
        assert.match(footer, /PUBLIC_INFO_PAGES/)
    })

    it('should expose all 6 required FAQ categories and XSS-safe FAQPage JSON-LD', () => {
        const expectedCategories = [
            'Getting Started',
            'Plans & UPI Payments',
            'Subscription Activation & Transfers',
            'Clinical EHR & Specialties',
            'Security & Data Privacy',
            'Patient Portal & Support',
        ]
        assert.deepEqual(
            FAQ_CATEGORIES.map(category => category.title),
            expectedCategories,
        )

        for (const category of FAQ_CATEGORIES) {
            assert.ok(category.id.length > 0)
            assert.ok(category.items.length >= 2, `Expected at least 2 Q&As in ${category.title}`)
            for (const item of category.items) {
                assert.ok(item.question.trim().length > 0)
                assert.ok(item.answer.trim().length > 0)
                const combined = `${item.question} ${item.answer}`
                assert.doesNotMatch(combined, /auth_leaked_password_protection/i)
                assert.doesNotMatch(combined, /leaked password protection/i)
                assert.doesNotMatch(combined, /HIPAA certified/i)
                assert.doesNotMatch(combined, /100%\s*DPDP compliant/i)
                assert.doesNotMatch(combined, /BEGIN (?:EC )?PRIVATE KEY/)
            }
        }

        const jsonLd = buildFaqJsonLd()
        assert.equal(jsonLd['@context'], 'https://schema.org')
        assert.equal(jsonLd['@type'], 'FAQPage')
        const totalQuestions = FAQ_CATEGORIES.reduce((sum, category) => sum + category.items.length, 0)
        assert.equal(jsonLd.mainEntity.length, totalQuestions)
        assert.equal(jsonLd.mainEntity[0]['@type'], 'Question')
        assert.equal(jsonLd.mainEntity[0].acceptedAnswer['@type'], 'Answer')

        const serialized = serializeJsonLd({ danger: '</script><script>alert(1)</script>' })
        assert.doesNotMatch(serialized, /</)
        assert.match(serialized, /\\u003c\/script>/)
    })

    it('should provide PricingSection with filters, GST math, honest coupon note, and zero hardcoded secrets/VPA', () => {
        const pricing = readRepoFile('src/components/landing/PricingSection.tsx')
        assert.match(pricing, /'use client'/)
        assert.match(pricing, /export interface PricingPlanDTO/)
        assert.match(pricing, /export function PricingSection/)
        assert.match(pricing, /id="pricing"/)
        assert.match(pricing, /calculateOrderPricing/)
        assert.match(pricing, /buildWhatsAppLink/)
        assert.match(pricing, /onValidateCoupon\?/)
        assert.match(pricing, /Have a coupon code\?/)
        assert.match(pricing, /Apply Coupon/)
        assert.match(pricing, /Coupon verification is applied at checkout after sign-in/i)
        assert.match(pricing, /Subscribe Now/)
        assert.match(pricing, /\/signup\?plan=/)
        assert.match(pricing, /\/login\?next=/)
        for (const label of ['All', 'Monthly', '6-Month', 'Yearly']) {
            assert.ok(pricing.includes(label), `Expected filter label ${label}`)
        }
        // No hardcoded UPI VPA, personal phone number, or private signing key
        assert.doesNotMatch(pricing, /[a-z0-9._-]+@(?:upi|ybl|okaxis|okhdfcbank|okicici|oksbi|paytm|ibl|axl)\b/i)
        assert.doesNotMatch(pricing, /BEGIN (?:EC )?PRIVATE KEY/)
        assert.doesNotMatch(pricing, /wa\.me\/\d+/)
        assert.doesNotMatch(pricing, /91\d{10}|\+91[\s-]?\d{10}/)
        assert.doesNotMatch(pricing, /from-teal-500 to-blue-600[^>]*text-white/)
        assert.doesNotMatch(pricing, /auth_leaked_password_protection/i)
        assert.doesNotMatch(pricing, /TODO|example\.com/i)
    })

    it('should wire Pricing & FAQ in LandingNavbar (desktop + mobile) and mount #pricing on /', () => {
        const navbar = readRepoFile('src/components/landing/LandingNavbar.tsx')
        const pricingLinkMatches = navbar.match(/href="\/pricing"/g) ?? []
        const faqLinkMatches = navbar.match(/href="\/faq"/g) ?? []
        assert.ok(pricingLinkMatches.length >= 2, 'Expected /pricing link in both desktop and mobile nav')
        assert.ok(faqLinkMatches.length >= 2, 'Expected /faq link in both desktop and mobile nav')

        const home = readRepoFile('src/app/page.tsx')
        assert.match(home, /PricingSection/)
        assert.match(home, /subscription_plans/)
        assert.match(home, /SAAS_SUPPORT_WHATSAPP/)
        const pricingIndex = home.indexOf('<PricingSection')
        const finalCtaIndex = home.indexOf('<FinalCtaBand')
        assert.ok(pricingIndex !== -1 && finalCtaIndex !== -1 && pricingIndex < finalCtaIndex, 'Expected PricingSection before FinalCtaBand')
    })

    it('should implement standalone /pricing page and accessible /faq page with escaped JSON-LD', () => {
        const pricingPage = readRepoFile('src/app/pricing/page.tsx')
        assert.match(pricingPage, /export const dynamic = ['"]force-dynamic['"]/)
        assert.match(pricingPage, /export const metadata/)
        assert.match(pricingPage, /PricingSection/)
        assert.match(pricingPage, /subscription_plans/)
        assert.match(pricingPage, /SAAS_SUPPORT_WHATSAPP/)
        assert.match(pricingPage, /LandingNavbar/)
        assert.match(pricingPage, /PublicLinksFooter/)
        assert.doesNotMatch(pricingPage, /BEGIN (?:EC )?PRIVATE KEY/)

        const faqPage = readRepoFile('src/app/faq/page.tsx')
        assert.match(faqPage, /export const metadata/)
        assert.match(faqPage, /PublicInfoShell/)
        assert.match(faqPage, /currentPath="\/faq"/)
        assert.match(faqPage, /FAQ_CATEGORIES/)
        assert.match(faqPage, /<details[\s>]/)
        assert.match(faqPage, /<summary[\s>]/)
        assert.match(faqPage, /application\/ld\+json/)
        assert.match(faqPage, /serializeJsonLd\(buildFaqJsonLd\(\)\)/)
        assert.doesNotMatch(faqPage, /JSON\.stringify\(buildFaqJsonLd\(\)\)/)
        assert.doesNotMatch(faqPage, /auth_leaked_password_protection/i)
        assert.doesNotMatch(faqPage, /leaked password protection/i)
    })
})

describe('Task 14: clinic subscription schema, actions, and activation UI', () => {
    it('should validate and normalize UTRs, orders, license keys, transfer requests, and UPI URIs', async () => {
        const schema = await import('../src/lib/licensing/subscription-schema.ts')

        // UTR normalization & regex bounds (8..22 uppercase alphanumeric)
        assert.equal(schema.normalizeUtr('  abc12345def  '), 'ABC12345DEF')
        assert.match('ABC12345DEF', schema.UTR_REGEX)
        assert.equal(schema.maskUtrLast4('412345678901'), '****8901')

        const validUtr = schema.submitOrderUtrSchema.safeParse({
            orderId: '11111111-1111-4111-8111-111111111111',
            utrNumber: '  4123456789ab  ',
        })
        assert.equal(validUtr.success, true)
        if (validUtr.success) {
            assert.equal(validUtr.data.utrNumber, '4123456789AB')
        }

        for (const badUtr of ['', 'SHORT1', 'A'.repeat(23), 'UTR-1234-5678', '1234 5678 9012', '<script>alert(1)</script>']) {
            const parsed = schema.submitOrderUtrSchema.safeParse({
                orderId: '11111111-1111-4111-8111-111111111111',
                utrNumber: badUtr,
            })
            assert.equal(parsed.success, false, `Expected invalid UTR to fail: ${badUtr}`)
        }

        // Order schema strips any client-supplied price/discount/tax fields
        const tamperedOrder = schema.createSubscriptionOrderSchema.safeParse({
            planSlug: 'growth-6-month',
            couponCode: '  save10 ',
            contactWhatsapp: '+91 9876543210',
            billingName: 'Sunrise Clinic',
            billingAddress: 'MG Road, Bengaluru',
            base_amount: 1,
            discount_amount: 4998,
            gst_amount: 0,
            total_amount: 1,
        })
        assert.equal(tamperedOrder.success, true)
        if (tamperedOrder.success) {
            assert.equal(tamperedOrder.data.couponCode, 'SAVE10')
            assert.equal('base_amount' in tamperedOrder.data, false)
            assert.equal('discount_amount' in tamperedOrder.data, false)
            assert.equal('gst_amount' in tamperedOrder.data, false)
            assert.equal('total_amount' in tamperedOrder.data, false)
        }

        // Coupon schema normalizes uppercase
        const couponParsed = schema.validateCouponSchema.safeParse({ code: '  launch20  ', planSlug: 'clinic-annual' })
        assert.equal(couponParsed.success, true)
        if (couponParsed.success) {
            assert.equal(couponParsed.data.code, 'LAUNCH20')
        }

        // License key & transfer reason validation
        assert.equal(schema.activateLicenseKeySchema.safeParse({ licenseKey: 'short' }).success, false)
        assert.equal(schema.requestLicenseTransferSchema.safeParse({ reason: 'abc' }).success, false)
        assert.equal(
            schema.requestLicenseTransferSchema.safeParse({ reason: 'Moved clinic workstation to new server.' }).success,
            true,
        )

        // UPI URI builder
        assert.equal(
            schema.buildUpiPaymentUri({
                vpa: 'merchant@bank',
                payeeName: 'Doctors Pro',
                amount: 1178.82,
                note: 'Order DPRO-ORD-1',
            }),
            'upi://pay?pa=merchant%40bank&pn=Doctors%20Pro&am=1178.82&cu=INR&tn=Order%20DPRO-ORD-1',
        )
        assert.equal(
            schema.buildUpiPaymentUri({
                vpa: '   ',
                payeeName: 'Doctors Pro',
                amount: 1178.82,
                note: 'Order DPRO-ORD-1',
            }),
            '',
        )
        assert.equal(
            schema.buildUpiPaymentUri({
                vpa: 'merchant@bank',
                payeeName: 'Doctors Pro',
                amount: 0,
                note: 'Order DPRO-ORD-1',
            }),
            '',
        )
    })

    it('should enforce clinic:manage guards, server-side pricing, UTR uniqueness, and LicenseVerifier in src/actions/subscriptions.ts', () => {
        const actions = readRepoFile('src/actions/subscriptions.ts')
        assert.match(actions, /'use server'/)

        // Required exports
        for (const fnName of [
            'validateCouponPublic',
            'createSubscriptionOrder',
            'submitOrderUtr',
            'activateLicenseKey',
            'requestLicenseTransfer',
            'getClinicSubscriptionSummary',
        ]) {
            assert.match(actions, new RegExp(`export async function ${fnName}\\(`), `Missing export ${fnName}`)
        }

        // Service-role client helper fails closed and disables session persistence via shared module
        assert.match(actions, /getServiceRoleSupabaseClient/)
        const serviceHelper = readRepoFile('src/lib/supabase/service.ts')
        assert.match(serviceHelper, /SUPABASE_SERVICE_ROLE_KEY/)
        assert.match(serviceHelper, /persistSession:\s*false/)
        assert.match(serviceHelper, /autoRefreshToken:\s*false/)

        // clinic:manage guard on all clinic-scoped actions
        const manageGuardMatches = actions.match(/requireClinicContext\('clinic:manage'\)/g) ?? []
        assert.ok(manageGuardMatches.length >= 5, 'Expected requireClinicContext(\'clinic:manage\') on all 5 clinic actions')

        // Server-side pricing via calculateOrderPricing & zero trust of client amounts
        assert.match(actions, /calculateOrderPricing\(/)
        assert.doesNotMatch(actions, /raw\.total_amount|raw\.discount_amount|raw\.base_amount|raw\.gst_amount/)

        // Duplicate UTR (23505) returns sanitized error message
        assert.match(actions, /23505/)
        assert.match(actions, /This UTR has already been submitted/)
        assert.match(actions, /\.eq\('status',\s*'pending_payment'\)/)

        // LicenseVerifier delegation + ARS fail-closed + clinicId/installationId + revocation check
        assert.match(actions, /LICENSE_VERIFIER_MODE/)
        assert.match(actions, /External ARS license verifier is not configured/)
        assert.match(actions, /createLocalLicenseVerifier\(/)
        assert.match(actions, /LICENSE_SIGNING_PUBLIC_KEY_PEM/)
        assert.match(actions, /result\.payload\.clinicId !== guard\.ctx\.clinicId/)
        assert.match(actions, /revoked_at/)

        // Hardening: suspended rejection, older-key downgrade guard, no unpersisted installationId fallback, explicit planMatch error handling
        assert.match(actions, /\.select\('id, plan_id, installation_id, status, expires_at'\)/)
        assert.match(actions, /subscription\.status === 'suspended'/)
        assert.match(actions, /This subscription is suspended\. Please contact support to reactivate\./)
        assert.match(actions, /\.neq\('status',\s*'suspended'\)/)
        assert.match(actions, /\.or\(`expires_at\.is\.null,expires_at\.lte\.\$\{result\.payload\.expiresAt\}`\)/)
        assert.match(actions, /Unable to activate license: subscription is suspended or a newer license is already active\./)
        assert.match(actions, /newExpiresMs < existingExpiresMs/)
        assert.match(actions, /A newer active license is already applied for this hospital\./)
        assert.match(actions, /Failed to initialize hospital subscription\. Please retry\./)
        assert.doesNotMatch(actions, /refetched\?\.installation_id \? String\(refetched\.installation_id\) : generatedId/)
        assert.match(actions, /planMatchError/)
        assert.match(actions, /license_plan_lookup_failed/)
        assert.match(actions, /if \(!planMatch\?\.id\)/)

        // Audit logging without raw UTR/secret leakage
        const auditMatches = actions.match(/logAuditEvent\(/g) ?? []
        assert.ok(auditMatches.length >= 4, 'Expected logAuditEvent calls across mutations')
        assert.match(actions, /maskUtrLast4\(/)
        assert.doesNotMatch(actions, /LICENSE_SIGNING_PRIVATE_KEY_PEM/)
    })

    it('should provide SubscriptionManager, /settings/subscription page, SubscriptionBanner, and Settings link', () => {
        const manager = readRepoFile('src/components/settings/SubscriptionManager.tsx')
        assert.match(manager, /'use client'/)
        assert.match(manager, /export function SubscriptionManager/)
        assert.match(manager, /buildUpiPaymentUri/)
        assert.match(manager, /buildWhatsAppLink/)
        assert.match(manager, /createSubscriptionOrder/)
        assert.match(manager, /submitOrderUtr/)
        assert.match(manager, /activateLicenseKey/)
        assert.match(manager, /requestLicenseTransfer/)
        assert.match(manager, /validateCouponPublic/)
        assert.match(manager, /upiConfig\.configured/)
        assert.match(manager, /supportWhatsApp/)
        assert.doesNotMatch(manager, /SUPABASE_SERVICE_ROLE_KEY|LICENSE_SIGNING_PRIVATE_KEY_PEM/)
        assert.doesNotMatch(manager, /[a-z0-9._-]+@(?:upi|ybl|okaxis|okhdfcbank|okicici|oksbi|paytm|ibl|axl)\b/i)

        const subPage = readRepoFile('src/app/(dashboard)/settings/subscription/page.tsx')
        assert.match(subPage, /getActiveClinicContext/)
        assert.match(subPage, /clinic:manage/)
        assert.match(subPage, /getClinicSubscriptionSummary/)
        assert.match(subPage, /SubscriptionManager/)
        assert.match(subPage, /role="alert"/)

        const banner = readRepoFile('src/components/app/SubscriptionBanner.tsx')
        assert.match(banner, /export function SubscriptionBanner/)
        assert.match(banner, /canManageClinic/)
        assert.match(banner, /\/settings\/subscription/)
        assert.match(banner, /print:hidden/)
        assert.match(banner, /ask your hospital owner/i)

        const layout = readRepoFile('src/app/(dashboard)/layout.tsx')
        assert.match(layout, /SubscriptionBanner/)
        assert.match(layout, /evaluateSubscriptionAccess/)
        assert.match(layout, /clinic_subscriptions/)

        const settingsPage = readRepoFile('src/app/(dashboard)/settings/page.tsx')
        assert.match(settingsPage, /\/settings\/subscription/)
    })
})

describe('Task 15: platform operator approval console', () => {
    it('should fail closed and perform exact case-insensitive trimmed email matching in isPlatformAdminEmail', async () => {
        const { isPlatformAdminEmail } = await import('../src/lib/auth/platform-admin.ts')

        // Unset / empty / whitespace allowlist always denies
        assert.equal(isPlatformAdminEmail('ops@doctorspro.in', undefined), false)
        assert.equal(isPlatformAdminEmail('ops@doctorspro.in', ''), false)
        assert.equal(isPlatformAdminEmail('ops@doctorspro.in', '   ,  , '), false)

        // Missing / empty / whitespace email always denies
        assert.equal(isPlatformAdminEmail(null, 'ops@doctorspro.in'), false)
        assert.equal(isPlatformAdminEmail(undefined, 'ops@doctorspro.in'), false)
        assert.equal(isPlatformAdminEmail('', 'ops@doctorspro.in'), false)
        assert.equal(isPlatformAdminEmail('   ', 'ops@doctorspro.in'), false)

        // Exact case-insensitive trimmed match against comma-separated allowlist
        const allowlist = '  Ops@DoctorsPro.in , billing-admin@doctorspro.in, '
        assert.equal(isPlatformAdminEmail('ops@doctorspro.in', allowlist), true)
        assert.equal(isPlatformAdminEmail('  OPS@doctorspro.in  ', allowlist), true)
        assert.equal(isPlatformAdminEmail('billing-admin@doctorspro.in', allowlist), true)

        // Rejects non-allowlisted clinic owners and substring/suffix spoofs
        assert.equal(isPlatformAdminEmail('owner@someclinic.in', allowlist), false)
        assert.equal(isPlatformAdminEmail('fake-ops@doctorspro.in', allowlist), false)
        assert.equal(isPlatformAdminEmail('ops@doctorspro.in.evil.com', allowlist), false)
        assert.equal(isPlatformAdminEmail('ops@doctorspro', allowlist), false)
    })

    it('should keep src/actions/platform-admin.ts Next.js server-action compliant and fail closed on missing keys/auth', () => {
        const actions = readRepoFile('src/actions/platform-admin.ts')
        assert.match(actions, /^'use server'/m)

        // Only async functions should be exported as runtime values from a 'use server' module
        assert.doesNotMatch(actions, /export function /)
        assert.doesNotMatch(actions, /export const /)

        // Required server actions
        for (const fnName of [
            'listPendingSubscriptionOrders',
            'approveSubscriptionOrder',
            'rejectSubscriptionOrder',
            'revokeClinicLicense',
        ]) {
            assert.match(actions, new RegExp(`export async function ${fnName}\\(`), `Missing export ${fnName}`)
        }

        // Strict operator gate: unified RBAC helper backed by verified email, env allowlist bootstrap, DB roles & service role fail-closed
        assert.match(actions, /requirePlatformAdminAction\('subscriptions:read'\)/)
        assert.match(actions, /requirePlatformAdminAction\('subscriptions:approve'\)/)
        assert.match(actions, /requirePlatformAdminAction\('licenses:issue'\)/)
        assert.match(actions, /requirePlatformAdminAction\('licenses:revoke'\)/)

        const reqAdmin = readRepoFile('src/lib/auth/require-platform-admin.ts')
        assert.match(reqAdmin, /getAuthUser\(/)
        assert.match(reqAdmin, /isPlatformAdminEmail\(/)
        assert.match(reqAdmin, /PLATFORM_ADMIN_EMAILS/)
        assert.match(reqAdmin, /email_confirmed_at/)
        assert.match(reqAdmin, /getServiceRoleSupabaseClient/)
        const serviceHelper = readRepoFile('src/lib/supabase/service.ts')
        assert.match(serviceHelper, /NEXT_PUBLIC_SUPABASE_URL/)
        assert.match(serviceHelper, /SUPABASE_SERVICE_ROLE_KEY/)
        assert.match(serviceHelper, /persistSession:\s*false/)
        assert.match(serviceHelper, /autoRefreshToken:\s*false/)

        // Signing & atomic RPC contract
        assert.match(actions, /LICENSE_SIGNING_PRIVATE_KEY_PEM/)
        assert.match(actions, /signLicensePayload\(/)
        assert.match(actions, /formatLicenseToken\(/)
        assert.match(actions, /approve_subscription_order_atomic/)
        assert.match(actions, /p_order_id/)
        assert.match(actions, /p_actor_email/)
        assert.match(actions, /p_key_id/)
        assert.match(actions, /p_payload/)
        assert.match(actions, /p_signature_b64/)
        assert.match(actions, /installation_id/)
        assert.match(actions, /expiryWarning/)

        // Optimistic guards on reject & revoke + audit logging without leaking raw UTR/private keys
        assert.match(actions, /\.eq\('status',\s*'utr_submitted'\)/)
        assert.match(actions, /\.is\('revoked_at',\s*null\)/)
        const auditMatches = actions.match(/logAuditEvent\(/g) ?? []
        assert.ok(auditMatches.length >= 3, 'Expected logAuditEvent calls on approve, reject, and revoke')
        assert.doesNotMatch(actions, /console\.(?:log|error|warn)\([^)]*privateKey/i)
        assert.doesNotMatch(actions, /console\.(?:log|error|warn)\([^)]*utr_number/i)
        assert.doesNotMatch(actions, /BEGIN (?:EC )?PRIVATE KEY/)
    })

    it('should gate /admin/subscriptions with requirePlatformAdminPage RBAC and render SubscriptionAdminClient safely', () => {
        const page = readRepoFile('src/app/admin/subscriptions/page.tsx')
        assert.match(page, /export const dynamic = ['"]force-dynamic['"]/)
        assert.match(page, /requirePlatformAdminPage\('subscriptions:read'\)/)
        assert.match(page, /canApprove=\{resolveAdminRolePermission\(admin\.role,\s*'subscriptions:approve'\)\}/)
        assert.match(page, /canIssue=\{resolveAdminRolePermission\(admin\.role,\s*'licenses:issue'\)\}/)
        assert.match(page, /canRevoke=\{resolveAdminRolePermission\(admin\.role,\s*'licenses:revoke'\)\}/)
        assert.match(page, /listPendingSubscriptionOrders\(/)
        assert.match(page, /SubscriptionAdminClient/)

        const client = readRepoFile('src/components/admin/SubscriptionAdminClient.tsx')
        assert.match(client, /'use client'/)
        assert.match(client, /export function SubscriptionAdminClient/)
        assert.match(client, /approveSubscriptionOrder/)
        assert.match(client, /rejectSubscriptionOrder/)
        assert.match(client, /revokeClinicLicense/)
        assert.match(client, /role="alert"/)
        assert.match(client, /overflow-x-auto/)
        assert.match(client, /function formatDateTime\([\s\S]*?timeZone:\s*'Asia\/Kolkata'[\s\S]*?timeZoneName:\s*'short'/)
        assert.doesNotMatch(client, /LICENSE_SIGNING_PRIVATE_KEY_PEM|SUPABASE_SERVICE_ROLE_KEY|PLATFORM_ADMIN_EMAILS/)
    })
})

describe('Task 16: subscription expiry reminders (7/3/1 days)', () => {
    it('should match exact 7, 3, and 1-day remaining active/trial subscriptions and enforce bucket idempotency', async () => {
        const { findExpiringSubscriptions } = await import('../src/lib/notifications/reminder-dispatcher.ts')
        assert.equal(typeof findExpiringSubscriptions, 'function')

        const nowIso = '2026-12-23T09:00:00.000Z'
        const matches = findExpiringSubscriptions(
            [
                // Valid matches (exact 7, 3, 1 + fractional ceil cases + bucket progression)
                { id: 'active-7d', status: 'active', expires_at: '2026-12-30T09:00:00.000Z', last_reminded_bucket: null },
                { id: 'trial-7d-ceil', status: 'trial', expires_at: '2026-12-29T21:00:00.000Z', last_reminded_bucket: undefined },
                { id: 'active-3d', status: 'active', expires_at: '2026-12-26T09:00:00.000Z', last_reminded_bucket: 7 },
                { id: 'trial-1d', status: 'trial', expires_at: '2026-12-24T09:00:00.000Z', last_reminded_bucket: 3 },
                { id: 'active-1d-soon', status: 'active', expires_at: '2026-12-23T12:00:00.000Z', last_reminded_bucket: null },

                // Already reminded for the same bucket (idempotent skip)
                { id: 'dup-7d', status: 'active', expires_at: '2026-12-30T09:00:00.000Z', last_reminded_bucket: 7 },
                { id: 'dup-3d', status: 'trial', expires_at: '2026-12-26T09:00:00.000Z', last_reminded_bucket: 3 },
                { id: 'dup-1d', status: 'active', expires_at: '2026-12-24T09:00:00.000Z', last_reminded_bucket: 1 },

                // Excluded statuses
                { id: 'suspended-3d', status: 'suspended', expires_at: '2026-12-26T09:00:00.000Z', last_reminded_bucket: null },
                { id: 'expired-1d', status: 'expired', expires_at: '2026-12-24T09:00:00.000Z', last_reminded_bucket: null },
                { id: 'grace-1d', status: 'grace_read_only', expires_at: '2026-12-24T09:00:00.000Z', last_reminded_bucket: null },

                // Excluded non-target days, null, invalid, and already expired
                { id: 'active-10d', status: 'active', expires_at: '2027-01-02T09:00:00.000Z', last_reminded_bucket: null },
                { id: 'active-5d', status: 'active', expires_at: '2026-12-28T09:00:00.000Z', last_reminded_bucket: null },
                { id: 'active-2d', status: 'active', expires_at: '2026-12-25T09:00:00.000Z', last_reminded_bucket: null },
                { id: 'null-expiry', status: 'active', expires_at: null, last_reminded_bucket: null },
                { id: 'bad-expiry', status: 'active', expires_at: 'not-a-timestamp', last_reminded_bucket: null },
                { id: 'at-expiry', status: 'active', expires_at: nowIso, last_reminded_bucket: null },
                { id: 'past-expiry', status: 'active', expires_at: '2026-12-22T09:00:00.000Z', last_reminded_bucket: null },
            ],
            nowIso,
        )

        assert.deepEqual(matches, [
            { id: 'active-7d', bucket: 7 },
            { id: 'trial-7d-ceil', bucket: 7 },
            { id: 'active-3d', bucket: 3 },
            { id: 'trial-1d', bucket: 1 },
            { id: 'active-1d-soon', bucket: 1 },
        ])

        assert.deepEqual(findExpiringSubscriptions(null, nowIso), [])
        assert.deepEqual(findExpiringSubscriptions(undefined, nowIso), [])
        assert.throws(() => findExpiringSubscriptions([], 'invalid-date'), RangeError)
    })

    it('should extend /api/cron/reminders with idempotent expiry tracking and aggregate-only output', () => {
        const route = readRepoFile('src/app/api/cron/reminders/route.ts')
        assert.match(route, /findExpiringSubscriptions\(/)
        assert.match(route, /\.from\('clinic_subscriptions'\)/)
        assert.match(route, /\.in\('status',\s*\['active',\s*'trial'\]\)/)
        assert.match(route, /\.not\('expires_at',\s*'is',\s*null\)/)
        assert.match(route, /\.gt\('expires_at',\s*nowIso\)/)
        assert.match(route, /\.lte\('expires_at',\s*sevenDaysLaterIso\)/)
        assert.match(route, /\.order\('expires_at',\s*\{\s*ascending:\s*true\s*\}\)/)
        assert.match(route, /const\s+bucketStartIso\s*=/)
        assert.match(route, /const\s+bucketEndIso\s*=/)
        assert.match(route, /\.gt\('expires_at',\s*bucketStartIso\)/)
        assert.match(route, /\.lte\('expires_at',\s*bucketEndIso\)/)
        assert.match(route, /last_reminded_bucket/)
        assert.match(route, /last_reminded_at/)
        assert.match(route, /last_reminded_bucket\.is\.null,last_reminded_bucket\.neq\.\$\{bucket\}/)
        assert.match(route, /expiringSubscriptionsFound/)
        // Graceful handling when clinic_subscriptions query fails (e.g. migration not yet applied)
        assert.match(route, /cron_subscription_expiry_query_failed/)
        assert.match(route, /cron_subscription_expiry_update_failed/)
        // Zero PHI / zero emails / zero raw DB error messages
        assert.doesNotMatch(route, /full_name/)
        assert.doesNotMatch(route, /\bphone\b/)
        assert.doesNotMatch(route, /\bemail\b/)
        assert.doesNotMatch(route, /\.message\b/)
        assert.doesNotMatch(route, /clinic_name|contact_whatsapp/)
    })

    it('should enforce packages split RLS and concurrent-safe approve_subscription_order_atomic in migration 20261242', () => {
        const sql = readRepoFile('supabase/migrations/20261242_phase4_followups_rls_and_rpc.sql')
        assert.match(sql, /DROP POLICY IF EXISTS "Admins manage packages" ON public\.packages;/)
        for (const [policy, verb] of [
            ['Admins insert packages', 'INSERT'],
            ['Admins update packages', 'UPDATE'],
            ['Admins delete packages', 'DELETE'],
        ] as const) {
            const block = extractPolicyBlock(sql, policy)
            assert.match(block, new RegExp(`ON public\\.packages FOR ${verb}`))
            assert.ok(block.includes(`public.has_clinic_role(clinic_id, ${ADMIN_READ_ARRAY})`))
        }
        assert.doesNotMatch(sql, /DROP POLICY IF EXISTS "Clinic members view packages"/)

        const fn = extractFunctionBody(sql, 'approve_subscription_order_atomic')
        assert.match(fn, /FROM public\.subscription_plans\s+WHERE id = v_order\.plan_id\s+FOR SHARE;/)
        assert.doesNotMatch(fn, /FROM public\.subscription_plans\s+WHERE id = v_order\.plan_id\s+FOR UPDATE;/)
        assert.match(fn, /ON CONFLICT \(clinic_id\) DO UPDATE SET[\s\S]*?expires_at = GREATEST\(v_now, COALESCE\(public\.clinic_subscriptions\.expires_at, v_now\)\) \+ make_interval\(days => v_plan\.duration_days\)/)
        assert.match(fn, /RETURNING id, installation_id, expires_at INTO v_subscription_id, v_installation_id, v_new_expiry;/)
        assert.doesNotMatch(fn, /v_existing\./)
        assert.match(
            sql,
            /REVOKE EXECUTE ON FUNCTION public\.approve_subscription_order_atomic\(UUID, TEXT, TEXT, JSONB, TEXT\) FROM PUBLIC, anon, authenticated;/,
        )
        assert.match(
            sql,
            /GRANT EXECUTE ON FUNCTION public\.approve_subscription_order_atomic\(UUID, TEXT, TEXT, JSONB, TEXT\) TO service_role;/,
        )
    })

    it('should build password-free Subscription ID WhatsApp messages and carry plan through signup/onboarding/login', async () => {
        const schema = await import('../src/lib/licensing/subscription-schema.ts')
        const orderMsg = schema.buildSubscriptionWhatsAppMessage({
            clinicName: 'City Care Hospital',
            accountHolderName: 'Dr. Priya Sharma',
            accountEmail: 'priya@citycare.in',
            billingName: 'City Care Pvt Ltd',
            contactWhatsapp: '+919876543210',
            billingAddress: 'Pune, MH',
            orderNumber: 'DPRO-ORD-ABC123',
            subscriptionId: 'DPRO-INST-AAAA-BBBB-CCCC',
            planName: 'Growth 6-Month',
            durationDays: 183,
            couponCode: 'LAUNCH10',
            baseAmount: 4999,
            discountAmount: 499.9,
            gstPercent: 18,
            gstAmount: 809.84,
            totalAmount: 5308.94,
            currency: 'INR',
            utrNumber: '412345678901',
            statusLabel: 'UTR Submitted (Under Review)',
        })
        assert.match(orderMsg, /Subscription ID: DPRO-INST-AAAA-BBBB-CCCC/)
        assert.doesNotMatch(orderMsg, /Installation ID:/i)
        assert.match(orderMsg, /Account Holder: Dr\. Priya Sharma/)
        assert.match(orderMsg, /Account Email: priya@citycare\.in/)
        assert.match(orderMsg, /Client WhatsApp: \+919876543210/)
        assert.match(orderMsg, /Order #: DPRO-ORD-ABC123/)
        assert.match(orderMsg, /UTR: 412345678901/)
        assert.doesNotMatch(orderMsg, /password/i)

        const keyMsg = schema.buildLicenseIssuedWhatsAppMessage({
            orderNumber: 'DPRO-ORD-ABC123',
            clinicName: 'City Care Hospital',
            subscriptionId: 'DPRO-INST-AAAA-BBBB-CCCC',
            planName: 'Growth 6-Month',
            expiresLabel: '23 Jun 2027, 03:30 pm IST',
            licenseToken: 'DPRO1.payload.signature',
        })
        assert.match(keyMsg, /Subscription ID: DPRO-INST-AAAA-BBBB-CCCC/)
        assert.doesNotMatch(keyMsg, /Installation ID:/i)
        assert.match(keyMsg, /DPRO1\.payload\.signature/)

        const subManager = readRepoFile('src/components/settings/SubscriptionManager.tsx')
        assert.match(subManager, /window\.open\(whatsappUrl, '_blank', 'noopener,noreferrer'\)/)
        assert.match(subManager, /buildSubscriptionWhatsAppMessage\(/)
        assert.doesNotMatch(subManager, /Installation ID/)

        const adminClient = readRepoFile('src/components/admin/SubscriptionAdminClient.tsx')
        assert.match(adminClient, /Send Key to Client on WhatsApp/)
        assert.match(adminClient, /buildLicenseIssuedWhatsAppMessage\(/)
        assert.doesNotMatch(adminClient, /Installation ID/)

        const loginPage = readRepoFile('src/app/login/page.tsx')
        assert.match(loginPage, /rawNext\.startsWith\('\/'\)\s*&&\s*!rawNext\.startsWith\('\/\/'\)/)
    })

    it('should render WhatsApp ECDSA P-256 licensing workflow, trust guarantees, and FAQ on /pricing', () => {
        const sections = readRepoFile('src/components/landing/WhatsAppLicensingSections.tsx')
        assert.match(sections, /LicensingWorkflowHero/)
        assert.match(sections, /WhyChooseWhatsAppLicensing/)
        assert.match(sections, /PricingFaqSection/)
        assert.match(sections, /ECDSA P-256/)
        assert.match(sections, /Subscription ID/)
        assert.match(sections, /7\/3\/1-day/)
        assert.match(sections, /7-day read-only/i)
        assert.match(sections, /never your password|Passwords Never Leave Auth/i)
        assert.doesNotMatch(sections, /Installation ID/i)
        assert.doesNotMatch(sections, /@oksbi|@okicici|@ybl|@paytm|91\d{10}/)

        const pricingPage = readRepoFile('src/app/pricing/page.tsx')
        assert.match(pricingPage, /<LicensingWorkflowHero/)
        assert.match(pricingPage, /<WhyChooseWhatsAppLicensing/)
        assert.match(pricingPage, /<PricingFaqSection/)
    })

    it('should validate manual license issuance, transfer policies, history status, and migration 20261243', async () => {
        const issuer = await import('../src/lib/licensing/admin-issuer-schema.ts')

        assert.equal(
            issuer.normalizeSubscriptionId('  dpro-inst-abcd-1234-ef56 '),
            'DPRO-INST-ABCD-1234-EF56',
        )

        // Manual issuance schema checks
        assert.equal(
            issuer.issueManualLicenseSchema.safeParse({
                subscriptionId: 'dpro-inst-1111-2222-3333',
                durationPreset: '6_months',
                planSlug: 'growth-6-month',
                planName: 'Growth 6-Month',
                clientDetails: {
                    clinicName: 'City Care',
                    clientName: 'Dr. Rao',
                    phone: '+91 98765 43210',
                    payment: 'UPI',
                    address: 'Pune',
                    notes: 'Direct issue',
                },
            }).success,
            true,
        )
        assert.equal(
            issuer.issueManualLicenseSchema.safeParse({
                subscriptionId: 'DPRO-INST-1111-2222-3333',
                durationPreset: 'custom',
                planSlug: 'starter-monthly',
                clientDetails: { clinicName: '', clientName: '', phone: '', payment: '', address: '', notes: '' },
            }).success,
            false,
        )
        assert.equal(
            issuer.issueManualLicenseSchema.safeParse({
                subscriptionId: 'BAD-ID',
                durationPreset: '1_month',
                planSlug: 'starter-monthly',
                clientDetails: { clinicName: '', clientName: '', phone: '', payment: '', address: '', notes: '' },
            }).success,
            false,
        )

        // Transfer schema checks
        assert.equal(
            issuer.transferLicenseSchema.safeParse({
                sourceMode: 'existing',
                sourceLicenseId: '11111111-1111-4111-8111-111111111111',
                newSubscriptionId: 'DPRO-INST-AAAA-BBBB-CCCC',
                transferPolicy: 'keep_original',
                clientDetails: { clinicName: '', clientName: '', phone: '', payment: '', address: '', notes: '' },
            }).success,
            true,
        )
        assert.equal(
            issuer.transferLicenseSchema.safeParse({
                sourceMode: 'token',
                newSubscriptionId: 'DPRO-INST-AAAA-BBBB-CCCC',
                transferPolicy: 'reset_remaining',
                clientDetails: { clinicName: '', clientName: '', phone: '', payment: '', address: '', notes: '' },
            }).success,
            false,
        )

        // Manual expiry calculation (stacking vs non-stacking vs custom IST end of day)
        const nowIso = '2026-12-23T09:00:00.000Z'
        const stacked = issuer.computeManualExpiryIso({
            preset: '1_month',
            durationDays: 30,
            existingExpiresAt: '2027-01-02T09:00:00.000Z',
            stackOnExistingExpiry: true,
            nowIso,
        })
        assert.deepEqual(stacked, { ok: true, expiresAt: '2027-02-01T09:00:00.000Z' })

        const nonStacked = issuer.computeManualExpiryIso({
            preset: '1_month',
            durationDays: 30,
            existingExpiresAt: '2027-01-02T09:00:00.000Z',
            stackOnExistingExpiry: false,
            nowIso,
        })
        assert.deepEqual(nonStacked, { ok: true, expiresAt: '2027-01-22T09:00:00.000Z' })

        const customPast = issuer.computeManualExpiryIso({
            preset: 'custom',
            customExpiresDate: '2026-12-01',
            nowIso,
        })
        assert.equal(customPast.ok, false)

        const customFuture = issuer.computeManualExpiryIso({
            preset: 'custom',
            customExpiresDate: '2027-03-31',
            nowIso,
        })
        assert.deepEqual(customFuture, { ok: true, expiresAt: '2027-03-31T18:29:59.000Z' })

        // Transfer expiry policies
        assert.deepEqual(
            issuer.computeTransferredExpiryIso({
                oldExpiresAt: '2027-01-02T15:00:00.000Z',
                policy: 'keep_original',
                nowIso,
            }),
            { ok: true, expiresAt: '2027-01-02T15:00:00.000Z' },
        )
        assert.deepEqual(
            issuer.computeTransferredExpiryIso({
                oldExpiresAt: '2027-01-02T15:00:00.000Z', // 10.25 days left -> rounds up to 11 days
                policy: 'reset_remaining',
                nowIso,
            }),
            { ok: true, expiresAt: '2027-01-03T09:00:00.000Z' },
        )
        assert.equal(
            issuer.computeTransferredExpiryIso({
                oldExpiresAt: '2026-12-01T00:00:00.000Z',
                policy: 'keep_original',
                nowIso,
            }).ok,
            false,
        )

        // Status classification
        const nowMs = Date.parse(nowIso)
        assert.equal(issuer.classifyLicenseStatus({ expiresAt: '2027-02-01T00:00:00.000Z', revokedAt: null }, nowMs), 'active')
        assert.equal(issuer.classifyLicenseStatus({ expiresAt: '2026-12-28T00:00:00.000Z', revokedAt: null }, nowMs), 'expiring_soon')
        assert.equal(issuer.classifyLicenseStatus({ expiresAt: '2026-12-20T00:00:00.000Z', revokedAt: null }, nowMs), 'expired')
        assert.equal(issuer.classifyLicenseStatus({ expiresAt: '2027-02-01T00:00:00.000Z', revokedAt: nowIso }, nowMs), 'revoked')

        // Migration 20261243 keeps operator metadata strictly service_role-only
        const migration = readRepoFile('supabase/migrations/20261243_admin_license_metadata.sql')
        assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.admin_license_records/)
        assert.match(migration, /ALTER TABLE public\.admin_license_records ENABLE ROW LEVEL SECURITY;/)
        assert.match(migration, /REVOKE ALL ON public\.admin_license_records FROM PUBLIC, anon, authenticated;/)
        assert.match(migration, /GRANT ALL ON public\.admin_license_records TO service_role;/)
        assert.doesNotMatch(migration, /CREATE POLICY/)
    })

    it('should gate the License Issuer Console sidebar link strictly to platform admins without leaking allowlist', () => {
        const layout = readRepoFile('src/app/(dashboard)/layout.tsx')
        assert.match(layout, /isPlatformAdminEmail\(authUser\.email, process\.env\.PLATFORM_ADMIN_EMAILS\)/)
        assert.match(layout, /authUser\.email_confirmed_at/)
        assert.match(layout, /is_platform_admin:\s*isPlatformAdmin/)

        const sidebar = readRepoFile('src/components/app/Sidebar.tsx')
        assert.match(sidebar, /href:\s*'\/admin\/subscriptions'[\s\S]*?requiresPlatformAdmin:\s*true/)
        assert.match(sidebar, /if \(item\.requiresPlatformAdmin && !doctor\?\.is_platform_admin\)/)
        assert.doesNotMatch(sidebar, /PLATFORM_ADMIN_EMAILS/)

        const mobileSidebar = readRepoFile('src/components/app/MobileSidebar.tsx')
        assert.match(mobileSidebar, /if \(item\.requiresPlatformAdmin && !isPlatformAdmin\)/)
        assert.doesNotMatch(mobileSidebar, /PLATFORM_ADMIN_EMAILS/)

        for (const rel of [
            'src/components/admin/ClientDetailsFields.tsx',
            'src/components/admin/IssueLicenseTab.tsx',
            'src/components/admin/TransferLicenseTab.tsx',
            'src/components/admin/LicenseHistoryTab.tsx',
            'src/components/admin/SubscriptionAdminClient.tsx',
        ]) {
            const content = readRepoFile(rel)
            assert.doesNotMatch(content, /Installation ID/i, `${rel} must use Subscription ID`)
            assert.doesNotMatch(content, /LICENSE_SIGNING_PRIVATE_KEY_PEM|SUPABASE_SERVICE_ROLE_KEY|PLATFORM_ADMIN_EMAILS/)
        }
    })
})
