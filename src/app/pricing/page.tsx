import type { Metadata } from 'next'
import { LandingNavbar } from '@/components/landing/LandingNavbar'
import { FinalCtaBand } from '@/components/landing/LandingSections'
import {
    PricingSection,
    type BillingInterval,
    type PricingPlanDTO,
} from '@/components/landing/PricingSection'
import {
    LicensingWorkflowHero,
    PricingFaqSection,
    WhyChooseWhatsAppLicensing,
} from '@/components/landing/WhatsAppLicensingSections'
import { PublicLinksFooter } from '@/components/public/PublicLinksFooter'
import { APP_BRAND } from '@/lib/brand'
import { createClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
    title: 'Pricing & Plans',
    description: `Transparent Monthly, 6-Month, and Yearly subscription plans for ${APP_BRAND.name} with clear 18% GST breakdowns, direct UPI payments, WhatsApp-guided activation, and ECDSA P-256 signed licensing.`,
    robots: { index: true, follow: true },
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

export default async function PricingPage() {
    const plans = await loadActivePricingPlans()
    const supportWhatsApp = process.env.SAAS_SUPPORT_WHATSAPP || undefined

    return (
        <div className="min-h-screen overflow-x-clip bg-slate-50 text-slate-900 dark:bg-[#05080f] dark:text-slate-100">
            <LandingNavbar />

            <main>
                <LicensingWorkflowHero supportWhatsApp={supportWhatsApp} />
                <PricingSection plans={plans} supportWhatsApp={supportWhatsApp} />
                <WhyChooseWhatsAppLicensing />
                <PricingFaqSection supportWhatsApp={supportWhatsApp} />
                <FinalCtaBand />
            </main>

            <div className="border-t border-white/10 bg-[#05080f] px-4 pt-8 pb-[max(2.5rem,env(safe-area-inset-bottom))] sm:px-6 sm:pt-10 lg:px-8">
                <div className="mx-auto max-w-7xl">
                    <PublicLinksFooter />
                </div>
            </div>
        </div>
    )
}
