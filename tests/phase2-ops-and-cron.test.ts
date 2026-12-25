import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {
    buildDueReminderBatch,
    chunkIds,
    noopReminderDispatcher,
    verifyCronBearerToken,
} from '../src/lib/notifications/reminder-dispatcher.ts'

const root = path.resolve(import.meta.dirname, '..')
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8')

describe('verifyCronBearerToken', () => {
    it('should fail closed with 503 when CRON_SECRET is missing or blank', () => {
        assert.deepEqual(verifyCronBearerToken(null, undefined), { ok: false, status: 503 })
        assert.deepEqual(verifyCronBearerToken('Bearer secret-123', ''), { ok: false, status: 503 })
        assert.deepEqual(verifyCronBearerToken('Bearer secret-123', '   '), { ok: false, status: 503 })
    })

    it('should reject missing, malformed, or mismatched bearer tokens with 401', () => {
        assert.deepEqual(verifyCronBearerToken(null, 'secret-123'), { ok: false, status: 401 })
        assert.deepEqual(verifyCronBearerToken('', 'secret-123'), { ok: false, status: 401 })
        assert.deepEqual(verifyCronBearerToken('Bearer ', 'secret-123'), { ok: false, status: 401 })
        assert.deepEqual(verifyCronBearerToken('Bearer    ', 'secret-123'), { ok: false, status: 401 })
        assert.deepEqual(verifyCronBearerToken('Basic secret-123', 'secret-123'), { ok: false, status: 401 })
        assert.deepEqual(verifyCronBearerToken('bearer secret-123', 'secret-123'), { ok: false, status: 401 })
        assert.deepEqual(verifyCronBearerToken('Bearer wrong', 'secret-123'), { ok: false, status: 401 })
        assert.deepEqual(verifyCronBearerToken('Bearer secret-123-extra', 'secret-123'), { ok: false, status: 401 })
    })

    it('should accept an exact matching bearer token', () => {
        assert.deepEqual(verifyCronBearerToken('Bearer secret-123', 'secret-123'), { ok: true })
    })
})

describe('buildDueReminderBatch', () => {
    const nowIso = '2026-12-23T03:00:00.000Z'

    it('should include only pending due/overdue recalls not already reminded on the same UTC date', () => {
        const batch = buildDueReminderBatch(
            [
                { id: 'due-today', clinic_id: 'c1', due_date: '2026-12-23', status: 'pending', reminded_at: null },
                { id: 'overdue-prev-reminded', clinic_id: 'c1', due_date: '2026-12-20', status: 'pending', reminded_at: '2026-12-22T23:59:59.000Z' },
                { id: 'reminded-same-utc', clinic_id: 'c1', due_date: '2026-12-23', status: 'pending', reminded_at: '2026-12-23T00:05:00.000Z' },
                { id: 'reminded-same-utc-offset', clinic_id: 'c1', due_date: '2026-12-23', status: 'pending', reminded_at: '2026-12-23T05:35:00+05:30' },
                { id: 'status-reminded', clinic_id: 'c1', due_date: '2026-12-23', status: 'reminded', reminded_at: null },
                { id: 'status-booked', clinic_id: 'c1', due_date: '2026-12-23', status: 'booked', reminded_at: null },
                { id: 'status-completed', clinic_id: 'c1', due_date: '2026-12-23', status: 'completed', reminded_at: null },
                { id: 'status-dismissed', clinic_id: 'c1', due_date: '2026-12-23', status: 'dismissed', reminded_at: null },
                { id: 'future-due', clinic_id: 'c1', due_date: '2026-12-24', status: 'pending', reminded_at: null },
            ],
            [],
            nowIso
        )

        assert.equal(batch.date, '2026-12-23')
        assert.deepEqual(batch.recallIds, ['due-today', 'overdue-prev-reminded'])
        assert.equal(batch.recalls.length, 2)
    })

    it('should exclude cancelled, no-show, and completed appointments', () => {
        const batch = buildDueReminderBatch(
            [],
            [
                { id: 'a-scheduled', clinic_id: 'c1', appointment_date: '2026-12-23', status: 'scheduled' },
                { id: 'a-checked-in', clinic_id: 'c1', appointment_date: '2026-12-23', status: 'checked_in' },
                { id: 'a-waiting', clinic_id: 'c1', appointment_date: '2026-12-24', status: 'in_waiting' },
                { id: 'a-cancelled', clinic_id: 'c1', appointment_date: '2026-12-23', status: 'cancelled' },
                { id: 'a-cancelled-upper', clinic_id: 'c1', appointment_date: '2026-12-23', status: 'CANCELLED' },
                { id: 'a-no-show', clinic_id: 'c1', appointment_date: '2026-12-23', status: 'no-show' },
                { id: 'a-completed', clinic_id: 'c1', appointment_date: '2026-12-23', status: 'completed' },
            ],
            nowIso
        )

        assert.deepEqual(batch.appointmentIds, ['a-scheduled', 'a-checked-in', 'a-waiting'])
        assert.equal(batch.appointments.length, 3)
    })

    it('should safely handle null and undefined inputs', () => {
        const batch = buildDueReminderBatch(null, undefined, nowIso)
        assert.deepEqual(batch, {
            date: '2026-12-23',
            recallIds: [],
            recalls: [],
            appointmentIds: [],
            appointments: [],
        })
    })
})

