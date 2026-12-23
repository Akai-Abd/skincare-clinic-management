import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import {
    evaluateAal2Requirement,
    resolveAdminRolePermission,
    resolvePlatformAdminAccess,
    type AdminPermission,
    type PlatformAdminRole,
} from '../src/lib/auth/admin-rbac.ts'
import {
    createKeyringLicenseVerifier,
    formatLicenseToken,
    signLicensePayload,
    verifyLocalLicenseWithKeyring,
    type LicensePayload,
    type LicenseVerificationKeyEntry,
} from '../src/lib/licensing/ecdsa-license.ts'
import { checkEcdsaKeyPairMatch } from '../src/lib/licensing/key-pair-check.ts'
import {
    adminAuditFilterSchema,
    adminClinicNoteSchema,
    adminClinicTagsSchema,
    adminOffboardClinicSchema,
    adminPaginationSchema,
    computeAdminOverviewMetrics,
    getEffectiveSubscriptionStatus,
    getPlatformEnvReadiness,
    isSubscriptionStatusDrifted,
    platformAdminRoleSchema,
    registerPublicKeySchema,
    updateKeyStatusSchema,
    upsertPlatformAdminSchema,
} from '../src/lib/licensing/saas-admin-schema.ts'

const MIGRATION_PATH = 'supabase/migrations/20261244_admin_panel_enhancements.sql'

function readRepoFile(relPath: string): string {
    return fs.readFileSync(path.join(process.cwd(), relPath), 'utf8')
}

function makeEcKeyPair() {
    return generateKeyPairSync('ec', {
        namedCurve: 'P-256',
        publicKeyEncoding: { type: 'spki', format: 'pem' },
        privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    })
}

function makePayload(overrides: Partial<LicensePayload> = {}): LicensePayload {
    return {
        version: 1,
        keyId: 'key-2026-12',
        clinicId: '11111111-1111-4111-8111-111111111111',
        installationId: 'DPRO-INST-AAAA-BBBB-CCCC',
        planSlug: 'clinic-annual',
        issuedAt: '2026-12-01T00:00:00.000Z',
        expiresAt: '2027-12-01T00:00:00.000Z',
        quotas: {
            maxProviders: 10,
            maxStaff: 30,
            maxLocations: 3,
            maxSpecialties: 12,
            maxTransfers: 5,
        },
        ...overrides,
    }
}

