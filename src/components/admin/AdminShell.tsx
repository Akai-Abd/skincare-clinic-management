'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
    Activity,
    ArrowLeft,
    BarChart3,
    BellRing,
    Building2,
    KeyRound,
    LayoutDashboard,
    LogOut,
    Menu,
    Package,
    Settings,
    ShieldCheck,
    TicketPercent,
    X,
} from 'lucide-react'
import { toast } from 'sonner'
import {
    canViewAdminNavItem,
    type AdminPermission,
    type PlatformAdminRole,
} from '@/lib/auth/admin-rbac'
import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'
import { ModeToggle } from '@/components/ui/mode-toggle'
import { cn } from '@/lib/utils'

interface AdminShellProps {
    adminEmail: string
    role?: PlatformAdminRole
    isEnvAllowlisted?: boolean
    children: React.ReactNode
}

interface AdminNavItem {
    href: string
    label: string
    icon: typeof LayoutDashboard
    exact: boolean
    permission: AdminPermission
    requiresEnvAllowlist?: boolean
}

const ADMIN_NAV_ITEMS: readonly AdminNavItem[] = [
    { href: '/admin', label: 'Overview', icon: LayoutDashboard, exact: true, permission: 'overview:read' },
    { href: '/admin/subscriptions', label: 'Subscriptions & Licenses', icon: KeyRound, exact: false, permission: 'subscriptions:read' },
    { href: '/admin/clinics', label: 'Hospitals', icon: Building2, exact: false, permission: 'clinics:read' },
    { href: '/admin/renewals', label: 'Renewals & Radar', icon: BellRing, exact: false, permission: 'renewals:read' },
    { href: '/admin/analytics', label: 'Analytics', icon: BarChart3, exact: false, permission: 'analytics:read' },
    { href: '/admin/plans', label: 'Plans & Pricing', icon: Package, exact: false, permission: 'plans:manage' },
    { href: '/admin/coupons', label: 'Coupons', icon: TicketPercent, exact: false, permission: 'coupons:manage' },
    { href: '/admin/audit', label: 'Audit & Health', icon: Activity, exact: false, permission: 'audit:read' },
    { href: '/admin/settings', label: 'Governance & Keys', icon: Settings, exact: false, permission: 'governance:manage' },
]

