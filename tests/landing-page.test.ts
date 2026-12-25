import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { ALL_SPECIALTY_PACKS } from '../src/lib/specialties/registry.ts'
import { CLINIC_ROLES, ROLE_LABELS, ROLE_PERMISSIONS, PERMISSION_KEYS } from '../src/lib/auth/permissions.ts'
import { SUPPORTED_CURRENCIES } from '../src/lib/brand.ts'
import {
    CORE_WORKFLOWS,
    PATIENT_FLOW_STEPS,
    SECURITY_PILLARS,
    TRUST_METRICS,
    WIDGET_LABELS,
    getRoleSummaries,
    getSerializedSpecialtySummaries,
} from '../src/lib/landing-data.ts'

const root = resolve(import.meta.dirname, '..')
const readRepoFile = (rel: string) => readFileSync(resolve(root, rel), 'utf8')

function assertNoForbiddenCopy(text: string, source: string) {
    assert.doesNotMatch(text, /HIPAA certified/i, `${source} must not claim HIPAA certified`)
    assert.doesNotMatch(
        text,
        /100%\s*DPDP compliant/i,
        `${source} must not claim 100% DPDP compliant`
    )
    assert.doesNotMatch(
        text,
        /auth_leaked_password_protection/,
        `${source} must not mention auth_leaked_password_protection`
    )
    assert.doesNotMatch(text, /\bTODO\b|example\.com/i, `${source} must not contain placeholders`)
}

function assertHospitalTerminology(text: string, source: string) {
    // Allow route parameter tokens like [clinicSlug]
    const scrubbed = text.replace(/\[clinicSlug\]/g, '')
    assert.doesNotMatch(
        scrubbed,
        /\bclinic(?:s)?\b/i,
        `${source} should use "hospital" instead of "clinic"`
    )
}

