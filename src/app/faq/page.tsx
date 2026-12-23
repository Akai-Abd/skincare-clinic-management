import type { Metadata } from 'next'
import Link from 'next/link'
import { ChevronDown } from 'lucide-react'
import { InfoSectionCard, PublicInfoShell } from '@/components/public/PublicInfoShell'
import { APP_BRAND } from '@/lib/brand'
import { FAQ_CATEGORIES, buildFaqJsonLd, serializeJsonLd } from '@/lib/faq-data'

export const metadata: Metadata = {
    title: 'Frequently Asked Questions',
    description: `Answers to common questions about ${APP_BRAND.name} onboarding, plans, UPI payments, subscription activation, license transfers, clinical workflows, security, and patient portal access.`,
    robots: { index: true, follow: true },
}

const SECTIONS = FAQ_CATEGORIES.map(category => ({
    id: category.id,
    title: category.title,
}))

export default function FaqPage() {
    const jsonLdHtml = serializeJsonLd(buildFaqJsonLd())

    return (
        <PublicInfoShell
            currentPath="/faq"
            badge="Help · FAQ"
            title="Frequently Asked Questions"
            subtitle={`Clear answers covering onboarding, transparent GST pricing, direct UPI/UTR payments, signed license activation, clinical EHR modules, security, and patient access on ${APP_BRAND.name}.`}
            sections={SECTIONS}
        >
            <script
                type="application/ld+json"
                dangerouslySetInnerHTML={{ __html: jsonLdHtml }}
            />

            {FAQ_CATEGORIES.map((category, index) => (
                <InfoSectionCard
                    key={category.id}
                    id={category.id}
                    title={`${index + 1}. ${category.title}`}
                >
                    <div className="divide-y divide-white/10 rounded-xl border border-white/10 bg-black/25 print:divide-neutral-300 print:border-neutral-300 print:bg-white">
                        {category.items.map(item => (
                            <details key={item.question} className="group">
                                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-4 py-3.5 text-left text-sm font-semibold text-white transition-colors hover:bg-white/[0.04] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-teal-400 sm:px-5 sm:text-[15px] print:text-black">
                                    <span>{item.question}</span>
                                    <ChevronDown
                                        className="h-4 w-4 shrink-0 text-teal-400 transition-transform duration-200 group-open:rotate-180 print:hidden"
                                        aria-hidden="true"
                                    />
                                </summary>
                                <div className="px-4 pb-4 pt-1 text-sm leading-relaxed text-gray-300 sm:px-5 print:text-neutral-800">
                                    {item.answer}
                                </div>
                            </details>
                        ))}
                    </div>
                </InfoSectionCard>
            ))}

            <section className="rounded-2xl border border-teal-400/25 bg-teal-500/10 p-6 text-sm text-gray-200 print:hidden">
                <p className="font-semibold text-white">Still have a question?</p>
                <p className="mt-1 text-gray-300">
                    Explore our{' '}
                    <Link href="/pricing" className="text-teal-300 hover:underline">
                        Pricing &amp; Plans
                    </Link>
                    , browse the{' '}
                    <Link href="/guide" className="text-teal-300 hover:underline">
                        User Guide
                    </Link>
                    , or contact us directly via{' '}
                    <Link href="/support" className="text-teal-300 hover:underline">
                        Support &amp; Contact
                    </Link>
                    .
                </p>
            </section>
        </PublicInfoShell>
    )
}
