import { afterEach, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const root = resolve(import.meta.dirname, '..')
const readRepoFile = (rel: string) => readFileSync(resolve(root, rel), 'utf8')

const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
        if (specifier === 'next/server') {
            return {
                shortCircuit: true,
                url: pathToFileURL(resolve(root, 'node_modules/next/server.js')).href,
            }
        }
        if (specifier.startsWith('@/')) {
            return {
                shortCircuit: true,
                url: pathToFileURL(resolve(root, 'src', `${specifier.slice(2)}.ts`)).href,
            }
        }
        return nextResolve(specifier, context)
    },
})

const { GET } = await import('../src/app/api/health/route.ts')
hooks.deregister()

const originalFetch = globalThis.fetch
const originalSupabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
const originalSupabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

function restoreEnvAndFetch() {
    globalThis.fetch = originalFetch
    if (originalSupabaseUrl === undefined) {
        delete process.env.NEXT_PUBLIC_SUPABASE_URL
    } else {
        process.env.NEXT_PUBLIC_SUPABASE_URL = originalSupabaseUrl
    }
    if (originalSupabaseAnonKey === undefined) {
        delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    } else {
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = originalSupabaseAnonKey
    }
}

describe('Task 4: /api/health readiness probe', () => {
    beforeEach(() => {
        delete process.env.NEXT_PUBLIC_SUPABASE_URL
        delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    })

    afterEach(() => {
        restoreEnvAndFetch()
    })

    it('should return 503 with checks.env missing and checks.database skipped when env vars are unset', async () => {
        let fetchCalled = false
        globalThis.fetch = async () => {
            fetchCalled = true
            return new Response(null, { status: 200 })
        }

        const cases: Array<[string | undefined, string | undefined]> = [
            [undefined, undefined],
            ['https://example-project.supabase.co', undefined],
            [undefined, 'anon-key-secret-value'],
            ['   ', '   '],
        ]

        for (const [url, key] of cases) {
            if (url === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL
            else process.env.NEXT_PUBLIC_SUPABASE_URL = url
            if (key === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
            else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = key

            const response = await GET()
            const text = await response.text()
            const body = JSON.parse(text) as {
                status: string
                app: string
                timestamp: string
                checks: { env: string; database: string }
            }

            assert.equal(response.status, 503)
            assert.equal(response.headers.get('cache-control'), 'no-store')
            assert.equal(body.status, 'degraded')
            assert.equal(typeof body.app, 'string')
            assert.ok(!Number.isNaN(Date.parse(body.timestamp)))
            assert.deepEqual(body.checks, { env: 'missing', database: 'skipped' })
            assert.equal(fetchCalled, false, 'Should not probe database when env vars are missing')
            assert.doesNotMatch(text, /example-project\.supabase\.co/)
            assert.doesNotMatch(text, /anon-key-secret-value/)
        }
    })

    it('should return 503 with checks.database unreachable on fetch rejection or timeout without leaking secrets', async () => {
        const testUrl = 'https://secret-clinic-ref.supabase.co'
        const testKey = 'sb_secret_test_anon_key_123'
        process.env.NEXT_PUBLIC_SUPABASE_URL = testUrl
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = testKey

        const failures = [
            new TypeError(`fetch failed for ${testUrl} with key ${testKey}`),
            new DOMException('The operation was aborted due to timeout', 'TimeoutError'),
        ]

        for (const err of failures) {
            globalThis.fetch = async () => {
                throw err
            }

            const response = await GET()
            const text = await response.text()
            const body = JSON.parse(text) as {
                status: string
                app: string
                timestamp: string
                checks: { env: string; database: string }
            }

            assert.equal(response.status, 503)
            assert.equal(response.headers.get('cache-control'), 'no-store')
            assert.equal(body.status, 'degraded')
            assert.deepEqual(body.checks, { env: 'ok', database: 'unreachable' })
            assert.doesNotMatch(text, /secret-clinic-ref\.supabase\.co/)
            assert.doesNotMatch(text, /sb_secret_test_anon_key_123/)
            assert.doesNotMatch(text, /fetch failed|aborted|TimeoutError/i)
        }
    })

    it('should return 503 with checks.database unreachable when Supabase responds with HTTP >= 500', async () => {
        const testUrl = 'https://secret-clinic-ref.supabase.co'
        process.env.NEXT_PUBLIC_SUPABASE_URL = testUrl
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'sb_anon_test_key'

        globalThis.fetch = async () =>
            new Response('internal upstream error secret-clinic-ref.supabase.co', { status: 503 })

        const response = await GET()
        const text = await response.text()
        const body = JSON.parse(text) as {
            status: string
            checks: { env: string; database: string }
        }

        assert.equal(response.status, 503)
        assert.equal(body.status, 'degraded')
        assert.deepEqual(body.checks, { env: 'ok', database: 'unreachable' })
        assert.doesNotMatch(text, /secret-clinic-ref\.supabase\.co|internal upstream error/i)
    })

    it('should return 200 with checks ok when probe responds with HTTP 2xx and use timeout + no-store + apikey', async () => {
        const testUrl = 'https://healthy-clinic.supabase.co///'
        const testKey = 'sb_anon_healthy_key'
        process.env.NEXT_PUBLIC_SUPABASE_URL = testUrl
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = testKey

        const calls: Array<{ url: string; init: RequestInit | undefined }> = []
        globalThis.fetch = async (input, init) => {
            calls.push({ url: String(input), init })
            return new Response(null, { status: 200 })
        }

        const response = await GET()
        const text = await response.text()
        const body = JSON.parse(text) as {
            status: string
            app: string
            timestamp: string
            checks: { env: string; database: string }
        }

        assert.equal(response.status, 200)
        assert.equal(response.headers.get('cache-control'), 'no-store')
        assert.equal(body.status, 'ok')
        assert.equal(typeof body.app, 'string')
        assert.ok(!Number.isNaN(Date.parse(body.timestamp)))
        assert.deepEqual(body.checks, { env: 'ok', database: 'ok' })
        assert.doesNotMatch(text, /healthy-clinic\.supabase\.co|sb_anon_healthy_key/)

        assert.equal(calls.length, 1)
        assert.equal(calls[0].url, 'https://healthy-clinic.supabase.co/auth/v1/health')
        assert.equal(calls[0].init?.cache, 'no-store')
        assert.ok(calls[0].init?.signal instanceof AbortSignal)
        const headers = new Headers(calls[0].init?.headers)
        assert.equal(headers.get('apikey'), testKey)

        // Status 401/403/404 indicates bad or revoked config and must fail readiness
        for (const badStatus of [401, 403, 404]) {
            globalThis.fetch = async () => new Response(null, { status: badStatus })
            const reachResponse = await GET()
            const reachBody = (await reachResponse.json()) as {
                status: string
                checks: { env: string; database: string }
            }
            assert.equal(reachResponse.status, 503, `Expected 503 for upstream status ${badStatus}`)
            assert.equal(reachBody.status, 'degraded')
            assert.deepEqual(reachBody.checks, { env: 'ok', database: 'unreachable' })
        }
    })

    it('should use AbortSignal.timeout(2000) and never reference service_role in route.ts', () => {
        const src = readRepoFile('src/app/api/health/route.ts')
        assert.match(src, /AbortSignal\.timeout\(2000\)/)
        assert.match(src, /\/auth\/v1\/health/)
        assert.doesNotMatch(src, /SERVICE_ROLE/i)
    })
})

describe('Task 4: .github/workflows/deploy.yml public Playwright smoke checks', () => {
    it('should include a safely gated Playwright smoke check step with server cleanup', () => {
        const workflow = readRepoFile('.github/workflows/deploy.yml')

        assert.doesNotMatch(workflow, /\t/, 'Workflow YAML must not contain tab characters')
        assert.match(workflow, /-\s+name:\s+Run public Playwright smoke checks/)
        assert.match(workflow, /NEXT_PUBLIC_SUPABASE_URL/)
        assert.match(workflow, /NEXT_PUBLIC_SUPABASE_ANON_KEY/)
        assert.match(workflow, /npx playwright install --with-deps chromium/)
        assert.match(workflow, /npx next start/)
        assert.match(workflow, /trap\s+.*kill/)
        assert.match(workflow, /npm run test:e2e\s+--\s+e2e\/smoke\.spec\.ts/)
        assert.match(workflow, /E2E_EMAIL:\s*''/)
        assert.match(workflow, /E2E_PASSWORD:\s*''/)
        assert.doesNotMatch(workflow, /secrets\.E2E_EMAIL|secrets\.E2E_PASSWORD/)
        assert.doesNotMatch(workflow, /echo\s+.*NEXT_PUBLIC_SUPABASE_ANON_KEY/)
    })
})
