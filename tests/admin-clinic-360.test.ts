import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import {
    adminClinicNoteSchema,
    adminOffboardClinicSchema,
} from '../src/lib/licensing/saas-admin-schema.ts'

const root = path.resolve(import.meta.dirname, '..')
const readRepoFile = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8')

describe('Task 3 Clinic 360 schemas', () => {
    it('should validate operator notes and tags with adminClinicNoteSchema', () => {
        const clinicId = '11111111-1111-4111-8111-111111111111'
        const ok = adminClinicNoteSchema.safeParse({
            clinicId,
            note: 'Follow up on annual renewal',
            tags: ['pilot', 'billing-followup'],
        })
        assert.equal(ok.success, true)

        assert.equal(
            adminClinicNoteSchema.safeParse({ clinicId, note: '   ', tags: [] }).success,
            false,
        )
        assert.equal(
            adminClinicNoteSchema.safeParse({ clinicId: 'bad-id', note: 'Valid', tags: [] }).success,
            false,
        )
    })

    it('should validate offboarding input with adminOffboardClinicSchema', () => {
        const clinicId = '11111111-1111-4111-8111-111111111111'
        const ok = adminOffboardClinicSchema.safeParse({
            clinicId,
            confirmSlug: 'apex-dental',
            allowWithPatients: false,
            reason: 'Duplicate sandbox clinic',
        })
        assert.equal(ok.success, true)

        assert.equal(
            adminOffboardClinicSchema.safeParse({
                clinicId,
                confirmSlug: '',
                allowWithPatients: false,
                reason: 'Duplicate sandbox clinic',
            }).success,
            false,
        )
        assert.equal(
            adminOffboardClinicSchema.safeParse({
                clinicId,
                confirmSlug: 'apex-dental',
                allowWithPatients: false,
                reason: 'no',
            }).success,
            false,
        )
    })
})

