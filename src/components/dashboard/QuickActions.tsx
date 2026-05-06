'use client'

import Link from 'next/link'
import { UserPlus, CalendarPlus, Syringe, Receipt } from 'lucide-react'

const actions = [
    {
        icon: UserPlus,
        label: 'New Patient',
        description: 'Register a patient',
        href: '/patients/new',
        color: 'text-teal-400',
        bg: 'bg-teal-500/10',
        border: 'border-teal-500/20',
        glow: 'hover:shadow-[0_0_20px_rgba(45,212,191,0.2)]',
        iconBg: 'bg-teal-500/15',
    },
    {
        icon: CalendarPlus,
        label: 'New Appointment',
        description: 'Schedule a visit',
        href: '/appointments/new',
        color: 'text-blue-400',
        bg: 'bg-blue-500/10',
        border: 'border-blue-500/20',
        glow: 'hover:shadow-[0_0_20px_rgba(59,130,246,0.2)]',
        iconBg: 'bg-blue-500/15',
    },
    {
        icon: Syringe,
        label: 'New Treatment',
        description: 'Record a treatment',
        href: '/treatments/new',
        color: 'text-purple-400',
        bg: 'bg-purple-500/10',
        border: 'border-purple-500/20',
        glow: 'hover:shadow-[0_0_20px_rgba(168,85,247,0.2)]',
        iconBg: 'bg-purple-500/15',
    },
    {
        icon: Receipt,
        label: 'New Invoice',
        description: 'Create a bill',
        href: '/billing/new',
        color: 'text-amber-400',
        bg: 'bg-amber-500/10',
        border: 'border-amber-500/20',
        glow: 'hover:shadow-[0_0_20px_rgba(251,191,36,0.2)]',
        iconBg: 'bg-amber-500/15',
    },
]

export function QuickActions() {
    return (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {actions.map((action, i) => {
                const Icon = action.icon
                return (
                    <Link
                        key={action.href}
                        href={action.href}
                        className={`group relative flex items-center gap-3 p-4 rounded-xl border ${action.border} ${action.bg} ${action.glow} hover:-translate-y-0.5 transition-all duration-200 overflow-hidden animate-float-up`}
                        style={{ animationDelay: `${i * 80}ms`, animationFillMode: 'both' }}
                        id={`quick-action-${action.label.toLowerCase().replace(/\s+/g, '-')}`}
                    >
                        {/* Background shimmer on hover */}
                        <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/4 to-transparent -translate-x-full group-hover:translate-x-full transition-transform duration-700" />

                        <div className={`flex items-center justify-center w-9 h-9 rounded-lg ${action.iconBg} shrink-0 group-hover:scale-110 transition-transform duration-200`}>
                            <Icon className={`w-4.5 h-4.5 ${action.color}`} />
                        </div>
                        <div className="min-w-0">
                            <p className={`text-sm font-semibold leading-none ${action.color}`}>{action.label}</p>
                            <p className="text-xs text-muted-foreground mt-1 truncate">{action.description}</p>
                        </div>
                    </Link>
                )
            })}
        </div>
    )
}
