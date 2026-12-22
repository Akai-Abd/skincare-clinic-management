import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {
    calculatePregnancyDates,
    scoreGAD7,
    scorePHQ9,
} from '../src/lib/clinical/safety.ts'
import {
    extractStoragePath,
    isSafeStoragePath,
} from '../src/lib/storage-urls.ts'
import { checkRateLimit } from '../src/lib/rate-limit.ts'

const root = path.resolve(import.meta.dirname, '..')
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8')

describe('clinical safety hardening', () => {
    it('should reject rolled-over invalid dates like Feb 31', () => {
        assert.equal(calculatePregnancyDates('2026-02-31'), null)
        assert.equal(calculatePregnancyDates('2026-02-29'), null)
        assert.equal(calculatePregnancyDates('2026-13-01'), null)
        assert.equal(calculatePregnancyDates('not-a-date'), null)
    })

    it('should apply ACOG trimester boundaries (<14, <28, >=28 weeks)', () => {
        const lmp = '2026-01-01'
        // 13 weeks exactly -> 1st trimester
        const w13 = calculatePregnancyDates(lmp, new Date('2026-04-02T00:00:00Z'))
        assert.equal(w13?.gestationalWeeks, 13)
        assert.equal(w13?.trimester, 1)

        // 14 weeks -> 2nd trimester
        const w14 = calculatePregnancyDates(lmp, new Date('2026-04-09T00:00:00Z'))
        assert.equal(w14?.gestationalWeeks, 14)
        assert.equal(w14?.trimester, 2)

        // 27 weeks -> 2nd trimester
        const w27 = calculatePregnancyDates(lmp, new Date('2026-07-09T00:00:00Z'))
        assert.equal(w27?.gestationalWeeks, 27)
        assert.equal(w27?.trimester, 2)

        // 28 weeks -> 3rd trimester
        const w28 = calculatePregnancyDates(lmp, new Date('2026-07-16T00:00:00Z'))
        assert.equal(w28?.gestationalWeeks, 28)
        assert.equal(w28?.trimester, 3)
    })

    it('should emit PHQ-9 self-harm alert when Q9 > 0 and flag incomplete arrays', () => {
        const flagged = scorePHQ9([0, 0, 0, 0, 0, 0, 0, 0, 1])
        assert.equal(flagged.selfHarmAlert, true)
        assert.equal(flagged.isComplete, true)
        assert.equal(flagged.total, 1)

        const safe = scorePHQ9([1, 1, 1, 1, 0, 0, 0, 0, 0])
        assert.equal(safe.selfHarmAlert, false)
        assert.equal(safe.isComplete, true)

        const incomplete = scorePHQ9([1, 2, 3])
        assert.equal(incomplete.isComplete, false)
        assert.equal(incomplete.severity, 'Incomplete')

        const sparse = scorePHQ9([1, undefined, 2, 0, 0, 0, 0, 0, 0])
        assert.equal(sparse.isComplete, false)
        assert.equal(sparse.severity, 'Incomplete')

        const fractional = scorePHQ9([1.5, 0, 0, 0, 0, 0, 0, 0, 0])
        assert.equal(fractional.isComplete, false)
        assert.equal(fractional.severity, 'Incomplete')
    })

    it('should flag incomplete GAD-7 arrays instead of scoring as minimal', () => {
        const incomplete = scoreGAD7([1, 0, 2])
        assert.equal(incomplete.isComplete, false)
        assert.equal(incomplete.severity, 'Incomplete')

        const sparse = scoreGAD7([0, 1, undefined, 0, 1, 0, 0])
        assert.equal(sparse.isComplete, false)
        assert.equal(sparse.severity, 'Incomplete')

        const fractional = scoreGAD7([0, 1, 0.5, 0, 1, 0, 0])
        assert.equal(fractional.isComplete, false)
        assert.equal(fractional.severity, 'Incomplete')

        const complete = scoreGAD7([0, 1, 1, 0, 1, 0, 0])
        assert.equal(complete.isComplete, true)
        assert.equal(complete.severity, 'Minimal')
    })
})

