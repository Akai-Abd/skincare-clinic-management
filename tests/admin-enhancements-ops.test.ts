import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import {
    fetchAllRows,
    isMissingRelationError,
    isMissingRpcError,
} from '../src/lib/auth/admin-query-helpers.ts'
import { generateCSVContent } from '../src/lib/export-csv.ts'

const root = path.resolve(import.meta.dirname, '..')
const readRepoFile = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8')

describe('admin-query-helpers', () => {
    it('should detect missing relation and missing RPC PostgREST/Postgres codes accurately', () => {
        assert.equal(isMissingRelationError({ code: '42P01' }), true)
        assert.equal(isMissingRelationError({ code: 'PGRST205' }), true)
        assert.equal(isMissingRelationError({ code: '42883' }), false)
        assert.equal(isMissingRelationError({ code: '42501' }), false)
        assert.equal(isMissingRelationError(null), false)

        assert.equal(isMissingRpcError({ code: '42883' }), true)
        assert.equal(isMissingRpcError({ code: 'PGRST202' }), true)
        assert.equal(isMissingRpcError({ code: '42P01' }), false)
        assert.equal(isMissingRpcError({ code: '23505' }), false)
        assert.equal(isMissingRpcError(undefined), false)
    })

    it('should loop across pages past 200 rows and stop cleanly when exhausted', async () => {
        const dataset = Array.from({ length: 450 }, (_, index) => ({ id: index + 1 }))
        const calls: Array<[number, number]> = []

        const result = await fetchAllRows(
            async (from, to) => {
                calls.push([from, to])
                return { data: dataset.slice(from, to + 1), error: null }
            },
            { pageSize: 200, maxRows: 1000 },
        )

        assert.equal(result.error, null)
        assert.equal(result.truncated, false)
        assert.equal(result.data.length, 450)
        assert.deepEqual(calls, [
            [0, 199],
            [200, 399],
            [400, 599],
        ])
    })

    it('should flag truncation only when additional rows exist beyond maxRows', async () => {
        const exact = Array.from({ length: 4 }, (_, i) => i)
        const exactResult = await fetchAllRows(
            async (from, to) => ({ data: exact.slice(from, to + 1), error: null }),
            { pageSize: 2, maxRows: 4 },
        )
        assert.equal(exactResult.data.length, 4)
        assert.equal(exactResult.truncated, false)

        const over = Array.from({ length: 5 }, (_, i) => i)
        const overResult = await fetchAllRows(
            async (from, to) => ({ data: over.slice(from, to + 1), error: null }),
            { pageSize: 2, maxRows: 4 },
        )
        assert.equal(overResult.data.length, 4)
        assert.equal(overResult.truncated, true)
    })

    it('should return partial data and error cleanly when a page fetch fails', async () => {
        const result = await fetchAllRows<{ id: number }>(
            async (from) => {
                if (from === 0) return { data: [{ id: 1 }, { id: 2 }], error: null }
                return { data: null, error: { code: '57014', message: 'timeout' } }
            },
            { pageSize: 2, maxRows: 10 },
        )

        assert.equal(result.truncated, false)
        assert.equal(result.data.length, 2)
        assert.equal(result.error?.code, '57014')
    })

    it('should guard invalid maxRows/pageSize and fail-safe truncated=true when boundary probe errors', async () => {
        const fallbackRes = await fetchAllRows(
            async () => ({ data: [{ id: 1 }], error: null }),
            { pageSize: Number.NaN, maxRows: 0 },
        )
        assert.equal(fallbackRes.error, null)
        assert.equal(fallbackRes.data.length, 1)
        assert.equal(fallbackRes.truncated, false)

        const probeFailRes = await fetchAllRows(
            async (from) => {
                if (from === 0) return { data: [{ id: 1 }, { id: 2 }], error: null }
                return { data: null, error: { code: '57014', message: 'timeout' } }
            },
            { pageSize: 2, maxRows: 2 },
        )
        assert.equal(probeFailRes.data.length, 2)
        assert.equal(probeFailRes.truncated, true)
    })
})

