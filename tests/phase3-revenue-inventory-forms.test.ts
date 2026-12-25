import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
    CLAIM_STATUS_TRANSITIONS,
    MAX_MONETARY_AMOUNT,
    assignPatientPackageSchema,
    consumePatientPackageSessionSchema,
    createInsuranceClaimSchema,
    createPackageSchema,
    isValidClaimTransition,
    recordInvoicePaymentSchema,
    updateInsuranceClaimStatusSchema,
    validateApprovedAmount,
} from '../src/lib/billing/revenue-ops-schema.ts'
import {
    DEFAULT_MOVEMENTS_LIMIT,
    MAX_MOVEMENTS_LIMIT,
    MAX_MOVEMENT_DELTA,
    MOVEMENT_TYPES,
    clampMovementLimit,
    getInventoryMovementsSchema,
    normalizeMovementDelta,
    recordInventoryMovementSchema,
} from '../src/lib/inventory/ledger-schema.ts'
import {
    ANC_VISITS_LIMIT,
    FETAL_HEART_RATE_MAX,
    FETAL_HEART_RATE_MIN,
    FUNDAL_HEIGHT_CM_MAX,
    FUNDAL_HEIGHT_CM_MIN,
    GESTATIONAL_WEEKS_MAX,
    GESTATIONAL_WEEKS_MIN,
    WEIGHT_KG_MAX,
    WEIGHT_KG_MIN,
    isValidIsoDate,
    pregnancyIdSchema,
    saveAncVisitSchema,
} from '../src/lib/clinical/anc-schema.ts'
import {
    CUSTOM_FORM_FIELD_TYPES,
    CUSTOM_FORM_LIMIT,
    CUSTOM_FORM_SCOPES,
    MAX_CUSTOM_FORM_FIELDS,
    getCustomFormDefinitionsSchema,
    getCustomFormValues,
    isSafeFormKey,
    saveCustomFormDefinitionSchema,
    setCustomFormFieldValue,
    toggleCustomFormActiveSchema,
} from '../src/lib/forms/custom-form-schema.ts'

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

function extractActionBlock(src: string, fnName: string): string {
    const startIdx = src.indexOf(`export async function ${fnName}`)
    assert.notEqual(startIdx, -1, `Expected export async function ${fnName}`)
    const nextExportIdx = src.indexOf('\nexport async function ', startIdx + 1)
    return nextExportIdx === -1 ? src.slice(startIdx) : src.slice(startIdx, nextExportIdx)
}

