import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { APP_LEGAL } from '../src/lib/brand.ts'
import {
    PUBLIC_INFO_PAGES,
    PUBLIC_INFO_PATHS,
    isPublicInfoPath,
} from '../src/lib/public-pages.ts'

const root = resolve(import.meta.dirname, '..')
const readRepoFile = (rel: string) => readFileSync(resolve(root, rel), 'utf8')

describe('public legal & info metadata', () => {
    it('should define operator, contact, grievance, and India jurisdiction in APP_LEGAL', () => {
        assert.equal(APP_LEGAL.operatorName, 'Abdurrahman')
        assert.equal(APP_LEGAL.contactEmail, '313.abdurrahman@gmail.com')
        assert.equal(APP_LEGAL.grievanceOfficerName, 'Abdurrahman')
        assert.equal(APP_LEGAL.grievanceOfficerEmail, '313.abdurrahman@gmail.com')
        assert.equal(APP_LEGAL.jurisdiction, 'India')
        assert.equal(APP_LEGAL.effectiveDate, '2026-12-23')
        assert.equal(APP_LEGAL.version, '1.0')
    })

    it('should register all 7 unique public info pages with complete metadata', () => {
        const expectedPaths = [
            '/privacy',
            '/terms',
            '/disclaimer',
            '/security',
            '/cookies',
            '/guide',
            '/support',
        ]
        assert.equal(PUBLIC_INFO_PAGES.length, 7)
        assert.deepEqual(
            PUBLIC_INFO_PAGES.map(page => page.href),
            expectedPaths
        )
        assert.deepEqual([...PUBLIC_INFO_PATHS], expectedPaths)
        assert.equal(new Set(PUBLIC_INFO_PATHS).size, 7)
        for (const page of PUBLIC_INFO_PAGES) {
            assert.ok(page.label.length > 0, `Missing label for ${page.href}`)
            assert.ok(page.shortLabel.length > 0, `Missing shortLabel for ${page.href}`)
            assert.ok(page.description.length > 0, `Missing description for ${page.href}`)
            assert.ok(['legal', 'trust', 'docs'].includes(page.category))
        }
    })

    it('should match exact public info paths and nested routes without prefix collisions', () => {
        for (const href of PUBLIC_INFO_PATHS) {
            assert.equal(isPublicInfoPath(href), true, `Expected ${href} to match`)
            assert.equal(isPublicInfoPath(`${href}/v1`), true, `Expected ${href}/v1 to match`)
        }
        for (const nonMatch of ['/dashboard', '/privacy-admin', '/guides', '/terms2', '/login']) {
            assert.equal(isPublicInfoPath(nonMatch), false, `Expected ${nonMatch} not to match`)
        }
    })

    it('should allowlist PUBLIC_INFO_PATHS in middleware', () => {
        const middleware = readRepoFile('src/lib/supabase/middleware.ts')
        assert.match(middleware, /import\s*\{[^}]*PUBLIC_INFO_PATHS[^}]*\}\s*from\s*['"]@\/lib\/public-pages['"]/)
        assert.match(middleware, /\.\.\.PUBLIC_INFO_PATHS/)
    })
})
