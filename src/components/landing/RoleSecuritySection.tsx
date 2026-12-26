'use client'

import { useState } from 'react'
import Link from 'next/link'
import {
    ArrowRight,
    CheckCircle2,
    Database,
    FileLock2,
    Lock,
    ShieldCheck,
    Users,
    type LucideIcon,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import type { RoleSummary, SecurityPillar } from '@/lib/landing-data'
import { cn } from '@/lib/utils'

const SECURITY_ICONS: Record<string, LucideIcon> = {
    Database,
    FileLock2,
    Lock,
    ShieldCheck,
}

export function RoleSecuritySection({
    roles,
    pillars,
}: {
    roles: RoleSummary[]
    pillars: readonly SecurityPillar[]
}) {
    const [selectedRoleKey, setSelectedRoleKey] = useState(roles[0]?.role ?? 'clinic_owner')
    const activeRole = roles.find(item => item.role === selectedRoleKey) ?? roles[0]
    const coveragePercent = activeRole
        ? Math.round((activeRole.permissionCount / activeRole.totalPermissions) * 100)
        : 0

    return (
        <section
            id="security"
            className="scroll-mt-20 border-y border-slate-200/80 bg-slate-100/70 py-14 sm:py-20 lg:py-24 dark:border-white/10 dark:bg-white/[0.015]"
        >
            <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
                <div className="grid gap-8 lg:grid-cols-2 lg:items-start lg:gap-10">
                    {/* Left: Interactive 9-Role RBAC Explorer */}
                    <div className="min-w-0 space-y-6">
                        <div>
                            <Badge
                                variant="outline"
                                className="mb-3 border-blue-500/30 bg-blue-500/10 text-blue-700 dark:border-blue-400/30 dark:text-blue-300"
                            >
                                <Users className="mr-1.5 h-3 w-3" aria-hidden="true" />
                                Least-Privilege Hospital RBAC
                            </Badge>
                            <h2 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl dark:text-white">
                                Every team member sees exactly what their role requires
                            </h2>
                            <p className="mt-3 text-sm leading-relaxed text-slate-600 sm:text-base dark:text-slate-400">
                                Invite staff with single-use hashed expiring links. Permissions are
                                enforced identically inside Server Actions and PostgreSQL Row Level
                                Security.
                            </p>
                        </div>

                        <div
                            role="group"
                            aria-label="Inspect hospital staff role permissions"
                            className="flex flex-wrap gap-2"
                        >
                            {roles.map(item => {
                                const isActive = item.role === activeRole?.role
                                return (
                                    <button
                                        key={item.role}
                                        type="button"
                                        aria-pressed={isActive}
                                        onClick={() => setSelectedRoleKey(item.role)}
                                        className={cn(
                                            'min-h-10 rounded-full px-3.5 py-2 text-xs font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 sm:min-h-9 sm:py-1.5',
                                            isActive
                                                ? 'bg-gradient-to-r from-teal-700 to-blue-700 text-white shadow-md dark:from-teal-400 dark:to-blue-500 dark:text-slate-950'
                                                : 'border border-slate-200 bg-white text-slate-700 hover:border-slate-300 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300 dark:hover:border-white/25 dark:hover:text-white'
                                        )}
                                    >
                                        {item.label}
                                    </button>
                                )
                            })}
                        </div>

                        {activeRole && (
                            <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm sm:rounded-3xl sm:p-6 dark:border-white/10 dark:bg-[#0a101d]/80 dark:backdrop-blur-md">
                                <div className="flex flex-wrap items-center justify-between gap-3">
                                    <div>
                                        <p className="text-lg font-bold text-slate-900 dark:text-white">
                                            {activeRole.label}
                                        </p>
                                        <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                                            {activeRole.permissionCount} of{' '}
                                            {activeRole.totalPermissions} permissions enabled (
                                            {coveragePercent}%)
                                        </p>
                                    </div>
                                    <span className="rounded-full bg-teal-500/10 px-3 py-1 text-xs font-bold text-teal-700 dark:bg-teal-400/10 dark:text-teal-300">
                                        {activeRole.permissionCount}/{activeRole.totalPermissions}
                                    </span>
                                </div>

                                <div
                                    className="mt-4 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-white/10"
                                    aria-hidden="true"
                                >
                                    <div
                                        className="h-full rounded-full bg-gradient-to-r from-teal-500 to-blue-600 transition-all duration-300 dark:from-teal-400 dark:to-blue-500"
                                        style={{ width: `${coveragePercent}%` }}
                                    />
                                </div>

                                <p className="mt-4 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                                    {activeRole.summary}
                                </p>

                                <div className="mt-5 flex flex-wrap gap-1.5">
                                    {activeRole.domains.map(domain => (
                                        <span
                                            key={domain}
                                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200/80 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-200"
                                        >
                                            <CheckCircle2
                                                className="h-3 w-3 shrink-0 text-teal-600 dark:text-teal-300"
                                                aria-hidden="true"
                                            />
                                            {domain}
                                        </span>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Right: Honest Security & Compliance Pillars */}
                    <div className="min-w-0 space-y-4">
                        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
                            {pillars.map(pillar => {
                                const Icon = SECURITY_ICONS[pillar.iconName] ?? ShieldCheck
                                return (
                                    <div
                                        key={pillar.title}
                                        className="flex gap-3 rounded-2xl border border-slate-200/80 bg-white/90 p-4 shadow-sm sm:gap-4 sm:p-5 dark:border-white/10 dark:bg-white/[0.03] dark:backdrop-blur-md"
                                    >
                                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-500/10 text-teal-700 sm:h-11 sm:w-11 dark:bg-teal-400/10 dark:text-teal-300">
                                            <Icon className="h-5 w-5" aria-hidden="true" />
                                        </span>
                                        <div>
                                            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                                                {pillar.title}
                                            </h3>
                                            <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                                                {pillar.description}
                                            </p>
                                        </div>
                                    </div>
                                )
                            })}
                        </div>

                        <div className="flex flex-col gap-3 rounded-2xl border border-teal-500/25 bg-teal-500/5 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5 dark:border-teal-400/25 dark:bg-teal-400/5">
                            <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                                Want the full architecture, RLS breakdown, and DPDP notes?
                            </p>
                            <Button asChild variant="outline" size="sm" className="w-full sm:w-auto">
                                <Link href="/security">
                                    Read Security Overview
                                    <ArrowRight className="ml-1.5 h-3.5 w-3.5" aria-hidden="true" />
                                </Link>
                            </Button>
                        </div>
                    </div>
                </div>
            </div>
        </section>
    )
}
