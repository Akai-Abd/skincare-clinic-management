import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = process.cwd()

function read(relPath: string): string {
    return readFileSync(join(ROOT, relPath), 'utf8')
}

function extractFunctionBlock(source: string, fnName: string): string {
    const start = source.indexOf(`export async function ${fnName}(`)
    assert.ok(start !== -1, `Could not find export async function ${fnName}`)
    const nextExport = source.indexOf('\nexport ', start + 1)
    return nextExport === -1 ? source.slice(start) : source.slice(start, nextExport)
}

const GUARDED_WRITES: { file: string; fns: string[] }[] = [
    {
        file: 'src/actions/clinical.ts',
        fns: [
            'addCondition',
            'saveDentalChartEntry',
            'saveImmunization',
            'savePregnancy',
            'issueMedicalCertificate',
            'createReferral',
            'updateReferralStatus',
        ],
    },
    { file: 'src/actions/anc-visits.ts', fns: ['saveAncVisit'] },
    {
        file: 'src/actions/custom-forms.ts',
        fns: ['saveCustomFormDefinition', 'toggleCustomFormActive'],
    },
    { file: 'src/actions/medicines.ts', fns: ['createMedicine', 'updateMedicine', 'deleteMedicine'] },
    {
        file: 'src/actions/treatment-catalog.ts',
        fns: ['createCatalogItem', 'updateCatalogItem', 'deleteCatalogItem'],
    },
    {
        file: 'src/actions/treatment-medicines.ts',
        fns: ['addMedicineToTreatment', 'removeMedicineFromTreatment'],
    },
    {
        file: 'src/actions/prescription-templates.ts',
        fns: ['createTemplate', 'updateTemplate', 'deleteTemplate'],
    },
    { file: 'src/actions/communication-logs.ts', fns: ['createLog', 'deleteLog'] },
    {
        file: 'src/actions/storage-signed.ts',
        fns: ['uploadPrivatePatientPhoto', 'uploadPrivateTreatmentPhoto'],
    },
    { file: 'src/actions/public-flows.ts', fns: ['createConsentSigningLink'] },
]

const PRESERVED_READS: { file: string; fns: string[] }[] = [
    { file: 'src/actions/clinical.ts', fns: ['searchCodeCatalog', 'getPatientClinicalRecords'] },
    { file: 'src/actions/anc-visits.ts', fns: ['getPregnancyAncVisits'] },
    { file: 'src/actions/custom-forms.ts', fns: ['getCustomFormDefinitions'] },
    { file: 'src/actions/storage-signed.ts', fns: ['getSignedPatientPhotoUrl'] },
]

const STRUCTURED_LOG_FILES = [
    'src/actions/clinical.ts',
    'src/actions/public-flows.ts',
    'src/actions/patients.ts',
    'src/actions/appointments.ts',
    'src/actions/clinic.ts',
    'src/actions/team.ts',
    'src/actions/prescription-templates.ts',
    'src/actions/medicines.ts',
    'src/actions/communication-logs.ts',
    'src/actions/treatment-medicines.ts',
    'src/actions/storage.ts',
    'src/lib/clinical/allergies.ts',
]

describe('follow-up hardening: remaining write guards', () => {
    it('should guard all 26 secondary write actions with requireClinicWriteContext', () => {
        let total = 0
        for (const entry of GUARDED_WRITES) {
            const source = read(entry.file)
            for (const fn of entry.fns) {
                const block = extractFunctionBlock(source, fn)
                assert.match(
                    block,
                    /requireClinicWriteContext\(/,
                    `${entry.file}:${fn} must call requireClinicWriteContext`
                )
                assert.doesNotMatch(
                    block,
                    /\brequireClinicContext\(/,
                    `${entry.file}:${fn} must not call bare requireClinicContext`
                )
                total += 1
            }
        }
        assert.equal(total, 26)
    })

    it('should keep read helpers on requireClinicContext so read-only mode allows access', () => {
        for (const entry of PRESERVED_READS) {
            const source = read(entry.file)
            for (const fn of entry.fns) {
                const block = extractFunctionBlock(source, fn)
                assert.match(
                    block,
                    /\brequireClinicContext\(/,
                    `${entry.file}:${fn} must keep requireClinicContext`
                )
                assert.doesNotMatch(
                    block,
                    /requireClinicWriteContext\(/,
                    `${entry.file}:${fn} must not block reads in read-only mode`
                )
            }
        }
    })
})

describe('follow-up hardening: structured PHI-safe action logging', () => {
    it('should replace all raw console.error calls across the 11 action files and allergies.ts', () => {
        for (const file of STRUCTURED_LOG_FILES) {
            const source = read(file)
            assert.match(
                source,
                /import\s+\{\s*logActionError\s*\}\s+from\s+['"]@\/lib\/observability\/action-log['"]/,
                `${file} must import logActionError`
            )
            assert.doesNotMatch(
                source,
                /\bconsole\.error\(/,
                `${file} must not call console.error directly`
            )
        }
    })
})