export function AdminShell({
    adminEmail,
    role = 'support',
    isEnvAllowlisted = false,
    children,
}: AdminShellProps) {
    const pathname = usePathname()
    const [mobileOpen, setMobileOpen] = useState(false)
    const [signingOut, setSigningOut] = useState(false)

    const visibleNavItems = ADMIN_NAV_ITEMS.filter((item) =>
        canViewAdminNavItem(item, role, isEnvAllowlisted),
    )

    useEffect(() => {
        if (!mobileOpen) return
        const previousOverflow = document.body.style.overflow
        document.body.style.overflow = 'hidden'
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setMobileOpen(false)
        }
        window.addEventListener('keydown', handleKeyDown)
        return () => {
            document.body.style.overflow = previousOverflow
            window.removeEventListener('keydown', handleKeyDown)
        }
    }, [mobileOpen])

    const isItemActive = (href: string, exact: boolean) => {
        if (exact) return pathname === href
        return pathname === href || pathname.startsWith(`${href}/`)
    }

    const handleSignOut = async () => {
        setSigningOut(true)
        let redirecting = false
        try {
            const supabase = createClient()
            await supabase.auth.signOut()
            toast.success('Signed out')
            redirecting = true
            window.location.assign('/admin/login')
        } catch {
            toast.error('Unable to sign out right now')
        } finally {
            if (!redirecting) {
                setSigningOut(false)
            }
        }
    }

    const renderNavContent = (onNavigate?: () => void, isMobileDrawer = false) => (
        <div className="flex h-full min-h-0 flex-col">
            <div className="flex items-center justify-between gap-2 border-b border-sidebar-border px-4 py-4 sm:px-5 sm:py-5">
                <Link
                    href="/admin"
                    prefetch={true}
                    onClick={onNavigate}
                    className="flex min-w-0 items-center gap-2.5 rounded-md text-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
                >
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-teal-500/15 text-teal-600 ring-1 ring-teal-500/30 dark:text-teal-300 dark:ring-teal-400/30">
                        <ShieldCheck className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                        <div className="truncate text-sm font-semibold tracking-tight">SaaS Admin</div>
                        <div className="truncate text-[11px] text-muted-foreground">Operator Console</div>
                    </div>
                </Link>
                {isMobileDrawer && (
                    <button
                        type="button"
                        aria-label="Close admin menu"
                        onClick={onNavigate}
                        className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-sidebar-foreground/80 hover:bg-sidebar-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
                    >
                        <X className="h-5 w-5" aria-hidden="true" />
                    </button>
                )}
            </div>

            <nav aria-label="SaaS Admin Navigation" className="min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain px-3 py-4">
                {visibleNavItems.map((item) => {
                    const Icon = item.icon
                    const active = isItemActive(item.href, item.exact)
                    return (
                        <Link
                            key={item.href}
                            href={item.href}
                            prefetch={true}
                            onClick={onNavigate}
                            className={cn(
                                'flex min-h-10 items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring',
                                active
                                    ? 'bg-teal-500/12 text-teal-700 ring-1 ring-teal-500/25 dark:bg-teal-500/15 dark:text-teal-200 dark:ring-teal-400/30'
                                    : 'text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
                            )}
                        >
                            <Icon className={cn('h-4 w-4 shrink-0', active ? 'text-teal-600 dark:text-teal-300' : 'text-muted-foreground')} aria-hidden="true" />
                            <span className="truncate">{item.label}</span>
                        </Link>
                    )
                })}
            </nav>

            <div className="shrink-0 space-y-3 border-t border-sidebar-border p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
                <div className="rounded-lg border border-sidebar-border bg-sidebar-accent/60 px-3 py-2">
                    <div className="text-[11px] uppercase tracking-wider text-muted-foreground">Signed in</div>
                    <div className="truncate text-xs font-medium text-sidebar-foreground" title={adminEmail}>
                        {adminEmail}
                    </div>
                </div>
                <div className="flex items-center justify-between gap-2">
                    <Link
                        href="/dashboard"
                        prefetch={true}
                        onClick={onNavigate}
                        className="flex min-h-9 min-w-0 flex-1 items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-sidebar-foreground/80 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                    >
                        <ArrowLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span className="truncate">Back to hospital app</span>
                    </Link>
                    <ModeToggle />
                </div>
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={signingOut}
                    onClick={handleSignOut}
                    className="h-10 w-full justify-start"
                >
                    <LogOut className="mr-2 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    {signingOut ? 'Signing out...' : 'Sign out'}
                </Button>
            </div>
        </div>
    )

    return (
        <div className="min-h-dvh bg-background text-foreground lg:flex">
            {/* Desktop sidebar */}
            <aside className="hidden lg:sticky lg:top-0 lg:flex lg:h-dvh lg:w-64 lg:shrink-0 lg:flex-col lg:border-r lg:border-sidebar-border lg:bg-sidebar">
                {renderNavContent()}
            </aside>

            {/* Mobile top bar */}
            <header className="sticky top-0 z-30 flex min-h-14 items-center justify-between gap-2 border-b border-sidebar-border bg-sidebar py-2 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] pt-[max(0.5rem,env(safe-area-inset-top))] text-sidebar-foreground lg:hidden">
                <Link href="/admin" prefetch={true} className="flex min-w-0 items-center gap-2 text-sm font-semibold">
                    <ShieldCheck className="h-5 w-5 shrink-0 text-teal-600 dark:text-teal-300" aria-hidden="true" />
                    <span className="truncate">SaaS Admin</span>
                </Link>
                <div className="flex shrink-0 items-center gap-1">
                    <ModeToggle />
                    <button
                        type="button"
                        aria-label={mobileOpen ? 'Close admin menu' : 'Open admin menu'}
                        aria-expanded={mobileOpen}
                        aria-controls="admin-mobile-drawer"
                        onClick={() => setMobileOpen((prev) => !prev)}
                        className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-sidebar-foreground/80 hover:bg-sidebar-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
                    >
                        {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
                    </button>
                </div>
            </header>

            {/* Mobile drawer */}
            {mobileOpen && (
                <div className="fixed inset-0 z-40 flex lg:hidden">
                    <div
                        className="fixed inset-0 bg-black/50 backdrop-blur-[1px]"
                        onClick={() => setMobileOpen(false)}
                        aria-hidden="true"
                    />
                    <aside
                        id="admin-mobile-drawer"
                        role="dialog"
                        aria-modal="true"
                        aria-label="Admin navigation menu"
                        className="relative z-50 flex h-full max-h-dvh w-[min(18rem,85vw)] flex-col border-r border-sidebar-border bg-sidebar pt-[env(safe-area-inset-top)] shadow-2xl"
                    >
                        {renderNavContent(() => setMobileOpen(false), true)}
                    </aside>
                </div>
            )}

            <main className="min-w-0 flex-1 overflow-x-clip px-3 py-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-6 lg:px-8 lg:py-8">
                <div className="mx-auto w-full min-w-0 max-w-7xl">{children}</div>
            </main>
        </div>
    )
}
