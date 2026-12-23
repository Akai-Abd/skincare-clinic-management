import Link from 'next/link'
import {
    ArrowDown,
    ArrowRight,
    CheckCircle2,
    KeyRound,
    Lock,
    MessageCircle,
    RefreshCw,
    ShieldCheck,
    Sparkles,
    Wallet,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { buildWhatsAppLink } from '@/lib/whatsapp'

const WORKFLOW_STEPS = [
    {
        step: '1',
        title: 'Pick Monthly, 6-Month, or Yearly plan',
        detail: 'Compare transparent INR + 18% GST totals and apply a valid coupon code.',
    },
    {
        step: '2',
        title: 'Create your account & hospital workspace',
        detail: 'Your selected plan carries through signup and 4-step onboarding automatically.',
    },
    {
        step: '3',
        title: 'Generate your order & Subscription ID',
        detail: 'Doctor\'s Pro assigns a unique Order # and DPRO-INST Subscription ID with server-verified pricing.',
    },
    {
        step: '4',
        title: 'Pay directly via UPI QR / VPA & submit UTR',
        detail: 'Zero gateway commission. Pay with any UPI app and submit your 8–22 character UTR.',
    },
    {
        step: '5',
        title: 'WhatsApp opens with your full summary',
        detail: 'Share your hospital, account email, Order #, Subscription ID, and UTR in one tap (never your password).',
    },
    {
        step: '6',
        title: 'Receive & activate your ECDSA P-256 key',
        detail: 'Once verified, get your signed key on WhatsApp and paste it in /settings/subscription.',
    },
] as const

const WHY_CHOOSE_ITEMS = [
    {
        icon: KeyRound,
        title: 'ECDSA P-256 + SHA-256 Keys',
        description:
            'Private signing keys stay strictly on the server. Every license token is bound to your hospital and Subscription ID so tampered or replayed keys fail verification.',
        accent: 'text-teal-700 bg-teal-50 border-teal-200 dark:text-teal-300 dark:bg-teal-500/10 dark:border-teal-400/25',
    },
    {
        icon: MessageCircle,
        title: 'WhatsApp-Guided Activation & Alerts',
        description:
            'Direct WhatsApp support with auto-filled Order #, account summary, and Subscription ID—plus automated 7/3/1-day renewal tracking so hospitals are never caught off guard.',
        accent: 'text-emerald-700 bg-emerald-50 border-emerald-200 dark:text-emerald-300 dark:bg-emerald-500/10 dark:border-emerald-400/25',
    },
    {
        icon: Wallet,
        title: 'Direct UPI & Transparent 18% GST',
        description:
            'Pay directly via any UPI app using our QR scanner or VPA with zero payment-gateway surcharge. Base price, coupon discount, GST, and total payable are calculated server-side.',
        accent: 'text-blue-700 bg-blue-50 border-blue-200 dark:text-blue-300 dark:bg-blue-500/10 dark:border-blue-400/25',
    },
    {
        icon: RefreshCw,
        title: 'Verified Transfers & Early Renewal Stacking',
        description:
            'Each plan includes verified Subscription ID transfer requests. Early renewals stack automatically on top of your existing expiry date so you never lose remaining paid days.',
        accent: 'text-indigo-700 bg-indigo-50 border-indigo-200 dark:text-indigo-300 dark:bg-indigo-500/10 dark:border-indigo-400/25',
    },
] as const

const TRUST_GUARANTEES = [
    {
        icon: ShieldCheck,
        label: 'Zero Gateway Surcharges',
        detail: 'Direct UPI QR / VPA checkout with no hidden card or processing markups.',
    },
    {
        icon: Lock,
        label: 'Passwords Never Leave Auth',
        detail: 'WhatsApp summaries share hospital, order, Subscription ID, and UTR—never passwords.',
    },
    {
        icon: CheckCircle2,
        label: 'Duplicate UTR Protection',
        detail: 'Database-level unique indexing blocks replayed UTR submissions automatically.',
    },
    {
        icon: RefreshCw,
        label: '7-Day Read-Only Continuity',
        detail: 'If a plan expires, patient records stay readable and CSV exports remain enabled.',
    },
] as const

const PRICING_FAQS = [
    {
        question: 'How does WhatsApp-guided subscription activation work?',
        answer: 'Choose a plan, create your hospital account, and create an order under /settings/subscription. Pay directly via UPI QR or VPA, submit your UTR, and WhatsApp opens with your hospital name, account email, Order #, Subscription ID, total INR, and UTR pre-filled. Once verified, we send your ECDSA P-256 activation key directly on WhatsApp.',
    },
    {
        question: 'What is a Subscription ID and why is my key bound to it?',
        answer: 'Your Subscription ID (format DPRO-INST-XXXX-XXXX-XXXX) uniquely identifies your hospital workspace. Cryptographically binding every ECDSA P-256 signed key to both your hospital and Subscription ID prevents unauthorized sharing or tampering.',
    },
    {
        question: 'Is my password or patient data ever sent on WhatsApp?',
        answer: 'Never. Passwords are handled exclusively by Supabase Auth, and patient records never appear in subscription messages. WhatsApp only carries your hospital/account contact details, Order #, Subscription ID, plan pricing, and UTR reference.',
    },
    {
        question: 'Are there any payment gateway fees or hidden GST charges?',
        answer: 'No. Because payments go directly via UPI QR / VPA, there are zero gateway commissions. Base prices exclude GST, and the 18% GST breakdown is displayed separately on every plan card and inside the checkout summary before you pay.',
    },
    {
        question: 'What happens if I renew before my current plan expires?',
        answer: 'Early renewals stack automatically on top of your existing future expiry timestamp instead of resetting from the approval date, so you keep every single remaining paid day.',
    },
    {
        question: 'Will we lose access to patient records if our subscription expires?',
        answer: 'Never. Expired hospitals enter a 7-day read-only grace period and then read-only mode. Existing clinical records stay viewable and CSV exports remain accessible for continuity of care until you renew.',
    },
    {
        question: 'Can I transfer my license if we move or replace our setup?',
        answer: 'Yes. Each plan includes verified transfer allowances. Submit a transfer request from /settings/subscription with your Subscription ID and reason; once verified, a new bound key is issued.',
    },
    {
        question: 'Can someone approve their own order or forge a license key?',
        answer: 'No. Order approvals, coupon redemption limits, and license signing happen strictly server-side behind platform operator authorization. Private signing keys never reach the browser, and any tampered token fails SHA-256 ECDSA P-256 verification.',
    },
] as const

interface SupportProps {
    supportWhatsApp?: string
}

export function LicensingWorkflowHero({ supportWhatsApp }: SupportProps) {
    const supportUrl = supportWhatsApp?.trim()
        ? buildWhatsAppLink(
              supportWhatsApp,
              "Hi, I have a question about Doctor's Pro subscription plans and WhatsApp ECDSA licensing.",
          )
        : ''

    return (
        <section className="mx-auto max-w-7xl px-4 pb-4 pt-10 sm:px-6 sm:pt-14 lg:px-8">
            <div className="grid gap-8 rounded-3xl border border-slate-200/85 bg-white/95 p-6 shadow-sm sm:p-10 lg:grid-cols-12 lg:items-center dark:border-white/10 dark:bg-[#0a101d]/90">
                <div className="space-y-5 lg:col-span-7">
                    <Badge
                        variant="outline"
                        className="border-teal-600/30 bg-teal-50 text-teal-800 dark:border-teal-400/30 dark:bg-teal-500/10 dark:text-teal-300"
                    >
                        <Sparkles className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                        WhatsApp-Guided ECDSA P-256 Licensing
                    </Badge>
                    <h1 className="text-3xl font-extrabold tracking-tight text-slate-900 sm:text-5xl dark:text-white">
                        Choose a Plan, Pay via Direct UPI, and Activate with Your Subscription ID.
                    </h1>
                    <p className="max-w-2xl text-base leading-relaxed text-slate-600 sm:text-lg dark:text-slate-300">
                        Built for single and multi-specialty hospitals across India. Transparent
                        18% GST pricing with zero gateway surcharge, WhatsApp-guided verification,
                        and cryptographically signed ECDSA P-256 license keys.
                    </p>
                    <div className="flex flex-wrap items-center gap-3 pt-1">
                        <Button
                            asChild
                            className="border-0 bg-gradient-to-r from-teal-700 to-blue-700 font-semibold text-white hover:from-teal-800 hover:to-blue-800 dark:from-teal-400 dark:to-blue-500 dark:text-slate-950 dark:hover:from-teal-300 dark:hover:to-blue-400"
                        >
                            <a href="#pricing">
                                View Subscription Plans
                                <ArrowDown className="ml-1.5 h-4 w-4" aria-hidden="true" />
                            </a>
                        </Button>
                        {supportUrl && (
                            <Button
                                asChild
                                variant="outline"
                                className="border-emerald-300 text-emerald-800 hover:bg-emerald-50 dark:border-emerald-400/30 dark:text-emerald-300 dark:hover:bg-emerald-500/10"
                            >
                                <a href={supportUrl} target="_blank" rel="noopener noreferrer">
                                    <MessageCircle className="mr-1.5 h-4 w-4" aria-hidden="true" />
                                    WhatsApp Support
                                </a>
                            </Button>
                        )}
                    </div>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-slate-50/90 p-5 sm:p-6 lg:col-span-5 dark:border-white/10 dark:bg-white/[0.03]">
                    <p className="text-xs font-bold uppercase tracking-wider text-teal-700 dark:text-teal-300">
                        6-Step Verified Activation Workflow
                    </p>
                    <ol className="mt-4 space-y-3">
                        {WORKFLOW_STEPS.map(item => (
                            <li key={item.step} className="flex items-start gap-3">
                                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-teal-700 text-xs font-bold text-white dark:bg-teal-400 dark:text-slate-950">
                                    {item.step}
                                </span>
                                <div className="min-w-0">
                                    <p className="text-sm font-semibold text-slate-900 dark:text-white">
                                        {item.title}
                                    </p>
                                    <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                                        {item.detail}
                                    </p>
                                </div>
                            </li>
                        ))}
                    </ol>
                </div>
            </div>
        </section>
    )
}

export function WhyChooseWhatsAppLicensing() {
    return (
        <section
            id="why-whatsapp-licensing"
            aria-labelledby="why-whatsapp-heading"
            className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8"
        >
            <div className="mx-auto max-w-2xl text-center">
                <p className="text-xs font-bold uppercase tracking-wider text-teal-700 dark:text-teal-300">
                    Built for Trust &amp; Transparency
                </p>
                <h2
                    id="why-whatsapp-heading"
                    className="mt-2 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl dark:text-white"
                >
                    Why Hospitals Choose WhatsApp &amp; ECDSA Licensing
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-slate-600 sm:text-base dark:text-slate-300">
                    Direct UPI payments keep subscription costs fair, while cryptographic signing
                    and strict role-based security protect your hospital workspace.
                </p>
            </div>

            <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
                {WHY_CHOOSE_ITEMS.map(item => {
                    const Icon = item.icon
                    return (
                        <article
                            key={item.title}
                            className="flex flex-col rounded-2xl border border-slate-200/85 bg-white/95 p-6 shadow-sm dark:border-white/10 dark:bg-[#0a101d]/85"
                        >
                            <div
                                className={`flex h-10 w-10 items-center justify-center rounded-xl border ${item.accent}`}
                            >
                                <Icon className="h-5 w-5" aria-hidden="true" />
                            </div>
                            <h3 className="mt-4 text-base font-bold text-slate-900 dark:text-white">
                                {item.title}
                            </h3>
                            <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                                {item.description}
                            </p>
                        </article>
                    )
                })}
            </div>

            <div className="mt-8 grid gap-4 rounded-2xl border border-slate-200/85 bg-slate-100/70 p-5 sm:grid-cols-2 lg:grid-cols-4 dark:border-white/10 dark:bg-white/[0.03]">
                {TRUST_GUARANTEES.map(item => {
                    const Icon = item.icon
                    return (
                        <div key={item.label} className="flex items-start gap-3">
                            <Icon
                                className="mt-0.5 h-4 w-4 shrink-0 text-teal-700 dark:text-teal-300"
                                aria-hidden="true"
                            />
                            <div>
                                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                                    {item.label}
                                </p>
                                <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                                    {item.detail}
                                </p>
                            </div>
                        </div>
                    )
                })}
            </div>
        </section>
    )
}

export function PricingFaqSection({ supportWhatsApp }: SupportProps) {
    const supportUrl = supportWhatsApp?.trim()
        ? buildWhatsAppLink(
              supportWhatsApp,
              "Hi, I'd like help with Doctor's Pro pricing, UPI payment, or Subscription ID activation.",
          )
        : ''

    return (
        <section
            id="pricing-faq"
            aria-labelledby="pricing-faq-heading"
            className="mx-auto max-w-7xl px-4 pb-16 pt-6 sm:px-6 lg:px-8"
        >
            <div className="mx-auto max-w-2xl text-center">
                <p className="text-xs font-bold uppercase tracking-wider text-teal-700 dark:text-teal-300">
                    Clear Answers Before You Subscribe
                </p>
                <h2
                    id="pricing-faq-heading"
                    className="mt-2 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl dark:text-white"
                >
                    Frequently Asked Questions
                </h2>
            </div>

            <div className="mt-10 grid gap-4 md:grid-cols-2">
                {PRICING_FAQS.map(item => (
                    <details
                        key={item.question}
                        className="group rounded-2xl border border-slate-200/85 bg-white/95 p-5 shadow-sm open:border-teal-500/40 dark:border-white/10 dark:bg-[#0a101d]/85 dark:open:border-teal-400/40"
                    >
                        <summary className="cursor-pointer list-none pr-6 text-sm font-bold text-slate-900 marker:content-none sm:text-base dark:text-white">
                            <span className="flex items-start justify-between gap-3">
                                <span>{item.question}</span>
                                <span
                                    aria-hidden="true"
                                    className="mt-0.5 shrink-0 text-teal-700 transition-transform group-open:rotate-45 dark:text-teal-300"
                                >
                                    +
                                </span>
                            </span>
                        </summary>
                        <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                            {item.answer}
                        </p>
                    </details>
                ))}
            </div>

            <div className="mt-8 flex flex-wrap items-center justify-center gap-3 text-sm">
                <Button asChild variant="outline">
                    <Link href="/faq">
                        View All FAQs
                        <ArrowRight className="ml-1.5 h-4 w-4" aria-hidden="true" />
                    </Link>
                </Button>
                {supportUrl && (
                    <Button
                        asChild
                        variant="ghost"
                        className="text-emerald-700 hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-500/10"
                    >
                        <a href={supportUrl} target="_blank" rel="noopener noreferrer">
                            <MessageCircle className="mr-1.5 h-4 w-4" aria-hidden="true" />
                            Still have questions? Chat on WhatsApp
                        </a>
                    </Button>
                )}
            </div>
        </section>
    )
}
