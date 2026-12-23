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
import {
    PricingSection,
    type BillingInterval,
    type PricingPlanDTO,
} from '@/components/landing/PricingSection'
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
import { createClient, getAuthUser } from '@/lib/supabase/server'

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

const VALID_INTERVALS = new Set<BillingInterval>(['monthly', 'half_yearly', 'yearly'])

async function loadActivePricingPlans(): Promise<PricingPlanDTO[]> {
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
        return []
    }
    try {
        const supabase = await createClient()
        const { data, error } = await supabase
            .from('subscription_plans')
            .select(
                'id, slug, name, description, billing_interval, duration_days, base_price, currency, gst_percent, features, max_providers, max_staff, max_locations, max_specialties, max_transfers, is_highlighted, sort_order',
            )
            .eq('is_active', true)
            .order('sort_order', { ascending: true })

        if (error || !Array.isArray(data)) {
            return []
        }

        return data
            .filter(row => VALID_INTERVALS.has(row.billing_interval as BillingInterval))
            .map(row => ({
                id: String(row.id),
                slug: String(row.slug),
                name: String(row.name),
                description: typeof row.description === 'string' ? row.description : '',
                billingInterval: row.billing_interval as BillingInterval,
                durationDays: Number(row.duration_days),
                basePrice: Number(row.base_price),
                currency: typeof row.currency === 'string' ? row.currency : 'INR',
                gstPercent: Number(row.gst_percent),
                features: Array.isArray(row.features)
                    ? row.features.filter((item): item is string => typeof item === 'string')
                    : [],
                maxProviders: Number(row.max_providers),
                maxStaff: Number(row.max_staff),
                maxLocations: Number(row.max_locations),
                maxSpecialties: Number(row.max_specialties),
                maxTransfers: Number(row.max_transfers),
                isHighlighted: Boolean(row.is_highlighted),
                sortOrder: Number(row.sort_order),
            }))
            .filter(
                plan =>
                    Number.isFinite(plan.basePrice) &&
                    Number.isFinite(plan.gstPercent) &&
                    Number.isFinite(plan.durationDays),
            )
    } catch {
        return []
    }
}

export default async function Home() {
    const redirectTarget = await resolveAuthenticatedRedirect()
    if (redirectTarget) redirect(redirectTarget)

    const specialties = getSerializedSpecialtySummaries()
    const roles = getRoleSummaries()
    const pricingPlans = await loadActivePricingPlans()
    const supportWhatsApp = process.env.SAAS_SUPPORT_WHATSAPP || undefined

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
                <PricingSection plans={pricingPlans} supportWhatsApp={supportWhatsApp} />
                <FinalCtaBand />
            </main>

            <div className="border-t border-white/10 bg-[#05080f] px-4 py-10">
                <div className="mx-auto max-w-7xl">
                    <PublicLinksFooter />
                </div>
            </div>
        </div>
    )
}
