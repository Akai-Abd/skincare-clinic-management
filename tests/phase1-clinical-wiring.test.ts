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

        assert.match(block, /requireClinicContext\('encounters:sign'\)/)
        assert.match(block, /\.from\('referrals'\)/)
        assert.match(block, /clinic_id:\s*guard\.ctx\.clinicId/)
        assert.match(block, /logAuditEvent\(/)
        assert.match(block, /resourceType:\s*'referral'/)
        assert.doesNotMatch(block, /error\.message/)
    })

    it('should guard updateReferralStatus with encounters:sign, scope updates by clinic_id, enforce transitions, and sanitize errors', () => {
        const src = read('src/actions/clinical.ts')
        const block = extractFunctionBlock(src, 'updateReferralStatus')

        assert.match(block, /requireClinicContext\('encounters:sign'\)/)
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