describe('storage path traversal hardening', () => {
    it('should reject encoded, double-encoded, backslash, and null-byte traversal', () => {
        assert.equal(isSafeStoragePath('clinic-a/%2e%2e/clinic-b/x.png', 'clinic-a'), false)
        assert.equal(isSafeStoragePath('clinic-a/%252e%252e/clinic-b/x.png', 'clinic-a'), false)
        assert.equal(isSafeStoragePath('clinic-a/..\\clinic-b/x.png', 'clinic-a'), false)
        assert.equal(isSafeStoragePath('clinic-a/file\0.png', 'clinic-a'), false)
        assert.equal(isSafeStoragePath('clinic-a/valid.png', 'clinic-a'), true)

        assert.equal(
            extractStoragePath('https://x.supabase.co/storage/v1/object/sign/patient-photos/c1/%252e%252e/c2/a.png', 'patient-photos'),
            null
        )
        assert.equal(extractStoragePath('c1/%252e%252e/c2/a.png', 'patient-photos'), null)
        assert.equal(extractStoragePath('c1/valid-file.png', 'patient-photos'), 'c1/valid-file.png')
    })
})

describe('rate limiter hardening', () => {
    it('should bound memory bucket growth and include fetch timeout', async () => {
        const src = read('src/lib/rate-limit.ts')
        assert.match(src, /MAX_MEMORY_BUCKETS/)
        assert.match(src, /AbortSignal\.timeout/)
        const res = await checkRateLimit(`hardening-${Date.now()}`, 1, 60)
        assert.equal(res.allowed, true)
    })
})