describe('audit CSV formula injection protection', () => {
    it('should neutralize spreadsheet formula prefixes in exported audit cells', () => {
        const csv = generateCSVContent(
            [
                { label: 'Action', key: 'action' },
                { label: 'Clinic', key: 'clinicName' },
                { label: 'Summary', key: 'metadataSummary' },
            ],
            [
                {
                    action: '=HYPERLINK("https://evil.example")',
                    clinicName: '+12345',
                    metadataSummary: '@cmd|" /C calc"!A0',
                },
            ],
        )

        assert.match(csv, /^"\uFEFF?"|^\uFEFF"Action"/)
        assert.match(csv, /"'=HYPERLINK/)
        assert.match(csv, /"'\+12345"/)
        assert.match(csv, /"'@cmd/)
    })
})

describe('Task 2 security, RBAC, cron, and UI contracts', () => {
    it('should extend require-platform-admin.ts with role, AAL2, DB fallback, and optional permission checks', () => {
        const src = readRepoFile('src/lib/auth/require-platform-admin.ts')
        assert.match(src, /role:\s*PlatformAdminRole/)
        assert.match(src, /requireAal2:\s*boolean/)
        assert.match(src, /aal:\s*string\s*\|\s*null/)
        assert.match(src, /isPlatformAdminEmail\(normalizedEmail,\s*process\.env\.PLATFORM_ADMIN_EMAILS\)/)
        assert.match(src, /\.from\('platform_admins'\)/)
        assert.match(src, /isMissingRelationError\(error\)/)
        assert.match(src, /resolvePlatformAdminAccess\(/)
        assert.match(src, /resolveAdminRolePermission\(/)
        assert.match(src, /evaluateAal2Requirement\(/)
        assert.match(src, /getAuthenticatorAssuranceLevel\(\)/)
        assert.match(src, /permission\?:\s*AdminPermission/)
        assert.match(src, /requireStepUp\?:\s*boolean/)
    })

    it('should keep src/actions/saas-admin.ts server-action compliant with RPC aggregation, pagination, drift reconcile, health, and CSV export', () => {
        const src = readRepoFile('src/actions/saas-admin.ts')
        assert.match(src, /^'use server'/m)
        assert.doesNotMatch(src, /export function /)
        assert.doesNotMatch(src, /export const /)

        // Imports Node-only key-pair check from dedicated module, not saas-admin-schema
        assert.match(src, /from '@\/lib\/licensing\/key-pair-check'/)
        assert.match(src, /from '@\/lib\/auth\/admin-query-helpers'/)
        assert.match(src, /get_admin_overview_metrics_v2/)
        assert.match(src, /isMissingRpcError\(/)
        assert.match(src, /fetchAllRows</)
        assert.doesNotMatch(src, /const CLINICS_LIMIT = 200/)
        assert.doesNotMatch(src, /const ORDERS_LIMIT = 200/)
        assert.doesNotMatch(src, /const AUDIT_LIMIT = 200/)

        for (const fnName of [
            'getAdminOverviewData',
            'listAdminClinics',
            'reconcileDriftedSubscriptionStatuses',
            'listAdminAuditAndHealth',
            'exportAdminAuditCsv',
        ]) {
            assert.match(src, new RegExp(`export async function ${fnName}\\(`), `Missing ${fnName}`)
        }

        // Drift reconciliation uses optimistic status filter, audit log, and revalidation
        assert.match(src, /\.eq\('status',\s*bucket\.from\)/)
        assert.match(src, /clinic_subscription_status_reconcile/)
        assert.match(src, /checkEcdsaKeyPairMatch\(/)
        assert.match(src, /resourceType:\s*'audit_log_export'/)
        assert.match(src, /dbPingMs/)
        assert.match(src, /recentCronRuns/)
        assert.match(src, /currencyBreakdowns/)
        assert.match(src, /stuckClinicsCount/)

        // Review fix regressions: error checks, count queries, truncation flags, RBAC ordering, statusFilter validation
        assert.match(src, /admin_overview_members_failed/)
        assert.match(src, /admin_overview_licenses_fallback_failed/)
        assert.match(src, /admin_overview_audit_failed/)
        assert.match(src, /admin_health_drift_count_failed/)
        assert.match(src, /statusDriftCount:\s*number\s*\|\s*null/)
        assert.match(src, /stuckClinicsCount:\s*number\s*\|\s*null/)
        assert.match(src, /auditSearchTruncated/)
        assert.match(src, /hasTruncatedData/)
        assert.match(src, /VALID_CLINIC_STATUS_FILTERS/)
        assert.doesNotMatch(src, /generateCSVContent\(/)
        assert.doesNotMatch(src, /csvContent/)
        const auditFnStart = src.indexOf('export async function listAdminAuditAndHealth(')
        assert.ok(auditFnStart !== -1)
        const auditFnHead = src.slice(auditFnStart, auditFnStart + 1600)
        const guardIdx = auditFnHead.indexOf("requirePlatformAdminAction('audit:read')")
        const readinessIdx = auditFnHead.indexOf('getPlatformEnvReadiness(')
        assert.ok(guardIdx !== -1 && readinessIdx !== -1 && guardIdx < readinessIdx, 'Env readiness check must run after audit:read guard')
        const doctorEmailsFnStart = src.indexOf('async function fetchDoctorEmailsById(')
        const doctorEmailsFnEnd = src.indexOf('export async function listAdminClinics(')
        assert.match(src.slice(doctorEmailsFnStart, doctorEmailsFnEnd), /continue/)
        assert.doesNotMatch(src.slice(doctorEmailsFnStart, doctorEmailsFnEnd), /\bbreak\b/)
    })

    it('should log aggregate cron_runs metrics and driftedSubscriptionsCount without PHI in cron route', () => {
        const src = readRepoFile('src/app/api/cron/reminders/route.ts')
        assert.match(src, /\.from\('cron_runs'\)\.insert\(/)
        assert.match(src, /isMissingRelationError\(error\)/)
        assert.match(src, /job_name:\s*CRON_JOB_NAME/)
        assert.match(src, /duration_ms:/)
        assert.match(src, /driftedSubscriptionsCount/)
        assert.match(src, /cron_drifted_subscriptions_count_failed/)
        assert.match(src, /Promise<number \| null>/)
        assert.match(src, /recallsMarked/)
        assert.match(src, /appointmentsFound/)
        assert.match(src, /dispatched/)
        assert.match(src, /expiringSubscriptionsFound/)
        assert.match(src, /date:\s*todayUtc/)
        assert.doesNotMatch(src, /full_name|\bphone\b|\bemail\b|\.message\b|clinic_name|contact_whatsapp/)
    })

    it('should wire new nav links, overview banners, server-side pagination, drift pills, health card, and CSV export in admin UI', () => {
        const shell = readRepoFile('src/components/admin/AdminShell.tsx')
        assert.match(shell, /href:\s*'\/admin\/renewals'/)
        assert.match(shell, /Renewals & Radar/)
        assert.match(shell, /href:\s*'\/admin\/analytics'/)
        assert.match(shell, /href:\s*'\/admin\/settings'/)
        assert.match(shell, /Governance & Keys/)
        assert.match(shell, /ModeToggle/)

        const overview = readRepoFile('src/app/admin/(console)/page.tsx')
        assert.match(overview, /base \+/)
        assert.match(overview, /GST/)
        assert.match(overview, /hasMultipleMrrCurrencies|hasMultipleRevCurrencies/)
        assert.match(overview, /statusDriftCount > 0/)
        assert.match(overview, /href="\/admin\/audit"/)
        assert.match(overview, /stuckClinicsCount === null/)
        assert.match(overview, /Onboarding radar unavailable/)
        assert.match(overview, /href="\/admin\/renewals"/)
        assert.match(overview, /Last Reminder Cron Run/)

        const auditPage = readRepoFile('src/app/admin/(console)/audit/page.tsx')
        assert.match(auditPage, /requirePlatformAdminPage\(\)/)
        assert.match(auditPage, /resolveAdminRolePermission\(admin\.role,\s*'audit:read'\)/)
        assert.match(auditPage, /canReconcile=\{/)
        assert.match(auditPage, /resolveAdminRolePermission\(admin\.role,\s*'clinics:manage'\)/)

        const clinicsClient = readRepoFile('src/components/admin/ClinicsAdminClient.tsx')
        assert.match(clinicsClient, /href=\{`\/admin\/clinics\/\$\{clinic\.id\}`\}/)
        assert.match(clinicsClient, /Drift/)
        assert.match(clinicsClient, /Previous/)
        assert.match(clinicsClient, /Next/)
        assert.match(clinicsClient, /Page \{data\.page\} of \{data\.totalPages\}/)
        assert.match(clinicsClient, /data\.hasTruncatedData/)
        assert.doesNotMatch(clinicsClient, /process\.env\.|SUPABASE_SERVICE_ROLE_KEY|LICENSE_SIGNING_PRIVATE_KEY_PEM/)

        const auditClient = readRepoFile('src/components/admin/AuditHealthClient.tsx')
        assert.match(auditClient, /Live Health Diagnostics/)
        assert.match(auditClient, /Database Ping/)
        assert.match(auditClient, /ECDSA Key Pair/)
        assert.match(auditClient, /reconcileDriftedSubscriptionStatuses/)
        assert.match(auditClient, /canReconcile/)
        assert.match(auditClient, /dark:bg-teal-600/)
        assert.match(auditClient, /Drift check unavailable/)
        assert.match(auditClient, /auditSearchTruncated/)
        assert.match(auditClient, /metrics\.dispatched/)
        assert.match(auditClient, /metrics\.failedChunks/)
        assert.match(auditClient, /metrics\.subUpdateFailedChunks/)
        assert.match(auditClient, /aria-label="Search audit logs"/)
        assert.match(auditClient, /aria-label="Filter by audit action"/)
        assert.match(auditClient, /aria-label="Filter by resource type"/)
        assert.match(auditClient, /Cron Run History/)
        assert.match(auditClient, /exportAdminAuditCsv/)
        assert.match(auditClient, /exportToCSV\(/)
        assert.match(auditClient, /type="date"/)
        assert.doesNotMatch(auditClient, /process\.env\.|SUPABASE_SERVICE_ROLE_KEY|LICENSE_SIGNING_PRIVATE_KEY_PEM/)
    })

    it('should enforce RBAC nav filtering, plans/coupons page guards, and redacted audit actor email resolution', async () => {
        const {
            REDACTED_EMAIL_MARKER,
            collectUnresolvedAuditActorIds,
            formatAuditActorLabel,
            resolveActorEmailsById,
            resolveActorEmailsWithMeta,
            resolveAuditActorEmail,
        } = await import('../src/lib/auth/admin-query-helpers.ts')
        const { canViewAdminNavItem } = await import('../src/lib/auth/admin-rbac.ts')

        const docId = '11111111-1111-4111-8111-111111111111'
        const authId = '22222222-2222-4222-8222-222222222222'
        const failId = '33333333-3333-4333-8333-333333333333'
        const extraIds = Array.from(
            { length: 55 },
            (_, idx) => `44444444-4444-4444-8444-${String(idx).padStart(12, '0')}`,
        )

        let inFlight = 0
        let maxInFlight = 0
        let remoteCalls = 0
        const fakeClient = {
            auth: {
                admin: {
                    async getUserById(id: string) {
                        remoteCalls += 1
                        inFlight += 1
                        maxInFlight = Math.max(maxInFlight, inFlight)
                        await new Promise((r) => setTimeout(r, 2))
                        inFlight -= 1
                        if (id === failId) {
                            throw new Error('auth lookup failed')
                        }
                        if (id === authId) {
                            return { data: { user: { email: '  Ops.Admin@Example.com ' } }, error: null }
                        }
                        return { data: { user: { email: `${id}@example.com` } }, error: null }
                    },
                },
            },
        }

        const fallbackMap = new Map([[docId, 'Doctor.Owner@Clinic.in']])
        const resolvedWithMeta = await resolveActorEmailsWithMeta(
            fakeClient,
            [docId, docId, authId, authId.toUpperCase(), failId, 'not-a-uuid', '', null, ...extraIds],
            fallbackMap,
        )
        assert.equal(resolvedWithMeta.truncated, true, 'Expected truncation flag when >50 unique remote actor IDs remain')
        const resolved = resolvedWithMeta.emails

        assert.equal(resolved.get(docId), 'doctor.owner@clinic.in')
        assert.equal(resolved.get(authId), 'ops.admin@example.com')
        assert.equal(resolved.has(failId), false)
        assert.equal(remoteCalls, 50, 'Expected remote lookups capped at 50 unique valid UUIDs')
        assert.ok(maxInFlight <= 5, `Expected bounded concurrency <= 5, got ${maxInFlight}`)

        const resolvedSmall = await resolveActorEmailsWithMeta(fakeClient, [docId, authId], fallbackMap)
        assert.equal(resolvedSmall.truncated, false, 'Expected truncated=false when within 50 lookup cap')
        assert.equal((await resolveActorEmailsById(fakeClient, [docId], fallbackMap)).get(docId), 'doctor.owner@clinic.in')

        // formatAuditActorLabel distinguishes human actors whose email is unresolved from true System events
        assert.equal(formatAuditActorLabel('ops.admin@example.com', true), 'ops.admin@example.com')
        assert.equal(formatAuditActorLabel(null, true), 'Unknown actor')
        assert.equal(formatAuditActorLabel(null, false), 'System')
        assert.equal(formatAuditActorLabel(null, undefined), 'System')

        // resolveAuditActorEmail keeps non-redacted meta email and replaces [REDACTED_EMAIL] / missing
        assert.equal(
            resolveAuditActorEmail('kept@clinic.in', authId, resolved),
            'kept@clinic.in',
        )
        assert.equal(
            resolveAuditActorEmail(REDACTED_EMAIL_MARKER, authId, resolved),
            'ops.admin@example.com',
        )
        assert.equal(
            resolveAuditActorEmail(null, docId, resolved),
            'doctor.owner@clinic.in',
        )
        assert.equal(
            resolveAuditActorEmail(REDACTED_EMAIL_MARKER, failId, resolved),
            null,
        )

        assert.deepEqual(
            collectUnresolvedAuditActorIds([
                { actor_user_id: docId, metadata: { actor_email: 'already@clinic.in' } },
                { actor_user_id: authId, metadata: { actor_email: REDACTED_EMAIL_MARKER } },
                { actor_user_id: failId, metadata: {} },
            ]),
            [authId, failId],
        )

        // RBAC wiring checks
        const reqAdmin = readRepoFile('src/lib/auth/require-platform-admin.ts')
        assert.match(reqAdmin, /source:\s*'env' \| 'db'/)
        assert.match(reqAdmin, /source:\s*access\.source/)

        // Behavioral RBAC nav matrix checks
        const subsItem = { permission: 'subscriptions:read' as const, requiresEnvAllowlist: true }
        const plansItem = { permission: 'plans:manage' as const }
        const auditItem = { permission: 'audit:read' as const }
        const settingsItem = { permission: 'governance:manage' as const }

        assert.equal(canViewAdminNavItem(subsItem, 'super_admin', true), true)
        assert.equal(canViewAdminNavItem(subsItem, 'super_admin', false), false)
        assert.equal(canViewAdminNavItem(subsItem, 'billing_desk', false), false)
        assert.equal(canViewAdminNavItem(subsItem, 'support', false), false)
        assert.equal(canViewAdminNavItem(plansItem, 'billing_desk', false), true)
        assert.equal(canViewAdminNavItem(plansItem, 'support', false), false)
        assert.equal(canViewAdminNavItem(auditItem, 'billing_desk', false), false)
        assert.equal(canViewAdminNavItem(auditItem, 'support', false), true)
        assert.equal(canViewAdminNavItem(settingsItem, 'super_admin', false), true)
        assert.equal(canViewAdminNavItem(settingsItem, 'billing_desk', false), false)

        const shell = readRepoFile('src/components/admin/AdminShell.tsx')
        assert.match(shell, /canViewAdminNavItem\(item,\s*role,\s*isEnvAllowlisted\)/)
        assert.doesNotMatch(shell, /requiresEnvAllowlist:\s*true/)
        assert.doesNotMatch(shell, /process\.env\.|node:crypto/)

        const layout = readRepoFile('src/app/admin/(console)/layout.tsx')
        assert.match(layout, /role=\{admin\.role\}/)
        assert.match(layout, /isEnvAllowlisted=\{admin\.source === 'env'\}/)

        const subsPage = readRepoFile('src/app/admin/subscriptions/page.tsx')
        assert.match(subsPage, /requirePlatformAdminPage\('subscriptions:read'\)/)
        assert.match(subsPage, /role=\{admin\.role\}/)
        assert.match(subsPage, /isEnvAllowlisted=\{admin\.source === 'env'\}/)

        const overview = readRepoFile('src/app/admin/(console)/page.tsx')
        assert.match(overview, /canOpenSubscriptionsConsole/)
        assert.match(overview, /canReadRenewals/)
        assert.match(overview, /canReadAnalytics/)
        assert.match(overview, /canManagePlans/)
        assert.match(overview, /canManageCoupons/)
        assert.match(overview, /canReadAudit/)

        const plansPage = readRepoFile('src/app/admin/(console)/plans/page.tsx')
        assert.match(plansPage, /await requirePlatformAdminPage\(\)/)
        assert.match(plansPage, /resolveAdminRolePermission\(admin\.role,\s*'plans:manage'\)/)
        assert.match(plansPage, /notFound\(\)/)

        const couponsPage = readRepoFile('src/app/admin/(console)/coupons/page.tsx')
        assert.match(couponsPage, /await requirePlatformAdminPage\(\)/)
        assert.match(couponsPage, /resolveAdminRolePermission\(admin\.role,\s*'coupons:manage'\)/)
        assert.match(couponsPage, /notFound\(\)/)

        const saasActions = readRepoFile('src/actions/saas-admin.ts')
        assert.match(saasActions, /revalidatePath\(`\/admin\/clinics\/\$\{clinicId\}`\)/)
        assert.match(saasActions, /revalidateAdminPaths\(input\.clinicId\)/)
        assert.match(saasActions, /resolveAuditRowActorEmails\(/)
        assert.match(saasActions, /actorLookupTruncated\?:\s*boolean/)
        assert.match(saasActions, /formatAuditActorLabel\(entry\.actorEmail,\s*entry\.hasActorUser\)/)
        assert.ok(
            (saasActions.match(/actor_user_id/g) ?? []).length >= 3,
            'Expected actor_user_id selected across overview, audit list, and CSV export',
        )

        const auditClient = readRepoFile('src/components/admin/AuditHealthClient.tsx')
        assert.match(auditClient, /actorLookupTruncated/)
        assert.match(auditClient, /formatAuditActorLabel\(entry\.actorEmail,\s*entry\.hasActorUser\)/)

        const govClient = readRepoFile('src/components/admin/GovernanceSettingsClient.tsx')
        assert.match(govClient, /UTR order approvals, manual license issuance, transfers, and GST tax invoices/)
        assert.doesNotMatch(govClient, /PLATFORM_ADMIN_EMAILS|process\.env\./)

        const clinicActions = readRepoFile('src/actions/admin-clinics.ts')
        assert.match(clinicActions, /actor_user_id/)
        assert.match(clinicActions, /resolveActorEmailsById\(/)
        assert.match(clinicActions, /resolveAuditActorEmail\(/)
    })
})
