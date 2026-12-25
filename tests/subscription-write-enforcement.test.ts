import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { SupabaseClient } from '@supabase/supabase-js'
import { checkClinicWriteAllowed } from '../src/lib/licensing/write-guard.ts'

function readRepoFile(relativePath: string): string {
    return readFileSync(resolve(process.cwd(), relativePath), 'utf8')
}

function extractFunctionBlock(src: string, fnName: string): string {
    const start = src.indexOf(`export async function ${fnName}`)
    assert.notEqual(start, -1, `Could not find exported function ${fnName}`)
    const nextExport = src.indexOf('\nexport ', start + 1)
    return nextExport === -1 ? src.slice(start) : src.slice(start, nextExport)
}

interface MockSubQueryResult {
    data: { status: string; expires_at: string | null } | null
    error: { code?: string; message?: string } | null
}

function createMockSupabase(
    handler: () => Promise<MockSubQueryResult>,
    captured: { table?: string; select?: string; eqCol?: string; eqVal?: string } = {},
): SupabaseClient {
    return {
        from(table: string) {
            captured.table = table
            return {
                select(columns: string) {
                    captured.select = columns
                    return {
                        eq(col: string, val: string) {
                            captured.eqCol = col
                            captured.eqVal = val
                            return {
                                maybeSingle: handler,
                            }
                        },
                    }
                },
            }
        },
    } as unknown as SupabaseClient
}

