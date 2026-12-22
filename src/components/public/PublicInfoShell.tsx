import Link from 'next/link'
import { ArrowLeft, Calendar, FileText, Mail, Scale, ShieldCheck, Stethoscope } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { APP_BRAND, APP_LEGAL } from '@/lib/brand'
import { PUBLIC_INFO_PAGES } from '@/lib/public-pages'
import { cn } from '@/lib/utils'

export interface InfoSection {
    id: string
    title: string
}

interface PublicInfoShellProps {
    currentPath: string
    badge: string
    title: string
    subtitle: string
    sections: readonly InfoSection[]
    showLegalNotice?: boolean
    children: React.ReactNode
}

export function InfoSectionCard({
    id,
    title,
    children,
}: {
    id: string
    title: string
    children: React.ReactNode
}) {
    return (
        <section
            id={id}
            className="scroll-mt-24 rounded-2xl border border-white/10 bg-white/[0.03] p-6 sm:p-7 backdrop-blur-md print:border-neutral-300 print:bg-white print:text-black print:break-inside-avoid"
        >
            <h2 className="text-lg sm:text-xl font-semibold text-white mb-3 print:text-black">
                {title}
            </h2>
            <div className="space-y-3 text-sm sm:text-[15px] leading-relaxed text-gray-300 print:text-neutral-800">
                {children}
            </div>
        </section>
    )
}