describe('middleware root route allowlist', () => {
    it('should allow exact "/" publicly without widening prefix matching', () => {
        const middleware = readRepoFile('src/lib/supabase/middleware.ts')
        assert.match(middleware, /pathname === ['"]\/['"]/)
        assert.doesNotMatch(middleware, /pathname\.startsWith\(['"]\/['"]\)/)
        // Ensure '/' is not placed directly in publicPaths array where `${path}/` becomes '//'
        const publicPathsBlock = middleware.match(/const paths = \[([\s\S]*?)\]/)
        assert.ok(publicPathsBlock, 'Expected publicPaths array in middleware.ts')
        assert.doesNotMatch(publicPathsBlock[1], /['"]\/['"]\s*,/)
    })
})

describe('landing data module', () => {
    it('should serialize all 20 specialty packs with unique keys, tiers, and readable widget labels', () => {
        const summaries = getSerializedSpecialtySummaries()
        assert.equal(summaries.length, ALL_SPECIALTY_PACKS.length)
        assert.equal(summaries.length, 20)
        assert.equal(new Set(summaries.map(item => item.key)).size, 20)

        for (const pack of ALL_SPECIALTY_PACKS) {
            const summary = summaries.find(item => item.key === pack.key)
            assert.ok(summary, `Missing summary for specialty ${pack.key}`)
            assert.ok(summary.shortLabel.length > 0)
            assert.ok(summary.description.length > 0)
            assert.ok(summary.tier === 'primary' || summary.tier === 'specialist')
            assert.equal(summary.widgetLabels.length, pack.widgetKeys.length)
            for (const widgetKey of pack.widgetKeys) {
                const label = WIDGET_LABELS[widgetKey]
                assert.ok(label && !label.includes('_'), `Missing readable label for ${widgetKey}`)
            }
        }
        assert.ok(
            summaries.some(item => item.widgetLabels.length === 0),
            'Expected at least one pack without interactive widgets for filter differentiation'
        )
        assert.ok(
            summaries.some(item => item.widgetLabels.length > 0),
            'Expected packs with interactive widgets for filter differentiation'
        )
    })

    it('should derive all 9 roles with exact permission counts and readable domains', () => {
        const roles = getRoleSummaries()
        assert.equal(roles.length, CLINIC_ROLES.length)
        assert.equal(roles.length, 9)

        for (const roleKey of CLINIC_ROLES) {
            const entry = roles.find(item => item.role === roleKey)
            assert.ok(entry, `Missing summary for role ${roleKey}`)
            assert.equal(entry.label, ROLE_LABELS[roleKey])
            assert.equal(entry.permissionCount, ROLE_PERMISSIONS[roleKey].size)
            assert.equal(entry.totalPermissions, PERMISSION_KEYS.length)
            assert.ok(entry.summary.length > 0)
            assert.ok(entry.domains.length > 0)
            assertNoForbiddenCopy(entry.summary, `role ${roleKey}`)
            assertHospitalTerminology(entry.summary, `role ${roleKey}`)
        }
    })

    it('should derive accurate trust metrics from registries', () => {
        const values = TRUST_METRICS.map(metric => metric.value)
        assert.ok(values.includes(String(ALL_SPECIALTY_PACKS.length)))
        assert.ok(values.includes(String(CLINIC_ROLES.length)))
        assert.ok(values.includes(String(PERMISSION_KEYS.length)))
        assert.ok(values.includes('55'))
        assert.ok(values.includes(String(SUPPORTED_CURRENCIES.length)))
    })

    it('should expose real routes and honest hospital-focused copy across workflows, flows, and security', () => {
        const workflowRoutes = CORE_WORKFLOWS.map(item => item.route)
        for (const route of ['/queue', '/encounters', '/billing', '/analytics']) {
            assert.ok(workflowRoutes.includes(route), `Expected workflow route ${route}`)
        }

        const flowRoutes = PATIENT_FLOW_STEPS.map(item => item.routeLabel)
        for (const route of ['/book/[clinicSlug]', '/consent/[token]', '/rx/verify/[code]', '/portal']) {
            assert.ok(flowRoutes.includes(route), `Expected patient flow route ${route}`)
        }

        for (const item of CORE_WORKFLOWS) {
            assertNoForbiddenCopy(`${item.title} ${item.description} ${item.highlights.join(' ')}`, item.id)
            assertHospitalTerminology(`${item.title} ${item.description} ${item.highlights.join(' ')}`, item.id)
        }
        for (const step of PATIENT_FLOW_STEPS) {
            assertNoForbiddenCopy(`${step.title} ${step.description}`, step.step)
            assertHospitalTerminology(`${step.title} ${step.description}`, step.step)
        }
        for (const pillar of SECURITY_PILLARS) {
            assertNoForbiddenCopy(`${pillar.title} ${pillar.description}`, pillar.title)
            assertHospitalTerminology(`${pillar.title} ${pillar.description}`, pillar.title)
        }
    })
})

describe('interactive landing UI islands', () => {
    it('should provide accessible LandingNavbar with theme toggle and auth links', () => {
        const navbar = readRepoFile('src/components/landing/LandingNavbar.tsx')
        assert.match(navbar, /'use client'/)
        assert.match(navbar, /<header[\s>]/)
        assert.match(navbar, /aria-label=/)
        assert.match(navbar, /ModeToggle/)
        assert.match(navbar, /href="\/login"/)
        assert.match(navbar, /href="\/signup"/)
        assert.match(navbar, /#features/)
        assert.match(navbar, /#specialties/)
        assert.match(navbar, /#workflows/)
        assert.match(navbar, /#security/)
        assert.doesNotMatch(navbar, /from-teal-500 to-blue-600[^>]*text-white/)
        assertNoForbiddenCopy(navbar, 'LandingNavbar.tsx')
    })

    it('should provide accessible zero-PHI HeroPreview with 3-tab switcher', () => {
        const preview = readRepoFile('src/components/landing/HeroPreview.tsx')
        assert.match(preview, /'use client'/)
        assert.match(preview, /role="tablist"/)
        assert.match(preview, /role="tab"/)
        assert.match(preview, /aria-selected=/)
        assert.match(preview, /role="tabpanel"/)
        assert.match(preview, /tabRefs\.current\[nextIndex\]\?\.focus\(\)/)
        assert.match(preview, /OP Queue/)
        assert.match(preview, /SOAP Encounter/)
        assert.match(preview, /Safety Check/)
        assert.match(preview, /illustrative/i)
        assert.match(preview, /zero patient data/i)
        assert.doesNotMatch(preview, /from-teal-500 to-blue-600[^>]*text-white/)
        assertNoForbiddenCopy(preview, 'HeroPreview.tsx')
    })

    it('should provide filterable SpecialtyShowcase with aria-pressed filter buttons', () => {
        const showcase = readRepoFile('src/components/landing/SpecialtyShowcase.tsx')
        assert.match(showcase, /'use client'/)
        assert.match(showcase, /id="specialties"/)
        assert.match(showcase, /aria-pressed=/)
        assert.match(showcase, /Primary & Core/)
        assert.match(showcase, /Specialist & Custom/)
        assert.match(showcase, /With Interactive Widgets/)
        assertNoForbiddenCopy(showcase, 'SpecialtyShowcase.tsx')
    })

    it('should provide interactive RoleSecuritySection with 9-role selector and /security link', () => {
        const section = readRepoFile('src/components/landing/RoleSecuritySection.tsx')
        assert.match(section, /'use client'/)
        assert.match(section, /id="security"/)
        assert.match(section, /aria-pressed=/)
        assert.match(section, /permissionCount/)
        assert.match(section, /totalPermissions/)
        assert.match(section, /href="\/security"/)
        assert.doesNotMatch(section, /from-teal-500 to-blue-600[^>]*text-white/)
        assertNoForbiddenCopy(section, 'RoleSecuritySection.tsx')
    })
})

describe('server landing sections and root page wiring', () => {
    it('should provide server-rendered LandingSections with core CTAs and no client directive', () => {
        const sections = readRepoFile('src/components/landing/LandingSections.tsx')
        assert.doesNotMatch(sections, /^['"]use client['"]/m)
        assert.match(sections, /export function HeroSection/)
        assert.match(sections, /export function TrustStrip/)
        assert.match(sections, /export function WorkflowBento/)
        assert.match(sections, /export function PatientFlowsSection/)
        assert.match(sections, /export function FinalCtaBand/)
        assert.match(sections, /href="\/signup"/)
        assert.match(sections, /href="\/login"/)
        assert.match(sections, /href="\/guide"/)
        assert.match(sections, /href="\/portal"/)
        assert.match(sections, /href="\/support"/)
        assert.doesNotMatch(sections, /from-teal-500 to-blue-600[^>]*text-white/)
        assertNoForbiddenCopy(sections, 'LandingSections.tsx')
    })

    it('should configure src/app/page.tsx with indexing metadata, safe auth redirect, and dark footer', () => {
        const page = readRepoFile('src/app/page.tsx')
        assert.match(page, /export const dynamic = ['"]force-dynamic['"]/)
        assert.match(page, /export const metadata/)
        assert.match(page, /index:\s*true/)
        assert.match(page, /follow:\s*true/)
        assert.match(page, /openGraph/)
        assert.match(page, /NEXT_PUBLIC_SUPABASE_URL/)
        assert.match(page, /NEXT_PUBLIC_SUPABASE_ANON_KEY/)
        assert.match(page, /getAuthUser/)
        assert.match(page, /getPostLoginRoute/)
        // Keep redirect() outside try/catch so NEXT_REDIRECT is never swallowed
        const redirectCall = page.match(/if\s*\(\s*redirectTarget\s*\)\s*redirect\(redirectTarget\)/)
        assert.ok(redirectCall, 'Expected redirect(redirectTarget) after resolveAuthenticatedRedirect()')
        for (const component of [
            'LandingNavbar',
            'HeroSection',
            'TrustStrip',
            'SpecialtyShowcase',
            'WorkflowBento',
            'PatientFlowsSection',
            'RoleSecuritySection',
            'FinalCtaBand',
            'PublicLinksFooter',
        ]) {
            assert.match(page, new RegExp(component), `Expected src/app/page.tsx to render ${component}`)
        }
        assert.match(page, /<div[^>]*bg-\[#05080f\][^>]*>[\s\S]*PublicLinksFooter/)
        assert.doesNotMatch(page, /<footer[\s>]/, 'PublicLinksFooter already renders its own <footer>')
        assertNoForbiddenCopy(page, 'src/app/page.tsx')
    })
})
