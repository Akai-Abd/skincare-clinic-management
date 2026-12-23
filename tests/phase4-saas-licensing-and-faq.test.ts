import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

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