export function PublicInfoShell({
    currentPath,
    badge,
    title,
    subtitle,
    sections,
    showLegalNotice = false,
    children,
}: PublicInfoShellProps) {
    return (
        <div className="min-h-screen bg-black text-gray-100 relative overflow-x-hidden print:bg-white print:text-black">
            {/* Ambient background matching /login and /signup */}
            <div
                aria-hidden="true"
                className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_top_right,_var(--tw-gradient-stops))] from-teal-900/35 via-black to-black print:hidden"
            />
            <div
                aria-hidden="true"
                className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_bottom_left,_var(--tw-gradient-stops))] from-blue-900/25 via-black to-black print:hidden"
            />

            <header className="sticky top-0 z-30 border-b border-white/10 bg-black/80 backdrop-blur-xl print:static print:bg-white print:border-neutral-300">
                <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
                    <Link
                        href="/login"
                        className="flex items-center gap-2.5 text-white hover:text-teal-300 transition-colors print:text-black"
                    >
                        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-teal-400 to-blue-500 text-black shadow-md shadow-teal-500/20">
                            <Stethoscope className="h-4 w-4" aria-hidden="true" />
                        </span>
                        <span className="font-semibold tracking-tight text-sm sm:text-base">
                            {APP_BRAND.name}
                        </span>
                    </Link>

                    <div className="flex items-center gap-2 print:hidden">
                        <Button
                            asChild
                            variant="ghost"
                            size="sm"
                            className="text-gray-300 hover:text-white hover:bg-white/10"
                        >
                            <Link href="/login">
                                <ArrowLeft className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                                Back to Login
                            </Link>
                        </Button>
                        <Button
                            asChild
                            size="sm"
                            className="hidden sm:inline-flex bg-gradient-to-r from-teal-400 to-blue-500 hover:from-teal-500 hover:to-blue-600 text-black font-semibold border-0"
                        >
                            <Link href="/signup">Create Account</Link>
                        </Button>
                    </div>
                </div>

                <nav
                    aria-label="Legal and documentation pages"
                    className="mx-auto max-w-6xl px-4 pb-2.5 sm:px-6 overflow-x-auto print:hidden"
                >
                    <ul className="flex items-center gap-1.5 whitespace-nowrap">
                        {PUBLIC_INFO_PAGES.map(page => {
                            const isActive = page.href === currentPath
                            return (
                                <li key={page.href}>
                                    <Link
                                        href={page.href}
                                        aria-current={isActive ? 'page' : undefined}
                                        className={cn(
                                            'inline-flex items-center rounded-full px-3 py-1 text-xs font-medium transition-colors',
                                            isActive
                                                ? 'bg-teal-500/20 text-teal-300 border border-teal-400/40'
                                                : 'text-gray-400 hover:text-white hover:bg-white/5 border border-transparent'
                                        )}
                                    >
                                        {page.shortLabel}
                                    </Link>
                                </li>
                            )
                        })}
                    </ul>
                </nav>
            </header>

            <main className="relative z-10 mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
                <div className="mb-8 space-y-4">
                    <Badge
                        variant="outline"
                        className="border-teal-400/40 bg-teal-500/10 text-teal-300 print:border-neutral-400 print:text-neutral-800"
                    >
                        {badge}
                    </Badge>
                    <h1 className="text-3xl sm:text-4xl font-bold tracking-tight bg-gradient-to-r from-white via-gray-100 to-gray-400 bg-clip-text text-transparent print:text-black print:bg-none">
                        {title}
                    </h1>
                    <p className="max-w-3xl text-base text-gray-400 leading-relaxed print:text-neutral-700">
                        {subtitle}
                    </p>
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-gray-400 pt-1 print:text-neutral-600">
                        <span className="inline-flex items-center gap-1.5">
                            <Calendar className="h-3.5 w-3.5 text-teal-400" aria-hidden="true" />
                            Effective: {APP_LEGAL.effectiveDate}
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                            <FileText className="h-3.5 w-3.5 text-teal-400" aria-hidden="true" />
                            Version {APP_LEGAL.version}
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                            <Scale className="h-3.5 w-3.5 text-teal-400" aria-hidden="true" />
                            Jurisdiction: {APP_LEGAL.jurisdiction}
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                            <ShieldCheck className="h-3.5 w-3.5 text-teal-400" aria-hidden="true" />
                            Operator: {APP_LEGAL.operatorName}
                        </span>
                    </div>

                    {showLegalNotice && (
                        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs sm:text-sm text-amber-200/90 print:border-amber-700 print:bg-amber-50 print:text-neutral-900">
                            <strong className="font-semibold">Legal Review Notice:</strong> This
                            document is tailored for hospitals operating in {APP_LEGAL.jurisdiction}{' '}
                            and provided as a structured platform baseline. Please have qualified
                            Indian legal counsel review and approve final terms before commercial
                            deployment.
                        </div>
                    )}
                </div>

                <div className="grid gap-8 lg:grid-cols-[240px_1fr] lg:items-start">
                    <aside className="lg:sticky lg:top-28 print:hidden">
                        <nav
                            aria-label="On this page"
                            className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 backdrop-blur-md"
                        >
                            <p className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-gray-400">
                                On This Page
                            </p>
                            <ul className="space-y-1">
                                {sections.map((section, idx) => (
                                    <li key={section.id}>
                                        <a
                                            href={`#${section.id}`}
                                            className="block rounded-lg px-2 py-1.5 text-xs text-gray-300 hover:bg-white/5 hover:text-teal-300 transition-colors"
                                        >
                                            <span className="mr-1.5 text-gray-500">
                                                {idx + 1}.
                                            </span>
                                            {section.title}
                                        </a>
                                    </li>
                                ))}
                            </ul>
                        </nav>
                    </aside>

                    <article className="space-y-5 min-w-0">{children}</article>
                </div>
            </main>

            <footer className="relative z-10 mt-12 border-t border-white/10 bg-black/60 print:border-neutral-300 print:bg-white">
                <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-8 sm:px-6 sm:flex-row sm:items-center sm:justify-between">
                    <div className="space-y-1">
                        <p className="text-sm font-medium text-gray-200 print:text-black">
                            {APP_BRAND.name} · Operated by {APP_LEGAL.operatorName}
                        </p>
                        <p className="text-xs text-gray-400 print:text-neutral-600">
                            <a
                                href={`mailto:${APP_LEGAL.contactEmail}`}
                                className="inline-flex items-center gap-1 hover:text-teal-300 transition-colors"
                            >
                                <Mail className="h-3 w-3" aria-hidden="true" />
                                {APP_LEGAL.contactEmail}
                            </a>
                            <span className="mx-2 text-gray-600">·</span>
                            Governing law: {APP_LEGAL.jurisdiction}
                        </p>
                    </div>
                    <ul className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-gray-400 print:hidden">
                        {PUBLIC_INFO_PAGES.map(page => (
                            <li key={page.href}>
                                <Link
                                    href={page.href}
                                    className={cn(
                                        'hover:text-teal-300 transition-colors',
                                        page.href === currentPath && 'text-teal-300 font-medium'
                                    )}
                                >
                                    {page.shortLabel}
                                </Link>
                            </li>
                        ))}
                    </ul>
                </div>
            </footer>
        </div>
    )
}