describe('Task 7: revenue-ops Server Actions RBAC, Zod bounds, and state transitions', () => {
    const ACTION_PATH = 'src/actions/revenue-ops.ts'

    it('should export all required read and mutation actions with use server directive', () => {
        const src = readRepoFile(ACTION_PATH)
        assert.match(src, /^['"]use server['"]/m)
        for (const fn of [
            'getInvoicePayments',
            'getBillingPackagesAndClaims',
            'recordInvoicePayment',
            'createPackage',
            'assignPatientPackage',
            'consumePatientPackageSession',
            'createInsuranceClaim',
            'updateInsuranceClaimStatus',
        ]) {
            assert.match(src, new RegExp(`export\\s+async\\s+function\\s+${fn}\\b`))
        }
    })

    it('should enforce billing:read on loaders, billing:write on financial mutations, and catalog:manage on createPackage', () => {
        const src = readRepoFile(ACTION_PATH)

        for (const fn of ['getInvoicePayments', 'getBillingPackagesAndClaims']) {
            const block = extractActionBlock(src, fn)
            assert.match(block, /requireClinicContext\('billing:read'\)/)
        }

        for (const fn of [
            'recordInvoicePayment',
            'assignPatientPackage',
            'consumePatientPackageSession',
            'createInsuranceClaim',
            'updateInsuranceClaimStatus',
        ]) {
            const block = extractActionBlock(src, fn)
            assert.match(block, /requireClinicWriteContext\('billing:write'\)/)
        }

        const createPkgBlock = extractActionBlock(src, 'createPackage')
        assert.match(createPkgBlock, /requireClinicWriteContext\('catalog:manage'\)/)
    })

    it('should wire atomic RPCs with exact parameter names from migration 20261240', () => {
        const src = readRepoFile(ACTION_PATH)

        const payBlock = extractActionBlock(src, 'recordInvoicePayment')
        assert.match(payBlock, /\.rpc\(\s*'record_invoice_payment_atomic'/)
        for (const param of [
            'p_clinic_id',
            'p_invoice_id',
            'p_amount',
            'p_method',
            'p_reference',
            'p_is_refund',
            'p_notes',
        ]) {
            assert.match(payBlock, new RegExp(`\\b${param}:`))
        }

        const consumeBlock = extractActionBlock(src, 'consumePatientPackageSession')
        assert.match(consumeBlock, /\.rpc\(\s*'consume_patient_package_session_atomic'/)
        for (const param of ['p_clinic_id', 'p_patient_package_id', 'p_delta']) {
            assert.match(consumeBlock, new RegExp(`\\b${param}:`))
        }
    })

    it('should validate revenue-ops schemas and transitions via real executable unit tests', () => {
        const VALID_UUID = '11111111-1111-4111-8111-111111111111'
        const VALID_UUID_2 = '22222222-2222-4222-8222-222222222222'

        // recordInvoicePaymentSchema
        assert.equal(
            recordInvoicePaymentSchema.safeParse({
                invoice_id: VALID_UUID,
                amount: 500.25,
                method: 'upi',
                is_refund: false,
            }).success,
            true
        )
        for (const badAmount of [0, -1, -0.01, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 0.001, 0.004, MAX_MONETARY_AMOUNT + 1]) {
            assert.equal(
                recordInvoicePaymentSchema.safeParse({
                    invoice_id: VALID_UUID,
                    amount: badAmount,
                    method: 'upi',
                }).success,
                false,
                `Expected payment amount ${String(badAmount)} to be rejected`
            )
        }
        assert.equal(
            recordInvoicePaymentSchema.safeParse({
                invoice_id: VALID_UUID,
                amount: 100,
                method: 'crypto',
            }).success,
            false
        )
        assert.equal(
            recordInvoicePaymentSchema.safeParse({
                invoice_id: 'not-a-uuid',
                amount: 100,
                method: 'cash',
            }).success,
            false
        )

        // createPackageSchema
        assert.equal(
            createPackageSchema.safeParse({
                name: 'Laser Pack',
                total_sessions: 6,
                price: 12000,
                validity_days: 180,
            }).success,
            true
        )
        for (const badPrice of [0, -50, Number.NaN, Number.POSITIVE_INFINITY, 0.001, MAX_MONETARY_AMOUNT + 1]) {
            assert.equal(
                createPackageSchema.safeParse({
                    name: 'Laser Pack',
                    total_sessions: 6,
                    price: badPrice,
                }).success,
                false,
                `Expected package price ${String(badPrice)} to be rejected`
            )
        }
        for (const badSessions of [0, -1, 1.5, Number.NaN, 1001]) {
            assert.equal(
                createPackageSchema.safeParse({
                    name: 'Laser Pack',
                    total_sessions: badSessions,
                    price: 500,
                }).success,
                false,
                `Expected total_sessions ${String(badSessions)} to be rejected`
            )
        }
        for (const badValidity of [0, -10, 30.5, 3651]) {
            assert.equal(
                createPackageSchema.safeParse({
                    name: 'Laser Pack',
                    total_sessions: 5,
                    price: 500,
                    validity_days: badValidity,
                }).success,
                false,
                `Expected validity_days ${String(badValidity)} to be rejected`
            )
        }

        // assignPatientPackageSchema
        assert.equal(
            assignPatientPackageSchema.safeParse({
                patient_id: VALID_UUID,
                package_id: VALID_UUID_2,
                amount_paid: 0,
            }).success,
            true
        )
        for (const badPaid of [-1, Number.NaN, Number.POSITIVE_INFINITY, MAX_MONETARY_AMOUNT + 1]) {
            assert.equal(
                assignPatientPackageSchema.safeParse({
                    patient_id: VALID_UUID,
                    package_id: VALID_UUID_2,
                    amount_paid: badPaid,
                }).success,
                false,
                `Expected amount_paid ${String(badPaid)} to be rejected`
            )
        }

        // consumePatientPackageSessionSchema
        assert.equal(
            consumePatientPackageSessionSchema.safeParse({
                patient_package_id: VALID_UUID,
                delta: 1,
            }).success,
            true
        )
        assert.equal(
            consumePatientPackageSessionSchema.safeParse({
                patient_package_id: VALID_UUID,
                delta: -1,
            }).success,
            true
        )
        for (const badDelta of [0, 1.5, Number.NaN, Number.POSITIVE_INFINITY, -101, 101]) {
            assert.equal(
                consumePatientPackageSessionSchema.safeParse({
                    patient_package_id: VALID_UUID,
                    delta: badDelta,
                }).success,
                false,
                `Expected session delta ${String(badDelta)} to be rejected`
            )
        }

        // createInsuranceClaimSchema
        assert.equal(
            createInsuranceClaimSchema.safeParse({
                patient_id: VALID_UUID,
                invoice_id: VALID_UUID_2,
                insurer_name: 'Star Health',
                claimed_amount: 4500.5,
                status: 'pre_auth',
            }).success,
            true
        )
        for (const badClaimed of [0, -10, Number.NaN, Number.POSITIVE_INFINITY, 0.001, MAX_MONETARY_AMOUNT + 1]) {
            assert.equal(
                createInsuranceClaimSchema.safeParse({
                    patient_id: VALID_UUID,
                    insurer_name: 'Star Health',
                    claimed_amount: badClaimed,
                }).success,
                false,
                `Expected claimed_amount ${String(badClaimed)} to be rejected`
            )
        }
        assert.equal(
            createInsuranceClaimSchema.safeParse({
                patient_id: VALID_UUID,
                insurer_name: 'Star Health',
                claimed_amount: 1000,
                status: 'approved',
            }).success,
            false
        )

        // updateInsuranceClaimStatusSchema
        assert.equal(
            updateInsuranceClaimStatusSchema.safeParse({
                claim_id: VALID_UUID,
                status: 'settled',
                approved_amount: 2500,
            }).success,
            true
        )
        for (const badApproved of [-1, Number.NaN, Number.NEGATIVE_INFINITY, MAX_MONETARY_AMOUNT + 1]) {
            assert.equal(
                updateInsuranceClaimStatusSchema.safeParse({
                    claim_id: VALID_UUID,
                    status: 'approved',
                    approved_amount: badApproved,
                }).success,
                false,
                `Expected approved_amount ${String(badApproved)} to be rejected`
            )
        }

        // Claim status transition table
        assert.deepEqual(CLAIM_STATUS_TRANSITIONS, {
            draft: ['submitted', 'pre_auth'],
            pre_auth: ['approved', 'rejected'],
            submitted: ['approved', 'rejected'],
            approved: ['settled'],
            rejected: [],
            settled: [],
        })
        assert.equal(isValidClaimTransition('draft', 'submitted'), true)
        assert.equal(isValidClaimTransition('draft', 'pre_auth'), true)
        assert.equal(isValidClaimTransition('pre_auth', 'approved'), true)
        assert.equal(isValidClaimTransition('pre_auth', 'rejected'), true)
        assert.equal(isValidClaimTransition('submitted', 'approved'), true)
        assert.equal(isValidClaimTransition('submitted', 'rejected'), true)
        assert.equal(isValidClaimTransition('approved', 'settled'), true)
        assert.equal(isValidClaimTransition('draft', 'settled'), false)
        assert.equal(isValidClaimTransition('draft', 'approved'), false)
        assert.equal(isValidClaimTransition('submitted', 'settled'), false)
        assert.equal(isValidClaimTransition('rejected', 'approved'), false)
        assert.equal(isValidClaimTransition('settled', 'approved'), false)

        // validateApprovedAmount
        assert.deepEqual(validateApprovedAmount(2500.126, 3000), { ok: true, value: 2500.13 })
        assert.deepEqual(validateApprovedAmount(3000, 3000), { ok: true, value: 3000 })
        assert.equal(validateApprovedAmount(3000.01, 3000).ok, false)
        assert.equal(validateApprovedAmount(-1, 3000).ok, false)
        assert.equal(validateApprovedAmount(Number.NaN, 3000).ok, false)
        assert.equal(validateApprovedAmount(Number.POSITIVE_INFINITY, 3000).ok, false)

        // Ensure Server Actions reuse shared schema module
        const src = readRepoFile(ACTION_PATH)
        assert.match(src, /from '@\/lib\/billing\/revenue-ops-schema'/)
        assert.match(src, /isValidClaimTransition\(/)
        assert.match(src, /validateApprovedAmount\(/)
    })

    it('should scope foreign-key checks and updates by clinic_id, sanitize DB errors, and audit-log every mutation', () => {
        const src = readRepoFile(ACTION_PATH)
        assert.doesNotMatch(src, /error\.message/)
        assert.doesNotMatch(src, /rpcError\.message/)
        assert.doesNotMatch(src, /fetchError\.message/)
        assert.doesNotMatch(src, /updateError\.message/)
        assert.doesNotMatch(src, /insertError\.message/)

        const assignBlock = extractActionBlock(src, 'assignPatientPackage')
        assert.match(assignBlock, /\.from\('patients'\)[\s\S]*?\.eq\('clinic_id',\s*guard\.ctx\.clinicId\)/)
        assert.match(assignBlock, /\.from\('packages'\)[\s\S]*?\.eq\('clinic_id',\s*guard\.ctx\.clinicId\)/)
        assert.match(assignBlock, /logAuditEvent\(/)

        const createClaimBlock = extractActionBlock(src, 'createInsuranceClaim')
        assert.match(createClaimBlock, /\.from\('patients'\)[\s\S]*?\.eq\('clinic_id',\s*guard\.ctx\.clinicId\)/)
        assert.match(createClaimBlock, /\.from\('invoices'\)[\s\S]*?\.eq\('clinic_id',\s*guard\.ctx\.clinicId\)/)
        assert.match(createClaimBlock, /logAuditEvent\(/)

        const updateClaimBlock = extractActionBlock(src, 'updateInsuranceClaimStatus')
        assert.equal(
            (updateClaimBlock.match(/\.eq\('clinic_id',\s*guard\.ctx\.clinicId\)/g) ?? []).length >= 2,
            true
        )
        assert.match(updateClaimBlock, /isValidClaimTransition\(/)
        assert.match(updateClaimBlock, /validateApprovedAmount\(/)
        assert.match(updateClaimBlock, /logAuditEvent\(/)

        for (const fn of [
            'recordInvoicePayment',
            'createPackage',
            'assignPatientPackage',
            'consumePatientPackageSession',
            'createInsuranceClaim',
            'updateInsuranceClaimStatus',
        ]) {
            const block = extractActionBlock(src, fn)
            assert.match(block, /logAuditEvent\(/, `Expected logAuditEvent in ${fn}`)
        }
    })
})

describe('Task 7: Billing UI panels and route wiring', () => {
    it('should create PaymentsPanel, PackagesPanel, and InsuranceClaimsPanel with RBAC gating and responsive layouts', () => {
        const payments = readRepoFile('src/components/billing/PaymentsPanel.tsx')
        assert.match(payments, /export\s+function\s+PaymentsPanel\b/)
        assert.match(payments, /recordInvoicePayment/)
        assert.match(payments, /canWriteBilling/)
        assert.match(payments, /overflow-x-auto/)
        assert.match(payments, /formatCurrency/)

        const packages = readRepoFile('src/components/billing/PackagesPanel.tsx')
        assert.match(packages, /export\s+function\s+PackagesPanel\b/)
        assert.match(packages, /createPackage/)
        assert.match(packages, /assignPatientPackage/)
        assert.match(packages, /consumePatientPackageSession/)
        assert.match(packages, /canManageCatalog/)
        assert.match(packages, /canWriteBilling/)
        assert.match(packages, /overflow-x-auto/)

        const claims = readRepoFile('src/components/billing/InsuranceClaimsPanel.tsx')
        assert.match(claims, /export\s+function\s+InsuranceClaimsPanel\b/)
        assert.match(claims, /createInsuranceClaim/)
        assert.match(claims, /updateInsuranceClaimStatus/)
        assert.match(claims, /canWriteBilling/)
        assert.match(claims, /overflow-x-auto/)
        assert.match(claims, /import\s*\{[\s\S]*CLAIM_STATUS_TRANSITIONS[\s\S]*\}\s*from\s*["']@\/lib\/billing\/revenue-ops-schema["']/)
        assert.doesNotMatch(claims, /const\s+CLAIM_STATUS_TRANSITIONS\s*=/)
        assert.match(claims, /loadError/)
    })

    it('should wire Packages and Insurance Claims tabs into /billing, PaymentsPanel into /billing/[id], and surface query errors', () => {
        const billingPage = readRepoFile('src/app/(dashboard)/billing/page.tsx')
        assert.match(billingPage, /permissions\.has\('billing:read'\)/)
        assert.match(billingPage, /permissions\.has\('billing:write'\)/)
        assert.match(billingPage, /permissions\.has\('catalog:manage'\)/)
        assert.match(billingPage, /PackagesPanel/)
        assert.match(billingPage, /InsuranceClaimsPanel/)
        assert.match(billingPage, /InvoicesTable/)
        assert.match(billingPage, /sm:justify-start/)
        assert.match(billingPage, /defaultValue="invoices"/)
        assert.match(billingPage, /invoicesRes\.error/)
        assert.match(billingPage, /packagesRes\.error/)
        assert.match(billingPage, /patientPackagesRes\.error/)
        assert.match(billingPage, /claimsRes\.error/)
        assert.doesNotMatch(billingPage, /\.error\.message/)

        const invoiceDetailPage = readRepoFile('src/app/(dashboard)/billing/[id]/page.tsx')
        assert.match(invoiceDetailPage, /permissions\.has\('billing:read'\)/)
        assert.match(invoiceDetailPage, /permissions\.has\('billing:write'\)/)
        assert.match(invoiceDetailPage, /\.eq\('clinic_id',\s*ctx\.clinicId\)/)
        assert.match(invoiceDetailPage, /PaymentsPanel/)
        assert.match(invoiceDetailPage, /\/print/)
        assert.match(invoiceDetailPage, /paymentsRes\.error/)
        assert.match(invoiceDetailPage, /loadError=\{paymentsLoadError\}/)
        assert.doesNotMatch(invoiceDetailPage, /\.error\.message/)

        const invoicesTable = readRepoFile('src/components/billing/InvoicesTable.tsx')
        assert.match(invoicesTable, /\/billing\/\$\{invoice\.id\}`/)
    })
})

describe('Task 8: inventory-ledger schema, delta normalization, RBAC, and RPC contract', () => {
    const LEDGER_ACTION_PATH = 'src/actions/inventory-ledger.ts'

    it('should validate movement types, normalize deltas by movement type, require adjustment reason, and clamp limit', () => {
        const VALID_UUID = '11111111-1111-4111-8111-111111111111'
        const VALID_UUID_2 = '22222222-2222-4222-8222-222222222222'

        assert.deepEqual(MOVEMENT_TYPES, ['restock', 'dispense', 'adjustment', 'expired', 'return'])
        assert.equal(MAX_MOVEMENTS_LIMIT, 100)
        assert.equal(DEFAULT_MOVEMENTS_LIMIT, 50)

        // normalizeMovementDelta: restock & return require positive integer
        assert.deepEqual(normalizeMovementDelta('restock', 12), { ok: true, delta: 12 })
        assert.deepEqual(normalizeMovementDelta('return', 3), { ok: true, delta: 3 })
        for (const type of ['restock', 'return'] as const) {
            for (const bad of [0, -1, -5, 1.5, Number.NaN, Number.POSITIVE_INFINITY, MAX_MOVEMENT_DELTA + 1]) {
                assert.equal(
                    normalizeMovementDelta(type, bad).ok,
                    false,
                    `Expected ${type} with delta ${String(bad)} to fail`
                )
            }
        }

        // normalizeMovementDelta: dispense & expired normalize positive/negative integers to negative
        assert.deepEqual(normalizeMovementDelta('dispense', 4), { ok: true, delta: -4 })
        assert.deepEqual(normalizeMovementDelta('dispense', -4), { ok: true, delta: -4 })
        assert.deepEqual(normalizeMovementDelta('expired', 7), { ok: true, delta: -7 })
        assert.deepEqual(normalizeMovementDelta('expired', -7), { ok: true, delta: -7 })
        for (const type of ['dispense', 'expired'] as const) {
            for (const bad of [0, 1.5, -1.5, Number.NaN, Number.NEGATIVE_INFINITY, MAX_MOVEMENT_DELTA + 1, -(MAX_MOVEMENT_DELTA + 1)]) {
                assert.equal(
                    normalizeMovementDelta(type, bad).ok,
                    false,
                    `Expected ${type} with delta ${String(bad)} to fail`
                )
            }
        }

        // normalizeMovementDelta: adjustment preserves non-zero integer sign
        assert.deepEqual(normalizeMovementDelta('adjustment', 5), { ok: true, delta: 5 })
        assert.deepEqual(normalizeMovementDelta('adjustment', -5), { ok: true, delta: -5 })
        for (const bad of [0, 0.5, Number.NaN, Number.POSITIVE_INFINITY, MAX_MOVEMENT_DELTA + 1]) {
            assert.equal(normalizeMovementDelta('adjustment', bad).ok, false)
        }

        // recordInventoryMovementSchema
        const parsedRestock = recordInventoryMovementSchema.safeParse({
            medicine_id: VALID_UUID,
            movement_type: 'restock',
            quantity_delta: 25,
            batch_number: 'BATCH-01',
        })
        assert.equal(parsedRestock.success, true)
        if (parsedRestock.success) {
            assert.equal(parsedRestock.data.quantity_delta, 25)
        }

        assert.equal(
            recordInventoryMovementSchema.safeParse({
                medicine_id: VALID_UUID,
                movement_type: 'restock',
                quantity_delta: -5,
            }).success,
            false
        )
        assert.equal(
            recordInventoryMovementSchema.safeParse({
                medicine_id: VALID_UUID,
                movement_type: 'return',
                quantity_delta: -2,
            }).success,
            false
        )

        const parsedDispensePos = recordInventoryMovementSchema.safeParse({
            medicine_id: VALID_UUID,
            movement_type: 'dispense',
            quantity_delta: 6,
            reference_id: VALID_UUID_2,
        })
        assert.equal(parsedDispensePos.success, true)
        if (parsedDispensePos.success) {
            assert.equal(parsedDispensePos.data.quantity_delta, -6)
        }

        const parsedExpiredNeg = recordInventoryMovementSchema.safeParse({
            medicine_id: VALID_UUID,
            movement_type: 'expired',
            quantity_delta: -3,
        })
        assert.equal(parsedExpiredNeg.success, true)
        if (parsedExpiredNeg.success) {
            assert.equal(parsedExpiredNeg.data.quantity_delta, -3)
        }

        // adjustment requires non-zero delta + non-empty reason
        assert.equal(
            recordInventoryMovementSchema.safeParse({
                medicine_id: VALID_UUID,
                movement_type: 'adjustment',
                quantity_delta: -2,
                reason: '   ',
            }).success,
            false
        )
        assert.equal(
            recordInventoryMovementSchema.safeParse({
                medicine_id: VALID_UUID,
                movement_type: 'adjustment',
                quantity_delta: -2,
            }).success,
            false
        )
        assert.equal(
            recordInventoryMovementSchema.safeParse({
                medicine_id: VALID_UUID,
                movement_type: 'adjustment',
                quantity_delta: 0,
                reason: 'Cycle count',
            }).success,
            false
        )
        assert.equal(
            recordInventoryMovementSchema.safeParse({
                medicine_id: VALID_UUID,
                movement_type: 'adjustment',
                quantity_delta: -2,
                reason: 'Broken ampoules during stock count',
            }).success,
            true
        )

        // clampMovementLimit & getInventoryMovementsSchema
        assert.equal(clampMovementLimit(undefined), 50)
        assert.equal(clampMovementLimit(0), 1)
        assert.equal(clampMovementLimit(-10), 1)
        assert.equal(clampMovementLimit(25), 25)
        assert.equal(clampMovementLimit(100), 100)
        assert.equal(clampMovementLimit(500), 100)
        assert.equal(clampMovementLimit(Number.NaN), 50)
        assert.equal(clampMovementLimit(Number.POSITIVE_INFINITY), 50)

        const parsedFilter = getInventoryMovementsSchema.safeParse({
            medicineId: VALID_UUID,
            limit: 250,
        })
        assert.equal(parsedFilter.success, true)
        if (parsedFilter.success) {
            assert.equal(parsedFilter.data.limit, 100)
        }
        assert.equal(
            getInventoryMovementsSchema.safeParse({ medicineId: 'not-a-uuid' }).success,
            false
        )
    })

    it('should enforce inventory:write/read RBAC, clinic scoping, RPC params, error sanitization, and audit logging', () => {
        const src = readRepoFile(LEDGER_ACTION_PATH)
        assert.match(src, /^['"]use server['"]/m)
        assert.match(src, /from '@\/lib\/inventory\/ledger-schema'/)
        assert.doesNotMatch(src, /error\.message/)
        assert.doesNotMatch(src, /rpcError\.message/)

        const recordBlock = extractActionBlock(src, 'recordInventoryMovement')
        assert.match(recordBlock, /requireClinicWriteContext\('inventory:write'\)/)
        assert.match(recordBlock, /\.rpc\(\s*'record_inventory_movement_atomic'/)
        for (const param of [
            'p_clinic_id',
            'p_medicine_id',
            'p_movement_type',
            'p_quantity_delta',
            'p_batch_number',
            'p_reason',
            'p_reference_id',
        ]) {
            assert.match(recordBlock, new RegExp(`\\b${param}:`))
        }
        assert.match(recordBlock, /logAuditEvent\(/)
        assert.match(recordBlock, /revalidatePath\('\/medicines'\)/)

        const getBlock = extractActionBlock(src, 'getInventoryMovements')
        assert.match(getBlock, /requireClinicContext\('inventory:read'\)/)
        assert.match(getBlock, /\.from\('inventory_movements'\)/)
        assert.match(getBlock, /\.eq\('clinic_id',\s*guard\.ctx\.clinicId\)/)
        assert.match(getBlock, /\.limit\(/)
    })
})

describe('Task 8: InventoryLedgerPanel and /medicines route wiring', () => {
    it('should create InventoryLedgerPanel with RBAC gating, error banner, and responsive table', () => {
        const panel = readRepoFile('src/components/medicines/InventoryLedgerPanel.tsx')
        assert.match(panel, /export\s+function\s+InventoryLedgerPanel\b/)
        assert.match(panel, /recordInventoryMovement/)
        assert.match(panel, /canWriteInventory/)
        assert.match(panel, /loadError/)
        assert.match(panel, /role="alert"/)
        assert.match(panel, /overflow-x-auto/)
        assert.match(panel, /from\s+["']@\/lib\/inventory\/ledger-schema["']/)
    })

    it('should mount InventoryLedgerPanel in a ledger tab on /medicines and surface query errors', () => {
        const page = readRepoFile('src/app/(dashboard)/medicines/page.tsx')
        assert.match(page, /permissions\.has\('inventory:read'\)/)
        assert.match(page, /permissions\.has\('inventory:write'\)/)
        assert.match(page, /InventoryLedgerPanel/)
        assert.match(page, /value="ledger"/)
        assert.match(page, /sm:justify-start/)
        assert.match(page, /overflow-x-auto/)
        assert.match(page, /medicinesRes\.error/)
        assert.match(page, /movementsRes\.error/)
        assert.match(page, /role="alert"/)
        assert.doesNotMatch(page, /\.error\.message/)
    })
})

describe('Task 9: OB/GYN ANC visits schema, clinic scoping, RBAC, and lazy UI panel', () => {
    const ANC_ACTION_PATH = 'src/actions/anc-visits.ts'
    const ANC_PANEL_PATH = 'src/components/patients/AncVisitsPanel.tsx'
    const CLINICAL_RECORDS_PATH = 'src/components/patients/PatientClinicalRecords.tsx'

    it('should validate ANC visit bounds, dates, optional fields, and pregnancyIdSchema via real executable tests', () => {
        const VALID_UUID = '11111111-1111-4111-8111-111111111111'
        const VALID_UUID_2 = '22222222-2222-4222-8222-222222222222'

        assert.equal(ANC_VISITS_LIMIT, 100)
        assert.equal(FETAL_HEART_RATE_MIN, 60)
        assert.equal(FETAL_HEART_RATE_MAX, 240)
        assert.equal(GESTATIONAL_WEEKS_MIN, 0)
        assert.equal(GESTATIONAL_WEEKS_MAX, 45)
        assert.equal(FUNDAL_HEIGHT_CM_MIN, 0)
        assert.equal(FUNDAL_HEIGHT_CM_MAX, 60)
        assert.equal(WEIGHT_KG_MIN, 20)
        assert.equal(WEIGHT_KG_MAX, 300)

        // isValidIsoDate
        assert.equal(isValidIsoDate('2026-12-23'), true)
        assert.equal(isValidIsoDate('2024-02-29'), true)
        assert.equal(isValidIsoDate('2026-02-29'), false)
        assert.equal(isValidIsoDate('2026-13-01'), false)
        assert.equal(isValidIsoDate('2026-00-10'), false)
        assert.equal(isValidIsoDate('2026-04-31'), false)
        assert.equal(isValidIsoDate('23-12-2026'), false)
        assert.equal(isValidIsoDate('2026-12-23T00:00:00Z'), false)

        // pregnancyIdSchema
        assert.equal(pregnancyIdSchema.safeParse(VALID_UUID).success, true)
        assert.equal(pregnancyIdSchema.safeParse('not-a-uuid').success, false)

        // Valid full payload
        const parsedFull = saveAncVisitSchema.safeParse({
            pregnancy_id: VALID_UUID,
            patient_id: VALID_UUID_2,
            visit_date: '2026-12-23',
            gestational_weeks: 28.5,
            weight_kg: 62.4,
            bp: ' 120/80 ',
            fundal_height_cm: 28,
            fetal_heart_rate: 142,
            presentation: ' Cephalic ',
            urine_protein: ' Nil ',
            notes: ' Routine follow-up ',
            next_visit_date: '2027-01-06',
        })
        assert.equal(parsedFull.success, true)
        if (parsedFull.success) {
            assert.equal(parsedFull.data.bp, '120/80')
            assert.equal(parsedFull.data.presentation, 'Cephalic')
            assert.equal(parsedFull.data.urine_protein, 'Nil')
            assert.equal(parsedFull.data.notes, 'Routine follow-up')
        }

        // Valid minimal payload (all optional clinical fields omitted or null)
        const parsedMin = saveAncVisitSchema.safeParse({
            pregnancy_id: VALID_UUID,
            patient_id: VALID_UUID_2,
            visit_date: '2026-12-23',
            gestational_weeks: null,
            weight_kg: undefined,
            bp: '   ',
            fundal_height_cm: null,
            fetal_heart_rate: null,
            presentation: '',
            urine_protein: '',
            notes: '   ',
            next_visit_date: null,
        })
        assert.equal(parsedMin.success, true)
        if (parsedMin.success) {
            assert.equal(parsedMin.data.bp, null)
            assert.equal(parsedMin.data.presentation, null)
            assert.equal(parsedMin.data.urine_protein, null)
            assert.equal(parsedMin.data.notes, null)
            assert.equal(parsedMin.data.next_visit_date, null)
        }

        // Boundary valid values
        assert.equal(
            saveAncVisitSchema.safeParse({
                pregnancy_id: VALID_UUID,
                patient_id: VALID_UUID_2,
                visit_date: '2026-12-23',
                gestational_weeks: 0,
                weight_kg: 20,
                fundal_height_cm: 0,
                fetal_heart_rate: 60,
            }).success,
            true
        )
        assert.equal(
            saveAncVisitSchema.safeParse({
                pregnancy_id: VALID_UUID,
                patient_id: VALID_UUID_2,
                visit_date: '2026-12-23',
                gestational_weeks: 45,
                weight_kg: 300,
                fundal_height_cm: 60,
                fetal_heart_rate: 240,
            }).success,
            true
        )

        // Invalid fetal_heart_rate (must be integer 60..240)
        for (const badFhr of [59, 241, 140.5, 0, -10, Number.NaN, Number.POSITIVE_INFINITY]) {
            assert.equal(
                saveAncVisitSchema.safeParse({
                    pregnancy_id: VALID_UUID,
                    patient_id: VALID_UUID_2,
                    visit_date: '2026-12-23',
                    fetal_heart_rate: badFhr,
                }).success,
                false,
                `Expected fetal_heart_rate ${String(badFhr)} to be rejected`
            )
        }

        // Invalid gestational_weeks (must be finite 0..45)
        for (const badWeeks of [-0.1, 45.1, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
            assert.equal(
                saveAncVisitSchema.safeParse({
                    pregnancy_id: VALID_UUID,
                    patient_id: VALID_UUID_2,
                    visit_date: '2026-12-23',
                    gestational_weeks: badWeeks,
                }).success,
                false,
                `Expected gestational_weeks ${String(badWeeks)} to be rejected`
            )
        }

        // Invalid fundal_height_cm (must be finite 0..60)
        for (const badFh of [-1, 60.1, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
            assert.equal(
                saveAncVisitSchema.safeParse({
                    pregnancy_id: VALID_UUID,
                    patient_id: VALID_UUID_2,
                    visit_date: '2026-12-23',
                    fundal_height_cm: badFh,
                }).success,
                false,
                `Expected fundal_height_cm ${String(badFh)} to be rejected`
            )
        }

        // Invalid weight_kg (must be finite 20..300)
        for (const badWeight of [19.9, 300.1, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
            assert.equal(
                saveAncVisitSchema.safeParse({
                    pregnancy_id: VALID_UUID,
                    patient_id: VALID_UUID_2,
                    visit_date: '2026-12-23',
                    weight_kg: badWeight,
                }).success,
                false,
                `Expected weight_kg ${String(badWeight)} to be rejected`
            )
        }

        // Invalid dates & IDs
        for (const badDate of ['', '2026-02-30', 'not-a-date', '2026/12/23']) {
            assert.equal(
                saveAncVisitSchema.safeParse({
                    pregnancy_id: VALID_UUID,
                    patient_id: VALID_UUID_2,
                    visit_date: badDate,
                }).success,
                false,
                `Expected visit_date "${badDate}" to be rejected`
            )
        }
        assert.equal(
            saveAncVisitSchema.safeParse({
                pregnancy_id: VALID_UUID,
                patient_id: VALID_UUID_2,
                visit_date: '2026-12-23',
                next_visit_date: '2026-02-30',
            }).success,
            false
        )
        assert.equal(
            saveAncVisitSchema.safeParse({
                pregnancy_id: 'bad-id',
                patient_id: VALID_UUID_2,
                visit_date: '2026-12-23',
            }).success,
            false
        )
        assert.equal(
            saveAncVisitSchema.safeParse({
                pregnancy_id: VALID_UUID,
                patient_id: 'bad-id',
                visit_date: '2026-12-23',
            }).success,
            false
        )
    })

    it('should enforce RBAC, pregnancy clinic+patient ownership check, error sanitization, audit logging, and revalidation', () => {
        const src = readRepoFile(ANC_ACTION_PATH)
        assert.match(src, /^['"]use server['"]/m)
        assert.match(src, /from '@\/lib\/clinical\/anc-schema'/)
        assert.doesNotMatch(src, /(?:error|pregnancyError|insertError|fetchError)\??\.message\b/)

        const saveBlock = extractActionBlock(src, 'saveAncVisit')
        assert.match(saveBlock, /requireClinicWriteContext\('encounters:write'\)/)
        assert.match(saveBlock, /saveAncVisitSchema\.safeParse/)
        assert.match(
            saveBlock,
            /\.from\('pregnancies'\)[\s\S]*?\.eq\('id',\s*data\.pregnancy_id\)[\s\S]*?\.eq\('clinic_id',\s*guard\.ctx\.clinicId\)[\s\S]*?\.eq\('patient_id',\s*data\.patient_id\)/
        )
        const verifyIdx = saveBlock.indexOf(".from('pregnancies')")
        const insertIdx = saveBlock.indexOf(".from('anc_visits')")
        assert.notEqual(verifyIdx, -1)
        assert.notEqual(insertIdx, -1)
        assert.ok(verifyIdx < insertIdx, 'Pregnancy ownership check must happen before anc_visits insert')
        assert.match(saveBlock, /logAuditEvent\(/)
        assert.match(saveBlock, /revalidatePath\(`\/patients\/\$\{data\.patient_id\}`\)/)

        // Audit metadata must not include PHI fields
        const auditStart = saveBlock.indexOf('logAuditEvent(')
        const auditEnd = saveBlock.indexOf('revalidatePath(', auditStart)
        const auditSlice = saveBlock.slice(auditStart, auditEnd)
        for (const phiKey of ['notes', 'bp', 'weight', 'fetalHeartRate', 'urineProtein', 'presentation']) {
            assert.ok(!auditSlice.includes(phiKey), `Audit log must not include PHI field ${phiKey}`)
        }

        const getBlock = extractActionBlock(src, 'getPregnancyAncVisits')
        assert.match(getBlock, /requireClinicContext\('encounters:read'\)/)
        assert.match(getBlock, /pregnancyIdSchema\.safeParse/)
        assert.match(getBlock, /\.from\('anc_visits'\)/)
        assert.match(getBlock, /\.eq\('clinic_id',\s*guard\.ctx\.clinicId\)/)
        assert.match(getBlock, /\.eq\('pregnancy_id',\s*parsed\.data\)/)
        assert.match(getBlock, /\.order\('visit_date',\s*\{\s*ascending:\s*false\s*\}\)/)
        assert.match(getBlock, /\.limit\(ANC_VISITS_LIMIT\)/)
    })

    it('should build lazy-loading AncVisitsPanel with error alert, RBAC gating, and embed it in PatientClinicalRecords', () => {
        const panel = readRepoFile(ANC_PANEL_PATH)
        assert.match(panel, /^['"]use client['"]/m)
        assert.match(panel, /export\s+function\s+AncVisitsPanel\b/)
        assert.match(panel, /getPregnancyAncVisits/)
        assert.match(panel, /saveAncVisit/)
        assert.match(panel, /canWriteEncounters/)
        assert.match(panel, /role="alert"/)
        assert.match(panel, /loadError/)
        assert.match(panel, /overflow-x-auto/)
        // Must lazy-load on expand, never inside a mount useEffect
        assert.doesNotMatch(panel, /useEffect\(\s*\(\)\s*=>\s*\{[\s\S]*?getPregnancyAncVisits/)

        const records = readRepoFile(CLINICAL_RECORDS_PATH)
        assert.match(records, /import\s*\{\s*AncVisitsPanel\s*\}\s*from\s*["']@\/components\/patients\/AncVisitsPanel["']/)
        assert.match(
            records,
            /<AncVisitsPanel[\s\S]*?pregnancyId=\{pregnancy\.id\}[\s\S]*?patientId=\{patientId\}[\s\S]*?canWriteEncounters=\{canWriteEncounters\}/
        )
    })
})

describe('Task 10: Custom form builder schema hardening, RBAC, and encounter runtime rendering', () => {
    const ACTION_PATH = 'src/actions/custom-forms.ts'
    const BUILDER_PATH = 'src/components/settings/CustomFormsBuilder.tsx'
    const SETTINGS_PAGE_PATH = 'src/app/(dashboard)/settings/page.tsx'
    const ENCOUNTER_CLIENT_PATH = 'src/components/encounters/EncounterWorkspaceClient.tsx'
    const ENCOUNTER_NEW_PATH = 'src/app/(dashboard)/encounters/new/page.tsx'
    const ENCOUNTER_DETAIL_PATH = 'src/app/(dashboard)/encounters/[id]/page.tsx'

    it('should validate field types, key safety, duplicate keys, select options, field cap, and safe value helpers', () => {
        const VALID_UUID = '11111111-1111-4111-8111-111111111111'

        assert.deepEqual(CUSTOM_FORM_FIELD_TYPES, [
            'text',
            'textarea',
            'number',
            'select',
            'multiselect',
            'date',
            'checkbox',
            'scale',
        ])
        assert.deepEqual(CUSTOM_FORM_SCOPES, ['patient', 'encounter'])
        assert.equal(MAX_CUSTOM_FORM_FIELDS, 40)
        assert.equal(CUSTOM_FORM_LIMIT, 100)

        // isSafeFormKey
        assert.equal(isSafeFormKey('pain_score'), true)
        assert.equal(isSafeFormKey('a'), true)
        assert.equal(isSafeFormKey('a' + '0'.repeat(49)), true)
        for (const unsafe of ['__proto__', 'constructor', 'prototype', '', '1abc', 'UpperCase', 'bad-key', 'a' + '0'.repeat(50), 'a b']) {
            assert.equal(isSafeFormKey(unsafe), false, `Expected key "${unsafe}" to be rejected`)
        }

        // Valid form definition across all supported DynamicFieldRenderer types
        const parsedValid = saveCustomFormDefinitionSchema.safeParse({
            title: '  Derm Follow-up Checklist  ',
            specialty_key: 'dermatology',
            scope: 'encounter',
            is_active: true,
            fields: [
                { key: 'lesion_note', label: '  Lesion Note  ', type: 'text', required: true },
                { key: 'details', label: 'Details', type: 'textarea' },
                { key: 'area_cm2', label: 'Area', type: 'number', unit: 'cm²', min: 0, max: 500 },
                { key: 'severity', label: 'Severity', type: 'select', options: [' Mild ', 'Moderate', 'Severe'] },
                { key: 'sites', label: 'Sites', type: 'multiselect', options: ['Face', 'Scalp'] },
                { key: 'onset_date', label: 'Onset Date', type: 'date' },
                { key: 'biopsy_done', label: 'Biopsy Done', type: 'checkbox' },
                { key: 'itch_scale', label: 'Itch Scale', type: 'scale', min: 0, max: 10 },
            ],
        })
        assert.equal(parsedValid.success, true)
        if (parsedValid.success) {
            assert.equal(parsedValid.data.title, 'Derm Follow-up Checklist')
            assert.equal(parsedValid.data.fields[0]?.label, 'Lesion Note')
            assert.deepEqual(parsedValid.data.fields[3]?.options, ['Mild', 'Moderate', 'Severe'])
        }

        // Reject duplicate field keys
        assert.equal(
            saveCustomFormDefinitionSchema.safeParse({
                title: 'Dup Form',
                specialty_key: 'custom',
                scope: 'encounter',
                fields: [
                    { key: 'notes', label: 'First', type: 'text' },
                    { key: 'notes', label: 'Second', type: 'textarea' },
                ],
            }).success,
            false
        )

        // Reject prototype-polluting / unsafe field keys
        for (const badKey of ['__proto__', 'constructor', 'prototype', 'bad-key', '1field', 'BadCase']) {
            assert.equal(
                saveCustomFormDefinitionSchema.safeParse({
                    title: 'Unsafe Key Form',
                    specialty_key: 'custom',
                    scope: 'encounter',
                    fields: [{ key: badKey, label: 'Field', type: 'text' }],
                }).success,
                false,
                `Expected unsafe field key "${badKey}" to be rejected`
            )
        }

        // Reject prototype-polluting specialty_key
        for (const badSpec of ['__proto__', 'constructor', 'prototype', 'INVALID']) {
            assert.equal(
                saveCustomFormDefinitionSchema.safeParse({
                    title: 'Unsafe Spec Form',
                    specialty_key: badSpec,
                    scope: 'encounter',
                    fields: [{ key: 'note', label: 'Note', type: 'text' }],
                }).success,
                false,
                `Expected unsafe specialty_key "${badSpec}" to be rejected`
            )
        }

        // Reject select/multiselect without non-empty options or with duplicate options
        for (const optType of ['select', 'multiselect'] as const) {
            for (const badOptions of [undefined, [], ['   '], ['Valid', '   '], ['Dup', ' Dup ']]) {
                assert.equal(
                    saveCustomFormDefinitionSchema.safeParse({
                        title: 'Option Form',
                        specialty_key: 'custom',
                        scope: 'encounter',
                        fields: [{ key: 'choice', label: 'Choice', type: optType, options: badOptions }],
                    }).success,
                    false,
                    `Expected ${optType} with options ${JSON.stringify(badOptions)} to be rejected`
                )
            }
        }

        // Reject unsupported field types (including boolean/html/script)
        for (const badType of ['boolean', 'html', 'script', 'file', 'password']) {
            assert.equal(
                saveCustomFormDefinitionSchema.safeParse({
                    title: 'Bad Type Form',
                    specialty_key: 'custom',
                    scope: 'encounter',
                    fields: [{ key: 'f1', label: 'F1', type: badType }],
                }).success,
                false,
                `Expected unsupported field type "${badType}" to be rejected`
            )
        }

        // Reject empty fields, cap at 40 (40 passes, 41 fails)
        assert.equal(
            saveCustomFormDefinitionSchema.safeParse({
                title: 'Empty Form',
                specialty_key: 'custom',
                scope: 'encounter',
                fields: [],
            }).success,
            false
        )
        const fortyFields = Array.from({ length: 40 }, (_, i) => ({
            key: `field_${i}`,
            label: `Field ${i}`,
            type: 'text' as const,
        }))
        assert.equal(
            saveCustomFormDefinitionSchema.safeParse({
                title: 'Max Fields Form',
                specialty_key: 'custom',
                scope: 'encounter',
                fields: fortyFields,
            }).success,
            true
        )
        assert.equal(
            saveCustomFormDefinitionSchema.safeParse({
                title: 'Too Many Fields Form',
                specialty_key: 'custom',
                scope: 'encounter',
                fields: [...fortyFields, { key: 'field_40', label: 'Field 40', type: 'text' as const }],
            }).success,
            false
        )

        // Reject invalid title, scope, min > max
        assert.equal(
            saveCustomFormDefinitionSchema.safeParse({
                title: 'A',
                specialty_key: 'custom',
                scope: 'encounter',
                fields: [{ key: 'note', label: 'Note', type: 'text' }],
            }).success,
            false
        )
        assert.equal(
            saveCustomFormDefinitionSchema.safeParse({
                title: 'A'.repeat(121),
                specialty_key: 'custom',
                scope: 'encounter',
                fields: [{ key: 'note', label: 'Note', type: 'text' }],
            }).success,
            false
        )
        assert.equal(
            saveCustomFormDefinitionSchema.safeParse({
                title: 'Bad Scope',
                specialty_key: 'custom',
                scope: 'clinic',
                fields: [{ key: 'note', label: 'Note', type: 'text' }],
            }).success,
            false
        )
        assert.equal(
            saveCustomFormDefinitionSchema.safeParse({
                title: 'Bad Range',
                specialty_key: 'custom',
                scope: 'encounter',
                fields: [{ key: 'score', label: 'Score', type: 'scale', min: 10, max: 2 }],
            }).success,
            false
        )

        // toggleCustomFormActiveSchema & getCustomFormDefinitionsSchema
        assert.equal(toggleCustomFormActiveSchema.safeParse({ id: VALID_UUID, is_active: false }).success, true)
        assert.equal(toggleCustomFormActiveSchema.safeParse({ id: 'bad-id', is_active: true }).success, false)
        assert.equal(
            getCustomFormDefinitionsSchema.safeParse({ specialtyKey: 'dentistry', scope: 'encounter', activeOnly: true }).success,
            true
        )
        assert.equal(
            getCustomFormDefinitionsSchema.safeParse({ specialtyKey: '__proto__' }).success,
            false
        )

        // Safe nested value helpers prevent prototype pollution and preserve siblings
        const initial: Record<string, unknown> = {
            existing_metric: 42,
            custom_forms: {
                '22222222-2222-4222-8222-222222222222': { keep_me: 'yes' },
            },
        }
        const next = setCustomFormFieldValue(initial, VALID_UUID, 'pain_score', 7)
        assert.deepEqual(getCustomFormValues(next, VALID_UUID), { pain_score: 7 })
        assert.deepEqual(getCustomFormValues(next, '22222222-2222-4222-8222-222222222222'), { keep_me: 'yes' })
        assert.equal(next.existing_metric, 42)
        assert.deepEqual(getCustomFormValues(initial, VALID_UUID), {})

        const ignoredProto = setCustomFormFieldValue(next, '__proto__', 'polluted', true)
        assert.equal(ignoredProto, next)
        assert.equal(({} as Record<string, unknown>).polluted, undefined)

        const ignoredField = setCustomFormFieldValue(next, VALID_UUID, 'constructor', 'bad')
        assert.equal(ignoredField, next)
        assert.deepEqual(getCustomFormValues(next, '__proto__'), {})
    })

    it('should enforce RBAC, clinic scoping, sanitized errors, audit logging, and revalidation in custom-forms actions', () => {
        const src = readRepoFile(ACTION_PATH)
        assert.match(src, /^['"]use server['"]/m)
        assert.match(src, /from '@\/lib\/forms\/custom-form-schema'/)
        assert.doesNotMatch(src, /(?:error|fetchError|insertError|updateError)\??\.message\b/)

        const saveBlock = extractActionBlock(src, 'saveCustomFormDefinition')
        assert.match(saveBlock, /requireClinicWriteContext\('custom_forms:manage'\)/)
        assert.match(saveBlock, /saveCustomFormDefinitionSchema\.safeParse/)
        assert.match(saveBlock, /\.from\('custom_form_definitions'\)/)
        assert.match(saveBlock, /\.eq\('clinic_id',\s*guard\.ctx\.clinicId\)/)
        assert.match(saveBlock, /logAuditEvent\(/)
        assert.match(saveBlock, /revalidatePath\('\/settings'\)/)
        assert.match(saveBlock, /revalidatePath\('\/encounters'\)/)

        const toggleBlock = extractActionBlock(src, 'toggleCustomFormActive')
        assert.match(toggleBlock, /requireClinicWriteContext\('custom_forms:manage'\)/)
        assert.match(toggleBlock, /toggleCustomFormActiveSchema\.safeParse/)
        assert.match(toggleBlock, /\.from\('custom_form_definitions'\)/)
        assert.match(toggleBlock, /\.eq\('clinic_id',\s*guard\.ctx\.clinicId\)/)
        assert.match(toggleBlock, /logAuditEvent\(/)
        assert.match(toggleBlock, /revalidatePath\('\/settings'\)/)
        assert.match(toggleBlock, /revalidatePath\('\/encounters'\)/)

        const getBlock = extractActionBlock(src, 'getCustomFormDefinitions')
        assert.match(getBlock, /requireClinicContext\('encounters:read'\)/)
        assert.match(getBlock, /getCustomFormDefinitionsSchema\.safeParse/)
        assert.match(getBlock, /\.from\('custom_form_definitions'\)/)
        assert.match(getBlock, /\.eq\('clinic_id',\s*guard\.ctx\.clinicId\)/)
        assert.match(getBlock, /\.limit\(CUSTOM_FORM_LIMIT\)/)
    })

    it('should build CustomFormsBuilder under /settings and render active encounter custom forms via DynamicFieldRenderer', () => {
        const builder = readRepoFile(BUILDER_PATH)
        assert.match(builder, /^['"]use client['"]/m)
        assert.match(builder, /export\s+function\s+CustomFormsBuilder\b/)
        assert.match(builder, /getCustomFormDefinitions/)
        assert.match(builder, /saveCustomFormDefinition/)
        assert.match(builder, /toggleCustomFormActive/)
        assert.match(builder, /from\s+['"]@\/lib\/forms\/custom-form-schema['"]/)
        assert.match(builder, /role="alert"/)
        assert.match(builder, /MAX_CUSTOM_FORM_FIELDS/)

        const settings = readRepoFile(SETTINGS_PAGE_PATH)
        assert.match(settings, /CustomFormsBuilder/)
        assert.match(settings, /value="custom-forms"/)

        const dynamicRenderer = readRepoFile('src/components/specialties/DynamicFieldRenderer.tsx')
        assert.match(dynamicRenderer, /idPrefix\?:\s*string/)
        assert.match(dynamicRenderer, /idPrefix\s*=\s*'dyn'/)
        assert.match(dynamicRenderer, /const\s+id\s*=\s*`\$\{idPrefix\}-\$\{field\.key\}`/)

        const encounterClient = readRepoFile(ENCOUNTER_CLIENT_PATH)
        assert.match(encounterClient, /DynamicFieldRenderer/)
        assert.match(encounterClient, /idPrefix=\{`cf-\$\{form\.id\}`\}/)
        assert.match(encounterClient, /getCustomFormValues/)
        assert.match(encounterClient, /setCustomFormFieldValue/)
        assert.match(encounterClient, /customFormsLoadError/)
        assert.match(encounterClient, /role="alert"/)
        assert.match(encounterClient, /form\.specialty_key === specialtyKey \|\| form\.specialty_key === 'custom'/)

        for (const pagePath of [ENCOUNTER_NEW_PATH, ENCOUNTER_DETAIL_PATH]) {
            const page = readRepoFile(pagePath)
            assert.match(page, /\.from\('custom_form_definitions'\)/)
            assert.match(page, /\.eq\('clinic_id',\s*ctx\.clinicId\)/)
            assert.match(page, /\.eq\('scope',\s*'encounter'\)/)
            assert.match(page, /\.eq\('is_active',\s*true\)/)
            assert.match(page, /customForms=\{/)
            assert.match(page, /customFormsLoadError=\{/)
            assert.doesNotMatch(page, /\.error\.message\b/)
        }
    })
})
