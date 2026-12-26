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

    it('should register all 9 unique public info pages with complete metadata', () => {
        const expectedPaths = [
            '/privacy',
            '/terms',
            '/disclaimer',
            '/security',
            '/cookies',
            '/pricing',
            '/faq',
            '/guide',
            '/support',
        ]
        assert.equal(PUBLIC_INFO_PAGES.length, 9)
        assert.deepEqual(
            PUBLIC_INFO_PAGES.map(page => page.href),
            expectedPaths
        )
        assert.deepEqual([...PUBLIC_INFO_PATHS], expectedPaths)
        assert.equal(new Set(PUBLIC_INFO_PATHS).size, 9)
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

describe('shared public shell & auth footer links', () => {
    it('should provide semantic accessible PublicInfoShell using APP_LEGAL and PUBLIC_INFO_PAGES', () => {
        const shell = readRepoFile('src/components/public/PublicInfoShell.tsx')
        assert.match(shell, /<header[\s>]/)
        assert.match(shell, /<nav[\s>]/)
        assert.match(shell, /<main[\s>]/)
        assert.match(shell, /<article[\s>]/)
        assert.match(shell, /<footer[\s>]/)
        assert.match(shell, /aria-current=/)
        assert.match(shell, /scroll-mt-24/)
        assert.match(shell, /APP_LEGAL/)
        assert.match(shell, /PUBLIC_INFO_PAGES/)
    })

    it('should provide PublicLinksFooter iterating PUBLIC_INFO_PAGES with deterministic year', () => {
        const footer = readRepoFile('src/components/public/PublicLinksFooter.tsx')
        assert.match(footer, /PUBLIC_INFO_PAGES/)
        assert.match(footer, /APP_LEGAL/)
        assert.match(footer, /APP_BRAND/)
        assert.doesNotMatch(footer, /new Date\(\)\.getFullYear\(\)/)
        assert.match(footer, /APP_LEGAL\.effectiveDate/)
        assert.match(footer, /All rights reserved\./)
    })

    it('should wire PublicLinksFooter into login with scrollable min-h-screen layout', () => {
        const login = readRepoFile('src/app/login/page.tsx')
        assert.match(login, /PublicLinksFooter/)
        assert.match(login, /<PublicLinksFooter/)
        assert.match(login, /min-h-screen/)
        assert.doesNotMatch(login, /h-screen[^"]*overflow-hidden/)
    })

    it('should wire PublicLinksFooter into signup page', () => {
        const signup = readRepoFile('src/app/signup/page.tsx')
        assert.match(signup, /PublicLinksFooter/)
        assert.match(signup, /<PublicLinksFooter/)
        assert.match(signup, /min-h-screen/)
    })

    it('should support optional hrefs and ariaLabel props in PublicLinksFooter', () => {
        const footer = readRepoFile('src/components/public/PublicLinksFooter.tsx')
        assert.match(footer, /hrefs\?:\s*readonly string\[\]/)
        assert.match(footer, /ariaLabel\?:\s*string/)
        assert.match(footer, /PUBLIC_INFO_PAGES\.filter/)
    })

    it('should wire minimal legal PublicLinksFooter into admin login page', () => {
        const adminLogin = readRepoFile('src/components/admin/AdminLoginClient.tsx')
        assert.match(adminLogin, /PublicLinksFooter/)
        assert.match(adminLogin, /<PublicLinksFooter/)
        assert.match(adminLogin, /hrefs=\{/)
        for (const href of ['/privacy', '/terms', '/security', '/cookies']) {
            assert.ok(adminLogin.includes(`'${href}'`), `Expected admin login footer to include ${href}`)
        }
        for (const excluded of ['/pricing', '/faq', '/guide', '/disclaimer', '/support']) {
            assert.ok(!adminLogin.includes(`'${excluded}'`), `Expected admin login footer to exclude ${excluded}`)
        }
    })
})

describe('legal & governance public pages', () => {
    const legalPages = [
        { file: 'src/app/privacy/page.tsx', route: '/privacy' },
        { file: 'src/app/terms/page.tsx', route: '/terms' },
        { file: 'src/app/disclaimer/page.tsx', route: '/disclaimer' },
        { file: 'src/app/cookies/page.tsx', route: '/cookies' },
    ]

    for (const { file, route } of legalPages) {
        it(`should render ${route} using PublicInfoShell, APP_LEGAL, metadata, and no forbidden text`, () => {
            const content = readRepoFile(file)
            assert.match(content, /export const metadata/)
            assert.match(content, /PublicInfoShell/)
            assert.match(content, new RegExp(`currentPath="${route}"`))
            assert.match(content, /APP_LEGAL/)
            assert.doesNotMatch(content, /example\.com|TODO/i)
            assert.doesNotMatch(content, /auth_leaked_password_protection/)
        })
    }

    it('should cover Indian privacy laws and Grievance Officer on /privacy', () => {
        const privacy = readRepoFile('src/app/privacy/page.tsx')
        assert.match(privacy, /DPDP/)
        assert.match(privacy, /Information Technology Act/)
        assert.match(privacy, /Grievance/)
    })

    it('should cover Indian hospital obligations and jurisdiction on /terms', () => {
        const terms = readRepoFile('src/app/terms/page.tsx')
        assert.match(terms, /Clinical Establishments/)
        assert.match(terms, /India/)
    })

    it('should state non-medical-advice, emergency, and allergy limits on /disclaimer', () => {
        const disclaimer = readRepoFile('src/app/disclaimer/page.tsx')
        assert.match(disclaimer, /not medical advice/i)
        assert.match(disclaimer, /emergency/i)
        assert.match(disclaimer, /allergy/i)
    })

    it('should disclose Supabase auth cookies and no advertising cookies on /cookies', () => {
        const cookies = readRepoFile('src/app/cookies/page.tsx')
        assert.match(cookies, /Supabase/)
        assert.match(cookies, /advertising/i)
    })
})

describe('security, user guide, and support public pages', () => {
    const infoPages = [
        { file: 'src/app/security/page.tsx', route: '/security' },
        { file: 'src/app/guide/page.tsx', route: '/guide' },
        { file: 'src/app/support/page.tsx', route: '/support' },
    ]

    for (const { file, route } of infoPages) {
        it(`should render ${route} using PublicInfoShell, APP_LEGAL, metadata, and no forbidden text`, () => {
            const content = readRepoFile(file)
            assert.match(content, /export const metadata/)
            assert.match(content, /PublicInfoShell/)
            assert.match(content, new RegExp(`currentPath="${route}"`))
            assert.match(content, /APP_LEGAL/)
            assert.doesNotMatch(content, /example\.com|TODO/i)
            assert.doesNotMatch(content, /auth_leaked_password_protection/)
        })
    }

    it('should document RLS, signed URLs, audit logs, and honest DPA/BAA note on /security', () => {
        const security = readRepoFile('src/app/security/page.tsx')
        assert.match(security, /Row Level Security|RLS/)
        assert.match(security, /signed URLs/i)
        assert.match(security, /audit_logs/)
        assert.match(security, /DPA|BAA/)
        assert.doesNotMatch(security, /HIPAA certified/i)
    })

    it('should derive roles and specialties dynamically and cover core routes on /guide', () => {
        const guide = readRepoFile('src/app/guide/page.tsx')
        assert.match(guide, /CLINIC_ROLES/)
        assert.match(guide, /ROLE_LABELS/)
        assert.match(guide, /ALL_SPECIALTY_PACKS/)
        for (const route of ['/book', '/consent', '/rx/verify', '/portal', '/queue', '/encounters', '/billing']) {
            assert.ok(guide.includes(route), `Expected /guide to document ${route}`)
        }
    })

    it('should provide contact details, password reset, and grievance escalation on /support', () => {
        const support = readRepoFile('src/app/support/page.tsx')
        assert.match(support, /\/forgot-password/)
        assert.match(support, /Grievance|DPDP/)
        assert.match(support, /deletion/i)
    })
})
