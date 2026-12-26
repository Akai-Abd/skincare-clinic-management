import Link from 'next/link'
import {
    ArrowRight,
    BarChart3,
    BookOpen,
    Building2,
    CalendarCheck2,
    CheckCircle2,
    ClipboardCheck,
    FileSignature,
    Globe2,
    ListOrdered,
    MessageCircle,
    QrCode,
    Receipt,
    ShieldAlert,
    Sparkles,
    UserCheck,
    type LucideIcon,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { HeroPreview } from '@/components/landing/HeroPreview'
import { SUPPORTED_CURRENCIES, SUPPORTED_LOCALES } from '@/lib/brand'
import type { PatientFlowStep, TrustMetric, WorkflowItem } from '@/lib/landing-data'
import { cn } from '@/lib/utils'

const WORKFLOW_ICONS: Record<string, LucideIcon> = {
    BarChart3,
    Building2,
    ClipboardCheck,
    ListOrdered,
    Receipt,
    ShieldAlert,
}

const FLOW_ICONS: Record<string, LucideIcon> = {
    CalendarCheck2,
    FileSignature,
    MessageCircle,
    QrCode,
    UserCheck,
}

const ACCENT_STYLES: Record<WorkflowItem['accent'], { iconWrap: string; badge: string }> = {
    teal: {
        iconWrap:
            'bg-teal-500/10 text-teal-700 ring-1 ring-teal-500/20 dark:bg-teal-400/10 dark:text-teal-300 dark:ring-teal-400/25',
        badge: 'text-teal-700 dark:text-teal-300',
    },
    blue: {
        iconWrap:
            'bg-blue-500/10 text-blue-700 ring-1 ring-blue-500/20 dark:bg-blue-400/10 dark:text-blue-300 dark:ring-blue-400/25',
        badge: 'text-blue-700 dark:text-blue-300',
    },
    purple: {
        iconWrap:
            'bg-indigo-500/10 text-indigo-700 ring-1 ring-indigo-500/20 dark:bg-indigo-400/10 dark:text-indigo-300 dark:ring-indigo-400/25',
        badge: 'text-indigo-700 dark:text-indigo-300',
    },
    amber: {
        iconWrap:
            'bg-amber-500/10 text-amber-700 ring-1 ring-amber-500/25 dark:bg-amber-400/10 dark:text-amber-300 dark:ring-amber-400/25',
        badge: 'text-amber-700 dark:text-amber-300',
    },
}

export function HeroSection() {
    const currencyList = SUPPORTED_CURRENCIES.slice(0, 4)
        .map(item => item.code)
        .join(' · ')

    return (
        <section className="relative overflow-hidden py-10 sm:py-20 lg:py-28">
            {/* Layered radial ambient glow */}
            <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_right,_rgba(20,184,166,0.14),_transparent_52%)] dark:bg-[radial-gradient(circle_at_top_right,_rgba(20,184,166,0.22),_transparent_52%)]"
            />
            <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_bottom_left,_rgba(59,130,246,0.12),_transparent_55%)] dark:bg-[radial-gradient(circle_at_bottom_left,_rgba(59,130,246,0.20),_transparent_55%)]"
            />
            {/* Subtle structural dot grid */}
            <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-[radial-gradient(rgba(15,23,42,0.06)_1px,transparent_1px)] [background-size:24px_24px] [mask-image:radial-gradient(ellipse_at_center,black_45%,transparent_80%)] dark:bg-[radial-gradient(rgba(255,255,255,0.06)_1px,transparent_1px)]"
            />

            <div className="relative z-10 mx-auto grid max-w-7xl gap-9 px-4 sm:gap-14 sm:px-6 lg:grid-cols-[1.05fr_0.95fr] lg:items-center lg:gap-12 lg:px-8">
                <div className="min-w-0 space-y-5 sm:space-y-7">
                    <div className="inline-flex max-w-full flex-wrap items-center gap-x-2 gap-y-1 rounded-full border border-teal-500/30 bg-teal-500/10 px-3 py-1.5 text-[11px] leading-snug font-semibold text-teal-800 backdrop-blur-sm sm:px-3.5 sm:text-xs dark:border-teal-400/30 dark:bg-teal-400/10 dark:text-teal-200">
                        <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        India &amp; GST Ready · Globally Configurable
                    </div>

                    <h1 className="text-[2rem] leading-[1.12] font-extrabold tracking-tight text-slate-900 break-words sm:text-5xl lg:text-[3.4rem] lg:leading-[1.08] dark:text-white">
                        One Platform.{' '}
                        <span className="bg-gradient-to-r from-teal-600 via-cyan-600 to-blue-600 bg-clip-text text-transparent dark:from-teal-300 dark:via-cyan-300 dark:to-blue-400">
                            Every Specialty.
                        </span>{' '}
                        Total Clinical Control.
                    </h1>

                    <p className="max-w-xl text-[15px] leading-relaxed text-slate-600 sm:text-lg dark:text-slate-300">
                        A multi-tenant hospital and practice platform built for solo doctors,
                        visiting consultants, and multi-specialty hospitals—unifying live OP queues,
                        immutable SOAP encounters, allergy safety checks, atomic prescriptions, and
                        zero-login patient flows.
                    </p>

                    <div className="flex flex-col gap-2.5 pt-1 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
                        <Button
                            asChild
                            size="lg"
                            className="h-12 w-full border-0 bg-gradient-to-r from-teal-700 to-blue-700 px-6 text-sm font-semibold text-white shadow-lg shadow-teal-700/25 hover:from-teal-800 hover:to-blue-800 sm:w-auto dark:from-teal-400 dark:to-blue-500 dark:text-slate-950 dark:hover:from-teal-300 dark:hover:to-blue-400"
                        >
                            <Link href="/signup">
                                Start Your Hospital
                                <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
                            </Link>
                        </Button>
                        <Button
                            asChild
                            variant="outline"
                            size="lg"
                            className="h-12 w-full border-slate-300 bg-white/80 px-5 text-sm font-semibold text-slate-800 hover:bg-white sm:w-auto dark:border-white/15 dark:bg-white/[0.04] dark:text-white dark:hover:bg-white/10"
                        >
                            <Link href="/guide">
                                <BookOpen className="mr-2 h-4 w-4" aria-hidden="true" />
                                Explore User Guide
                            </Link>
                        </Button>
                        <Link
                            href="/portal"
                            className="inline-flex min-h-11 items-center justify-center px-3 py-2 text-sm font-semibold text-teal-700 underline-offset-4 transition-colors hover:text-teal-800 hover:underline sm:min-h-0 sm:justify-start dark:text-teal-300 dark:hover:text-teal-200"
                        >
                            Patient Portal
                            <ArrowRight className="ml-1 h-3.5 w-3.5" aria-hidden="true" />
                        </Link>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-slate-200/80 pt-4 text-[11px] font-medium text-slate-500 sm:gap-x-6 sm:gap-y-2 sm:pt-5 sm:text-xs dark:border-white/10 dark:text-slate-400">
                        <span className="inline-flex items-center gap-1.5">
                            <Globe2 className="h-3.5 w-3.5 text-teal-600 dark:text-teal-300" aria-hidden="true" />
                            {currencyList} + more
                        </span>
                        <span>{SUPPORTED_LOCALES.length} Locales (LTR &amp; RTL ready)</span>
                        <span>4-step self-serve onboarding</span>
                    </div>
                </div>

                <HeroPreview />
            </div>
        </section>
    )
}

