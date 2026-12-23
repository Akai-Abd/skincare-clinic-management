import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const readRepoFile = (rel: string) => readFileSync(resolve(root, rel), 'utf8')

const MIGRATION_PATH = 'supabase/migrations/20261240_phase3_ops_rpcs_and_rls.sql'
const DB_TEST_PATH = 'tests/db-security-integration.sql'

const BILLING_READ_ARRAY =
    "ARRAY['clinic_owner', 'clinic_admin', 'doctor', 'receptionist', 'pharmacist', 'accountant']"
const BILLING_WRITE_ARRAY =
    "ARRAY['clinic_owner', 'clinic_admin', 'receptionist', 'pharmacist', 'accountant']"
const INVENTORY_WRITE_ARRAY =
    "ARRAY['clinic_owner', 'clinic_admin', 'pharmacist']"
const ADMIN_DELETE_ARRAY = "ARRAY['clinic_owner', 'clinic_admin']"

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

describe('migration 20261240: Phase 3 RLS alignment', () => {
    it('should split payments RLS so doctor can read only and writes exclude doctor with no update/delete policies', () => {
        const sql = readRepoFile(MIGRATION_PATH)
        assert.match(sql, /DROP POLICY IF EXISTS "Clinic finance access payments" ON public\.payments;/)

        const readPolicy = extractPolicyBlock(sql, 'Billing staff read payments')
        assert.match(readPolicy, /ON public\.payments FOR SELECT/)
        assert.ok(readPolicy.includes(BILLING_READ_ARRAY))

        const insertPolicy = extractPolicyBlock(sql, 'Billing staff insert payments')
        assert.match(insertPolicy, /ON public\.payments FOR INSERT/)
        assert.ok(insertPolicy.includes(BILLING_WRITE_ARRAY))
        assert.ok(!insertPolicy.includes("'doctor'"))

        assert.doesNotMatch(sql, /CREATE POLICY "[^"]+"[\s\S]*?ON public\.payments FOR (?:ALL|UPDATE|DELETE)/)
    })

    it('should split patient_packages RLS excluding doctor from writes and limiting deletes to owner/admin', () => {
        const sql = readRepoFile(MIGRATION_PATH)
        assert.match(sql, /DROP POLICY IF EXISTS "Clinic access patient packages" ON public\.patient_packages;/)

        const readPolicy = extractPolicyBlock(sql, 'Clinic members read patient packages')
        assert.match(readPolicy, /ON public\.patient_packages FOR SELECT/)
        assert.match(readPolicy, /public\.is_clinic_member\(clinic_id\)/)

        const insertPolicy = extractPolicyBlock(sql, 'Billing staff insert patient packages')
        assert.match(insertPolicy, /ON public\.patient_packages FOR INSERT/)
        assert.ok(insertPolicy.includes(BILLING_WRITE_ARRAY))
        assert.ok(!insertPolicy.includes("'doctor'"))

        const updatePolicy = extractPolicyBlock(sql, 'Billing staff update patient packages')
        assert.match(updatePolicy, /ON public\.patient_packages FOR UPDATE/)
        assert.ok(updatePolicy.includes(BILLING_WRITE_ARRAY))
        assert.ok(!updatePolicy.includes("'doctor'"))

        const deletePolicy = extractPolicyBlock(sql, 'Admins delete patient packages')
        assert.match(deletePolicy, /ON public\.patient_packages FOR DELETE/)
        assert.ok(deletePolicy.includes(ADMIN_DELETE_ARRAY))
        assert.ok(!deletePolicy.includes("'doctor'"))
    })

    it('should split insurance_claims RLS so doctor can read only and deletes are owner/admin only', () => {
        const sql = readRepoFile(MIGRATION_PATH)
        assert.match(sql, /DROP POLICY IF EXISTS "Clinic finance access claims" ON public\.insurance_claims;/)

        const readPolicy = extractPolicyBlock(sql, 'Billing staff read insurance claims')
        assert.match(readPolicy, /ON public\.insurance_claims FOR SELECT/)
        assert.ok(readPolicy.includes(BILLING_READ_ARRAY))

        const insertPolicy = extractPolicyBlock(sql, 'Billing staff insert insurance claims')
        assert.match(insertPolicy, /ON public\.insurance_claims FOR INSERT/)
        assert.ok(insertPolicy.includes(BILLING_WRITE_ARRAY))
        assert.ok(!insertPolicy.includes("'doctor'"))

        const updatePolicy = extractPolicyBlock(sql, 'Billing staff update insurance claims')
        assert.match(updatePolicy, /ON public\.insurance_claims FOR UPDATE/)
        assert.ok(updatePolicy.includes(BILLING_WRITE_ARRAY))
        assert.ok(!updatePolicy.includes("'doctor'"))

        const deletePolicy = extractPolicyBlock(sql, 'Admins delete insurance claims')
        assert.match(deletePolicy, /ON public\.insurance_claims FOR DELETE/)
        assert.ok(deletePolicy.includes(ADMIN_DELETE_ARRAY))
        assert.ok(!deletePolicy.includes("'doctor'"))
    })

    it('should attach enforce_cross_tenant_fk_match trigger on all four phase 3 operational tables', () => {
        const sql = readRepoFile(MIGRATION_PATH)
        for (const table of ['payments', 'patient_packages', 'insurance_claims', 'inventory_movements']) {
            assert.match(
                sql,
                new RegExp(`DROP TRIGGER IF EXISTS trg_tenant_fk_match ON public\\.${table};`),
                `Expected drop trigger on ${table}`
            )
            assert.match(
                sql,
                new RegExp(
                    `CREATE TRIGGER trg_tenant_fk_match[\\s\\S]*?BEFORE INSERT OR UPDATE ON public\\.${table}[\\s\\S]*?EXECUTE FUNCTION public\\.enforce_cross_tenant_fk_match\\(\\);`
                ),
                `Expected create trigger on ${table}`
            )
        }
    })
})

