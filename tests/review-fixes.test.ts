import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { SupabaseClient } from '@supabase/supabase-js'
import { checkClinicWriteAllowed } from '../src/lib/licensing/write-guard.ts'

const root = resolve(import.meta.dirname, '..')
const readRepoFile = (rel: string) => readFileSync(resolve(root, rel), 'utf8')

const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
        if (specifier === './brand' && context.parentURL?.endsWith('/src/lib/utils.ts')) {
            return {
                shortCircuit: true,
                url: pathToFileURL(resolve(root, 'src/lib/brand.ts')).href,
            }
        }
        if (specifier === 'next/headers') {
            return {
                shortCircuit: true,
                url: pathToFileURL(resolve(root, 'node_modules/next/headers.js')).href,
            }
        }
        return nextResolve(specifier, context)
    },
})
const { formatDateInTimeZone } = await import('../src/lib/utils.ts')
const { buildClientRateLimitKeyFromHeaders } = await import('../src/lib/http/client-key.ts')
hooks.deregister()

function captureConsoleErrors(fn: () => Promise<void> | void): Promise<string[]> {
    const logged: string[] = []
    const orig = console.error
    console.error = (...args: unknown[]) => {
        logged.push(args.map(String).join(' '))
    }
    return Promise.resolve()
        .then(fn)
        .finally(() => {
            console.error = orig
        })
        .then(() => logged)
}

function createAllowMockSupabase(): SupabaseClient {
    return {
        from() {
            return {
                select() {
                    return {
                        eq() {
                            return {
                                maybeSingle: async () => ({ data: null, error: null }),
                            }
                        },
                    }
                },
            }
        },
    } as unknown as SupabaseClient
}

async function withEnv(
    overrides: Record<string, string | undefined>,
    fn: () => Promise<void> | void,
) {
    const prev: Record<string, string | undefined> = {}
    for (const key of Object.keys(overrides)) {
        prev[key] = process.env[key]
        if (overrides[key] === undefined) delete process.env[key]
        else process.env[key] = overrides[key]
    }
    try {
        await fn()
    } finally {
        for (const key of Object.keys(overrides)) {
            if (prev[key] === undefined) delete process.env[key]
            else process.env[key] = prev[key]
        }
    }
}

