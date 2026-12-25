import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { logActionError } from '../src/lib/observability/action-log.ts'

const root = resolve(import.meta.dirname, '..')
const readRepoFile = (rel: string) => readFileSync(resolve(root, rel), 'utf8')

const MIGRATED_ACTION_FILES = [
    'src/actions/clinic-lookups.ts',
    'src/actions/invoices.ts',
    'src/actions/encounters.ts',
    'src/actions/prescriptions.ts',
    'src/actions/treatments.ts',
    'src/actions/treatment-catalog.ts',
    'src/actions/storage-signed.ts',
    'src/actions/consent-forms.ts',
] as const

function captureConsoleErrors(fn: () => void): unknown[][] {
    const calls: unknown[][] = []
    const original = console.error
    console.error = (...args: unknown[]) => {
        calls.push(args)
    }
    try {
        fn()
    } finally {
        console.error = original
    }
    return calls
}

describe('Task 5: PHI-safe structured action logging', () => {
    it('should emit single-line JSON with level, event, and code without leaking message, details, or hint', () => {
        const calls = captureConsoleErrors(() => {
            logActionError('test_event', {
                code: '23505',
                message: 'patient@example.com duplicate',
                details: 'secret',
                hint: 'patients_email_key',
            })
        })

        assert.equal(calls.length, 1)
        assert.equal(calls[0].length, 1)
        const line = String(calls[0][0])
        assert.equal(line.includes('\n'), false, 'Log line must be single-line JSON')
        assert.doesNotMatch(line, /patient@example\.com/)
        assert.doesNotMatch(line, /secret/)
        assert.doesNotMatch(line, /patients_email_key/)

        const parsed = JSON.parse(line) as Record<string, unknown>
        assert.deepEqual(parsed, {
            level: 'error',
            event: 'test_event',
            code: '23505',
        })
    })

    it('should normalize missing, blank, Error, string, and non-string code values safely to null', () => {
        const calls = captureConsoleErrors(() => {
            logActionError('missing_error')
            logActionError('null_error', null)
            logActionError('blank_code', { code: '   ', message: 'phi@example.com' })
            logActionError('numeric_code', { code: 500, details: 'internal-secret' })
            logActionError('js_error', new Error('John Doe +1-555-0100 failed'))
            logActionError('string_error', 'patient@example.com raw error text')
        })

        assert.equal(calls.length, 6)
        const expectedEvents = [
            'missing_error',
            'null_error',
            'blank_code',
            'numeric_code',
            'js_error',
            'string_error',
        ]
        for (let i = 0; i < calls.length; i += 1) {
            const line = String(calls[i][0])
            assert.doesNotMatch(line, /phi@example\.com|internal-secret|John Doe|555-0100|patient@example\.com/)
            const parsed = JSON.parse(line) as Record<string, unknown>
            assert.deepEqual(parsed, {
                level: 'error',
                event: expectedEvents[i],
                code: null,
            })
        }
    })

    it('should fall back to statusCode when code is absent without leaking raw error fields', () => {
        const calls = captureConsoleErrors(() => {
            logActionError('storage_numeric_status', {
                statusCode: 404,
                message: 'bucket/patient-secret.jpg not found',
            })
            logActionError('storage_string_status', {
                statusCode: ' 413 ',
                message: 'payload too large',
            })
            logActionError('code_precedence', {
                code: 'PGRST116',
                statusCode: 406,
            })
            logActionError('invalid_status', {
                statusCode: Number.POSITIVE_INFINITY,
            })
        })

        assert.equal(calls.length, 4)
        const expected: Array<[string, string | null]> = [
            ['storage_numeric_status', '404'],
            ['storage_string_status', '413'],
            ['code_precedence', 'PGRST116'],
            ['invalid_status', null],
        ]
        for (let i = 0; i < calls.length; i += 1) {
            const line = String(calls[i][0])
            assert.doesNotMatch(line, /patient-secret\.jpg|payload too large/)
            assert.deepEqual(JSON.parse(line), {
                level: 'error',
                event: expected[i][0],
                code: expected[i][1],
            })
        }
    })

    it('should avoid raw console.error calls and use logActionError across all 8 action files', () => {
        for (const relPath of MIGRATED_ACTION_FILES) {
            const src = readRepoFile(relPath)
            assert.match(
                src,
                /import\s+\{\s*logActionError\s*\}\s+from\s+['"]@\/lib\/observability\/action-log['"]/,
                `${relPath} must import logActionError`,
            )
            assert.match(
                src,
                /\blogActionError\s*\(/,
                `${relPath} must call logActionError`,
            )
            assert.doesNotMatch(
                src,
                /\bconsole\.error\s*\(/,
                `${relPath} must not call console.error directly`,
            )
            assert.doesNotMatch(
                src,
                /console\.error\([^)]*\b(?:error|rpcError|fetchError|uploadError|updateError|removeError|cleanupError|aptsRes\.error|txsRes\.error|medsRes\.error)\b/,
                `${relPath} must not pass raw error objects to console.error`,
            )
        }
    })
})
