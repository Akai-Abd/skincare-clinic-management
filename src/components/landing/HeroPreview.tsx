'use client'

import { useRef, useState, type KeyboardEvent } from 'react'
import {
    Activity,
    AlertTriangle,
    CheckCircle2,
    ClipboardCheck,
    Clock,
    ListOrdered,
    Lock,
    ShieldAlert,
    Sparkles,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'

type PreviewTabId = 'queue' | 'encounter' | 'safety'

const PREVIEW_TABS: readonly {
    id: PreviewTabId
    label: string
    icon: typeof ListOrdered
}[] = [
    { id: 'queue', label: 'OP Queue', icon: ListOrdered },
    { id: 'encounter', label: 'SOAP Encounter', icon: ClipboardCheck },
    { id: 'safety', label: 'Safety Check', icon: ShieldAlert },
]

const SAMPLE_QUEUE = [
    {
        token: '#10',
        visit: 'Cardiology Follow-Up',
        room: 'Suite 2',
        wait: 'Completed',
        status: 'completed',
    },
    {
        token: '#11',
        visit: 'Dermatology Consultation',
        room: 'Suite 1',
        wait: 'Active · 06m',
        status: 'active',
    },
    {
        token: '#12',
        visit: 'General Medicine Intake',
        room: 'Waiting',
        wait: 'Triage done',
        status: 'waiting',
    },
    {
        token: '#13',
        visit: 'Pediatrics Immunization',
        room: 'Scheduled',
        wait: '11:30 AM',
        status: 'scheduled',
    },
] as const

export function HeroPreview() {
    const [activeTab, setActiveTab] = useState<PreviewTabId>('queue')
    const tabRefs = useRef<(HTMLButtonElement | null)[]>([])

    const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
        let nextIndex = -1
        if (event.key === 'ArrowRight') {
            nextIndex = (index + 1) % PREVIEW_TABS.length
        } else if (event.key === 'ArrowLeft') {
            nextIndex = (index - 1 + PREVIEW_TABS.length) % PREVIEW_TABS.length
        } else if (event.key === 'Home') {
            nextIndex = 0
        } else if (event.key === 'End') {
            nextIndex = PREVIEW_TABS.length - 1
        }
        if (nextIndex === -1) return
        event.preventDefault()
        setActiveTab(PREVIEW_TABS[nextIndex].id)
        tabRefs.current[nextIndex]?.focus()
    }

    return (
        <div className="relative mx-auto w-full min-w-0 max-w-xl motion-safe:animate-float-up">
            {/* Soft ambient glow behind frame */}
            <div
                aria-hidden="true"
                className="pointer-events-none absolute -inset-2 rounded-[1.75rem] bg-gradient-to-tr from-teal-500/20 via-blue-500/15 to-indigo-500/20 blur-2xl sm:-inset-4 sm:rounded-[2rem] dark:from-teal-400/20 dark:via-blue-500/15 dark:to-purple-500/20"
            />

            <div className="relative overflow-hidden rounded-2xl border border-slate-200/90 bg-white/90 shadow-2xl shadow-slate-900/10 backdrop-blur-xl sm:rounded-3xl dark:border-white/15 dark:bg-[#0a101d]/90 dark:shadow-black/60">
                {/* Window bar */}
                <div className="flex items-center justify-between gap-2 border-b border-slate-200/80 bg-slate-50/90 px-3 py-2.5 sm:px-4 sm:py-3 dark:border-white/10 dark:bg-white/[0.03]">
                    <div className="flex items-center gap-1.5 shrink-0" aria-hidden="true">
                        <span className="h-2.5 w-2.5 rounded-full bg-rose-400/80" />
                        <span className="h-2.5 w-2.5 rounded-full bg-amber-400/80" />
                        <span className="h-2.5 w-2.5 rounded-full bg-emerald-400/80" />
                    </div>
                    <span className="min-w-0 flex-1 truncate text-right text-[10px] font-medium text-slate-500 sm:text-[11px] dark:text-slate-400">
                        Live Workspace · Illustrative preview — zero patient data
                    </span>
                </div>

                {/* Accessible tablist */}
                <div
                    role="tablist"
                    aria-label="Workspace preview modules"
                    className="grid grid-cols-3 gap-1 border-b border-slate-200/80 bg-slate-50/50 p-1.5 dark:border-white/10 dark:bg-white/[0.02]"
                >
                    {PREVIEW_TABS.map((tab, index) => {
                        const Icon = tab.icon
                        const isSelected = activeTab === tab.id
                        return (
                            <button
                                key={tab.id}
                                ref={element => {
                                    tabRefs.current[index] = element
                                }}
                                type="button"
                                role="tab"
                                id={`preview-tab-${tab.id}`}
                                aria-selected={isSelected}
                                aria-controls={`preview-panel-${tab.id}`}
                                tabIndex={isSelected ? 0 : -1}
                                onClick={() => setActiveTab(tab.id)}
                                onKeyDown={event => handleTabKeyDown(event, index)}
                                className={cn(
                                    'flex min-h-[50px] flex-col items-center justify-center gap-1 rounded-xl px-1.5 py-1.5 text-center text-[10px] leading-tight font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 sm:min-h-0 sm:flex-row sm:gap-1.5 sm:px-2.5 sm:py-2 sm:text-xs',
                                    isSelected
                                        ? 'bg-white text-slate-900 shadow-sm dark:bg-teal-400/15 dark:text-teal-200 dark:ring-1 dark:ring-teal-400/30'
                                        : 'text-slate-500 hover:bg-white/60 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-white/5 dark:hover:text-white'
                                )}
                            >
                                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                <span className="max-w-full sm:truncate">{tab.label}</span>
                            </button>
                        )
                    })}
                </div>

                {/* Tab panel body */}
                <div className="min-h-[260px] p-3 sm:min-h-[300px] sm:p-5">
                    {activeTab === 'queue' && (
                        <div
                            role="tabpanel"
                            id="preview-panel-queue"
                            aria-labelledby="preview-tab-queue"
                            className="space-y-3"
                        >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="min-w-0">
                                    <p className="text-sm font-semibold text-slate-900 dark:text-white">
                                        Outpatient Token Board
                                    </p>
                                    <p className="text-xs text-slate-500 dark:text-slate-400">
                                        Sample Morning Session · Multi-Specialty Floor
                                    </p>
                                </div>
                                <Badge
                                    variant="outline"
                                    className="shrink-0 border-teal-500/30 bg-teal-500/10 text-teal-700 dark:border-teal-400/30 dark:text-teal-300"
                                >
                                    <Activity className="mr-1 h-3 w-3" aria-hidden="true" />
                                    Live
                                </Badge>
                            </div>

                            <ul className="space-y-2">
                                {SAMPLE_QUEUE.map(row => (
                                    <li
                                        key={row.token}
                                        className={cn(
                                            'flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-3 py-2.5 transition-colors sm:px-3.5',
                                            row.status === 'active'
                                                ? 'border-teal-500/40 bg-teal-500/10 dark:border-teal-400/35 dark:bg-teal-400/10'
                                                : 'border-slate-200/80 bg-slate-50/70 dark:border-white/10 dark:bg-white/[0.03]'
                                        )}
                                    >
                                        <div className="flex min-w-0 flex-1 items-center gap-3">
                                            <span className="flex h-8 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-xs font-bold text-white dark:bg-white/10 dark:text-teal-200">
                                                {row.token}
                                            </span>
                                            <div className="min-w-0">
                                                <p className="text-xs font-semibold text-slate-900 dark:text-white sm:text-sm">
                                                    {row.visit}
                                                </p>
                                                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                                    {row.room}
                                                </p>
                                            </div>
                                        </div>
                                        <span
                                            className={cn(
                                                'inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium',
                                                row.status === 'active' &&
                                                    'bg-teal-600 text-white dark:bg-teal-400 dark:text-slate-950',
                                                row.status === 'completed' &&
                                                    'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
                                                row.status === 'waiting' &&
                                                    'bg-amber-500/15 text-amber-700 dark:text-amber-300',
                                                row.status === 'scheduled' &&
                                                    'bg-slate-200/80 text-slate-600 dark:bg-white/10 dark:text-slate-300'
                                            )}
                                        >
                                            <Clock className="h-3 w-3" aria-hidden="true" />
                                            {row.wait}
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}

                    {activeTab === 'encounter' && (
                        <div
                            role="tabpanel"
                            id="preview-panel-encounter"
                            aria-labelledby="preview-tab-encounter"
                            className="space-y-3"
                        >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="min-w-0">
                                    <p className="text-sm font-semibold text-slate-900 dark:text-white">
                                        SOAP Clinical Note (Sample)
                                    </p>
                                    <p className="text-xs text-slate-500 dark:text-slate-400">
                                        General Medicine + Dermatology Pack
                                    </p>
                                </div>
                                <Badge
                                    variant="outline"
                                    className="shrink-0 border-blue-500/30 bg-blue-500/10 text-blue-700 dark:border-blue-400/30 dark:text-blue-300"
                                >
                                    <Lock className="mr-1 h-3 w-3" aria-hidden="true" />
                                    Signed · Immutable
                                </Badge>
                            </div>

                            <div className="grid gap-2 sm:grid-cols-2">
                                {[
                                    {
                                        tag: 'S',
                                        title: 'Subjective',
                                        text: 'Follow-up evaluation for mild seasonal rash; no fever reported.',
                                    },
                                    {
                                        tag: 'O',
                                        title: 'Objective',
                                        text: 'Vitals stable · Body map zone noted · SpO₂ 99% · BMI auto-calculated.',
                                    },
                                    {
                                        tag: 'A',
                                        title: 'Assessment',
                                        text: 'Localized contact irritation; chronic risk factors reviewed.',
                                    },
                                    {
                                        tag: 'P',
                                        title: 'Plan',
                                        text: 'Atomic Rx issued with verification code + 14-day recall reminder.',
                                    },
                                ].map(item => (
                                    <div
                                        key={item.tag}
                                        className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-white/10 dark:bg-white/[0.03]"
                                    >
                                        <div className="mb-1 flex items-center gap-2">
                                            <span className="flex h-5 w-5 items-center justify-center rounded-md bg-gradient-to-br from-teal-700 to-blue-700 text-[11px] font-bold text-white dark:from-teal-400 dark:to-blue-500 dark:text-slate-950">
                                                {item.tag}
                                            </span>
                                            <span className="text-xs font-semibold text-slate-900 dark:text-white">
                                                {item.title}
                                            </span>
                                        </div>
                                        <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                                            {item.text}
                                        </p>
                                    </div>
                                ))}
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-100/70 px-3 py-2 text-[11px] text-slate-600 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300">
                                <span className="inline-flex items-center gap-1.5 font-medium">
                                    <Sparkles className="h-3.5 w-3.5 shrink-0 text-teal-600 dark:text-teal-300" aria-hidden="true" />
                                    Confidential provider note isolated from non-clinical roles
                                </span>
                                <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                                    Addendum-only
                                </span>
                            </div>
                        </div>
                    )}

                    {activeTab === 'safety' && (
                        <div
                            role="tabpanel"
                            id="preview-panel-safety"
                            aria-labelledby="preview-tab-safety"
                            className="space-y-3"
                        >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="min-w-0">
                                    <p className="text-sm font-semibold text-slate-900 dark:text-white">
                                        Fail-Closed Drug-Allergy Guard
                                    </p>
                                    <p className="text-xs text-slate-500 dark:text-slate-400">
                                        Simulated Cross-Reactivity Interception
                                    </p>
                                </div>
                                <Badge
                                    variant="outline"
                                    className="shrink-0 border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                                >
                                    <AlertTriangle className="mr-1 h-3 w-3" aria-hidden="true" />
                                    Blocked Pending Review
                                </Badge>
                            </div>

                            <div className="rounded-2xl border border-amber-500/35 bg-amber-50/90 p-3.5 sm:p-4 dark:border-amber-400/30 dark:bg-amber-500/10">
                                <div className="flex items-start gap-3">
                                    <ShieldAlert
                                        className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-300"
                                        aria-hidden="true"
                                    />
                                    <div className="space-y-1">
                                        <p className="text-xs font-bold text-amber-900 dark:text-amber-200 sm:text-sm">
                                            Penicillin Class Alert Detected
                                        </p>
                                        <p className="text-xs leading-relaxed text-amber-800/90 dark:text-amber-100/80">
                                            Draft item matches a recorded beta-lactam sensitivity.
                                            Issuance is paused until the provider swaps medicine or
                                            records an explicit clinical override reason.
                                        </p>
                                    </div>
                                </div>
                            </div>

                            <div className="grid gap-2 sm:grid-cols-2">
                                <div className="rounded-2xl border border-slate-200/80 bg-slate-50/80 p-3 dark:border-white/10 dark:bg-white/[0.03]">
                                    <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                                        Classes Screened
                                    </p>
                                    <p className="mt-1 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                                        Penicillin, Sulfa, NSAID, Cephalosporin, Fluoroquinolone,
                                        Macrolide, Aspirin, Paracetamol
                                    </p>
                                </div>
                                <div className="rounded-2xl border border-emerald-500/30 bg-emerald-50/70 p-3 dark:border-emerald-400/25 dark:bg-emerald-500/10">
                                    <p className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-800 dark:text-emerald-200">
                                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                        Atomic Rx Transaction
                                    </p>
                                    <p className="mt-1 text-[11px] leading-relaxed text-emerald-700/90 dark:text-emerald-100/80">
                                        Header + line items commit together with a zero-PHI public
                                        verification code.
                                    </p>
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </div>
    )
}