export function TrustStrip({ metrics }: { metrics: readonly TrustMetric[] }) {
    return (
        <section
            aria-label="Platform capabilities at a glance"
            className="border-y border-slate-200/80 bg-white/75 py-7 backdrop-blur-sm sm:py-10 dark:border-white/10 dark:bg-white/[0.02]"
        >
            <div className="mx-auto grid max-w-7xl grid-cols-2 gap-3 px-4 sm:gap-5 sm:px-6 md:grid-cols-3 lg:grid-cols-5 lg:px-8">
                {metrics.map(metric => (
                    <div
                        key={metric.label}
                        className="min-w-0 rounded-2xl border border-slate-200/70 bg-slate-50/70 p-3.5 text-center last:col-span-2 sm:p-4 sm:text-left md:last:col-span-2 lg:last:col-span-1 dark:border-white/10 dark:bg-white/[0.03]"
                    >
                        <p className="bg-gradient-to-r from-teal-600 to-blue-600 bg-clip-text text-2xl font-extrabold tracking-tight text-transparent sm:text-3xl dark:from-teal-300 dark:to-blue-400">
                            {metric.value}
                        </p>
                        <p className="mt-1 text-xs leading-snug font-semibold text-slate-900 sm:text-sm dark:text-white">
                            {metric.label}
                        </p>
                        <p className="mt-0.5 text-[11px] leading-snug text-slate-500 sm:text-xs dark:text-slate-400">
                            {metric.detail}
                        </p>
                    </div>
                ))}
            </div>
        </section>
    )
}

