'use client'

import { useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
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
    resolveAdminRolePermission,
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
    { href: '/admin/subscriptions', label: 'Subscriptions & Licenses', icon: KeyRound, exact: false, permission: 'subscriptions:read', requiresEnvAllowlist: true },
    { href: '/admin/clinics', label: 'Clinics', icon: Building2, exact: false, permission: 'clinics:read' },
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
    const router = useRouter()
    const [mobileOpen, setMobileOpen] = useState(false)
    const [signingOut, setSigningOut] = useState(false)

    const visibleNavItems = ADMIN_NAV_ITEMS.filter(
        (item) =>
            (!item.requiresEnvAllowlist || isEnvAllowlisted) &&
            resolveAdminRolePermission(role, item.permission),
    )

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
            <div className="border-b border-sidebar-border px-5 py-5">
                <Link
                    href="/admin"
                    prefetch={true}
                    onClick={onNavigate}
                    className="flex items-center gap-2.5 text-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring rounded-md"
                >
                    <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-500/15 text-teal-600 ring-1 ring-teal-500/30 dark:text-teal-300 dark:ring-teal-400/30">
                        <ShieldCheck className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                        <div className="truncate text-sm font-semibold tracking-tight">SaaS Admin</div>
                        <div className="truncate text-[11px] text-muted-foreground">Operator Console</div>
                    </div>
                </Link>
            </div>

            <nav aria-label="SaaS Admin Navigation" className="flex-1 space-y-1 px-3 py-4">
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
                                'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring',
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

            <div className="space-y-3 border-t border-sidebar-border p-4">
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
                        className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-sidebar-foreground/80 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                    >
                        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                        Back to clinic app
                    </Link>
                    <ModeToggle />
                </div>
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={signingOut}
                    onClick={handleSignOut}
                    className="w-full justify-start"
                >
                    <LogOut className="mr-2 h-3.5 w-3.5" aria-hidden="true" />
                    {signingOut ? 'Signing out...' : 'Sign out'}
                </Button>
            </div>
        </div>
    )

    return (
        <div className="min-h-screen bg-background text-foreground lg:flex">
            {/* Desktop sidebar */}
            <aside className="hidden lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-64 lg:shrink-0 lg:flex-col lg:border-r lg:border-sidebar-border lg:bg-sidebar">
                {renderNavContent()}
            </aside>

            {/* Mobile top bar */}
            <header className="sticky top-0 z-30 flex items-center justify-between border-b border-sidebar-border bg-sidebar px-4 py-3 text-sidebar-foreground lg:hidden">
                <Link href="/admin" prefetch={true} className="flex items-center gap-2 text-sm font-semibold">
                    <ShieldCheck className="h-5 w-5 text-teal-600 dark:text-teal-300" aria-hidden="true" />
                    SaaS Admin
                </Link>
                <div className="flex items-center gap-1">
                    <ModeToggle />
                    <button
                        type="button"
                        aria-label={mobileOpen ? 'Close admin menu' : 'Open admin menu'}
                        onClick={() => setMobileOpen((prev) => !prev)}
                        className="rounded-lg p-2 text-sidebar-foreground/80 hover:bg-sidebar-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
                    >
                        {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
                    </button>
                </div>
            </header>

            {/* Mobile drawer */}
            {mobileOpen && (
                <div className="fixed inset-0 z-40 flex lg:hidden">
                    <div
                        className="fixed inset-0 bg-black/50"
                        onClick={() => setMobileOpen(false)}
                        aria-hidden="true"
                    />
                    <aside className="relative z-50 flex h-full w-64 flex-col border-r border-sidebar-border bg-sidebar shadow-2xl">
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
