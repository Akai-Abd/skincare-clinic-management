'use client'

import { useMemo, useState } from 'react'
import {
    Activity,
    Apple,
    Baby,
    Bone,
    Brain,
    Droplets,
    Dumbbell,
    Ear,
    Eye,
    Filter,
    HeartHandshake,
    HeartPulse,
    Scissors,
    ShieldAlert,
    Sliders,
    Smile,
    Sparkles,
    Stethoscope,
    Utensils,
    Wind,
    type LucideIcon,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import type { SpecialtySummary } from '@/lib/landing-data'
import { cn } from '@/lib/utils'

type FilterKey = 'all' | 'primary' | 'specialist' | 'widgets'

const SPECIALTY_ICONS: Record<string, LucideIcon> = {
    Activity,
    Apple,
    Baby,
    Bone,
    Brain,
    Droplets,
    Dumbbell,
    Ear,
    Eye,
    Filter,
    HeartHandshake,
    HeartPulse,
    Scissors,
    ShieldAlert,
    Sliders,
    Smile,
    Sparkles,
    Stethoscope,
    Utensils,
    Wind,
}

const FILTERS: readonly { key: FilterKey; label: string }[] = [
    { key: 'all', label: 'All Specialties' },
    { key: 'primary', label: 'Primary & Core' },
    { key: 'specialist', label: 'Specialist & Custom' },
    { key: 'widgets', label: 'With Interactive Widgets' },
]

export function SpecialtyShowcase({ specialties }: { specialties: SpecialtySummary[] }) {
    const [activeFilter, setActiveFilter] = useState<FilterKey>('all')

    const filtered = useMemo(() => {
        if (activeFilter === 'primary') {
            return specialties.filter(item => item.tier === 'primary')
        }
        if (activeFilter === 'specialist') {
            return specialties.filter(item => item.tier === 'specialist')
        }
        if (activeFilter === 'widgets') {
            return specialties.filter(item => item.widgetLabels.length > 0)
        }
        return specialties
    }, [activeFilter, specialties])

    return (
        <section id="specialties" className="scroll-mt-20 py-14 sm:py-20 lg:py-24">
            <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
                <div className="mx-auto max-w-3xl text-center">
                    <Badge
                        variant="outline"
                        className="mb-4 border-teal-500/30 bg-teal-500/10 text-teal-700 dark:border-teal-400/30 dark:text-teal-300"
                    >
                        Dynamic Multi-Specialty Engine
                    </Badge>
                    <h2 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl lg:text-4xl dark:text-white">
                        One hospital workspace, adapted to every specialty
                    </h2>
                    <p className="mt-3 text-sm leading-relaxed text-slate-600 sm:mt-4 sm:text-base dark:text-slate-400">
                        Enable one or multiple packs simultaneously during onboarding. Forms,
                        vitals, encounter charts, Rx templates, consent libraries, and clinical
                        widgets reshape automatically.
                    </p>
                </div>

                {/* Filter buttons */}
                <div
                    role="group"
                    aria-label="Filter medical specialties"
                    className="mt-7 flex flex-wrap items-center justify-center gap-2 sm:mt-10"
                >
                    {FILTERS.map(filter => {
                        const isActive = activeFilter === filter.key
                        return (
                            <button
                                key={filter.key}
                                type="button"
                                aria-pressed={isActive}
                                onClick={() => setActiveFilter(filter.key)}
                                className={cn(
                                    'min-h-10 whitespace-nowrap rounded-full px-3.5 py-2 text-xs font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 sm:px-4 sm:text-sm',
                                    isActive
                                        ? 'bg-slate-900 text-white shadow-md dark:bg-gradient-to-r dark:from-teal-400 dark:to-blue-500 dark:text-slate-950'
                                        : 'border border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-300 dark:hover:border-white/20 dark:hover:text-white'
                                )}
                            >
                                {filter.label}
                            </button>
                        )
                    })}
                </div>

                <p className="mt-4 text-center text-xs font-medium text-slate-500 dark:text-slate-400">
                    Showing {filtered.length} of {specialties.length} specialty packs
                </p>

                {/* Specialty Grid */}
                <div className="mt-6 grid grid-cols-1 gap-3 sm:mt-8 sm:grid-cols-2 sm:gap-4 md:grid-cols-3 lg:grid-cols-4">
                    {filtered.map(spec => {
                        const Icon = SPECIALTY_ICONS[spec.iconName] ?? Stethoscope
                        return (
                            <article
                                key={spec.key}
                                className="group flex min-w-0 flex-col rounded-2xl border border-slate-200/80 bg-white/85 p-4 shadow-sm transition-all hover:-translate-y-0.5 hover:border-teal-500/40 hover:shadow-lg hover:shadow-teal-500/5 sm:p-5 dark:border-white/10 dark:bg-white/[0.03] dark:backdrop-blur-md dark:hover:border-teal-400/40 dark:hover:bg-white/[0.05]"
                            >
                                <div className="flex items-start justify-between gap-3">
                                    <span
                                        className="flex h-10 w-10 items-center justify-center rounded-xl text-white shadow-sm"
                                        style={{ backgroundColor: spec.accentColor }}
                                    >
                                        <Icon className="h-5 w-5" aria-hidden="true" />
                                    </span>
                                    <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-slate-500 dark:border-white/10 dark:bg-white/5 dark:text-slate-400">
                                        {spec.tier === 'primary' ? 'Core' : 'Specialist'}
                                    </span>
                                </div>

                                <h3 className="mt-4 text-sm font-semibold text-slate-900 dark:text-white">
                                    {spec.shortLabel}
                                </h3>
                                <p className="mt-1.5 flex-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                                    {spec.description}
                                </p>

                                {spec.widgetLabels.length > 0 && (
                                    <div className="mt-4 flex flex-wrap gap-1.5 border-t border-slate-100 pt-3 dark:border-white/10">
                                        {spec.widgetLabels.map(widgetLabel => (
                                            <span
                                                key={widgetLabel}
                                                className="rounded-md bg-teal-500/10 px-2 py-0.5 text-[10px] font-semibold text-teal-700 dark:bg-teal-400/10 dark:text-teal-300"
                                            >
                                                {widgetLabel}
                                            </span>
                                        ))}
                                    </div>
                                )}
                            </article>
                        )
                    })}
                </div>
            </div>
        </section>
    )
}
