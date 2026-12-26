import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const readRepoFile = (rel: string) => readFileSync(resolve(root, rel), 'utf8')

describe('mobile viewport, shell, and global styles', () => {
    it('should configure viewportFit cover in root layout', () => {
        const layout = readRepoFile('src/app/layout.tsx')
        assert.match(layout, /width:\s*['"]device-width['"]/)
        assert.match(layout, /initialScale:\s*1/)
        assert.match(layout, /viewportFit:\s*['"]cover['"]/)
    })

    it('should mount SpeedInsights only on Vercel so local builds avoid /login MIME errors', () => {
        const layout = readRepoFile('src/app/layout.tsx')
        assert.match(layout, /process\.env\.VERCEL\s*===\s*['"]1['"]\s*&&\s*<SpeedInsights\s*\/>/)
    })

    it('should prevent horizontal overflow without breaking sticky and define mobile calendar CSS', () => {
        const css = readRepoFile('src/app/globals.css')
        assert.match(css, /overflow-x:\s*clip/)
        assert.match(css, /@media\s*\(max-width:\s*767px\)/)
        assert.match(css, /\.rbc-toolbar/)
        assert.match(css, /\.rbc-agenda-view/)
        assert.match(css, /font-size:\s*16px/)
        assert.match(css, /@media print/)
    })

    it('should use dvh height and responsive padding on dashboard shell', () => {
        const layout = readRepoFile('src/app/(dashboard)/layout.tsx')
        assert.match(layout, /h-dvh/)
        assert.match(layout, /min-w-0/)
        assert.match(layout, /p-3/)
        assert.match(layout, /md:p-6/)
    })

    it('should provide expandable mobile search in Header and hospital switcher in MobileSidebar', () => {
        const header = readRepoFile('src/components/app/Header.tsx')
        assert.match(header, /mobileSearchOpen/)
        assert.match(header, /aria-label="Open search"/)
        assert.match(header, /memberships=\{memberships\}/)

        const mobileSidebar = readRepoFile('src/components/app/MobileSidebar.tsx')
        assert.match(mobileSidebar, /w-\[min\(86vw,320px\)\]/)
        assert.match(mobileSidebar, /switchActiveClinic/)
        assert.match(mobileSidebar, /Active Hospital/)
    })

    it('should anchor notification dropdown within mobile viewports', () => {
        const dropdown = readRepoFile('src/components/app/NotificationDropdown.tsx')
        assert.match(dropdown, /fixed inset-x-3/)
        assert.match(dropdown, /sm:w-80/)
    })
})

describe('responsive UI primitives', () => {
    it('should allow horizontal scrolling in TabsList and prevent trigger shrinking', () => {
        const tabs = readRepoFile('src/components/ui/tabs.tsx')
        assert.match(tabs, /max-w-full/)
        assert.match(tabs, /overflow-x-auto/)
        assert.match(tabs, /shrink-0/)
    })

    it('should bound DialogContent height to dynamic viewport with scrolling', () => {
        const dialog = readRepoFile('src/components/ui/dialog.tsx')
        assert.match(dialog, /max-h-\[calc\(100dvh-2rem\)\]/)
        assert.match(dialog, /overflow-y-auto/)
    })

    it('should bound SheetContent side width and apply safe-area insets', () => {
        const sheet = readRepoFile('src/components/ui/sheet.tsx')
        assert.match(sheet, /w-\[min\(86vw,24rem\)\]/)
        assert.match(sheet, /env\(safe-area-inset-bottom\)/)
        assert.match(sheet, /env\(safe-area-inset-top\)/)
    })
})

describe('adaptive clinical, billing, and print views', () => {
    it('should default CalendarView to Agenda on mobile viewports', () => {
        const calendar = readRepoFile('src/components/appointments/CalendarView.tsx')
        assert.match(calendar, /max-width:\s*767px/)
        assert.match(calendar, /useSyncExternalStore/)
        assert.match(calendar, /Views\.AGENDA/)
        assert.match(calendar, /onView=\{setSelectedView\}/)
    })

    it('should size SignaturePad responsively without hardcoded inline pixel width', () => {
        const pad = readRepoFile('src/components/consent-forms/SignaturePad.tsx')
        assert.doesNotMatch(pad, /canvas\.style\.width\s*=/)
        assert.match(pad, /ResizeObserver/)
        assert.match(pad, /scaleX/)
        assert.match(pad, /scaleY/)
        assert.match(pad, /touchAction:\s*['"]none['"]/)
    })

    it('should not force multi-column spans on mobile in billing page', () => {
        const billing = readRepoFile('src/app/(dashboard)/billing/page.tsx')
        assert.doesNotMatch(billing, /className="col-span-4"/)
        assert.doesNotMatch(billing, /className="col-span-3"/)
        assert.match(billing, /lg:col-span-4/)
        assert.match(billing, /lg:col-span-3/)
    })

    it('should wrap table wrappers with overflow-x-auto and keep print templates mobile-safe', () => {
        const printInvoice = readRepoFile('src/components/billing/InvoicePrintTemplate.tsx')
        assert.match(printInvoice, /overflow-x-auto/)
        assert.match(printInvoice, /@media print/)

        const printRx = readRepoFile('src/components/prescriptions/PrescriptionPrintTemplate.tsx')
        assert.match(printRx, /overflow-x-auto/)
        assert.match(printRx, /@media print/)

        const consentForms = readRepoFile('src/components/consent-forms/ConsentFormsTable.tsx')
        assert.match(consentForms, /overflow-x-auto/)
        assert.match(consentForms, /w-full sm:w-\[140px\]/)

        const patientConsents = readRepoFile('src/components/patients/PatientConsentForms.tsx')
        assert.match(patientConsents, /sm:opacity-0 sm:group-hover:opacity-100/)
    })

    it('should provide a Back to Home link on login, signup, and portal pages', () => {
        const login = readRepoFile('src/app/login/page.tsx')
        assert.match(login, /href="\/"/)
        assert.match(login, /Back to Home/)

        const signup = readRepoFile('src/app/signup/page.tsx')
        assert.match(signup, /href="\/"/)
        assert.match(signup, /Back to Home/)

        const portal = readRepoFile('src/components/portal/PatientPortalClient.tsx')
        assert.match(portal, /href="\/"/)
        assert.match(portal, /Back to Home/)
        assert.match(portal, /dark:hover:text-teal-300/)
        assert.equal((portal.match(/\{backHomeLink\}/g) ?? []).length, 2)
    })
})

describe('landing page mobile responsiveness', () => {
    it('should use overflow-x-clip and safe-area footer padding on root landing page', () => {
        const page = readRepoFile('src/app/page.tsx')
        assert.match(page, /overflow-x-clip/)
        assert.doesNotMatch(page, /overflow-x-hidden/)
        assert.match(page, /env\(safe-area-inset-bottom\)/)
    })

    it('should switch LandingNavbar to drawer below lg and allow scrolling in landscape mobile', () => {
        const navbar = readRepoFile('src/components/landing/LandingNavbar.tsx')
        assert.match(navbar, /hidden[\s\S]*?lg:flex/)
        assert.match(navbar, /lg:hidden/)
        assert.doesNotMatch(navbar, /md:flex|md:hidden/)
        assert.match(navbar, /overflow-y-auto/)
        assert.match(navbar, /env\(safe-area-inset-bottom\)/)
        assert.match(navbar, /min-h-11/)
    })

    it('should keep HeroPreview tabs readable on narrow screens and PricingSection coupon form stacked on mobile', () => {
        const preview = readRepoFile('src/components/landing/HeroPreview.tsx')
        assert.match(preview, /flex-col[\s\S]*?sm:flex-row/)
        assert.match(preview, /min-h-\[50px\]/)
        assert.match(preview, /min-w-0 flex-1/)

        const pricing = readRepoFile('src/components/landing/PricingSection.tsx')
        assert.match(pricing, /grid w-full grid-cols-4/)
        assert.match(pricing, /flex flex-col items-stretch gap-2 sm:flex-row/)
        assert.match(pricing, /text-base uppercase placeholder:normal-case sm:h-10 sm:text-sm/)
    })

    it('should balance TrustStrip and PatientFlowsSection grids and prevent footer orphan separators on mobile', () => {
        const sections = readRepoFile('src/components/landing/LandingSections.tsx')
        assert.match(sections, /grid-cols-2[\s\S]*?md:grid-cols-3[\s\S]*?lg:grid-cols-5/)
        assert.match(sections, /last:col-span-2[\s\S]*?lg:last:col-span-1/)
        assert.match(sections, /flex flex-col gap-2\.5 pt-1 sm:flex-row/)

        const showcase = readRepoFile('src/components/landing/SpecialtyShowcase.tsx')
        assert.match(showcase, /grid-cols-1[\s\S]*?sm:grid-cols-2[\s\S]*?md:grid-cols-3[\s\S]*?lg:grid-cols-4/)

        const footer = readRepoFile('src/components/public/PublicLinksFooter.tsx')
        assert.match(footer, /hidden text-gray-700 sm:inline/)
        assert.match(footer, /min-h-8/)
    })

    it('should keep /pricing shell parity with / and guard dialog header and inline icons on narrow screens', () => {
        const pricingPage = readRepoFile('src/app/pricing/page.tsx')
        assert.match(pricingPage, /overflow-x-clip/)
        assert.doesNotMatch(pricingPage, /overflow-x-hidden/)
        assert.match(pricingPage, /env\(safe-area-inset-bottom\)/)

        const pricingSection = readRepoFile('src/components/landing/PricingSection.tsx')
        assert.match(pricingSection, /<DialogHeader className="pr-8">/)

        const preview = readRepoFile('src/components/landing/HeroPreview.tsx')
        assert.match(preview, /<Sparkles className="[^"]*\bshrink-0\b[^"]*"/)
        assert.match(preview, /<CheckCircle2 className="[^"]*\bshrink-0\b[^"]*"/)

        const roleSection = readRepoFile('src/components/landing/RoleSecuritySection.tsx')
        assert.match(roleSection, /<CheckCircle2\b[^>]*\bshrink-0\b/)
    })
})