describe('migration 20261240: Phase 3 atomic RPC contracts', () => {
    it('should define record_invoice_payment_atomic with locking, validation, refund handling, and strict grants', () => {
        const sql = readRepoFile(MIGRATION_PATH)
        const fn = extractFunctionBody(sql, 'record_invoice_payment_atomic')

        assert.match(fn, /LANGUAGE plpgsql/)
        assert.match(fn, /SECURITY DEFINER/)
        assert.match(fn, /SET search_path = public/)
        assert.match(fn, /FOR UPDATE/)
        assert.ok(fn.includes(BILLING_WRITE_ARRAY))
        assert.ok(!fn.includes("'doctor'"))
        assert.match(fn, /p_amount IS NULL OR p_amount <= 0/)
        assert.match(fn, /NaN/)
        assert.match(fn, /cancelled.*void.*refunded/)
        assert.match(fn, /p_amount > v_current_paid/)
        assert.match(fn, /-p_amount/)
        assert.match(fn, /'partial'/)
        assert.match(fn, /'pending'/)
        assert.match(fn, /'paid'/)

        assert.match(
            sql,
            /REVOKE EXECUTE ON FUNCTION public\.record_invoice_payment_atomic\(UUID, UUID, NUMERIC, TEXT, TEXT, BOOLEAN, TEXT\) FROM PUBLIC, anon;/
        )
        assert.match(
            sql,
            /GRANT EXECUTE ON FUNCTION public\.record_invoice_payment_atomic\(UUID, UUID, NUMERIC, TEXT, TEXT, BOOLEAN, TEXT\) TO authenticated;/
        )
    })

    it('should define consume_patient_package_session_atomic with locking, expiry/status checks, and strict grants', () => {
        const sql = readRepoFile(MIGRATION_PATH)
        const fn = extractFunctionBody(sql, 'consume_patient_package_session_atomic')

        assert.match(fn, /LANGUAGE plpgsql/)
        assert.match(fn, /SECURITY DEFINER/)
        assert.match(fn, /SET search_path = public/)
        assert.match(fn, /FOR UPDATE/)
        assert.ok(fn.includes(BILLING_WRITE_ARRAY))
        assert.ok(!fn.includes("'doctor'"))
        assert.match(fn, /p_delta IS NULL OR p_delta = 0/)
        assert.match(fn, /status <> 'active'/)
        assert.match(fn, /expires_at < CURRENT_DATE/)
        assert.match(fn, /v_next_used < 0/)
        assert.match(fn, /v_next_used > v_pkg\.sessions_total/)
        assert.match(fn, /'completed'/)

        assert.match(
            sql,
            /REVOKE EXECUTE ON FUNCTION public\.consume_patient_package_session_atomic\(UUID, UUID, INTEGER\) FROM PUBLIC, anon;/
        )
        assert.match(
            sql,
            /GRANT EXECUTE ON FUNCTION public\.consume_patient_package_session_atomic\(UUID, UUID, INTEGER\) TO authenticated;/
        )
    })

    it('should define record_inventory_movement_atomic with medicine_catalog locking, sign checks, and strict grants', () => {
        const sql = readRepoFile(MIGRATION_PATH)
        const fn = extractFunctionBody(sql, 'record_inventory_movement_atomic')

        assert.match(fn, /LANGUAGE plpgsql/)
        assert.match(fn, /SECURITY DEFINER/)
        assert.match(fn, /SET search_path = public/)
        assert.match(fn, /FROM public\.medicine_catalog[\s\S]*?FOR UPDATE/)
        assert.ok(fn.includes(INVENTORY_WRITE_ARRAY))
        assert.ok(!fn.includes("'doctor'"))
        assert.ok(!fn.includes('stock_quantity'))
        assert.match(fn, /'restock', 'dispense', 'adjustment', 'expired', 'return'/)
        assert.match(fn, /v_movement_type = 'adjustment' AND v_reason IS NULL/)
        assert.match(fn, /v_next_stock < 0/)
        assert.match(fn, /INSERT INTO public\.inventory_movements/)
        assert.match(fn, /UPDATE public\.medicine_catalog[\s\S]*?SET stock =/)

        assert.match(
            sql,
            /REVOKE EXECUTE ON FUNCTION public\.record_inventory_movement_atomic\(UUID, UUID, TEXT, INTEGER, TEXT, TEXT, UUID\) FROM PUBLIC, anon;/
        )
        assert.match(
            sql,
            /GRANT EXECUTE ON FUNCTION public\.record_inventory_movement_atomic\(UUID, UUID, TEXT, INTEGER, TEXT, TEXT, UUID\) TO authenticated;/
        )
    })

    it('should cover phase 3 RLS and RPC assertions in db-security-integration.sql', () => {
        const integrationSql = readRepoFile(DB_TEST_PATH)
        assert.match(integrationSql, /record_invoice_payment_atomic/)
        assert.match(integrationSql, /consume_patient_package_session_atomic/)
        assert.match(integrationSql, /record_inventory_movement_atomic/)
        assert.match(integrationSql, /has_function_privilege\('anon'/)
        assert.match(integrationSql, /UPDATE public\.inventory_movements/)
    })
})