describe('review fixes: enforcement, caching, logging, and bounds', () => {
    it('logs a structured error when SUPABASE_SERVICE_ROLE_KEY is missing during write checks', async () => {
        await withEnv(
            {
                NEXT_PUBLIC_SUPABASE_URL: 'https://clinic.example.supabase.co',
                SUPABASE_SERVICE_ROLE_KEY: undefined,
            },
            async () => {
                const logged = await captureConsoleErrors(async () => {
                    const res = await checkClinicWriteAllowed(
                        createAllowMockSupabase(),
                        '11111111-1111-4111-8111-111111111111',
                        '2026-12-25T10:00:00.000Z',
                    )
                    assert.deepEqual(res, { allowed: true })
                })

                const events = logged.map((line) => JSON.parse(line) as Record<string, unknown>)
                assert.ok(
                    events.some(
                        (e) =>
                            e.level === 'error' &&
                            e.event === 'subscription_write_check_missing_service_role' &&
                            e.code === 'MISSING_SERVICE_ROLE_KEY',
                    ),
                    `Expected missing service role log event, got: ${JSON.stringify(events)}`,
                )
            },
        )
    })

    it('guards inviteTeamMember, updateClinicSettings, uploadClinicLogo, and deleteTreatmentPhoto while preserving staff offboarding', () => {
        const team = readRepoFile('src/actions/team.ts')
        const inviteBlock = team.slice(
            team.indexOf('export async function inviteTeamMember'),
            team.indexOf('export async function updateMemberRole'),
        )
        const updateRoleBlock = team.slice(
            team.indexOf('export async function updateMemberRole'),
            team.indexOf('export async function revokeInvitation'),
        )
        const revokeBlock = team.slice(team.indexOf('export async function revokeInvitation'))
        assert.match(inviteBlock, /requireClinicWriteContext\('staff:manage'\)/)
        assert.match(updateRoleBlock, /requireClinicContext\('staff:manage'\)/)
        assert.match(revokeBlock, /requireClinicContext\('staff:manage'\)/)

        const clinic = readRepoFile('src/actions/clinic.ts')
        const updateSettingsBlock = clinic.slice(
            clinic.indexOf('export async function updateClinicSettings'),
            clinic.indexOf('export async function getActiveClinicSettings'),
        )
        assert.match(updateSettingsBlock, /requireClinicWriteContext\('clinic:manage'\)/)

        const storage = readRepoFile('src/actions/storage.ts')
        assert.match(storage, /requireClinicWriteContext\('clinic:manage'\)/)

        const resultsActions = readRepoFile('src/app/(dashboard)/results/actions.ts')
        assert.match(resultsActions, /requireClinicWriteContext\('treatments:write'\)/)
        assert.doesNotMatch(resultsActions, /\bconsole\.error\(/)
    })

    it('bounds dashboard allAppointments to today and formats patient created_at in clinic timezone', () => {
        const dashboard = readRepoFile('src/app/(dashboard)/dashboard/page.tsx')
        assert.match(
            dashboard,
            /from\('appointments'\)\.select\('appointment_date'\)[^\n]*\.lte\('appointment_date',\s*formattedToday\)[^\n]*\.limit\(1000\)/,
        )
        assert.match(dashboard, /formatDateInTimeZone\(parseISO\(p\.created_at\),\s*tz\)/)
        // Verify UTC-to-IST boundary crosses into April 1 rather than staying in March
        assert.equal(formatDateInTimeZone(new Date('2026-03-31T19:00:00.000Z'), 'Asia/Kolkata'), '2026-04-01')
    })

    it('orders cron reminder queries deterministically and imports shared GRACE_PERIOD_DAYS', () => {
        const route = readRepoFile('src/app/api/cron/reminders/route.ts')
        assert.match(
            route,
            /from\('follow_up_recalls'\)[\s\S]*?\.order\('due_date',\s*\{\s*ascending:\s*true\s*\}\)[\s\S]*?\.order\('id',\s*\{\s*ascending:\s*true\s*\}\)[\s\S]*?\.limit\(MAX_ROWS_PER_RUN\)/,
        )
        assert.match(
            route,
            /from\('appointments'\)[\s\S]*?\.order\('appointment_date',\s*\{\s*ascending:\s*true\s*\}\)[\s\S]*?\.order\('id',\s*\{\s*ascending:\s*true\s*\}\)[\s\S]*?\.limit\(MAX_ROWS_PER_RUN\)/,
        )
        assert.doesNotMatch(route, /const\s+GRACE_PERIOD_DAYS\s*=\s*7/)
        assert.match(route, /import\s+\{\s*GRACE_PERIOD_DAYS\s*\}\s+from\s+'@\/lib\/licensing\/subscription-policy'/)
    })

    it('logs failed orphan signature deletions in public-flows.ts', () => {
        const publicFlows = readRepoFile('src/actions/public-flows.ts')
        const removeMatches = publicFlows.match(/\.remove\(\[storagePath\]\)/g) ?? []
        assert.equal(removeMatches.length, 2)
        assert.match(publicFlows, /public_consent_signature_cleanup_failed/)
    })

    it('caches shared service-role client and invalidates cache on same-length key rotation', async () => {
        const { getServiceRoleSupabaseClient } = await import('../src/lib/supabase/service.ts')

        await withEnv(
            { NEXT_PUBLIC_SUPABASE_URL: undefined, SUPABASE_SERVICE_ROLE_KEY: undefined },
            () => {
                assert.equal(getServiceRoleSupabaseClient(), null)
            },
        )

        const keyA = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.AAAAAAAAAAAAAAAAAAAA.sig1'
        const keyB = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.BBBBBBBBBBBBBBBBBBBB.sig2'
        assert.equal(keyA.length, keyB.length)

        let clientA1: unknown
        let clientA2: unknown
        let clientB: unknown

        await withEnv(
            {
                NEXT_PUBLIC_SUPABASE_URL: 'https://proj-a.supabase.co',
                SUPABASE_SERVICE_ROLE_KEY: keyA,
            },
            () => {
                clientA1 = getServiceRoleSupabaseClient()
                clientA2 = getServiceRoleSupabaseClient()
            },
        )
        await withEnv(
            {
                NEXT_PUBLIC_SUPABASE_URL: 'https://proj-a.supabase.co',
                SUPABASE_SERVICE_ROLE_KEY: keyB,
            },
            () => {
                clientB = getServiceRoleSupabaseClient()
            },
        )

        assert.ok(clientA1)
        assert.equal(clientA1, clientA2, 'Same URL and key must reuse cached client')
        assert.notEqual(clientA1, clientB, 'Rotating to a different key of equal length must create a new client')
    })

    it('extracts client rate-limit keys cleanly from proxy headers and logs error codes as JSON', async () => {
        assert.equal(
            buildClientRateLimitKeyFromHeaders(
                'coupon-validate',
                new Headers({ 'x-forwarded-for': ' 203.0.113.10 , 10.0.0.1 ' }),
            ),
            'coupon-validate:203.0.113.10',
        )
        assert.equal(
            buildClientRateLimitKeyFromHeaders(
                'public-book',
                new Headers({ 'x-real-ip': ' 198.51.100.7 ' }),
            ),
            'public-book:198.51.100.7',
        )
        assert.equal(
            buildClientRateLimitKeyFromHeaders('coupon-validate', new Headers()),
            'coupon-validate:anon',
        )

        const { logActionErrorCode } = await import('../src/lib/observability/action-log.ts')
        const logged = await captureConsoleErrors(() => {
            logActionErrorCode('sample_code_event', '23505')
            logActionErrorCode('sample_null_event', undefined)
        })
        assert.deepEqual(JSON.parse(logged[0]), {
            level: 'error',
            event: 'sample_code_event',
            code: '23505',
        })
        assert.deepEqual(JSON.parse(logged[1]), {
            level: 'error',
            event: 'sample_null_event',
            code: null,
        })
    })

    it('emits structured JSON logs in PatientPortalClient when portal linking fails', () => {
        const portal = readRepoFile('src/components/portal/PatientPortalClient.tsx')
        assert.match(portal, /patient_portal_link_failed/)
        assert.match(portal, /JSON\.stringify\(\{/)
    })
})
