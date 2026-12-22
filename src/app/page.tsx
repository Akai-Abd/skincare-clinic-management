import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { LandingNavbar } from '@/components/landing/LandingNavbar'
import {
    FinalCtaBand,
    HeroSection,
    PatientFlowsSection,
    TrustStrip,
    WorkflowBento,
} from '@/components/landing/LandingSections'
import { RoleSecuritySection } from '@/components/landing/RoleSecuritySection'
import { SpecialtyShowcase } from '@/components/landing/SpecialtyShowcase'
import { PublicLinksFooter } from '@/components/public/PublicLinksFooter'
import { getPostLoginRoute } from '@/actions/clinic'
import { APP_BRAND } from '@/lib/brand'
import {
    CORE_WORKFLOWS,
    PATIENT_FLOW_STEPS,
    SECURITY_PILLARS,
    TRUST_METRICS,
    getRoleSummaries,
    getSerializedSpecialtySummaries,
} from '@/lib/landing-data'
import { getAuthUser } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
    title: {
        absolute: `${APP_BRAND.name} — Multi-Specialty Hospital & Practice Platform`,
    },
    description:
        'Global multi-specialty hospital and practice management platform featuring 20 specialty packs, 9-role RBAC, live OP queue, immutable SOAP encounters, allergy safety checks, atomic prescriptions, GST-aware billing, and zero-login patient flows.',
    robots: { index: true, follow: true },
    openGraph: {
        title: `${APP_BRAND.name} — One Platform. Every Specialty.`,
        description: APP_BRAND.description,
        type: 'website',
        siteName: APP_BRAND.name,
    },
}

async function resolveAuthenticatedRedirect(): Promise<string | null> {
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
        return null
    }
    try {
        const user = await getAuthUser()
        if (!user) return null
        return await getPostLoginRoute()
    } catch (error) {
        console.warn('Landing auth check skipped:', error instanceof Error ? error.message : 'unknown')
        return null
    }
}

export default async function Home() {
    const redirectTarget = await resolveAuthenticatedRedirect()
    if (redirectTarget) redirect(redirectTarget)

    const specialties = getSerializedSpecialtySummaries()
    const roles = getRoleSummaries()

    return (
        <div className="min-h-screen overflow-x-hidden bg-slate-50 text-slate-900 dark:bg-[#05080f] dark:text-slate-100">
            <LandingNavbar />

            <main>
                <HeroSection />
                <TrustStrip metrics={TRUST_METRICS} />
                <SpecialtyShowcase specialties={specialties} />
                <WorkflowBento workflows={CORE_WORKFLOWS} />
                <PatientFlowsSection steps={PATIENT_FLOW_STEPS} />
                <RoleSecuritySection roles={roles} pillars={SECURITY_PILLARS} />
                <FinalCtaBand />
            </main>

            <footer className="border-t border-white/10 bg-[#05080f] px-4 py-10">
                <div className="mx-auto max-w-7xl">
                    <PublicLinksFooter />
                </div>
            </footer>
        </div>
    )
}