describe('migration 20261244: admin panel enhancements schema & RPC', () => {
    it('creates all four service_role-only tables with RLS enabled and proper revokes', () => {
        const sql = readRepoFile(MIGRATION_PATH)
        const tables = [
            'cron_runs',
            'platform_admins',
            'admin_clinic_notes',
            'license_signing_keys',
        ] as const

        for (const table of tables) {
            assert.match(sql, new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${table}\\s*\\(`))
            assert.match(sql, new RegExp(`ALTER TABLE public\\.${table} ENABLE ROW LEVEL SECURITY;`))
            assert.match(
                sql,
                new RegExp(
                    `REVOKE ALL ON public\\.${table} FROM PUBLIC, anon, authenticated;`,
                ),
            )
            assert.match(
                sql,
                new RegExp(`GRANT ALL ON public\\.${table} TO service_role;`),
            )
        }
    })

    it('defines required indexes, checks, and updated_at trigger', () => {
        const sql = readRepoFile(MIGRATION_PATH)

        assert.match(sql, /CHECK \(status IN \('ok', 'partial_error', 'error'\)\)/)
        assert.match(
            sql,
            /CREATE INDEX IF NOT EXISTS idx_cron_runs_job_started_at\s+ON public\.cron_runs \(job_name, started_at DESC\);/,
        )
        assert.match(
            sql,
            /email TEXT NOT NULL UNIQUE CHECK \(email = lower\(btrim\(email\)\) AND email <> ''\)/,
        )
        assert.match(sql, /CHECK \(role IN \('super_admin', 'billing_desk', 'support'\)\)/)
        assert.match(
            sql,
            /CREATE TRIGGER trg_platform_admins_updated_at[\s\S]*?EXECUTE FUNCTION public\.handle_updated_at\(\);/,
        )
        assert.match(
            sql,
            /clinic_id UUID NOT NULL REFERENCES public\.clinics\(id\) ON DELETE CASCADE/,
        )
        assert.match(
            sql,
            /CREATE INDEX IF NOT EXISTS idx_admin_clinic_notes_clinic_created_at\s+ON public\.admin_clinic_notes \(clinic_id, created_at DESC\);/,
        )
        assert.match(
            sql,
            /CHECK \(status IN \('active', 'retiring', 'retired'\)\)/,
        )
    })

    it('defines get_admin_overview_metrics_v2 as SECURITY DEFINER service_role-only without SELECT *', () => {
        const sql = readRepoFile(MIGRATION_PATH)
        const fnStart = sql.indexOf('CREATE OR REPLACE FUNCTION public.get_admin_overview_metrics_v2(')
        assert.notEqual(fnStart, -1)
        const fnEnd = sql.indexOf('$$;', fnStart)
        assert.notEqual(fnEnd, -1)
        const fnBody = sql.slice(fnStart, fnEnd + 3)

        assert.match(fnBody, /SECURITY DEFINER/)
        assert.match(fnBody, /SET search_path = public/)
        assert.match(fnBody, /INTERVAL '168 hours'/)
        assert.doesNotMatch(fnBody, /LEFT JOIN public\.subscription_plans/)
        assert.match(fnBody, /WHERE cs\.status = 'active'[\s\S]*?cs\.expires_at IS NULL OR cs\.expires_at > v_now/)
        assert.doesNotMatch(fnBody, /SELECT\s+\*/i)

        for (const key of [
            'total_clinics',
            'no_subscription_count',
            'active_count',
            'trial_count',
            'grace_count',
            'expired_count',
            'suspended_count',
            'status_drift_count',
            'expiring_in_7d_count',
            'expiring_in_14d_count',
            'pending_orders_count',
            'active_licenses_count',
            'revenue_by_currency',
            'mrr_by_currency',
            'estimated_mrr_base',
            'estimated_arr_base',
        ]) {
            assert.match(fnBody, new RegExp(`'${key}'`), `Missing JSONB key ${key}`)
        }

        assert.match(
            sql,
            /REVOKE EXECUTE ON FUNCTION public\.get_admin_overview_metrics_v2\(TIMESTAMPTZ\) FROM PUBLIC, anon, authenticated;/,
        )
        assert.match(
            sql,
            /GRANT EXECUTE ON FUNCTION public\.get_admin_overview_metrics_v2\(TIMESTAMPTZ\) TO service_role;/,
        )
    })
})

describe('admin-rbac helpers', () => {
    const allPermissions: AdminPermission[] = [
        'overview:read',
        'clinics:read',
        'clinics:manage',
        'clinics:delete',
        'subscriptions:read',
        'subscriptions:approve',
        'licenses:issue',
        'licenses:revoke',
        'plans:manage',
        'coupons:manage',
        'audit:read',
        'analytics:read',
        'governance:manage',
        'keys:manage',
        'renewals:read',
    ]

    it('grants super_admin every permission and restricts billing_desk and support', () => {
        for (const perm of allPermissions) {
            assert.equal(resolveAdminRolePermission('super_admin', perm), true)
        }

        assert.equal(resolveAdminRolePermission('billing_desk', 'subscriptions:approve'), true)
        assert.equal(resolveAdminRolePermission('billing_desk', 'licenses:issue'), true)
        assert.equal(resolveAdminRolePermission('billing_desk', 'plans:manage'), true)
        assert.equal(resolveAdminRolePermission('billing_desk', 'coupons:manage'), true)
        assert.equal(resolveAdminRolePermission('billing_desk', 'analytics:read'), true)
        assert.equal(resolveAdminRolePermission('billing_desk', 'clinics:delete'), false)
        assert.equal(resolveAdminRolePermission('billing_desk', 'licenses:revoke'), false)
        assert.equal(resolveAdminRolePermission('billing_desk', 'governance:manage'), false)
        assert.equal(resolveAdminRolePermission('billing_desk', 'keys:manage'), false)

        assert.equal(resolveAdminRolePermission('support', 'overview:read'), true)
        assert.equal(resolveAdminRolePermission('support', 'clinics:read'), true)
        assert.equal(resolveAdminRolePermission('support', 'subscriptions:read'), true)
        assert.equal(resolveAdminRolePermission('support', 'renewals:read'), true)
        assert.equal(resolveAdminRolePermission('support', 'audit:read'), true)
        assert.equal(resolveAdminRolePermission('support', 'subscriptions:approve'), false)
        assert.equal(resolveAdminRolePermission('support', 'clinics:manage'), false)
        assert.equal(resolveAdminRolePermission('support', 'clinics:delete'), false)
        assert.equal(resolveAdminRolePermission('support', 'licenses:issue'), false)
        assert.equal(resolveAdminRolePermission('support', 'keys:manage'), false)

        assert.equal(
            resolveAdminRolePermission('unknown_role' as PlatformAdminRole, 'overview:read'),
            false,
        )
        assert.equal(
            resolveAdminRolePermission('toString' as PlatformAdminRole, 'overview:read'),
            false,
        )
    })

    it('keeps env-allowlisted admins as super_admin regardless of DB row state', () => {
        assert.deepEqual(
            resolvePlatformAdminAccess({
                isEnvAllowlisted: true,
                dbRecord: { role: 'support', requireAal2: true, isActive: false },
            }),
            { allowed: true, role: 'super_admin', requireAal2: true, source: 'env' },
        )

        assert.deepEqual(
            resolvePlatformAdminAccess({
                isEnvAllowlisted: false,
                dbRecord: { role: 'billing_desk', requireAal2: false, isActive: true },
            }),
            { allowed: true, role: 'billing_desk', requireAal2: false, source: 'db' },
        )

        assert.deepEqual(
            resolvePlatformAdminAccess({
                isEnvAllowlisted: false,
                dbRecord: { role: 'super_admin', requireAal2: false, isActive: false },
            }),
            { allowed: false },
        )

        assert.deepEqual(
            resolvePlatformAdminAccess({ isEnvAllowlisted: false, dbRecord: null }),
            { allowed: false },
        )
    })

    it('enforces AAL2 only when requireAal2 is enabled', () => {
        assert.deepEqual(
            evaluateAal2Requirement({ requireAal2: false, aal: 'aal1', isDestructive: true }),
            { ok: true },
        )
        assert.deepEqual(
            evaluateAal2Requirement({ requireAal2: true, aal: 'aal2', isDestructive: true }),
            { ok: true },
        )
        assert.deepEqual(
            evaluateAal2Requirement({ requireAal2: true, aal: '  AAL2 ', isDestructive: false }),
            { ok: true },
        )

        const failedDestructive = evaluateAal2Requirement({
            requireAal2: true,
            aal: 'aal1',
            isDestructive: true,
        })
        assert.equal(failedDestructive.ok, false)
        assert.match(failedDestructive.error, /destructive/i)

        const failedStandard = evaluateAal2Requirement({
            requireAal2: true,
            aal: null,
            isDestructive: false,
        })
        assert.equal(failedStandard.ok, false)
        assert.match(failedStandard.error, /AAL2/)
    })
})

describe('effective subscription status and drift detection', () => {
    const nowMs = Date.parse('2026-12-23T12:00:00.000Z')

    it('applies the 7-day grace window and detects status drift accurately', () => {
        assert.equal(getEffectiveSubscriptionStatus(null, null, nowMs), null)
        assert.equal(getEffectiveSubscriptionStatus('invalid', null, nowMs), null)
        assert.equal(
            getEffectiveSubscriptionStatus('active', '2026-12-25T12:00:00.000Z', nowMs),
            'active',
        )
        assert.equal(
            getEffectiveSubscriptionStatus('active', '2026-12-20T12:00:00.000Z', nowMs),
            'grace_read_only',
        )
        assert.equal(
            getEffectiveSubscriptionStatus('active', '2026-12-16T12:00:00.000Z', nowMs),
            'grace_read_only',
        )
        assert.equal(
            getEffectiveSubscriptionStatus('active', '2026-12-15T11:59:59.000Z', nowMs),
            'expired',
        )
        assert.equal(
            getEffectiveSubscriptionStatus('trial', '2026-12-21T12:00:00.000Z', nowMs),
            'grace_read_only',
        )
        assert.equal(
            getEffectiveSubscriptionStatus('grace_read_only', '2026-12-10T12:00:00.000Z', nowMs),
            'expired',
        )
        assert.equal(
            getEffectiveSubscriptionStatus('suspended', '2026-11-01T12:00:00.000Z', nowMs),
            'suspended',
        )
        assert.equal(getEffectiveSubscriptionStatus('active', null, nowMs), 'active')

        assert.equal(
            isSubscriptionStatusDrifted('active', '2026-12-20T12:00:00.000Z', nowMs),
            true,
        )
        assert.equal(
            isSubscriptionStatusDrifted('active', '2026-12-28T12:00:00.000Z', nowMs),
            false,
        )
        assert.equal(isSubscriptionStatusDrifted(null, null, nowMs), false)
    })
})

describe('computeAdminOverviewMetrics (multi-currency, GST, drift)', () => {
    it('separates base/GST revenue, groups by currency, excludes drifted subscriptions from MRR, and tracks 14d renewals', () => {
        const now = new Date('2026-12-23T12:00:00.000Z')
        const metrics = computeAdminOverviewMetrics({
            now,
            totalClinics: 6,
            subscriptions: [
                {
                    status: 'active',
                    expiresAt: '2026-12-28T12:00:00.000Z',
                    basePrice: 1000,
                    durationDays: 30,
                    currency: 'INR',
                },
                {
                    status: 'active',
                    expiresAt: '2027-01-03T12:00:00.000Z',
                    basePrice: 100,
                    durationDays: 30,
                    currency: 'usd',
                },
                {
                    // Drifted: stored active but 3 days past expiry -> grace_read_only
                    status: 'active',
                    expiresAt: '2026-12-20T12:00:00.000Z',
                    basePrice: 5000,
                    durationDays: 30,
                    currency: 'INR',
                },
                {
                    // Drifted: stored active but 10 days past expiry -> expired
                    status: 'active',
                    expiresAt: '2026-12-13T12:00:00.000Z',
                    basePrice: 3000,
                    durationDays: 30,
                    currency: 'INR',
                },
                {
                    status: 'trial',
                    expiresAt: '2027-01-02T12:00:00.000Z',
                    basePrice: 999,
                    durationDays: 30,
                },
            ],
            orders: [
                {
                    status: 'approved',
                    taxableAmount: 1000,
                    gstAmount: 180,
                    totalAmount: 1180,
                    reviewedAt: '2026-12-05T10:00:00.000Z',
                    currency: 'INR',
                },
                {
                    status: 'approved',
                    taxableAmount: 100,
                    gstAmount: 0,
                    totalAmount: 100,
                    reviewedAt: '2026-12-06T10:00:00.000Z',
                    currency: 'usd',
                },
                {
                    // Fallback when only gstAmount provided
                    status: 'approved',
                    gstAmount: 90,
                    totalAmount: 590,
                    reviewedAt: '2026-12-07T10:00:00.000Z',
                },
                {
                    status: 'utr_submitted',
                    totalAmount: 1180,
                    reviewedAt: null,
                    currency: 'INR',
                },
                {
                    status: 'approved',
                    totalAmount: 9999,
                    reviewedAt: '2026-11-30T23:59:59.000Z',
                    currency: 'INR',
                },
            ],
            activeLicensesCount: 3,
        })

        assert.equal(metrics.totalClinics, 6)
        assert.equal(metrics.noSubscriptionCount, 1)
        assert.equal(metrics.activeCount, 2)
        assert.equal(metrics.trialCount, 1)
        assert.equal(metrics.graceCount, 1)
        assert.equal(metrics.expiredCount, 1)
        assert.equal(metrics.suspendedCount, 0)
        assert.equal(metrics.statusDriftCount, 2)
        assert.equal(metrics.expiringIn7DaysCount, 1)
        assert.equal(metrics.expiringIn14DaysCount, 3)
        assert.equal(metrics.pendingOrdersCount, 1)
        assert.equal(metrics.activeLicensesCount, 3)

        assert.equal(metrics.estimatedMrr, 1100)
        assert.equal(metrics.revenueThisMonthBase, 1600)
        assert.equal(metrics.revenueThisMonthGst, 270)
        assert.equal(metrics.revenueThisMonth, 1870)

        assert.deepEqual(metrics.revenueByCurrency, [
            { currency: 'INR', baseAmount: 1500, gstAmount: 270, totalAmount: 1770, orderCount: 2 },
            { currency: 'USD', baseAmount: 100, gstAmount: 0, totalAmount: 100, orderCount: 1 },
        ])
        assert.deepEqual(metrics.mrrByCurrency, [
            { currency: 'INR', estimatedMrrBase: 1000, estimatedArrBase: 12000 },
            { currency: 'USD', estimatedMrrBase: 100, estimatedArrBase: 1200 },
        ])
    })
})

describe('new Zod schemas & Sentry env readiness', () => {
    const clinicId = '11111111-1111-4111-8111-111111111111'

    it('validates notes, tags, offboard, RBAC, keys, pagination, and audit filter schemas', () => {
        assert.equal(
            adminClinicNoteSchema.safeParse({ clinicId, note: 'Called owner', tags: ['vip'] }).success,
            true,
        )
        assert.equal(adminClinicNoteSchema.safeParse({ clinicId, note: '   ' }).success, false)

        assert.equal(adminClinicTagsSchema.safeParse({ clinicId, tags: ['priority', 'pilot'] }).success, true)
        assert.equal(adminClinicTagsSchema.safeParse({ clinicId, tags: [''] }).success, false)

        assert.equal(
            adminOffboardClinicSchema.safeParse({
                clinicId,
                confirmSlug: 'sunrise-clinic',
                allowWithPatients: false,
                reason: 'Customer requested offboarding',
            }).success,
            true,
        )
        assert.equal(
            adminOffboardClinicSchema.safeParse({
                clinicId,
                confirmSlug: 'sunrise-clinic',
                reason: 'no',
            }).success,
            false,
        )

        assert.equal(platformAdminRoleSchema.safeParse('billing_desk').success, true)
        assert.equal(platformAdminRoleSchema.safeParse('owner').success, false)

        const parsedAdmin = upsertPlatformAdminSchema.parse({
            email: '  Ops@Example.com ',
            role: 'support',
            requireAal2: true,
            isActive: true,
        })
        assert.equal(parsedAdmin.email, 'ops@example.com')

        const pair = makeEcKeyPair()
        assert.equal(
            registerPublicKeySchema.safeParse({
                keyId: 'dpro-key-2026',
                publicKeyPem: pair.publicKey,
                label: 'Primary 2026',
            }).success,
            true,
        )
        assert.equal(
            registerPublicKeySchema.safeParse({
                keyId: 'bad key!',
                publicKeyPem: pair.publicKey,
            }).success,
            false,
        )
        assert.equal(
            registerPublicKeySchema.safeParse({
                keyId: 'dpro-key-2026',
                publicKeyPem: `${pair.publicKey}\n-----BEGIN private key-----`,
            }).success,
            false,
        )
        assert.equal(
            updateKeyStatusSchema.safeParse({ keyId: 'dpro-key-2026', status: 'retiring' }).success,
            true,
        )
        assert.equal(
            updateKeyStatusSchema.safeParse({ keyId: 'dpro-key-2026', status: 'deleted' }).success,
            false,
        )

        assert.deepEqual(adminPaginationSchema.parse({}), { page: 1, pageSize: 25 })
        assert.equal(adminPaginationSchema.safeParse({ page: 0, pageSize: 25 }).success, false)
        assert.equal(adminPaginationSchema.safeParse({ page: 1, pageSize: 101 }).success, false)

        assert.equal(
            adminAuditFilterSchema.safeParse({
                dateFrom: '2026-12-01T00:00:00.000Z',
                dateTo: '2026-12-31T23:59:59.000Z',
            }).success,
            true,
        )
        assert.equal(
            adminAuditFilterSchema.safeParse({
                dateFrom: '2026-12-31T00:00:00.000Z',
                dateTo: '2026-12-01T00:00:00.000Z',
            }).success,
            false,
        )
    })

    it('includes SENTRY_DSN and NEXT_PUBLIC_SENTRY_DSN in env readiness without leaking values', () => {
        const items = getPlatformEnvReadiness({
            SENTRY_DSN: 'https://secret@example.ingest.sentry.io/1',
            NEXT_PUBLIC_SENTRY_DSN: 'https://public@example.ingest.sentry.io/1',
        })
        const serialized = JSON.stringify(items)
        assert.doesNotMatch(serialized, /ingest\.sentry\.io/)

        const byKey = new Map(items.map((item) => [item.key, item.configured]))
        assert.equal(byKey.get('SENTRY_DSN'), true)
        assert.equal(byKey.get('NEXT_PUBLIC_SENTRY_DSN'), true)
    })

    it('keeps saas-admin-schema.ts free of node:crypto imports for client bundles', () => {
        const schemaSource = readRepoFile('src/lib/licensing/saas-admin-schema.ts')
        assert.doesNotMatch(schemaSource, /node:crypto|from\s+['"]crypto['"]/)
    })
})

describe('checkEcdsaKeyPairMatch', () => {
    it('reports unconfigured, match, mismatch, and invalid PEM without leaking PEM contents', () => {
        const pairA = makeEcKeyPair()
        const pairB = makeEcKeyPair()

        assert.deepEqual(checkEcdsaKeyPairMatch(undefined, undefined), {
            configured: false,
            matches: null,
        })
        assert.deepEqual(checkEcdsaKeyPairMatch(pairA.privateKey, '   '), {
            configured: false,
            matches: null,
        })

        const matchResult = checkEcdsaKeyPairMatch(pairA.privateKey, pairA.publicKey)
        assert.deepEqual(matchResult, { configured: true, matches: true })
        assert.doesNotMatch(JSON.stringify(matchResult), /BEGIN/)

        const mismatchResult = checkEcdsaKeyPairMatch(pairA.privateKey, pairB.publicKey)
        assert.deepEqual(mismatchResult, { configured: true, matches: false })
        assert.doesNotMatch(JSON.stringify(mismatchResult), /BEGIN/)

        const invalidResult = checkEcdsaKeyPairMatch('not-a-private-key', pairA.publicKey)
        assert.deepEqual(invalidResult, { configured: true, matches: false })
        assert.doesNotMatch(JSON.stringify(invalidResult), /not-a-private-key|BEGIN/)

        const pubAsPrivResult = checkEcdsaKeyPairMatch(pairA.publicKey, pairA.publicKey)
        assert.deepEqual(pubAsPrivResult, { configured: true, matches: false })

        const p384Pair = generateKeyPairSync('ec', {
            namedCurve: 'P-384',
            publicKeyEncoding: { type: 'spki', format: 'pem' },
            privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
        })
        assert.deepEqual(checkEcdsaKeyPairMatch(p384Pair.privateKey, p384Pair.publicKey), {
            configured: true,
            matches: false,
        })
    })
})

describe('verifyLocalLicenseWithKeyring & createKeyringLicenseVerifier', () => {
    const nowIso = '2026-12-23T12:00:00.000Z'

    it('verifies by exact keyId across active and retiring keys', async () => {
        const oldPair = makeEcKeyPair()
        const newPair = makeEcKeyPair()
        const payloadOld = makePayload({ keyId: 'key-old' })
        const payloadNew = makePayload({ keyId: 'key-new' })

        const tokenOld = formatLicenseToken(payloadOld, signLicensePayload(payloadOld, oldPair.privateKey))
        const tokenNew = formatLicenseToken(payloadNew, signLicensePayload(payloadNew, newPair.privateKey))

        const keyring: LicenseVerificationKeyEntry[] = [
            { keyId: 'key-old', publicKeyPem: oldPair.publicKey, status: 'retiring' },
            { keyId: 'key-new', publicKeyPem: newPair.publicKey, status: 'active' },
        ]

        const resOld = verifyLocalLicenseWithKeyring(tokenOld, payloadOld.installationId, keyring, nowIso)
        assert.equal(resOld.ok, true)
        if (resOld.ok) assert.equal(resOld.payload.keyId, 'key-old')

        const verifier = createKeyringLicenseVerifier(keyring)
        // Mutating caller-owned keyring entries after creation must not alter verifier behavior.
        keyring[1].status = 'retired'
        keyring.pop()
        const resNew = await verifier.verify(tokenNew, payloadNew.installationId)
        assert.equal(resNew.ok, true)
        if (resNew.ok) assert.equal(resNew.payload.keyId, 'key-new')
    })

    it('falls back across usable keys when token keyId is unmatched and not explicitly retired', () => {
        const oldPair = makeEcKeyPair()
        const newPair = makeEcKeyPair()
        const payload = makePayload({ keyId: 'key-unlisted-alias' })
        const token = formatLicenseToken(payload, signLicensePayload(payload, oldPair.privateKey))

        const result = verifyLocalLicenseWithKeyring(
            token,
            payload.installationId,
            [
                { keyId: 'key-new', publicKeyPem: newPair.publicKey, status: 'active' },
                { keyId: 'key-old', publicKeyPem: oldPair.publicKey, status: 'retiring' },
            ],
            nowIso,
        )
        assert.equal(result.ok, true)
    })

    it('rejects explicitly retired keyId without falling back, and rejects mismatched key for explicit keyId', () => {
        const oldPair = makeEcKeyPair()
        const newPair = makeEcKeyPair()

        const retiredPayload = makePayload({ keyId: 'key-retired' })
        const retiredToken = formatLicenseToken(
            retiredPayload,
            signLicensePayload(retiredPayload, oldPair.privateKey),
        )
        const retiredRes = verifyLocalLicenseWithKeyring(
            retiredToken,
            retiredPayload.installationId,
            [
                { keyId: 'key-retired', publicKeyPem: oldPair.publicKey, status: 'retired' },
                { keyId: 'key-active-copy', publicKeyPem: oldPair.publicKey, status: 'active' },
            ],
            nowIso,
        )
        assert.deepEqual(retiredRes, { ok: false, reason: 'invalid_signature' })

        const spoofedPayload = makePayload({ keyId: 'key-new' })
        const spoofedToken = formatLicenseToken(
            spoofedPayload,
            signLicensePayload(spoofedPayload, oldPair.privateKey),
        )
        const spoofedRes = verifyLocalLicenseWithKeyring(
            spoofedToken,
            spoofedPayload.installationId,
            [
                { keyId: 'key-new', publicKeyPem: newPair.publicKey, status: 'active' },
                { keyId: 'key-old', publicKeyPem: oldPair.publicKey, status: 'retiring' },
            ],
            nowIso,
        )
        assert.deepEqual(spoofedRes, { ok: false, reason: 'invalid_signature' })
    })

    it('fails closed when keyring is empty or contains only retired/blank keys, or when token is invalid/expired', () => {
        const pair = makeEcKeyPair()
        const payload = makePayload({ keyId: 'key-1' })
        const token = formatLicenseToken(payload, signLicensePayload(payload, pair.privateKey))

        assert.deepEqual(verifyLocalLicenseWithKeyring(token, payload.installationId, [], nowIso), {
            ok: false,
            reason: 'missing_key',
        })
        assert.deepEqual(
            verifyLocalLicenseWithKeyring(
                token,
                payload.installationId,
                [{ keyId: 'key-1', publicKeyPem: pair.publicKey, status: 'retired' }],
                nowIso,
            ),
            { ok: false, reason: 'missing_key' },
        )
        assert.deepEqual(
            verifyLocalLicenseWithKeyring(
                'INVALID.TOKEN',
                payload.installationId,
                [{ keyId: 'key-1', publicKeyPem: pair.publicKey }],
                nowIso,
            ),
            { ok: false, reason: 'invalid_format' },
        )

        const expiredPayload = makePayload({ keyId: 'key-1', expiresAt: '2026-12-01T00:00:00.000Z' })
        const expiredToken = formatLicenseToken(
            expiredPayload,
            signLicensePayload(expiredPayload, pair.privateKey),
        )
        assert.deepEqual(
            verifyLocalLicenseWithKeyring(
                expiredToken,
                expiredPayload.installationId,
                [{ keyId: 'key-1', publicKeyPem: pair.publicKey }],
                nowIso,
            ),
            { ok: false, reason: 'expired' },
        )
    })
})