describe('Task 3 Clinic 360 server action, page, and UI contracts', () => {
    it('should keep src/actions/admin-clinics.ts server-action compliant, RBAC-gated, PHI-free, and fail-closed', () => {
        const src = readRepoFile('src/actions/admin-clinics.ts')
        assert.match(src, /^'use server'/m)
        assert.doesNotMatch(src, /export function /)
        assert.doesNotMatch(src, /export const /)

        for (const fnName of [
            'getAdminClinicDetail',
            'addAdminClinicNote',
            'deleteAdminClinicNote',
            'getClinicOffboardPrecheck',
            'offboardClinic',
        ]) {
            assert.match(src, new RegExp(`export async function ${fnName}\\(`), `Missing ${fnName}`)
        }

        // Reuses shared auth/query/schema/audit helpers
        assert.match(src, /requirePlatformAdminAction\('clinics:read'\)/)
        assert.match(src, /requirePlatformAdminAction\('clinics:manage'\)/)
        assert.match(src, /requirePlatformAdminAction\('clinics:delete'\)/)
        assert.match(src, /requirePlatformAdminAction\('clinics:delete',\s*\{\s*requireStepUp:\s*true\s*\}\)/)
        assert.match(src, /resolveAdminRolePermission\(role,\s*'subscriptions:read'\)/)
        assert.match(src, /resolveAdminRolePermission\(role,\s*'audit:read'\)/)
        assert.match(src, /canViewAudit\s*\?/)
        assert.match(src, /isMissingRelationError\(/)
        assert.match(src, /isMissingRpcError\(/)
        assert.match(src, /getEffectiveSubscriptionStatus\(/)
        assert.match(src, /isSubscriptionStatusDrifted\(/)
        assert.match(src, /logAuditEvent\(/)

        // Queries exact canonical columns and never selects raw utr_number or patient PHI rows
        assert.match(src, /\.from\('clinic_invitations'\)/)
        assert.match(src, /\.is\('accepted_at',\s*null\)/)
        assert.match(src, /\.from\('admin_clinic_notes'\)/)
        assert.match(src, /\.from\('admin_license_records'\)/)
        assert.match(src, /replaced_license_id/)
        assert.match(src, /\.from\('consent_forms'\)/)
        assert.match(src, /\.or\('status\.eq\.signed,signed_at\.not\.is\.null'\)/)
        assert.match(src, /\.from\('encounter_addenda'\)/)
        assert.match(src, /\.from\('inventory_movements'\)/)
        assert.doesNotMatch(src, /utr_number/)
        assert.doesNotMatch(
            src,
            /\.from\('patients'\)\s*\.select\(\s*'[^']*(?:full_name|phone|email|date_of_birth|allergies|medical_history)/,
        )
        assert.doesNotMatch(src, /error\??\.message/i)

        // Precheck fails closed on non-missing-table errors
        assert.match(src, /immutableCheckIncomplete/)
        assert.match(src, /admin_offboard_precheck_core_counts_failed/)

        // offboardClinic enforces slug match, audits BEFORE RPC, and maps DB trigger errors cleanly
        const offboardStart = src.indexOf('export async function offboardClinic(')
        assert.ok(offboardStart !== -1)
        const offboardBody = src.slice(offboardStart)
        const slugCheckIdx = offboardBody.indexOf('input.confirmSlug !== clinicSlug')
        const auditIdx = offboardBody.indexOf('await logAuditEvent(')
        const rpcIdx = offboardBody.indexOf("'admin_delete_clinic_and_owner'")
        assert.ok(slugCheckIdx !== -1 && auditIdx !== -1 && rpcIdx !== -1)
        assert.ok(slugCheckIdx < auditIdx && auditIdx < rpcIdx, 'Slug check and audit log must execute before destructive RPC')
        assert.match(offboardBody, /if \(!clinicSlug\)/)
        assert.match(offboardBody, /mapOffboardRpcError\(/)
        assert.match(offboardBody, /revalidatePath\('\/admin'\)/)
        assert.match(offboardBody, /revalidatePath\('\/admin\/clinics'\)/)
    })

    it('should gate /admin/clinics/[id]/page.tsx with force-dynamic, requirePlatformAdminPage(), and role flags', () => {
        const page = readRepoFile('src/app/admin/(console)/clinics/[id]/page.tsx')
        assert.match(page, /export const dynamic = 'force-dynamic'/)
        assert.match(page, /await requirePlatformAdminPage\(\)/)
        assert.match(page, /resolveAdminRolePermission\(admin\.role,\s*'clinics:read'\)/)
        assert.match(page, /resolveAdminRolePermission\(admin\.role,\s*'clinics:manage'\)/)
        assert.match(page, /resolveAdminRolePermission\(admin\.role,\s*'clinics:delete'\)/)
        assert.match(page, /resolveAdminRolePermission\(admin\.role,\s*'subscriptions:read'\)/)
        assert.match(page, /resolveAdminRolePermission\(admin\.role,\s*'audit:read'\)/)
        assert.match(page, /canViewAudit=\{canViewAudit\}/)
        assert.match(page, /notFound\(\)/)
    })

    it('should implement Clinic 360 tabs, quota bars, preset tags, GST invoice link, WhatsApp link, and safe offboarding without secrets', () => {
        const client = readRepoFile('src/components/admin/ClinicDetailClient.tsx')
        assert.match(client, /^'use client'/m)
        assert.doesNotMatch(
            client,
            /process\.env\.|SUPABASE_SERVICE_ROLE_KEY|LICENSE_SIGNING_PRIVATE_KEY_PEM|PLATFORM_ADMIN_EMAILS/,
        )
        assert.doesNotMatch(client, /window\.confirm\(/)

        assert.match(client, /buildWhatsAppLink\(/)
        assert.match(client, /Drift/)
        assert.match(client, /role="progressbar"/)
        assert.match(client, /\/admin\/subscriptions\/orders\/\$\{order\.id\}\/invoice/)
        assert.match(client, /replacedLicenseId/)
        assert.match(client, /Run Offboarding Pre-check/)
        assert.match(client, /offboardClinic\(/)
        assert.match(client, /canManage/)
        assert.match(client, /canDelete/)
        assert.match(client, /canViewBilling/)
        assert.match(client, /canViewAudit/)
        assert.match(client, /!canViewAudit/)
        assert.match(client, /!precheck\.hasImmutableRecords/)
        assert.match(client, /Immutable clinical, consent, or inventory records block automated deletion/)
        assert.match(client, /AAL2 required/)
        assert.match(client, /Reason \(length audited\)/)
        assert.match(client, /lastRemindedBucket !== null/)
        assert.match(client, /refreshing hospital details failed/)
        assert.match(client, /immutableCheckIncomplete/)
        assert.match(client, /bg-card/)
        assert.match(client, /text-foreground/)

        for (const tag of ['pilot', 'vip', 'churn-risk', 'onboarding', 'billing-followup']) {
            assert.match(client, new RegExp(`'${tag}'`), `Missing preset tag ${tag}`)
        }
    })
})