describe('RBAC, immutability, token entropy & migration contracts', () => {
    it('should wire updateEncounterDraft and lock amended status in EncounterWorkspaceClient', () => {
        const src = read('src/components/encounters/EncounterWorkspaceClient.tsx')
        assert.match(src, /updateEncounterDraft/)
        assert.match(src, /'amended'/)
    })

    it('should fail closed without legacy clinic_owner fallback in clinic-context.ts', () => {
        const src = read('src/lib/auth/clinic-context.ts')
        assert.match(src, /membershipsError/)
        assert.doesNotMatch(src, /role:\s*'clinic_owner'/)
    })

    it('should enforce RBAC guards on clinical and admin pages and filter MobileSidebar', () => {
        assert.match(read('src/app/(dashboard)/encounters/page.tsx'), /permissions\.has\('encounters:read'\)/)
        assert.match(read('src/app/(dashboard)/encounters/new/page.tsx'), /permissions\.has\('encounters:write'\)/)
        assert.match(read('src/app/(dashboard)/encounters/[id]/page.tsx'), /permissions\.has\('encounters:read'\)/)
        assert.match(read('src/app/(dashboard)/encounters/[id]/page.tsx'), /canWrite=\{ctx\.permissions\.has\('encounters:write'\)\}/)
        assert.match(read('src/app/(dashboard)/orders/page.tsx'), /permissions\.has\('orders:read'\)/)
        assert.match(read('src/app/(dashboard)/recalls/page.tsx'), /permissions\.has\('appointments:read'\)/)
        assert.match(read('src/app/(dashboard)/queue/page.tsx'), /permissions\.has\('queue:manage'\)/)
        assert.match(read('src/app/(dashboard)/patients/page.tsx'), /permissions\.has\('patients:read'\)/)
        assert.match(read('src/app/(dashboard)/patients/[id]/page.tsx'), /permissions\.has\('patients:read'\)/)
        assert.match(read('src/app/(dashboard)/billing/page.tsx'), /permissions\.has\('billing:read'\)/)
        assert.match(read('src/app/(dashboard)/billing/[id]/print/page.tsx'), /permissions\.has\('billing:read'\)/)
        assert.match(read('src/app/(dashboard)/consent-forms/page.tsx'), /permissions\.has\('consents:read'\)/)
        assert.match(read('src/app/(dashboard)/consent-forms/[id]/page.tsx'), /permissions\.has\('consents:read'\)/)
        assert.match(read('src/app/(dashboard)/treatments/page.tsx'), /permissions\.has\('treatments:read'\)/)
        assert.match(read('src/app/(dashboard)/treatments/[id]/page.tsx'), /permissions\.has\('treatments:read'\)/)
        assert.match(read('src/app/(dashboard)/results/page.tsx'), /permissions\.has\('treatments:read'\)/)
        assert.match(read('src/app/(dashboard)/appointments/page.tsx'), /permissions\.has\('appointments:read'\)/)
        assert.match(read('src/app/(dashboard)/medicines/page.tsx'), /permissions\.has\('inventory:read'\)/)
        assert.match(read('src/app/(dashboard)/medicines/[id]/edit/page.tsx'), /permissions\.has\('inventory:write'\)/)
        assert.match(read('src/app/(dashboard)/patients/[id]/edit/page.tsx'), /permissions\.has\('patients:write'\)/)
        assert.match(read('src/app/(dashboard)/billing/new/page.tsx'), /permissions\.has\('billing:write'\)/)
        assert.match(read('src/app/(dashboard)/prescription-templates/page.tsx'), /permissions\.has\('templates:manage'\)/)
        assert.match(read('src/app/(dashboard)/treatment-catalog/page.tsx'), /permissions\.has\('catalog:manage'\)/)
        assert.match(read('src/app/(dashboard)/prescriptions/new/page.tsx'), /permissions\.has\('prescriptions:issue'\)/)
        assert.match(read('src/app/(dashboard)/prescriptions/[id]/page.tsx'), /permissions\.has\('prescriptions:read'\)/)
        assert.match(read('src/app/(dashboard)/prescriptions/[id]/print/page.tsx'), /permissions\.has\('prescriptions:read'\)/)
        assert.match(read('src/actions/treatment-medicines.ts'), /checkAllergyConflicts/)
        assert.match(read('src/components/portal/PatientPortalClient.tsx'), /EMPTY_PORTAL_DATA/)
        assert.match(read('src/app/setup/page.tsx'), /ALLOW_PUBLIC_SETUP/)
        assert.match(read('src/components/app/MobileSidebar.tsx'), /requiredPermission/)
        assert.match(read('src/components/app/Header.tsx'), /enabled_modules/)
    })

    it('should use 128-bit verification codes and wire previously unused PRD features', () => {
        assert.match(read('src/actions/prescriptions.ts'), /randomBytes\(16\)/)
        assert.match(read('src/actions/clinical.ts'), /randomBytes\(16\)/)
        assert.match(read('src/components/prescriptions/PrescriptionPrintTemplate.tsx'), /verification_code/)
        assert.match(read('src/components/consent-forms/ConsentFormViewer.tsx'), /createConsentSigningLink/)
        assert.match(read('src/components/team/TeamManagerClient.tsx'), /updateMemberRole/)
        assert.match(read('src/app/(dashboard)/settings/page.tsx'), /updateClinicSettings/)
        assert.match(read('src/lib/audit.ts'), /scrubPhi/)
    })

    it('should harden public booking, email verification, onboarding, and RLS in 20261231 migration', () => {
        const sql = read('supabase/migrations/20261231_important_hardening.sql')
        assert.match(sql, /pg_advisory_xact_lock/)
        assert.match(sql, /MAX\(token_number\)/)
        assert.match(sql, /email_confirmed_at IS NOT NULL/)
        assert.match(sql, /create_clinic_and_onboard/)
        assert.match(sql, /enforce_signed_consent_immutable/)
        assert.match(sql, /prevent_ledger_mutation/)
        assert.match(sql, /AT TIME ZONE/)
    })
})
