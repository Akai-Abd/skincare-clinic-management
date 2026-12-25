import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { checkRateLimit } from '../src/lib/rate-limit.ts'

const root = resolve(import.meta.dirname, '..')
const readRepoFile = (rel: string) => readFileSync(resolve(root, rel), 'utf8')

function extractFunctionBlock(src: string, signatureStart: string): string {
    const start = src.indexOf(signatureStart)
    assert.notEqual(start, -1, `Could not find ${signatureStart}`)
    const nextExport = src.indexOf('\nexport ', start + 1)
    return nextExport === -1 ? src.slice(start) : src.slice(start, nextExport)
}

describe('Task 2: public coupon rate-limiting & patient portal error sanitization', () => {
    it('should import checkRateLimit and headers and define getCouponClientKey with anon fallback in subscriptions.ts', () => {
        const src = readRepoFile('src/actions/subscriptions.ts')
        assert.match(src, /import\s+\{\s*headers\s*\}\s+from\s+'next\/headers'/)
        assert.match(src, /import\s+\{\s*checkRateLimit\s*\}\s+from\s+'@\/lib\/rate-limit'/)
        assert.match(src, /async function getCouponClientKey\s*\(\s*\)\s*:\s*Promise<string>/)
        assert.match(src, /x-forwarded-for/)
        assert.match(src, /x-real-ip/)
        assert.match(src, /'anon'/)
    })

    it('should rate-limit validateCouponPublic (20 req / 60s) before getServiceSupabase()', () => {
        const src = readRepoFile('src/actions/subscriptions.ts')
        const fnBlock = extractFunctionBlock(src, 'export async function validateCouponPublic')

        const rlIndex = fnBlock.indexOf('checkRateLimit(')
        const serviceIdx = fnBlock.indexOf('getServiceSupabase(')
        assert.notEqual(rlIndex, -1, 'Expected checkRateLimit() call inside validateCouponPublic')
        assert.notEqual(serviceIdx, -1, 'Expected getServiceSupabase() call inside validateCouponPublic')
        assert.ok(rlIndex < serviceIdx, 'checkRateLimit() must run before getServiceSupabase()')

        assert.match(fnBlock, /checkRateLimit\s*\(\s*await\s+getCouponClientKey\s*\(\s*\)\s*,\s*20\s*,\s*60\s*\)/)
        assert.match(fnBlock, /if\s*\(\s*!rl\.allowed\s*\)/)
        assert.match(fnBlock, /\{\s*ok:\s*false,\s*error:\s*'Too many requests\. Please wait a minute\.'\s*\}/)
    })

    it('should enforce 20 requests per 60s on the fallback anon key via checkRateLimit', async () => {
        const key = `coupon-validate:anon-test-${Date.now()}`
        for (let i = 0; i < 20; i += 1) {
            const res = await checkRateLimit(key, 20, 60)
            assert.equal(res.allowed, true, `Request ${i + 1} should be allowed`)
        }
        const blocked = await checkRateLimit(key, 20, 60)
        assert.equal(blocked.allowed, false, '21st request should be rate-limited')
        assert.equal(blocked.remaining, 0)
    })

    it('should sanitize OTP and RPC linking errors in PatientPortalClient.tsx', () => {
        const src = readRepoFile('src/components/portal/PatientPortalClient.tsx')

        assert.doesNotMatch(src, /toast\.error\s*\(\s*error\.message\s*\)/)
        assert.match(
            src,
            /toast\.error\s*\(\s*'Could not send sign-in link\. Please check your email and try again shortly\.'\s*\)/,
        )

        assert.doesNotMatch(src, /console\.error\s*\(\s*'Error linking patient portal records:'\s*,\s*linkRes\.error\s*\)/)
        assert.doesNotMatch(src, /console\.error\([^)]*linkRes\.error\s*\)/)
        assert.match(src, /linkRes\.error\.code/)
    })
})
