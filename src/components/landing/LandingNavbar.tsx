'use client'

import { useState } from 'react'
import Link from 'next/link'
import { ArrowRight, Menu, Stethoscope } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ModeToggle } from '@/components/ui/mode-toggle'
import {
    Sheet,
    SheetContent,
    SheetHeader,
    SheetTitle,
    SheetTrigger,
} from '@/components/ui/sheet'
import { APP_BRAND } from '@/lib/brand'

const NAV_LINKS = [
    { href: '/#features', label: 'Features' },
    { href: '/#specialties', label: 'Specialties' },
    { href: '/#workflows', label: 'Workflows' },
    { href: '/#security', label: 'Security' },
] as const

export function LandingNavbar() {
    const [isOpen, setIsOpen] = useState(false)

    return (
        <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/80 backdrop-blur-xl transition-colors dark:border-white/10 dark:bg-[#05080f]/80">
            <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-2 px-3 sm:h-16 sm:gap-4 sm:px-6 lg:gap-2 lg:px-5 xl:gap-4 xl:px-8">
                <Link
                    href="/"
                    aria-label={`${APP_BRAND.name} home`}
                    className="flex min-w-0 items-center gap-2 text-slate-900 transition-opacity hover:opacity-90 sm:gap-2.5 lg:shrink-0 dark:text-white"
                >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-teal-700 to-blue-700 text-white shadow-lg shadow-teal-700/20 dark:from-teal-400 dark:to-blue-500 dark:text-slate-950">
                        <Stethoscope className="h-4.5 w-4.5" aria-hidden="true" />
                    </span>
                    <div className="flex min-w-0 flex-col leading-none">
                        <span className="truncate text-sm font-bold tracking-tight sm:text-base">
                            {APP_BRAND.name}
                        </span>
                        <span className="hidden whitespace-nowrap text-[10px] font-medium text-slate-500 sm:block dark:text-slate-400">
                            Multi-Specialty Platform
                        </span>
                    </div>
                </Link>

                <nav
                    aria-label="Primary landing navigation"
                    className="hidden items-center gap-0.5 lg:flex xl:gap-1"
                >
                    {NAV_LINKS.map(link => (
                        <a
                            key={link.href}
                            href={link.href}
                            className="whitespace-nowrap rounded-lg px-2 py-2 text-[13px] font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 xl:px-3.5 xl:text-sm dark:text-slate-300 dark:hover:bg-white/5 dark:hover:text-white"
                        >
                            {link.label}
                        </a>
                    ))}
                    <Link
                        href="/pricing"
                        className="whitespace-nowrap rounded-lg px-2 py-2 text-[13px] font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 xl:px-3.5 xl:text-sm dark:text-slate-300 dark:hover:bg-white/5 dark:hover:text-white"
                    >
                        Pricing
                    </Link>
                    <Link
                        href="/faq"
                        className="whitespace-nowrap rounded-lg px-2 py-2 text-[13px] font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 xl:px-3.5 xl:text-sm dark:text-slate-300 dark:hover:bg-white/5 dark:hover:text-white"
                    >
                        FAQ
                    </Link>
                    <Link
                        href="/guide"
                        className="whitespace-nowrap rounded-lg px-2 py-2 text-[13px] font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 xl:px-3.5 xl:text-sm dark:text-slate-300 dark:hover:bg-white/5 dark:hover:text-white"
                    >
                        Guide
                    </Link>
                </nav>

                <div className="hidden shrink-0 items-center gap-2 lg:flex">
                    <ModeToggle />
                    <Button
                        asChild
                        variant="ghost"
                        size="sm"
                        className="whitespace-nowrap text-slate-700 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-200 dark:hover:bg-white/10 dark:hover:text-white"
                    >
                        <Link href="/login">Sign In</Link>
                    </Button>
                    <Button
                        asChild
                        size="sm"
                        className="whitespace-nowrap border-0 bg-gradient-to-r from-teal-700 to-blue-700 font-semibold text-white shadow-md shadow-teal-700/20 hover:from-teal-800 hover:to-blue-800 dark:from-teal-400 dark:to-blue-500 dark:text-slate-950 dark:hover:from-teal-300 dark:hover:to-blue-400"
                    >
                        <Link href="/signup">
                            Start Free Setup
                            <ArrowRight className="ml-1.5 h-3.5 w-3.5" aria-hidden="true" />
                        </Link>
                    </Button>
                </div>

                <div className="flex shrink-0 items-center gap-1.5 lg:hidden">
                    <ModeToggle />
                    <Sheet open={isOpen} onOpenChange={setIsOpen}>
                        <SheetTrigger asChild>
                            <Button
                                variant="ghost"
                                size="icon"
                                aria-label="Open navigation menu"
                                className="h-10 w-10 text-slate-700 dark:text-slate-200"
                            >
                                <Menu className="h-5 w-5" aria-hidden="true" />
                            </Button>
                        </SheetTrigger>
                        <SheetContent
                            side="right"
                            className="w-[min(86vw,18rem)] gap-0 overflow-y-auto border-slate-200 bg-white px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] dark:border-white/10 dark:bg-[#080d18]"
                        >
                            <SheetHeader className="px-0 pt-4 pb-2 pr-8 text-left">
                                <SheetTitle className="flex items-center gap-2 text-slate-900 dark:text-white">
                                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-teal-700 to-blue-700 text-white dark:from-teal-400 dark:to-blue-500 dark:text-slate-950">
                                        <Stethoscope className="h-4 w-4" aria-hidden="true" />
                                    </span>
                                    <span className="truncate">{APP_BRAND.name}</span>
                                </SheetTitle>
                            </SheetHeader>
                            <nav
                                aria-label="Mobile landing navigation"
                                className="mt-5 flex flex-col gap-1"
                            >
                                {NAV_LINKS.map(link => (
                                    <a
                                        key={link.href}
                                        href={link.href}
                                        onClick={() => setIsOpen(false)}
                                        className="flex min-h-11 items-center rounded-lg px-3 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/5"
                                    >
                                        {link.label}
                                    </a>
                                ))}
                                <Link
                                    href="/pricing"
                                    onClick={() => setIsOpen(false)}
                                    className="flex min-h-11 items-center rounded-lg px-3 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/5"
                                >
                                    Pricing
                                </Link>
                                <Link
                                    href="/faq"
                                    onClick={() => setIsOpen(false)}
                                    className="flex min-h-11 items-center rounded-lg px-3 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/5"
                                >
                                    FAQ
                                </Link>
                                <Link
                                    href="/guide"
                                    onClick={() => setIsOpen(false)}
                                    className="flex min-h-11 items-center rounded-lg px-3 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/5"
                                >
                                    User Guide
                                </Link>
                                <Link
                                    href="/portal"
                                    onClick={() => setIsOpen(false)}
                                    className="flex min-h-11 items-center rounded-lg px-3 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/5"
                                >
                                    Patient Portal
                                </Link>
                            </nav>
                            <div className="mt-6 flex flex-col gap-2 border-t border-slate-200 pt-5 dark:border-white/10">
                                <Button asChild variant="outline" className="h-11 w-full">
                                    <Link href="/login" onClick={() => setIsOpen(false)}>
                                        Sign In
                                    </Link>
                                </Button>
                                <Button
                                    asChild
                                    className="h-11 w-full border-0 bg-gradient-to-r from-teal-700 to-blue-700 font-semibold text-white hover:from-teal-800 hover:to-blue-800 dark:from-teal-400 dark:to-blue-500 dark:text-slate-950"
                                >
                                    <Link href="/signup" onClick={() => setIsOpen(false)}>
                                        Start Free Setup
                                    </Link>
                                </Button>
                            </div>
                        </SheetContent>
                    </Sheet>
                </div>
            </div>
        </header>
    )
}