export function WorkflowBento({ workflows }: { workflows: readonly WorkflowItem[] }) {
    return (
        <section
            id="features"
            className="scroll-mt-20 border-t border-slate-200/80 bg-slate-100/60 py-14 sm:py-20 lg:py-24 dark:border-white/10 dark:bg-white/[0.015]"
        >
            <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
                <div className="mx-auto max-w-3xl text-center">
                    <Badge
                        variant="outline"
                        className="mb-4 border-blue-500/30 bg-blue-500/10 text-blue-700 dark:border-blue-400/30 dark:text-blue-300"
                    >
                        Universal Core EHR &amp; Operations
                    </Badge>
                    <h2 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl lg:text-4xl dark:text-white">
                        Built for the pace of real hospital floors
                    </h2>
                    <p className="mt-3 text-sm leading-relaxed text-slate-600 sm:mt-4 sm:text-base dark:text-slate-400">
                        From check-in token to signed SOAP note, safety-checked prescription, and
                        GST-ready invoice—every module stays fast, audited, and tenant-isolated.
                    </p>
                </div>

                <div className="mt-8 grid gap-4 sm:mt-12 sm:gap-5 md:grid-cols-2 lg:grid-cols-3">
                    {workflows.map((item, idx) => {
                        const Icon = WORKFLOW_ICONS[item.iconName] ?? ClipboardCheck
                        const accent = ACCENT_STYLES[item.accent]
                        const isWide = idx === 0 || idx === 3
                        return (
                            <article
                                key={item.id}
                                className={cn(
                                    'flex min-w-0 flex-col rounded-2xl border border-slate-200/85 bg-white/95 p-5 shadow-sm transition-all hover:border-teal-500/35 hover:shadow-lg hover:shadow-teal-500/5 sm:rounded-3xl sm:p-6 dark:border-white/10 dark:bg-[#0a101d]/80 dark:backdrop-blur-md dark:hover:border-teal-400/35',
                                    isWide && 'md:col-span-2 lg:col-span-1'
                                )}
                            >
                                <div className="flex flex-wrap items-start justify-between gap-2 sm:gap-3">
                                    <span
                                        className={cn(
                                            'flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl',
                                            accent.iconWrap
                                        )}
                                    >
                                        <Icon className="h-5 w-5" aria-hidden="true" />
                                    </span>
                                    <code className="max-w-full truncate rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[11px] text-slate-600 dark:border-white/10 dark:bg-white/5 dark:text-slate-300">
                                        {item.route}
                                    </code>
                                </div>

                                <p
                                    className={cn(
                                        'mt-5 text-[11px] font-bold uppercase tracking-wider',
                                        accent.badge
                                    )}
                                >
                                    {item.badge}
                                </p>
                                <h3 className="mt-1.5 text-lg font-bold text-slate-900 dark:text-white">
                                    {item.title}
                                </h3>
                                <p className="mt-2 flex-1 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                                    {item.description}
                                </p>

                                <ul className="mt-5 space-y-2 border-t border-slate-100 pt-4 dark:border-white/10">
                                    {item.highlights.map(highlight => (
                                        <li
                                            key={highlight}
                                            className="flex items-start gap-2 text-xs font-medium text-slate-700 dark:text-slate-300"
                                        >
                                            <CheckCircle2
                                                className="h-3.5 w-3.5 shrink-0 text-teal-600 dark:text-teal-300"
                                                aria-hidden="true"
                                            />
                                            {highlight}
                                        </li>
                                    ))}
                                </ul>
                            </article>
                        )
                    })}
                </div>
            </div>
        </section>
    )
}

