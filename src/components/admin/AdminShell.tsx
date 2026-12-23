'use client'

import { useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import {
    Activity,
    ArrowLeft,
    Building2,
    KeyRound,
    LayoutDashboard,
    LogOut,
    Menu,
    Package,
    ShieldCheck,
    TicketPercent,
    X,
} from 'lucide-react'
import { toast } from 'sonner'
import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

interface AdminShellProps {
    adminEmail: string
    children: React.ReactNode
}

const ADMIN_NAV_ITEMS = [
    { href: '/admin', label: 'Overview', icon: LayoutDashboard, exact: true },
    { href: '/admin/subscriptions', label: 'Subscriptions & Licenses', icon: KeyRound, exact: false },
    { href: '/admin/clinics', label: 'Clinics', icon: Building2, exact: false },
    { href: '/admin/plans', label: 'Plans & Pricing', icon: Package, exact: false },
    { href: '/admin/coupons', label: 'Coupons', icon: TicketPercent, exact: false },
    { href: '/admin/audit', label: 'Audit & Health', icon: Activity, exact: false },
] as const

export function AdminShell({ adminEmail, children }: AdminShellProps) {
    const pathname = usePathname()
    const router = useRouter()
    const [mobileOpen, setMobileOpen] = useState(false)
    const [signingOut, setSigningOut] = useState(false)

    const isItemActive = (href: string, exact: boolean) => {
        if (exact) return pathname === href
        return pathname === href || pathname.startsWith(`${href}/`)
    }

    const handleSignOut = async () => {
        setSigningOut(true)
        try {
            const supabase = createClient()
            await supabase.auth.signOut()
            toast.success('Signed out')
            router.push('/admin/login')
            router.refresh()
        } catch {
            toast.error('Unable to sign out right now')
        } finally {
            setSigningOut(false)
        }
    }

    const renderNavContent = (onNavigate?: () => void) => (
        <div className="flex h-full flex-col">
            <div className="border-b border-slate-800 px-5 py-5">
                <Link
                    href="/admin"
                    onClick={onNavigate}
                    className="flex items-center gap-2.5 text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 rounded-md"
                >
                    <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-500/20 text-teal-300 ring-1 ring-teal-400/30">
                        <ShieldCheck className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                        <div className="truncate text-sm font-semibold tracking-tight">SaaS Admin</div>
                        <div className="truncate text-[11px] text-slate-400">Operator Console</div>
                    </div>
                </Link>
            </div>

            <nav aria-label="SaaS Admin Navigation" className="flex-1 space-y-1 px-3 py-4">
                {ADMIN_NAV_ITEMS.map((item) => {
                    const Icon = item.icon
                    const active = isItemActive(item.href, item.exact)
                    return (
                        <Link
                            key={item.href}
                            href={item.href}
                            onClick={onNavigate}
                            className={cn(
                                'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500',
                                active
                                    ? 'bg-teal-500/15 text-teal-200 ring-1 ring-teal-400/30'
                                    : 'text-slate-300 hover:bg-slate-800/80 hover:text-white',
                            )}
                        >
                            <Icon className={cn('h-4 w-4 shrink-0', active ? 'text-teal-300' : 'text-slate-400')} aria-hidden="true" />
                            <span className="truncate">{item.label}</span>
                        </Link>
                    )
                })}
            </nav>

            <div className="space-y-3 border-t border-slate-800 p-4">
                <div className="rounded-lg bg-slate-800/70 px-3 py-2">
                    <div className="text-[11px] uppercase tracking-wider text-slate-400">Signed in</div>
                    <div className="truncate text-xs font-medium text-slate-100" title={adminEmail}>
                        {adminEmail}
                    </div>
                </div>
                <Link
                    href="/dashboard"
                    onClick={onNavigate}
                    className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-slate-300 transition-colors hover:bg-slate-800 hover:text-white"
                >
                    <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    Back to clinic app
                </Link>
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={signingOut}
                    onClick={handleSignOut}
                    className="w-full justify-start border-slate-700 bg-transparent text-slate-200 hover:bg-slate-800 hover:text-white"
                >
                    <LogOut className="mr-2 h-3.5 w-3.5" aria-hidden="true" />
                    {signingOut ? 'Signing out...' : 'Sign out'}
                </Button>
            </div>
        </div>
    )

    return (
        <div data-admin-surface="light" className="min-h-screen bg-slate-50 text-slate-900 lg:flex">
            {/* Desktop sidebar */}
            <aside className="hidden lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-64 lg:shrink-0 lg:flex-col lg:bg-slate-900">
                {renderNavContent()}
            </aside>

            {/* Mobile top bar */}
            <header className="sticky top-0 z-30 flex items-center justify-between border-b border-slate-800 bg-slate-900 px-4 py-3 text-white lg:hidden">
                <Link href="/admin" className="flex items-center gap-2 text-sm font-semibold">
                    <ShieldCheck className="h-5 w-5 text-teal-300" aria-hidden="true" />
                    SaaS Admin
                </Link>
                <button
                    type="button"
                    aria-label={mobileOpen ? 'Close admin menu' : 'Open admin menu'}
                    onClick={() => setMobileOpen((prev) => !prev)}
                    className="rounded-lg p-2 text-slate-200 hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
                >
                    {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
                </button>
            </header>

            {/* Mobile drawer */}
            {mobileOpen && (
                <div className="fixed inset-0 z-40 flex lg:hidden">
                    <div
                        className="fixed inset-0 bg-black/50"
                        onClick={() => setMobileOpen(false)}
                        aria-hidden="true"
                    />
                    <aside className="relative z-50 flex h-full w-64 flex-col bg-slate-900 shadow-2xl">
                        {renderNavContent(() => setMobileOpen(false))}
                    </aside>
                </div>
            )}

            <main className="min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
                <div className="mx-auto max-w-7xl">{children}</div>
            </main>
        </div>
    )
}