describe('noopReminderDispatcher', () => {
    it('should return zero dispatched without throwing', async () => {
        const batch = buildDueReminderBatch([], [], '2026-12-23T03:00:00.000Z')
        assert.deepEqual(await noopReminderDispatcher.dispatch(batch), {
            dispatched: 0,
            mode: 'noop',
            sentRecallIds: [],
        })
    })
})

describe('chunkIds', () => {
    it('should split IDs into chunks of the requested size without dropping items', () => {
        const ids = Array.from({ length: 120 }, (_, i) => `id-${i}`)
        const chunks = chunkIds(ids, 50)
        assert.deepEqual(
            chunks.map(chunk => chunk.length),
            [50, 50, 20]
        )
        assert.deepEqual(chunks.flat(), ids)
        assert.deepEqual(chunkIds([], 50), [])
    })

    it('should reject non-positive or non-integer chunk sizes', () => {
        assert.throws(() => chunkIds(['a'], 0), RangeError)
        assert.throws(() => chunkIds(['a'], -5), RangeError)
        assert.throws(() => chunkIds(['a'], 1.5), RangeError)
    })
})

describe('cron reminder route, middleware, vercel.json, and env contracts', () => {
    it('should use constant-time SHA-256 comparison in reminder-dispatcher.ts', () => {
        const src = read('src/lib/notifications/reminder-dispatcher.ts')
        assert.match(src, /createHash\(['"]sha256['"]\)/)
        assert.match(src, /timingSafeEqual\(/)
        assert.match(src, /export\s+interface\s+ReminderDispatcher\b/)
        assert.match(src, /export\s+const\s+noopReminderDispatcher\b/)
    })

    it('should authenticate, use server-only service role key, mark idempotently in chunks, export GET and POST, and avoid PHI in route.ts', () => {
        const src = read('src/app/api/cron/reminders/route.ts')
        assert.match(src, /export\s+async\s+function\s+POST\b/)
        assert.match(src, /export\s+(?:const\s+GET\s*=\s*POST|async\s+function\s+GET)\b/)
        assert.match(src, /verifyCronBearerToken\(/)
        assert.match(src, /process\.env\.CRON_SECRET/)
        assert.match(src, /process\.env\.SUPABASE_SERVICE_ROLE_KEY/)
        assert.match(src, /persistSession:\s*false/)
        assert.match(src, /autoRefreshToken:\s*false/)
        assert.match(src, /status:\s*503/)
        assert.match(src, /const\s+UPDATE_CHUNK_SIZE\s*=\s*50\b/)
        assert.match(src, /chunkIds\(recallIdsToMark,\s*UPDATE_CHUNK_SIZE\)/)
        assert.match(src, /\.in\('id',\s*idChunk\)/)
        assert.match(src, /\.from\('follow_up_recalls'\)/)
        assert.match(src, /\.eq\('status',\s*'pending'\)/)
        assert.match(src, /\.or\(/)
        assert.match(src, /recallsMarked/)
        assert.match(src, /appointmentsFound/)
        assert.match(src, /dispatched/)
        assert.match(src, /date:\s*todayUtc/)
        assert.doesNotMatch(src, /full_name/)
        assert.doesNotMatch(src, /\bphone\b/)
        assert.doesNotMatch(src, /\bemail\b/)
        assert.doesNotMatch(src, /\.message\b/)
        assert.doesNotMatch(src, /NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY/)
    })

    it('should allowlist /api/cron/reminders in middleware getPublicPaths()', () => {
        const src = read('src/lib/supabase/middleware.ts')
        assert.match(src, /['"]\/api\/cron\/reminders['"]/)
    })

    it('should configure a daily cron schedule in vercel.json', () => {
        const parsed = JSON.parse(read('vercel.json')) as { crons?: Array<{ path?: string; schedule?: string }> }
        assert.ok(Array.isArray(parsed.crons) && parsed.crons.length >= 1)
        const entry = parsed.crons.find(c => c.path === '/api/cron/reminders')
        assert.ok(entry, 'Expected /api/cron/reminders entry in vercel.json crons')
        assert.ok(entry.schedule && entry.schedule.trim().length > 0)
    })

    it('should document optional SUPABASE_SERVICE_ROLE_KEY in .env.example when present', t => {
        const envExamplePath = path.join(root, '.env.example')
        if (!fs.existsSync(envExamplePath)) {
            t.skip('.env.example is gitignored and absent in this checkout')
            return
        }
        const envExample = fs.readFileSync(envExamplePath, 'utf8')
        assert.match(envExample, /SUPABASE_SERVICE_ROLE_KEY=/)
    })
})

describe('Sentry PHI-scrubbed configuration and Playwright smoke contracts', () => {
    it('should guard sentry.client.config.ts on NEXT_PUBLIC_SENTRY_DSN and scrub events without default PII', () => {
        const src = read('sentry.client.config.ts')
        assert.match(src, /process\.env\.NEXT_PUBLIC_SENTRY_DSN/)
        assert.match(src, /if\s*\(\s*dsn\s*\)\s*\{[\s\S]*Sentry\.init\(/)
        assert.match(src, /sentryBeforeSendPhiScrubber/)
        assert.match(src, /beforeSend:\s*\([^)]*\)\s*=>[\s\S]*sentryBeforeSendPhiScrubber\(/)
        assert.match(src, /dataCollection:\s*\{/)
        assert.match(src, /userInfo:\s*false/)
        assert.match(src, /cookies:\s*false/)
        assert.match(src, /httpHeaders:\s*false/)
        assert.match(src, /httpBodies:\s*\[\]/)
        assert.match(src, /urlQueryParams:\s*false/)
        assert.match(src, /databaseQueryData:\s*false/)
        assert.match(src, /stackFrameVariables:\s*false/)
        assert.doesNotMatch(src, /sendDefaultPii:\s*true/)
        assert.doesNotMatch(src, /\bas\s+any\b|:\s*any\b/)
    })

    it('should guard sentry.server.config.ts on SENTRY_DSN or NEXT_PUBLIC_SENTRY_DSN and scrub events without default PII', () => {
        const src = read('sentry.server.config.ts')
        assert.match(src, /process\.env\.SENTRY_DSN\s*\|\|\s*process\.env\.NEXT_PUBLIC_SENTRY_DSN/)
        assert.match(src, /if\s*\(\s*dsn\s*\)\s*\{[\s\S]*Sentry\.init\(/)
        assert.match(src, /sentryBeforeSendPhiScrubber/)
        assert.match(src, /beforeSend:\s*\([^)]*\)\s*=>[\s\S]*sentryBeforeSendPhiScrubber\(/)
        assert.match(src, /dataCollection:\s*\{/)
        assert.match(src, /userInfo:\s*false/)
        assert.match(src, /cookies:\s*false/)
        assert.match(src, /httpHeaders:\s*false/)
        assert.match(src, /httpBodies:\s*\[\]/)
        assert.match(src, /urlQueryParams:\s*false/)
        assert.match(src, /databaseQueryData:\s*false/)
        assert.match(src, /stackFrameVariables:\s*false/)
        assert.doesNotMatch(src, /sendDefaultPii:\s*true/)
        assert.doesNotMatch(src, /\bas\s+any\b|:\s*any\b/)
    })

    it('should conditionally import sentry.server.config and guard onRequestError on DSN in src/instrumentation.ts', () => {
        const src = read('src/instrumentation.ts')
        assert.match(src, /export\s+async\s+function\s+register\s*\(\)/)
        assert.match(src, /process\.env\.NEXT_RUNTIME\s*===\s*['"]nodejs['"]/)
        assert.match(src, /process\.env\.SENTRY_DSN/)
        assert.match(src, /process\.env\.NEXT_PUBLIC_SENTRY_DSN/)
        assert.match(src, /import\(['"]\.\.\/sentry\.server\.config['"]\)/)
        assert.match(src, /export\s+const\s+onRequestError\b/)
        assert.match(src, /captureRequestError/)
        assert.match(src, /import\(['"]@sentry\/nextjs['"]\)/)
    })

    it('should wire browser Sentry initialization through src/instrumentation-client.ts', () => {
        const src = read('src/instrumentation-client.ts')
        assert.match(src, /import\s+['"]\.\.\/sentry\.client\.config['"]/)
    })

    it('should safely parse NEXT_PUBLIC_SENTRY_DSN origin in middleware CSP without adding wildcard origins', () => {
        const src = read('src/lib/supabase/middleware.ts')
        assert.match(src, /process\.env\.NEXT_PUBLIC_SENTRY_DSN/)
        assert.match(src, /try\s*\{[\s\S]*new URL\([\s\S]*\.origin[\s\S]*\}\s*catch/)
        assert.match(src, /sentryOrigin/)
        assert.doesNotMatch(src, /['"]\*['"]/)
        assert.doesNotMatch(src, /https:\/\/\*(?!\.supabase\.co)/)
        assert.doesNotMatch(src, /wss:\/\/\*(?!\.supabase\.co)/)
        assert.doesNotMatch(src, /sentry\.io/)
    })

    it('should declare @sentry/nextjs, @playwright/test, and test:e2e script in package.json', () => {
        const pkg = JSON.parse(read('package.json')) as {
            scripts?: Record<string, string>
            dependencies?: Record<string, string>
            devDependencies?: Record<string, string>
        }
        assert.ok(pkg.dependencies?.['@sentry/nextjs'], 'Expected @sentry/nextjs in dependencies')
        assert.ok(pkg.devDependencies?.['@playwright/test'], 'Expected @playwright/test in devDependencies')
        assert.equal(pkg.scripts?.['test:e2e'], 'playwright test')
    })

    it('should configure Playwright baseURL and Chromium project in playwright.config.ts', () => {
        const src = read('playwright.config.ts')
        assert.match(src, /process\.env\.BASE_URL\s*\|\|\s*['"]http:\/\/localhost:3000['"]/)
        assert.match(src, /chromium/i)
    })

    it('should validate Sentry DSN strings strictly in parseValidSentryDsn', async () => {
        const { parseValidSentryDsn } = await import('../src/lib/observability/sentry-dsn.ts')

        assert.equal(
            parseValidSentryDsn('https://abc123@o12345.ingest.sentry.io/67890'),
            'https://abc123@o12345.ingest.sentry.io/67890',
        )
        assert.equal(
            parseValidSentryDsn('  https://abc123@o12345.ingest.us.sentry.io/450999  '),
            'https://abc123@o12345.ingest.us.sentry.io/450999',
        )
        assert.equal(parseValidSentryDsn(undefined), null)
        assert.equal(parseValidSentryDsn(null), null)
        assert.equal(parseValidSentryDsn(''), null)
        assert.equal(parseValidSentryDsn('   '), null)
        assert.equal(parseValidSentryDsn('"https://abc123@o12345.ingest.sentry.io/67890"'), null)
        assert.equal(parseValidSentryDsn("'https://abc123@o12345.ingest.sentry.io/67890'"), null)
        assert.equal(parseValidSentryDsn('https://o12345.ingest.sentry.io/67890'), null)
        assert.equal(parseValidSentryDsn('https://abc123@o12345.ingest.sentry.io/not-a-number'), null)
        assert.equal(parseValidSentryDsn('https://abc123@o12345.ingest.sentry.io/'), null)
        assert.equal(parseValidSentryDsn('https://abc123@*.ingest.sentry.io/67890'), null)
        assert.equal(parseValidSentryDsn('ftp://abc123@o12345.ingest.sentry.io/67890'), null)
        assert.equal(parseValidSentryDsn('not-a-dsn'), null)
    })

    it('should cover public smoke routes and env-gated authenticated checks in e2e/smoke.spec.ts', () => {
        const src = read('e2e/smoke.spec.ts')
        assert.match(src, /page\.goto\(['"]\/['"]\)/)
        assert.match(src, /page\.goto\(['"]\/login['"]\)/)
        assert.match(src, /\/api\/health/)
        assert.match(src, /\/rx\/verify\/INVALID/)
        assert.match(src, /process\.env\.E2E_EMAIL/)
        assert.match(src, /process\.env\.E2E_PASSWORD/)
        assert.match(src, /test\.skip\(/)
        assert.match(src, /\/dashboard/)
        assert.match(src, /\/encounters/)
        assert.match(src, /\/billing/)
    })
})
