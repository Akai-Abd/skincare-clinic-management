import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8')

function extractFunctionBlock(src: string, fnName: string): string {
    const startIdx = src.indexOf(`export async function ${fnName}`)
    assert.notEqual(startIdx, -1, `Expected export async function ${fnName} in src/actions/clinical.ts`)
    const nextExportIdx = src.indexOf('\nexport async function ', startIdx + 1)
    return nextExportIdx === -1 ? src.slice(startIdx) : src.slice(startIdx, nextExportIdx)
}

describe('Phase 1 clinical actions contract', () => {
    it('should export searchCodeCatalog, createReferral, updateReferralStatus, and getPatientClinicalRecords', () => {
        const src = read('src/actions/clinical.ts')
        for (const fn of [
            'searchCodeCatalog',
            'createReferral',
            'updateReferralStatus',
            'getPatientClinicalRecords',
        ]) {
            assert.match(src, new RegExp(`export\\s+async\\s+function\\s+${fn}\\b`))
        }
    })

    it('should guard searchCodeCatalog with encounters:read, escape ILIKE wildcards, cap at 20, and sanitize errors', () => {
        const src = read('src/actions/clinical.ts')
        const block = extractFunctionBlock(src, 'searchCodeCatalog')

        assert.match(block, /requireClinicContext\('encounters:read'\)/)
        assert.match(block, /\.from\('code_catalog'\)/)
        assert.match(block, /\.limit\(20\)/)
        assert.match(block, /\.or\(/)
        assert.doesNotMatch(block, /error\.message/)

        // Verify ILIKE escaping covers %, _, and \ (either inline or via helper in clinical.ts)
        assert.match(src, /\\\\/)
        assert.match(src, /\\%/)
        assert.match(src, /\\_/)
    })

    it('should guard createReferral with encounters:sign, scope to clinicId, audit log, and sanitize errors', () => {
        const src = read('src/actions/clinical.ts')
        const block = extractFunctionBlock(src, 'createReferral')

        assert.match(block, /requireClinicWriteContext\('encounters:sign'\)/)
        assert.match(block, /\.from\('referrals'\)/)
        assert.match(block, /clinic_id:\s*guard\.ctx\.clinicId/)
        assert.match(block, /logAuditEvent\(/)
        assert.match(block, /resourceType:\s*'referral'/)
        assert.doesNotMatch(block, /error\.message/)
    })

    it('should guard updateReferralStatus with encounters:sign, scope updates by clinic_id, enforce transitions, and sanitize errors', () => {
        const src = read('src/actions/clinical.ts')
        const block = extractFunctionBlock(src, 'updateReferralStatus')

        assert.match(block, /requireClinicWriteContext\('encounters:sign'\)/)
        assert.match(block, /\.from\('referrals'\)/)
        assert.equal((block.match(/\.eq\('clinic_id',\s*guard\.ctx\.clinicId\)/g) ?? []).length >= 2, true)
        assert.match(block, /REFERRAL_STATUS_TRANSITIONS/)
        assert.match(block, /logAuditEvent\(/)
        assert.match(block, /resourceType:\s*'referral'/)
        assert.doesNotMatch(block, /error\.message/)
        assert.doesNotMatch(block, /fetchErr\.message/)

        // Verify allowed status transitions matrix
        assert.match(src, /draft:\s*\['sent',\s*'cancelled'\]/)
        assert.match(src, /sent:\s*\['accepted',\s*'completed',\s*'cancelled'\]/)
        assert.match(src, /accepted:\s*\['completed',\s*'cancelled'\]/)
        assert.match(src, /completed:\s*\[\]/)
        assert.match(src, /cancelled:\s*\[\]/)
    })

    it('should guard getPatientClinicalRecords with encounters:read, scope all 5 tables by clinic_id and patient_id, and sanitize errors', () => {
        const src = read('src/actions/clinical.ts')
        const block = extractFunctionBlock(src, 'getPatientClinicalRecords')

        assert.match(block, /requireClinicContext\('encounters:read'\)/)
        assert.match(block, /z\.string\(\)\.uuid\(\)/)
        for (const table of [
            'dental_chart_entries',
            'immunizations',
            'pregnancies',
            'medical_certificates',
            'referrals',
        ]) {
            assert.match(block, new RegExp(`\\.from\\('${table}'\\)`))
        }
        assert.equal((block.match(/\.eq\('clinic_id',\s*guard\.ctx\.clinicId\)/g) ?? []).length >= 5, true)
        assert.equal((block.match(/\.eq\('patient_id',\s*parsedId\.data\)/g) ?? []).length >= 5, true)
        assert.doesNotMatch(block, /\.message/)
    })
})

describe('Phase 1 patient clinical records UI contract', () => {
    it('should import and invoke all clinical record actions in PatientClinicalRecords.tsx', () => {
        const src = read('src/components/patients/PatientClinicalRecords.tsx')
        assert.match(src, /export\s+function\s+PatientClinicalRecords\b/)
        assert.match(src, /from\s+['"]@\/actions\/clinical['"]/)

        for (const fn of [
            'saveDentalChartEntry',
            'saveImmunization',
            'savePregnancy',
            'issueMedicalCertificate',
            'createReferral',
            'updateReferralStatus',
            'getPatientClinicalRecords',
        ]) {
            assert.match(src, new RegExp(`\\b${fn}\\b`))
            assert.match(src, new RegExp(`\\b${fn}\\(`))
        }
    })

    it('should gate creation and status controls behind encounters:write, vitals:write, and encounters:sign', () => {
        const src = read('src/components/patients/PatientClinicalRecords.tsx')

        assert.match(src, /encounters:write/)
        assert.match(src, /vitals:write/)
        assert.match(src, /encounters:sign/)

        assert.match(src, /const\s+canWriteEncounters\s*=/)
        assert.match(src, /const\s+canWriteVitals\s*=/)
        assert.match(src, /const\s+canSignEncounters\s*=/)

        // Ensure forms/triggers are conditionally rendered on permission flags
        assert.match(src, /\{canWriteEncounters\s*&&/)
        assert.match(src, /\{canWriteVitals\s*&&/)
        assert.match(src, /\{canSignEncounters\s*&&/)
    })

    it('should render a safe printable certificate view with verification_code and no raw HTML injection', () => {
        const src = read('src/components/patients/PatientClinicalRecords.tsx')
        const dialogSrc = read('src/components/ui/dialog.tsx')
        const layoutSrc = read('src/app/(dashboard)/layout.tsx')
        const globalsCss = read('src/app/globals.css')

        assert.match(src, /verification_code/)
        assert.match(src, /window\.print\(\)/)
        assert.doesNotMatch(src, /dangerouslySetInnerHTML/)
        assert.doesNotMatch(src, /innerHTML/)
        assert.doesNotMatch(src, /print:fixed/)
        assert.match(src, /sm:justify-start/)
        assert.match(src, /createPortal\(/)
        assert.match(src, /data-slot="printable-certificate"/)
        assert.match(src, /dataset\.printingCertificate/)
        assert.match(dialogSrc, /print:hidden/)
        assert.match(layoutSrc, /<aside[^>]*print:hidden/)
        assert.match(layoutSrc, /print:overflow-visible/)
        assert.match(globalsCss, /body\[data-printing-certificate="true"\]/)
        assert.match(globalsCss, /position:\s*static\s*!important/)
        assert.match(src, /from\s+['"]sonner['"]/)
        assert.match(src, /grid-cols-1\s+md:grid-cols-2/)
    })

    it('should mount the clinical tab in patients/[id]/page.tsx with clinic_id scoped reads and encounters:read gating', () => {
        const src = read('src/app/(dashboard)/patients/[id]/page.tsx')

        assert.match(src, /PatientClinicalRecords/)
        assert.match(src, /getPatientClinicalRecords\(id\)/)
        assert.match(src, /value="clinical"/)
        assert.match(src, /Array\.from\(ctx\.permissions\)/)
        assert.match(src, /ctx\.permissions\.has\('encounters:read'\)/)

        const fromCalls = src.match(/supabase\.from\(/g) ?? []
        const clinicScopes = src.match(/\.eq\('clinic_id',\s*ctx\.clinicId\)/g) ?? []
        assert.equal(fromCalls.length, 6)
        assert.equal(clinicScopes.length, fromCalls.length)
    })
})

describe('Phase 1 encounter ICD-10 search & workspace wiring', () => {
    it('should implement IcdCodeSearch with debouncing (>= 200ms), stale-response guard, and disabled state', () => {
        const src = read('src/components/encounters/IcdCodeSearch.tsx')

        assert.match(src, /export\s+function\s+IcdCodeSearch\b/)
        assert.match(src, /from\s+['"]@\/actions\/clinical['"]/)
        assert.match(src, /\bsearchCodeCatalog\b/)
        assert.match(src, /\baddCondition\b/)

        // Debounce >= 200ms with cleanup
        const timeoutMatch = src.match(/(?:DEBOUNCE_MS\s*=\s*|setTimeout\([\s\S]*?,\s*)(\d+)/)
        assert.ok(timeoutMatch, 'Expected debounce timeout >= 200ms in IcdCodeSearch.tsx')
        assert.ok(Number(timeoutMatch[1]) >= 200, `Expected debounce >= 200ms, got ${timeoutMatch[1]}`)
        assert.match(src, /setTimeout\(/)
        assert.match(src, /clearTimeout\(/)

        // Stale-response guard (request counter ref + cancelled flag)
        assert.match(src, /useRef(?:<number>)?\(0\)/)
        assert.match(src, /\.current/)
        assert.match(src, /cancelled/)

        // ICD-10 condition payload, patient-switch reset, duplicate guard & disabled propagation
        assert.match(src, /code_system:\s*['"]ICD-10['"]/)
        assert.match(src, /patient_id:\s*patientId/)
        assert.match(src, /encounter_id:\s*encounterId\s*\|\|\s*null/)
        assert.match(src, /useEffect\(\(\)\s*=>\s*\{[\s\S]*?setQuery\(''\)[\s\S]*?setResults\(\[\]\)[\s\S]*?setAddedItems\(\[\]\)[\s\S]*?setSearchError\(null\)[\s\S]*?setAddingId\(null\)[\s\S]*?\},\s*\[patientId\]\)/)
        assert.match(src, /addedItems\.some\(added\s*=>\s*added\.id\s*===\s*item\.id\)/)
        assert.match(src, /disabled=\{isDisabled \|\| addingId !== null \|\| alreadyAdded\}/)
    })

    it('should mount IcdCodeSearch and quick patient certificate/referral links in EncounterWorkspaceClient.tsx', () => {
        const src = read('src/components/encounters/EncounterWorkspaceClient.tsx')

        assert.match(src, /import\s+\{\s*IcdCodeSearch\s*\}\s+from\s+['"]@\/components\/encounters\/IcdCodeSearch['"]/)
        assert.match(src, /<IcdCodeSearch\b/)
        assert.match(src, /key=\{patientId\}/)
        assert.match(src, /patientId=\{patientId\}/)
        assert.match(src, /specialtyKey=\{specialtyKey\}/)
        assert.match(src, /disabled=\{isLocked\}/)
        assert.match(src, /\/patients\/\$\{patientId\}/)
    })
})