async function withUnsetServiceRoleEnv<T>(fn: () => Promise<T>): Promise<T> {
    const prevKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    const prevUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
    delete process.env.SUPABASE_SERVICE_ROLE_KEY
    delete process.env.NEXT_PUBLIC_SUPABASE_URL
    try {
        return await fn()
    } finally {
        if (prevKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY
        else process.env.SUPABASE_SERVICE_ROLE_KEY = prevKey
        if (prevUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL
        else process.env.NEXT_PUBLIC_SUPABASE_URL = prevUrl
    }
}

describe('Task 1: subscription write enforcement', () => {
    const CLINIC_ID = '11111111-1111-4111-8111-111111111111'
    const NOW_ISO = '2026-12-25T10:00:00.000Z'

    it('should block writes when subscription is grace_read_only, expired, or suspended', async () => {
        await withUnsetServiceRoleEnv(async () => {
            const cases: Array<{
                label: string
                row: { status: string; expires_at: string | null }
                expectedState: 'grace_read_only' | 'expired' | 'suspended'
            }> = [
                {
                    label: 'explicit grace_read_only',
                    row: { status: 'grace_read_only', expires_at: '2026-12-24T00:00:00.000Z' },
                    expectedState: 'grace_read_only',
                },
                {
                    label: 'active drifted into grace_read_only',
                    row: { status: 'active', expires_at: '2026-12-23T00:00:00.000Z' },
                    expectedState: 'grace_read_only',
                },
                {
                    label: 'explicit expired',
                    row: { status: 'expired', expires_at: '2026-12-10T00:00:00.000Z' },
                    expectedState: 'expired',
                },
                {
                    label: 'active drifted past grace period into expired',
                    row: { status: 'active', expires_at: '2026-12-10T00:00:00.000Z' },
                    expectedState: 'expired',
                },
                {
                    label: 'explicit suspended',
                    row: { status: 'suspended', expires_at: '2027-01-31T00:00:00.000Z' },
                    expectedState: 'suspended',
                },
            ]

            for (const testCase of cases) {
                const captured: { table?: string; select?: string; eqCol?: string; eqVal?: string } = {}
                const mock = createMockSupabase(async () => ({ data: testCase.row, error: null }), captured)
                const result = await checkClinicWriteAllowed(mock, CLINIC_ID, NOW_ISO)

                assert.equal(captured.table, 'clinic_subscriptions', testCase.label)
                assert.equal(captured.select, 'status, expires_at', testCase.label)
                assert.equal(captured.eqCol, 'clinic_id', testCase.label)
                assert.equal(captured.eqVal, CLINIC_ID, testCase.label)
                assert.equal(result.allowed, false, testCase.label)
                assert.equal(result.state, testCase.expectedState, testCase.label)
                assert.match(result.error, /^Subscription is read-only/i, testCase.label)
            }
        })
    })

    it('should allow writes when subscription row is missing, trial, active, or lookup errors', async () => {
        await withUnsetServiceRoleEnv(async () => {
            const allowCases: Array<{
                label: string
                row: { status: string; expires_at: string | null } | null
            }> = [
                { label: 'missing row', row: null },
                { label: 'trial with future expiry', row: { status: 'trial', expires_at: '2027-01-05T00:00:00.000Z' } },
                { label: 'trial with null expiry', row: { status: 'trial', expires_at: null } },
                { label: 'active with future expiry', row: { status: 'active', expires_at: '2027-06-01T00:00:00.000Z' } },
            ]

            for (const testCase of allowCases) {
                const mock = createMockSupabase(async () => ({ data: testCase.row, error: null }))
                const result = await checkClinicWriteAllowed(mock, CLINIC_ID, NOW_ISO)
                assert.deepEqual(result, { allowed: true }, testCase.label)
            }

            const logged: string[] = []
            const origConsoleError = console.error
            console.error = (...args: unknown[]) => {
                logged.push(args.map(String).join(' '))
            }
            try {
                const errMock = createMockSupabase(async () => ({
                    data: null,
                    error: { code: '08006', message: 'secret postgres host leaked' },
                }))
                const errResult = await checkClinicWriteAllowed(errMock, CLINIC_ID, NOW_ISO)
                assert.deepEqual(errResult, { allowed: true })

                const throwMock = createMockSupabase(async () => {
                    throw new Error('secret timeout details')
                })
                const throwResult = await checkClinicWriteAllowed(throwMock, CLINIC_ID, NOW_ISO)
                assert.deepEqual(throwResult, { allowed: true })
            } finally {
                console.error = origConsoleError
            }

            const parsed = logged.map((line) => JSON.parse(line) as Record<string, unknown>)
            const missingKeyLogs = parsed.filter(
                (entry) => entry.event === 'subscription_write_check_missing_service_role',
            )
            const failureLogs = parsed.filter(
                (entry) => entry.event === 'subscription_write_check_failed',
            )
            assert.equal(missingKeyLogs.length, 2)
            assert.equal(failureLogs.length, 2)

            assert.equal(failureLogs[0].level, 'error')
            assert.equal(failureLogs[0].event, 'subscription_write_check_failed')
            assert.equal(failureLogs[0].code, '08006')
            assert.doesNotMatch(logged.join('\n'), /secret postgres host/i)

            assert.equal(failureLogs[1].level, 'error')
            assert.equal(failureLogs[1].event, 'subscription_write_check_failed')
            assert.doesNotMatch(logged.join('\n'), /secret timeout details/i)
        })
    })

    it('should export requireClinicWriteContext in clinic-context.ts and check write-guard with service role fallback', () => {
        const writeGuard = readRepoFile('src/lib/licensing/write-guard.ts')
        assert.match(writeGuard, /getServiceRoleSupabaseClient/)
        assert.match(writeGuard, /evaluateSubscriptionAccess/)
        assert.match(writeGuard, /export function getServiceRoleClient/)
        const serviceHelper = readRepoFile('src/lib/supabase/service.ts')
        assert.match(serviceHelper, /SUPABASE_SERVICE_ROLE_KEY/)
        assert.match(serviceHelper, /NEXT_PUBLIC_SUPABASE_URL/)

        const clinicContext = readRepoFile('src/lib/auth/clinic-context.ts')
        assert.match(clinicContext, /export async function requireClinicWriteContext/)
        assert.match(clinicContext, /checkClinicWriteAllowed\(guard\.supabase,\s*guard\.ctx\.clinicId\)/)
        assert.match(clinicContext, /status:\s*403/)
    })

    it('should show critical read-only banner to non-owner staff while keeping trial renewal prompt owner-only', () => {
        const banner = readRepoFile('src/components/app/SubscriptionBanner.tsx')
        assert.match(banner, /const isCritical =\s*access\.state === 'grace_read_only'\s*\|\|\s*access\.state === 'expired'\s*\|\|\s*access\.state === 'suspended'/)
        assert.match(banner, /if \(!access\.shouldPromptRenewal \|\| \(!canManageClinic && !isCritical\)\)\s*\{\s*return null\s*\}/)
        assert.match(banner, /role=\{isCritical \? 'alert' : 'status'\}/)
        assert.match(banner, /\/settings\/subscription/)
        assert.match(banner, /ask your hospital owner/i)

        const layout = readRepoFile('src/app/(dashboard)/layout.tsx')
        assert.doesNotMatch(layout, /if \(canManageClinic\)\s*\{\s*try\s*\{[\s\S]*?clinic_subscriptions/)
        assert.match(layout, /getServiceRoleClient\(\)/)
        assert.match(layout, /from\('clinic_subscriptions'\)/)
        assert.match(layout, /evaluateSubscriptionAccess\(/)
        assert.match(layout, /canManageClinic \|\| isCriticalSubscriptionState/)
        assert.match(layout, /<SubscriptionBanner/)
    })

    it('should guard core mutation Server Actions with requireClinicWriteContext', () => {
        const mutationMap: Array<{ file: string; fns: string[] }> = [
            { file: 'src/actions/patients.ts', fns: ['savePatient', 'deletePatient'] },
            { file: 'src/actions/appointments.ts', fns: ['createAppointment', 'updateAppointment', 'deleteAppointment'] },
            {
                file: 'src/actions/encounters.ts',
                fns: ['createEncounter', 'updateEncounterDraft', 'signEncounter', 'addEncounterAddendum'],
            },
            { file: 'src/actions/prescriptions.ts', fns: ['createPrescriptionAtomic'] },
            { file: 'src/actions/treatments.ts', fns: ['createTreatment', 'addTreatmentPhotos', 'deleteTreatment'] },
            { file: 'src/actions/invoices.ts', fns: ['createInvoice', 'markInvoicePaid', 'deleteInvoice'] },
            {
                file: 'src/actions/revenue-ops.ts',
                fns: [
                    'recordInvoicePayment',
                    'createPackage',
                    'assignPatientPackage',
                    'consumePatientPackageSession',
                    'createInsuranceClaim',
                    'updateInsuranceClaimStatus',
                ],
            },
            { file: 'src/actions/inventory-ledger.ts', fns: ['recordInventoryMovement'] },
            {
                file: 'src/actions/consent-forms.ts',
                fns: ['createConsentForm', 'signConsentForm', 'updateConsentFormStatus'],
            },
        ]

        for (const entry of mutationMap) {
            const src = readRepoFile(entry.file)
            assert.match(src, /requireClinicWriteContext/, `${entry.file} must import requireClinicWriteContext`)
            for (const fn of entry.fns) {
                const block = extractFunctionBlock(src, fn)
                assert.match(block, /requireClinicWriteContext\(/, `${entry.file}:${fn} must call requireClinicWriteContext`)
                assert.doesNotMatch(block, /requireClinicContext\(/, `${entry.file}:${fn} must not call bare requireClinicContext`)
            }
        }
    })

    it('should keep get* read actions and CSV exports free of requireClinicWriteContext', () => {
        const readOnlyChecks: Array<{ file: string; fns: string[] }> = [
            { file: 'src/actions/revenue-ops.ts', fns: ['getInvoicePayments', 'getBillingPackagesAndClaims'] },
            { file: 'src/actions/inventory-ledger.ts', fns: ['getInventoryMovements'] },
        ]

        for (const entry of readOnlyChecks) {
            const src = readRepoFile(entry.file)
            for (const fn of entry.fns) {
                const block = extractFunctionBlock(src, fn)
                assert.match(block, /requireClinicContext\(/, `${entry.file}:${fn} must keep requireClinicContext`)
                assert.doesNotMatch(block, /requireClinicWriteContext\(/, `${entry.file}:${fn} must NOT block reads`)
            }
        }

        const saasAdmin = readRepoFile('src/actions/saas-admin.ts')
        const csvBlock = extractFunctionBlock(saasAdmin, 'exportAdminAuditCsv')
        assert.doesNotMatch(csvBlock, /requireClinicWriteContext\(/, 'CSV export must never be write-blocked')
    })
})
