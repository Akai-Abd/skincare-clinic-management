import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'

const rootDir = path.resolve(import.meta.dirname, '..')
const readRepoFile = (relPath: string) =>
    readFileSync(path.join(rootDir, relPath), 'utf8')

describe('dashboard and patient profile query bounds & hygiene', () => {
    it('should drop legacy skin_concern select, bound window queries, and avoid hardcoded Asia/Kolkata comment on dashboard', () => {
        const source = readRepoFile('src/app/(dashboard)/dashboard/page.tsx')

        assert.doesNotMatch(source, /\bskin_concern\b/, 'dashboard must not select legacy skin_concern column')
        assert.doesNotMatch(source, /Asia\/Kolkata/, 'sparkline comment should reference clinic timezone instead of Asia/Kolkata')

        assert.match(
            source,
            /from\(\s*['"]treatments['"]\s*\)\.select\(\s*['"]treatment_date,\s*treatment_name['"]\s*\)[^\n]*\.limit\(\s*1000\s*\)/,
            'dashboard treatments window query should apply .limit(1000)'
        )
        assert.match(
            source,
            /from\(\s*['"]appointments['"]\s*\)\.select\(\s*['"]appointment_date['"]\s*\)[^\n]*\.limit\(\s*1000\s*\)/,
            'dashboard appointments window query should apply .limit(1000)'
        )
        assert.match(
            source,
            /from\(\s*['"]patients['"]\s*\)\.select\(\s*['"]created_at['"]\s*\)[^\n]*\.limit\(\s*1000\s*\)/,
            'dashboard patients window query should apply .limit(1000)'
        )
    })

    it('should bound all 5 patient profile history queries with .limit(100) and surface a cap notice', () => {
        const source = readRepoFile('src/app/(dashboard)/patients/[id]/page.tsx')

        const tables = [
            'appointments',
            'treatments',
            'prescriptions',
            'communication_logs',
            'consent_forms',
        ]

        for (const table of tables) {
            const pattern = new RegExp(
                `from\\(\\s*['"]${table}['"]\\s*\\)[^\\n]*\\.order\\([^\\n]*ascending:\\s*false[^\\n]*\\)\\.limit\\(\\s*100\\s*\\)`
            )
            assert.match(source, pattern, `${table} query on patient profile must order descending and apply .limit(100)`)
        }

        assert.match(source, /Showing latest 100 records/, 'patient profile should render a Showing latest 100 records cap notice')

        for (const prop of ['treatments', 'prescriptions', 'appointments', 'communicationLogs', 'consentForms']) {
            assert.match(
                source,
                new RegExp(`${prop}\\?\\.length\\s*\\?\\?\\s*0`),
                `patient profile should check capped length for ${prop}`
            )
        }
    })
})
