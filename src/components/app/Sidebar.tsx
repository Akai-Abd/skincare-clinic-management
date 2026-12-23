'use client'

import Link from 'next/link'
import Image from 'next/image'
import { usePathname } from 'next/navigation'
import { cn, getInitials } from '@/lib/utils'
import { APP_BRAND } from '@/lib/brand'
import {
    LayoutDashboard,
    Users,
    Calendar,
    Syringe,
    Pill,
    FileText,
    Settings,
    LogOut,
    ImageIcon,
    BookTemplate,
    ClipboardList,
    ShieldCheck,
    ChevronRight,
    Clock,
    Stethoscope,
    FlaskConical,
    BellRing,
    UsersRound,
    BarChart3,
    KeyRound,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { getDefaultRouteForRole, isClinicRole } from '@/lib/auth/permissions'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'

interface NavItemDef {
    icon: typeof LayoutDashboard
    label: string
    href: string
    color: string
    glow: string
    bg: string
    moduleKey?: string
    requiredPermission?: string
    requiresPlatformAdmin?: boolean
}

const navGroups: { label: string; items: NavItemDef[] }[] = [
    {
        label: 'Core',
        items: [
            { icon: LayoutDashboard, label: 'Dashboard', href: '/dashboard', color: 'text-teal-400', glow: 'shadow-[0_0_12px_rgba(45,212,191,0.6)]', bg: 'bg-teal-500/10' },
            { icon: Clock, label: 'Live Queue', href: '/queue', moduleKey: 'queue', requiredPermission: 'queue:manage', color: 'text-sky-400', glow: 'shadow-[0_0_12px_rgba(56,189,248,0.6)]', bg: 'bg-sky-500/10' },
            { icon: Users, label: 'Patients', href: '/patients', requiredPermission: 'patients:read', color: 'text-blue-400', glow: 'shadow-[0_0_12px_rgba(59,130,246,0.6)]', bg: 'bg-blue-500/10' },
            { icon: Calendar, label: 'Appointments', href: '/appointments', requiredPermission: 'appointments:read', color: 'text-indigo-400', glow: 'shadow-[0_0_12px_rgba(99,102,241,0.6)]', bg: 'bg-indigo-500/10' },
        ],
    },
    {
        label: 'Clinical',
        items: [
            { icon: Stethoscope, label: 'Encounters', href: '/encounters', moduleKey: 'encounters', requiredPermission: 'encounters:read', color: 'text-emerald-400', glow: 'shadow-[0_0_12px_rgba(52,211,153,0.6)]', bg: 'bg-emerald-500/10' },
            { icon: Syringe, label: 'Procedures', href: '/treatments', moduleKey: 'treatments', requiredPermission: 'treatments:read', color: 'text-purple-400', glow: 'shadow-[0_0_12px_rgba(168,85,247,0.6)]', bg: 'bg-purple-500/10' },
            { icon: FlaskConical, label: 'Labs & Orders', href: '/orders', moduleKey: 'orders', requiredPermission: 'orders:read', color: 'text-cyan-400', glow: 'shadow-[0_0_12px_rgba(34,211,238,0.6)]', bg: 'bg-cyan-500/10' },
            { icon: Pill, label: 'Medicines', href: '/medicines', moduleKey: 'medicines', requiredPermission: 'inventory:read', color: 'text-pink-400', glow: 'shadow-[0_0_12px_rgba(236,72,153,0.6)]', bg: 'bg-pink-500/10' },
            { icon: ClipboardList, label: 'Service Catalog', href: '/treatment-catalog', moduleKey: 'catalog', requiredPermission: 'catalog:manage', color: 'text-cyan-400', glow: 'shadow-[0_0_12px_rgba(34,211,238,0.6)]', bg: 'bg-cyan-500/10' },
            { icon: BookTemplate, label: 'Rx Templates', href: '/prescription-templates', moduleKey: 'templates', requiredPermission: 'templates:manage', color: 'text-emerald-400', glow: 'shadow-[0_0_12px_rgba(52,211,153,0.6)]', bg: 'bg-emerald-500/10' },
            { icon: ImageIcon, label: 'Gallery', href: '/results', moduleKey: 'gallery', requiredPermission: 'treatments:read', color: 'text-violet-400', glow: 'shadow-[0_0_12px_rgba(139,92,246,0.6)]', bg: 'bg-violet-500/10' },
            { icon: BellRing, label: 'Recalls', href: '/recalls', moduleKey: 'recalls', requiredPermission: 'appointments:read', color: 'text-amber-400', glow: 'shadow-[0_0_12px_rgba(251,191,36,0.6)]', bg: 'bg-amber-500/10' },
        ],
    },
    {
        label: 'Admin',
        items: [
            { icon: FileText, label: 'Billing', href: '/billing', requiredPermission: 'billing:read', color: 'text-amber-400', glow: 'shadow-[0_0_12px_rgba(251,191,36,0.6)]', bg: 'bg-amber-500/10' },
            { icon: BarChart3, label: 'Analytics', href: '/analytics', requiredPermission: 'analytics:read', color: 'text-lime-400', glow: 'shadow-[0_0_12px_rgba(163,230,53,0.6)]', bg: 'bg-lime-500/10' },
            { icon: ShieldCheck, label: 'Consents', href: '/consent-forms', requiredPermission: 'consents:read', color: 'text-rose-400', glow: 'shadow-[0_0_12px_rgba(251,113,133,0.6)]', bg: 'bg-rose-500/10' },
            { icon: UsersRound, label: 'Team', href: '/team', requiredPermission: 'staff:manage', color: 'text-blue-400', glow: 'shadow-[0_0_12px_rgba(59,130,246,0.6)]', bg: 'bg-blue-500/10' },
            { icon: Settings, label: 'Settings', href: '/settings', color: 'text-slate-400', glow: 'shadow-[0_0_12px_rgba(148,163,184,0.6)]', bg: 'bg-slate-500/10' },
            { icon: ShieldCheck, label: 'SaaS Admin Console', href: '/admin', requiresPlatformAdmin: true, color: 'text-emerald-400', glow: 'shadow-[0_0_12px_rgba(52,211,153,0.6)]', bg: 'bg-emerald-500/10' },
            { icon: KeyRound, label: 'License Issuer Console', href: '/admin/subscriptions', requiresPlatformAdmin: true, color: 'text-teal-400', glow: 'shadow-[0_0_12px_rgba(45,212,191,0.6)]', bg: 'bg-teal-500/10' },
        ],
    },
]

export const sidebarItems = navGroups.flatMap(g => g.items)

export interface SidebarDoctor {
    full_name: string
    specialization: string
    clinic_name: string
    clinic_logo_url?: string | null
    profile_photo_url?: string | null
    role?: string
    enabled_modules?: string[]
    permissions?: string[]
    is_platform_admin?: boolean
}

export function Sidebar({ doctor }: { doctor?: SidebarDoctor }) {
    const pathname = usePathname()
    const router = useRouter()
    const supabase = createClient()
    const doctorName = doctor?.full_name || 'Doctor'
    const specialization = doctor?.specialization || 'Physician'
    const clinicName = doctor?.clinic_name || APP_BRAND.name
    const avatarSrc = doctor?.profile_photo_url || '/Dr.png'
    const logoSrc = doctor?.clinic_logo_url || '/logo.png'
    const initials = getInitials(doctorName)

    const allowedModules = doctor?.enabled_modules ? new Set(doctor.enabled_modules) : null
    const allowedPerms = doctor?.permissions ? new Set(doctor.permissions) : null
    const homeHref = doctor?.role && isClinicRole(doctor.role) ? getDefaultRouteForRole(doctor.role) : '/dashboard'
    const canViewDashboard = homeHref === '/dashboard'

    const visibleGroups = navGroups
        .map(group => ({
            ...group,
            items: group.items.filter(item => {
                if (item.href === '/dashboard' && !canViewDashboard) {
                    return false
                }
                if (item.moduleKey && allowedModules && !allowedModules.has(item.moduleKey)) {
                    return false
                }
                if (item.requiredPermission && allowedPerms && !allowedPerms.has(item.requiredPermission)) {
                    return false
                }
                if (item.requiresPlatformAdmin && !doctor?.is_platform_admin) {
                    return false
                }
                return true
            }),
        }))
        .filter(group => group.items.length > 0)

    const handleLogout = async () => {
        const { error } = await supabase.auth.signOut()
        if (error) {
            toast.error(error.message)
        } else {
            router.push('/login')
        }
    }

    return (
        <div className="flex flex-col h-full border-r border-white/8 bg-sidebar relative overflow-hidden">
            <div className="absolute top-0 left-0 w-full h-48 bg-gradient-to-b from-teal-500/5 to-transparent pointer-events-none" />

            {/* Logo */}
            <div className="p-5 flex items-center gap-3 border-b border-white/8 relative z-10">
                <Link href={homeHref} className="flex items-center gap-3 group min-w-0">
                    <div className="relative flex items-center justify-center w-10 h-10 rounded-xl overflow-hidden shadow-lg ring-2 ring-teal-400/30 group-hover:ring-teal-400/60 transition-all duration-300 shrink-0">
                        {doctor?.clinic_logo_url ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={logoSrc} alt={`${clinicName} Logo`} className="w-10 h-10 object-contain bg-white p-0.5" />
                        ) : (
                            <Image
                                src="/logo.png"
                                alt={`${clinicName} Logo`}
                                width={40}
                                height={40}
                                className="object-contain bg-white p-0.5"
                                priority
                            />
                        )}
                    </div>
                    <div className="min-w-0">
                        <h1 className="text-lg font-bold bg-gradient-to-r from-teal-400 to-blue-400 bg-clip-text text-transparent leading-none tracking-tight truncate">
                            {clinicName}
                        </h1>
                        <p className="text-[10px] text-muted-foreground font-medium tracking-widest uppercase mt-0.5 truncate">
                            {APP_BRAND.name}
                        </p>
                    </div>
                </Link>
            </div>

            {/* Nav */}
            <nav aria-label="Main navigation" className="flex-1 px-3 py-4 space-y-5 overflow-y-auto relative z-10">
                {visibleGroups.map(group => (
                    <div key={group.label}>
                        <p className="text-[10px] font-semibold text-muted-foreground/60 uppercase tracking-widest px-3 mb-2">
                            {group.label}
                        </p>
                        <div className="space-y-0.5">
                            {group.items.map(item => {
                                const Icon = item.icon
                                const isActive = pathname.startsWith(item.href)
                                return (
                                    <Link
                                        key={item.href}
                                        href={item.href}
                                        aria-current={isActive ? 'page' : undefined}
                                        className={cn(
                                            'group flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 relative overflow-hidden',
                                            isActive
                                                ? `${item.bg} ${item.color} font-semibold`
                                                : 'text-muted-foreground hover:text-foreground hover:bg-white/5'
                                        )}
                                    >
                                        {isActive && (
                                            <span className={cn('absolute left-0 top-1/2 -translate-y-1/2 w-1 h-6 rounded-r-full', item.color.replace('text-', 'bg-'))} />
                                        )}
                                        <span className={cn(
                                            'flex items-center justify-center w-7 h-7 rounded-lg transition-all duration-200',
                                            isActive ? `${item.bg} ${item.glow}` : 'group-hover:bg-white/8'
                                        )}>
                                            <Icon className={cn('w-4 h-4 transition-all duration-200 group-hover:scale-110', isActive ? item.color : '')} />
                                        </span>
                                        <span className="transition-all duration-200 group-hover:translate-x-0.5">{item.label}</span>
                                        {isActive && (
                                            <ChevronRight className={cn('ml-auto w-3 h-3 opacity-50', item.color)} />
                                        )}
                                    </Link>
                                )
                            })}
                        </div>
                    </div>
                ))}
            </nav>

            {/* Profile + Logout */}
            <div className="p-3 border-t border-white/8 relative z-10 space-y-1">
                <div className="flex items-center gap-3 px-3 py-2.5 rounded-xl bg-white/4 border border-white/6">
                    <div className="relative">
                        <div className="w-8 h-8 rounded-full overflow-hidden ring-2 ring-teal-400/40 bg-gradient-to-br from-teal-500 to-blue-600 flex items-center justify-center text-white text-xs font-bold">
                            {doctor?.profile_photo_url ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={avatarSrc} alt={doctorName} className="w-full h-full object-cover" />
                            ) : (
                                initials
                            )}
                        </div>
                        <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 bg-emerald-400 rounded-full border-2 border-sidebar" />
                    </div>
                    <div className="flex-1 min-w-0">
                        <p className="text-xs font-semibold truncate">{doctorName}</p>
                        <p className="text-[10px] text-muted-foreground truncate">{specialization}</p>
                    </div>
                </div>
                <button
                    onClick={handleLogout}
                    className="w-full flex items-center gap-3 px-3 py-2 rounded-xl text-sm text-muted-foreground hover:text-rose-400 hover:bg-rose-500/8 transition-all duration-200 group"
                >
                    <span className="flex items-center justify-center w-7 h-7 rounded-lg group-hover:bg-rose-500/10 transition-colors">
                        <LogOut className="w-4 h-4" />
                    </span>
                    Logout
                </button>
            </div>
        </div>
    )
}