export function PatientFlowsSection({ steps }: { steps: readonly PatientFlowStep[] }) {
    return (
        <section id="workflows" className="scroll-mt-20 py-14 sm:py-20 lg:py-24">
            <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
                <div className="mx-auto max-w-3xl text-center">
                    <Badge
                        variant="outline"
                        className="mb-4 border-teal-500/30 bg-teal-500/10 text-teal-700 dark:border-teal-400/30 dark:text-teal-300"
                    >
                        Zero-Friction Patient Experience
                    </Badge>
                    <h2 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl lg:text-4xl dark:text-white">
                        Public workflows patients love, secured by scoped tokens
                    </h2>
                    <p className="mt-3 text-sm leading-relaxed text-slate-600 sm:mt-4 sm:text-base dark:text-slate-400">
                        Online booking, remote consent signing, zero-PHI Rx verification, magic-link
                        portal access, and WhatsApp reminders—no heavy app download required.
                    </p>
                </div>

                <ol className="mt-8 grid gap-3.5 sm:mt-12 sm:grid-cols-2 sm:gap-4 lg:grid-cols-5">
                    {steps.map(step => {
                        const Icon = FLOW_ICONS[step.iconName] ?? CalendarCheck2
                        return (
                            <li
                                key={step.step}
                                className="flex min-w-0 flex-col rounded-2xl border border-slate-200/85 bg-white/90 p-4 shadow-sm transition-all hover:border-teal-500/35 sm:p-5 sm:last:col-span-2 lg:last:col-span-1 dark:border-white/10 dark:bg-white/[0.03] dark:backdrop-blur-md"
                            >
                                <div className="flex items-center justify-between">
                                    <span className="font-mono text-xs font-bold text-teal-600 dark:text-teal-300">
                                        {step.step}
                                    </span>
                                    <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-teal-200">
                                        <Icon className="h-4.5 w-4.5" aria-hidden="true" />
                                    </span>
                                </div>
                                <h3 className="mt-4 text-sm font-bold text-slate-900 dark:text-white">
                                    {step.title}
                                </h3>
                                <code className="mt-1 break-all font-mono text-[11px] text-blue-600 sm:break-normal dark:text-blue-300">
                                    {step.routeLabel}
                                </code>
                                <p className="mt-2.5 flex-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                                    {step.description}
                                </p>
                                {step.href && (
                                    <Link
                                        href={step.href}
                                        className="mt-4 inline-flex min-h-10 items-center text-xs font-semibold text-teal-700 hover:underline sm:min-h-0 dark:text-teal-300"
                                    >
                                        Open Portal
                                        <ArrowRight className="ml-1 h-3 w-3" aria-hidden="true" />
                                    </Link>
                                )}
                            </li>
                        )
                    })}
                </ol>
            </div>
        </section>
    )
}

export function FinalCtaBand() {
    return (
        <section className="px-3 py-12 sm:px-6 sm:py-20 lg:px-8">
            <div className="relative mx-auto max-w-6xl overflow-hidden rounded-3xl border border-white/15 bg-gradient-to-br from-[#091521] via-[#07101c] to-[#05080f] px-5 py-10 text-center shadow-2xl sm:rounded-[2rem] sm:px-12 sm:py-16">
                <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-teal-500/25 blur-3xl"
                />
                <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -bottom-24 -left-24 h-72 w-72 rounded-full bg-blue-500/25 blur-3xl"
                />

                <div className="relative z-10 mx-auto max-w-2xl space-y-6">
                    <h2 className="text-2xl font-extrabold tracking-tight text-white sm:text-3xl lg:text-4xl">
                        Launch your multi-specialty hospital workspace in minutes
                    </h2>
                    <p className="text-sm leading-relaxed text-slate-300 sm:text-base">
                        Complete the 4-step onboarding wizard to select your specialties, configure
                        region, dial code, and GST settings, and auto-seed starter catalogs, Rx
                        templates, and consent forms.
                    </p>
                    <div className="flex flex-col gap-2.5 pt-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-center sm:gap-3">
                        <Button
                            asChild
                            size="lg"
                            className="h-12 w-full border-0 bg-gradient-to-r from-teal-400 to-blue-500 px-7 text-sm font-semibold text-slate-950 shadow-lg shadow-teal-500/25 hover:from-teal-300 hover:to-blue-400 sm:w-auto"
                        >
                            <Link href="/signup">
                                Create Hospital Account
                                <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
                            </Link>
                        </Button>
                        <Button
                            asChild
                            variant="outline"
                            size="lg"
                            className="h-12 w-full border-white/20 bg-white/5 px-6 text-sm font-semibold text-white hover:bg-white/10 hover:text-white sm:w-auto"
                        >
                            <Link href="/login">Sign In</Link>
                        </Button>
                        <Button
                            asChild
                            variant="ghost"
                            size="lg"
                            className="h-12 w-full px-5 text-sm font-semibold text-slate-300 hover:bg-white/5 hover:text-white sm:w-auto"
                        >
                            <Link href="/support">Contact Support</Link>
                        </Button>
                    </div>
                </div>
            </div>
        </section>
    )
}
