'use client'

import { useMemo, useState, useSyncExternalStore, useTransition } from 'react'
import Link from 'next/link'
import {
    AlertTriangle,
    BellRing,
    CheckCircle2,
    Loader2,
    Radar,
    RefreshCw,
    Search,
} from 'lucide-react'
import { toast } from 'sonner'
import {
    getAdminRenewalsAndRadar,
    markRenewalReminderSent,
    type AdminRenewalsAndRadarData,
} from '@/actions/admin-renewals'
import {
    buildOnboardingCheckInMessage,
    buildRenewalWhatsAppMessage,
    DAY_MS,
    getRecommendedReminderBucket,
    ONBOARDING_SIGNALS,
    REMINDER_BUCKET_VALUES,
    REMINDER_CHANNELS,
    RENEWAL_BUCKETS,
    type OnboardingSignal,
    type ReminderBucketValue,
    type ReminderChannel,
    type RenewalBucket,
    type RenewalQueueItem,
} from '@/lib/licensing/admin-renewals-schema'
import { buildWhatsAppLink } from '@/lib/whatsapp'
import { cn } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select'
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { WhatsAppIcon } from '@/components/ui/whatsapp-icon'

interface RenewalsRadarClientProps {
    initialData: AdminRenewalsAndRadarData
    initialError?: string | null
    initialNowIso: string
    canMarkReminded: boolean
}

const BUCKET_META: Readonly<
    Record<RenewalBucket, { label: string; badgeClass: string; chipActiveClass: string }>
> = {
    grace_read_only: {
        label: 'Grace (Read-only)',
        badgeClass:
            'border-amber-300 bg-amber-100 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300',
        chipActiveClass:
            'border-amber-400 bg-amber-500/15 text-amber-900 dark:border-amber-400/50 dark:text-amber-200',
    },
    expired: {
        label: 'Expired',
        badgeClass:
            'border-red-300 bg-red-100 text-red-800 dark:border-red-500/30 dark:bg-red-500/15 dark:text-red-300',
        chipActiveClass:
            'border-red-400 bg-red-500/15 text-red-900 dark:border-red-400/50 dark:text-red-200',
    },
    d1: {
        label: '≤ 1 day',
        badgeClass:
            'border-red-300 bg-red-100 text-red-800 dark:border-red-500/30 dark:bg-red-500/15 dark:text-red-300',
        chipActiveClass:
            'border-red-400 bg-red-500/15 text-red-900 dark:border-red-400/50 dark:text-red-200',
    },
    d3: {
        label: '≤ 3 days',
        badgeClass:
            'border-orange-300 bg-orange-100 text-orange-800 dark:border-orange-500/30 dark:bg-orange-500/15 dark:text-orange-300',
        chipActiveClass:
            'border-orange-400 bg-orange-500/15 text-orange-900 dark:border-orange-400/50 dark:text-orange-200',
    },
    d7: {
        label: '≤ 7 days',
        badgeClass:
            'border-amber-300 bg-amber-100 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300',
        chipActiveClass:
            'border-amber-400 bg-amber-500/15 text-amber-900 dark:border-amber-400/50 dark:text-amber-200',
    },
    d14: {
        label: '≤ 14 days',
        badgeClass:
            'border-blue-300 bg-blue-100 text-blue-800 dark:border-blue-500/30 dark:bg-blue-500/15 dark:text-blue-300',
        chipActiveClass:
            'border-blue-400 bg-blue-500/15 text-blue-900 dark:border-blue-400/50 dark:text-blue-200',
    },
}

const SIGNAL_META: Readonly<Record<OnboardingSignal, { label: string; badgeClass: string }>> = {
    no_subscription: {
        label: 'No subscription',
        badgeClass:
            'border-red-300 bg-red-100 text-red-800 dark:border-red-500/30 dark:bg-red-500/15 dark:text-red-300',
    },
    no_specialty: {
        label: 'No specialty',
        badgeClass:
            'border-amber-300 bg-amber-100 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300',
    },
    unaccepted_invites: {
        label: 'Stale invites',
        badgeClass:
            'border-orange-300 bg-orange-100 text-orange-800 dark:border-orange-500/30 dark:bg-orange-500/15 dark:text-orange-300',
    },
    zero_staff_besides_owner: {
        label: 'Solo >3d',
        badgeClass:
            'border-blue-300 bg-blue-100 text-blue-800 dark:border-blue-500/30 dark:bg-blue-500/15 dark:text-blue-300',
    },
    zero_patients: {
        label: 'Zero patients >7d',
        badgeClass:
            'border-purple-300 bg-purple-100 text-purple-800 dark:border-purple-500/30 dark:bg-purple-500/15 dark:text-purple-300',
    },
}

const CHANNEL_LABELS: Readonly<Record<ReminderChannel, string>> = {
    whatsapp: 'WhatsApp',
    email: 'Email',
    phone: 'Phone call',
    manual: 'Manual note',
}

function formatDate(iso: string | null): string {
    if (!iso) return '—'
    const parsed = new Date(iso)
    if (Number.isNaN(parsed.getTime())) return '—'
    return new Intl.DateTimeFormat('en-IN', {
        dateStyle: 'medium',
        timeZone: 'Asia/Kolkata',
    }).format(parsed)
}

function formatDateTime(iso: string | null): string {
    if (!iso) return '—'
    const parsed = new Date(iso)
    if (Number.isNaN(parsed.getTime())) return '—'
    return new Intl.DateTimeFormat('en-IN', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'Asia/Kolkata',
    }).format(parsed)
}

function formatExpiryRelative(row: RenewalQueueItem, referenceMs: number): string {
    if (!row.expiresAt) return 'No expiry date'
    if (row.daysRemaining > 0) {
        return `${row.daysRemaining}d remaining`
    }
    const expiresMs = Date.parse(row.expiresAt)
    if (!Number.isFinite(expiresMs) || !Number.isFinite(referenceMs)) {
        return 'Past expiry'
    }
    const diffMs = referenceMs - expiresMs
    if (diffMs < 0) {
        return 'Manually expired'
    }
    const daysPast = Math.floor(diffMs / DAY_MS)
    return daysPast === 0 ? 'Expired today' : `Expired ${daysPast}d ago`
}

const EMPTY_SUBSCRIBE = () => () => {}

function truncateId(value: string): string {
    if (value.length <= 14) return value
    return `${value.slice(0, 8)}…${value.slice(-4)}`
}

export function RenewalsRadarClient({
    initialData,
    initialError,
    initialNowIso,
    canMarkReminded,
}: RenewalsRadarClientProps) {
    const [data, setData] = useState<AdminRenewalsAndRadarData>(initialData)
    const [referenceNowIso, setReferenceNowIso] = useState<string>(initialNowIso)
    const [error, setError] = useState<string | null>(initialError ?? null)
    const [bucketFilter, setBucketFilter] = useState<'all' | RenewalBucket>('all')
    const [signalFilter, setSignalFilter] = useState<'all' | OnboardingSignal>('all')
    const [renewalSearch, setRenewalSearch] = useState('')
    const [radarSearch, setRadarSearch] = useState('')
    const [isPending, startTransition] = useTransition()

    const [markTarget, setMarkTarget] = useState<RenewalQueueItem | null>(null)
    const [markBucket, setMarkBucket] = useState<ReminderBucketValue>(7)
    const [markChannel, setMarkChannel] = useState<ReminderChannel>('whatsapp')

    const origin = useSyncExternalStore(
        EMPTY_SUBSCRIBE,
        () => window.location.origin,
        () => '',
    )

    const referenceMs = useMemo(() => Date.parse(referenceNowIso), [referenceNowIso])
    const renewalUrl = origin ? `${origin}/settings/subscription` : '/settings/subscription'

    const filteredRenewals = useMemo(() => {
        const needle = renewalSearch.trim().toLowerCase()
        return data.renewals.filter((row) => {
            if (bucketFilter !== 'all' && row.bucket !== bucketFilter) return false
            if (!needle) return true
            return (
                row.clinicName.toLowerCase().includes(needle) ||
                row.planName.toLowerCase().includes(needle) ||
                row.installationId.toLowerCase().includes(needle) ||
                (row.contactEmail?.toLowerCase().includes(needle) ?? false) ||
                (row.contactPhone?.toLowerCase().includes(needle) ?? false)
            )
        })
    }, [data.renewals, bucketFilter, renewalSearch])

    const filteredRadar = useMemo(() => {
        const needle = radarSearch.trim().toLowerCase()
        return data.radar.filter((row) => {
            if (signalFilter !== 'all' && !row.signals.includes(signalFilter)) return false
            if (!needle) return true
            return (
                row.clinicName.toLowerCase().includes(needle) ||
                (row.clinicSlug?.toLowerCase().includes(needle) ?? false) ||
                (row.contactEmail?.toLowerCase().includes(needle) ?? false) ||
                (row.contactPhone?.toLowerCase().includes(needle) ?? false)
            )
        })
    }, [data.radar, signalFilter, radarSearch])

    const graceAndExpiredCount = data.bucketCounts.grace_read_only + data.bucketCounts.expired
    const urgentExpiringCount = data.bucketCounts.d1 + data.bucketCounts.d3
    const remindedCount = useMemo(
        () => data.renewals.filter((row) => row.lastRemindedBucket !== null).length,
        [data.renewals],
    )

    const refreshData = () => {
        startTransition(async () => {
            const res = await getAdminRenewalsAndRadar()
            if (res.success) {
                setData(res.data)
                setReferenceNowIso(res.data.generatedAtIso)
                setError(null)
                toast.success('Renewals & radar refreshed')
            } else {
                setError(res.error)
                toast.error(res.error)
            }
        })
    }

    const openMarkDialog = (row: RenewalQueueItem) => {
        setMarkTarget(row)
        setMarkBucket(getRecommendedReminderBucket(row.bucket))
        setMarkChannel('whatsapp')
    }

    const handleMarkSubmit = (e: React.FormEvent) => {
        e.preventDefault()
        if (!markTarget) return
        startTransition(async () => {
            const res = await markRenewalReminderSent({
                clinicId: markTarget.clinicId,
                bucket: markBucket,
                channel: markChannel,
            })
            if (res.success) {
                setData((prev) => ({
                    ...prev,
                    renewals: prev.renewals.map((row) =>
                        row.clinicId === res.data.clinicId
                            ? {
                                  ...row,
                                  lastRemindedBucket: res.data.bucket,
                                  lastRemindedAt: res.data.lastRemindedAt,
                              }
                            : row,
                    ),
                }))
                toast.success(`Marked D${res.data.bucket} reminder sent via ${CHANNEL_LABELS[res.data.channel]}`)
                setMarkTarget(null)
            } else {
                toast.error(res.error)
            }
        })
    }

    return (
        <div className="space-y-6">
            {error && (
                <Card className="border-red-300 dark:border-red-500/40">
                    <CardContent className="flex items-start gap-2.5 p-4 text-sm text-red-900 dark:text-red-200">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>{error}</span>
                    </CardContent>
                </Card>
            )}

            {data.warnings.length > 0 && (
                <Card className="border-amber-300 dark:border-amber-500/40">
                    <CardContent className="space-y-1 p-4 text-xs text-amber-900 dark:text-amber-200">
                        {data.warnings.map((warning) => (
                            <div key={warning} className="flex items-start gap-2">
                                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                <span>{warning}</span>
                            </div>
                        ))}
                    </CardContent>
                </Card>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-muted-foreground">
                    Snapshot generated {formatDateTime(referenceNowIso)}
                </div>
                <Button type="button" variant="outline" size="sm" onClick={refreshData} disabled={isPending} className="w-full shrink-0 sm:w-auto">
                    {isPending ? (
                        <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                        <RefreshCw className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    Refresh
                </Button>
            </div>

            <Tabs defaultValue="renewals" className="space-y-4">
                <TabsList className="grid w-full grid-cols-2 sm:inline-flex sm:w-auto">
                    <TabsTrigger value="renewals" className="gap-1.5 px-2 text-xs sm:px-3 sm:text-sm">
                        <BellRing className="hidden h-3.5 w-3.5 min-[420px]:inline" aria-hidden="true" />
                        <span className="sm:hidden">Renewals</span>
                        <span className="hidden sm:inline">Renewals &amp; Dunning</span>
                        <Badge variant="secondary" className="ml-0.5 px-1.5 py-0 text-[10px] sm:ml-1">
                            {data.renewals.length}
                        </Badge>
                    </TabsTrigger>
                    <TabsTrigger value="radar" className="gap-1.5 px-2 text-xs sm:px-3 sm:text-sm">
                        <Radar className="hidden h-3.5 w-3.5 min-[420px]:inline" aria-hidden="true" />
                        <span className="sm:hidden">Radar</span>
                        <span className="hidden sm:inline">Onboarding Radar</span>
                        <Badge variant="secondary" className="ml-0.5 px-1.5 py-0 text-[10px] sm:ml-1">
                            {data.radar.length}
                        </Badge>
                    </TabsTrigger>
                </TabsList>

                <TabsContent value="renewals" className="space-y-4">
                    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                        <Card>
                            <CardHeader className="pb-2">
                                <CardDescription>In Queue</CardDescription>
                                <CardTitle className="text-2xl tabular-nums">{data.renewals.length}</CardTitle>
                            </CardHeader>
                        </Card>
                        <Card>
                            <CardHeader className="pb-2">
                                <CardDescription>Grace &amp; Expired</CardDescription>
                                <CardTitle className="text-2xl tabular-nums">{graceAndExpiredCount}</CardTitle>
                            </CardHeader>
                        </Card>
                        <Card>
                            <CardHeader className="pb-2">
                                <CardDescription>Expiring ≤ 3 Days</CardDescription>
                                <CardTitle className="text-2xl tabular-nums">{urgentExpiringCount}</CardTitle>
                            </CardHeader>
                        </Card>
                        <Card>
                            <CardHeader className="pb-2">
                                <CardDescription>Marked Reminded</CardDescription>
                                <CardTitle className="text-2xl tabular-nums">{remindedCount}</CardTitle>
                            </CardHeader>
                        </Card>
                    </div>

                    <Card>
                        <CardHeader className="gap-4">
                            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                                <div className="relative w-full sm:max-w-xs">
                                    <Search
                                        className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground"
                                        aria-hidden="true"
                                    />
                                    <Input
                                        value={renewalSearch}
                                        onChange={(e) => setRenewalSearch(e.target.value)}
                                        placeholder="Search hospital, plan, email, ID..."
                                        aria-label="Search renewals queue"
                                        className="pl-8"
                                    />
                                </div>
                                {!canMarkReminded && (
                                    <span className="text-xs text-muted-foreground">
                                        Read-only view (requires clinics:manage to mark reminders sent)
                                    </span>
                                )}
                            </div>

                            <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by renewal bucket">
                                <button
                                    type="button"
                                    onClick={() => setBucketFilter('all')}
                                    className={cn(
                                        'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                                        bucketFilter === 'all'
                                            ? 'border-teal-500/40 bg-teal-500/15 text-teal-800 dark:text-teal-200'
                                            : 'border-border bg-card text-muted-foreground hover:text-foreground',
                                    )}
                                >
                                    All
                                    <span className="tabular-nums opacity-80">{data.renewals.length}</span>
                                </button>
                                {RENEWAL_BUCKETS.map((bucket) => {
                                    const meta = BUCKET_META[bucket]
                                    const active = bucketFilter === bucket
                                    return (
                                        <button
                                            key={bucket}
                                            type="button"
                                            onClick={() => setBucketFilter(bucket)}
                                            className={cn(
                                                'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                                                active
                                                    ? meta.chipActiveClass
                                                    : 'border-border bg-card text-muted-foreground hover:text-foreground',
                                            )}
                                        >
                                            {meta.label}
                                            <span className="tabular-nums opacity-80">
                                                {data.bucketCounts[bucket]}
                                            </span>
                                        </button>
                                    )
                                })}
                            </div>
                        </CardHeader>

                        <CardContent>
                            {filteredRenewals.length === 0 ? (
                                <p className="py-10 text-center text-sm text-muted-foreground">
                                    No subscriptions match this filter.
                                </p>
                            ) : (
                                <>
                                    <div className="space-y-3 md:hidden">
                                        {filteredRenewals.map((row) => {
                                            const meta = BUCKET_META[row.bucket]
                                            const recommended = getRecommendedReminderBucket(row.bucket)
                                            const waMessage = buildRenewalWhatsAppMessage({
                                                clinicName: row.clinicName,
                                                planName: row.planName,
                                                bucket: row.bucket,
                                                expiryLabel: formatDate(row.expiresAt),
                                                renewalUrl,
                                            })
                                            const waHref = row.contactPhone
                                                ? buildWhatsAppLink(
                                                      row.contactPhone,
                                                      waMessage,
                                                      row.defaultDialCode,
                                                  )
                                                : ''
                                            return (
                                                <div
                                                    key={row.clinicId}
                                                    className="space-y-3 rounded-lg border border-border bg-muted/20 p-3.5"
                                                >
                                                    <div className="flex items-start justify-between gap-2">
                                                        <div className="min-w-0">
                                                            <Link
                                                                href={`/admin/clinics/${row.clinicId}`}
                                                                className="break-words font-medium text-foreground hover:text-teal-700 hover:underline dark:hover:text-teal-300"
                                                            >
                                                                {row.clinicName}
                                                            </Link>
                                                            <div className="text-xs text-muted-foreground">{row.planName}</div>
                                                        </div>
                                                        <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
                                                            <Badge variant="outline" className={meta.badgeClass}>
                                                                {meta.label}
                                                            </Badge>
                                                            {row.statusDrifted && (
                                                                <Badge
                                                                    variant="outline"
                                                                    className="border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300"
                                                                >
                                                                    Drift
                                                                </Badge>
                                                            )}
                                                        </div>
                                                    </div>
                                                    <div className="grid grid-cols-2 gap-2 text-xs">
                                                        <div>
                                                            <div className="text-[11px] uppercase tracking-wide text-muted-foreground">Expiry</div>
                                                            <div className="font-medium tabular-nums text-foreground">{formatDate(row.expiresAt)}</div>
                                                            <div className="text-[11px] tabular-nums text-muted-foreground">{formatExpiryRelative(row, referenceMs)}</div>
                                                        </div>
                                                        <div>
                                                            <div className="text-[11px] uppercase tracking-wide text-muted-foreground">Reminded</div>
                                                            {row.lastRemindedBucket !== null ? (
                                                                <div className="flex flex-wrap items-center gap-1">
                                                                    <Badge
                                                                        variant="outline"
                                                                        className={cn(
                                                                            'text-[11px]',
                                                                            row.lastRemindedBucket <= recommended
                                                                                ? 'border-emerald-300 bg-emerald-100 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300'
                                                                                : 'border-border bg-muted text-muted-foreground',
                                                                        )}
                                                                    >
                                                                        D{row.lastRemindedBucket}
                                                                    </Badge>
                                                                    <span className="text-[11px] text-muted-foreground">{formatDate(row.lastRemindedAt)}</span>
                                                                </div>
                                                            ) : (
                                                                <div className="text-muted-foreground">Not reminded</div>
                                                            )}
                                                        </div>
                                                    </div>
                                                    <div className="space-y-0.5 text-xs">
                                                        <div className="text-foreground">{row.contactPhone || 'No phone'}</div>
                                                        <div className="break-all text-muted-foreground">{row.contactEmail || 'No email'}</div>
                                                        <div className="font-mono text-[11px] text-muted-foreground" title={row.installationId}>
                                                            {truncateId(row.installationId)}
                                                        </div>
                                                    </div>
                                                    <div className="flex flex-wrap gap-2 pt-1">
                                                        {waHref ? (
                                                            <Button asChild variant="outline" size="sm" className="flex-1">
                                                                <a href={waHref} target="_blank" rel="noopener noreferrer">
                                                                    <WhatsAppIcon className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                                                                    WhatsApp
                                                                </a>
                                                            </Button>
                                                        ) : (
                                                            <Button type="button" variant="outline" size="sm" className="flex-1" disabled>
                                                                <WhatsAppIcon className="mr-1.5 h-3.5 w-3.5 opacity-50" aria-hidden="true" />
                                                                No phone
                                                            </Button>
                                                        )}
                                                        {canMarkReminded && (
                                                            <Button
                                                                type="button"
                                                                variant="secondary"
                                                                size="sm"
                                                                className="flex-1"
                                                                disabled={isPending}
                                                                onClick={() => openMarkDialog(row)}
                                                            >
                                                                <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                                                                Mark Sent
                                                            </Button>
                                                        )}
                                                    </div>
                                                </div>
                                            )
                                        })}
                                    </div>
                                    <div className="hidden overflow-x-auto md:block">
                                        <Table>
                                            <TableHeader>
                                                <TableRow>
                                                    <TableHead>Hospital</TableHead>
                                                    <TableHead>Plan</TableHead>
                                                    <TableHead>Bucket</TableHead>
                                            <TableHead>Expiry</TableHead>
                                            <TableHead>Last Reminded</TableHead>
                                            <TableHead>Contact / Install ID</TableHead>
                                            <TableHead className="text-right">Actions</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {filteredRenewals.length === 0 ? (
                                            <TableRow>
                                                <TableCell
                                                    colSpan={7}
                                                    className="py-10 text-center text-sm text-muted-foreground"
                                                >
                                                    No subscriptions match this filter.
                                                </TableCell>
                                            </TableRow>
                                        ) : (
                                            filteredRenewals.map((row) => {
                                                const meta = BUCKET_META[row.bucket]
                                                const recommended = getRecommendedReminderBucket(row.bucket)
                                                const waMessage = buildRenewalWhatsAppMessage({
                                                    clinicName: row.clinicName,
                                                    planName: row.planName,
                                                    bucket: row.bucket,
                                                    expiryLabel: formatDate(row.expiresAt),
                                                    renewalUrl,
                                                })
                                                const waHref = row.contactPhone
                                                    ? buildWhatsAppLink(
                                                          row.contactPhone,
                                                          waMessage,
                                                          row.defaultDialCode,
                                                      )
                                                    : ''

                                                return (
                                                    <TableRow key={row.clinicId}>
                                                        <TableCell className="min-w-[180px]">
                                                            <Link
                                                                href={`/admin/clinics/${row.clinicId}`}
                                                                className="font-medium text-foreground hover:text-teal-700 hover:underline dark:hover:text-teal-300"
                                                            >
                                                                {row.clinicName}
                                                            </Link>
                                                            {row.lastActivityAt && (
                                                                <div className="text-[11px] text-muted-foreground">
                                                                    Last active {formatDate(row.lastActivityAt)}
                                                                </div>
                                                            )}
                                                        </TableCell>
                                                        <TableCell className="whitespace-nowrap text-sm">
                                                            {row.planName}
                                                        </TableCell>
                                                        <TableCell className="whitespace-nowrap">
                                                            <div className="flex flex-wrap items-center gap-1.5">
                                                                <Badge variant="outline" className={meta.badgeClass}>
                                                                    {meta.label}
                                                                </Badge>
                                                                {row.statusDrifted && (
                                                                    <Badge
                                                                        variant="outline"
                                                                        className="border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300"
                                                                        title={`Stored status "${row.storedStatus ?? 'unknown'}" differs from effective "${row.effectiveStatus}"`}
                                                                    >
                                                                        Drift
                                                                    </Badge>
                                                                )}
                                                            </div>
                                                        </TableCell>
                                                        <TableCell className="whitespace-nowrap">
                                                            <div className="text-sm tabular-nums">
                                                                {formatDate(row.expiresAt)}
                                                            </div>
                                                            <div className="text-[11px] text-muted-foreground tabular-nums">
                                                                {formatExpiryRelative(row, referenceMs)}
                                                            </div>
                                                        </TableCell>
                                                        <TableCell className="whitespace-nowrap">
                                                            {row.lastRemindedBucket !== null ? (
                                                                <div>
                                                                    <Badge
                                                                        variant="outline"
                                                                        className={cn(
                                                                            'text-[11px]',
                                                                            row.lastRemindedBucket <= recommended
                                                                                ? 'border-emerald-300 bg-emerald-100 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300'
                                                                                : 'border-border bg-muted text-muted-foreground',
                                                                        )}
                                                                    >
                                                                        D{row.lastRemindedBucket}
                                                                    </Badge>
                                                                    <div className="mt-0.5 text-[11px] text-muted-foreground">
                                                                        {formatDate(row.lastRemindedAt)}
                                                                    </div>
                                                                </div>
                                                            ) : (
                                                                <span className="text-xs text-muted-foreground">
                                                                    Not reminded
                                                                </span>
                                                            )}
                                                        </TableCell>
                                                        <TableCell className="min-w-[180px] text-xs">
                                                            <div className="text-foreground">
                                                                {row.contactPhone || 'No phone'}
                                                            </div>
                                                            <div className="truncate text-muted-foreground" title={row.contactEmail ?? ''}>
                                                                {row.contactEmail || 'No email'}
                                                            </div>
                                                            <div
                                                                className="font-mono text-[11px] text-muted-foreground"
                                                                title={row.installationId}
                                                            >
                                                                {truncateId(row.installationId)}
                                                            </div>
                                                        </TableCell>
                                                        <TableCell className="whitespace-nowrap text-right">
                                                            <div className="inline-flex items-center justify-end gap-2">
                                                                {waHref ? (
                                                                    <Button asChild variant="outline" size="sm">
                                                                        <a
                                                                            href={waHref}
                                                                            target="_blank"
                                                                            rel="noopener noreferrer"
                                                                        >
                                                                            <WhatsAppIcon className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                                                                            WhatsApp
                                                                        </a>
                                                                    </Button>
                                                                ) : (
                                                                    <Button
                                                                        type="button"
                                                                        variant="outline"
                                                                        size="sm"
                                                                        disabled
                                                                        title="No contact phone available"
                                                                    >
                                                                        <WhatsAppIcon className="mr-1.5 h-3.5 w-3.5 opacity-50" aria-hidden="true" />
                                                                        No phone
                                                                    </Button>
                                                                )}
                                                                {canMarkReminded && (
                                                                    <Button
                                                                        type="button"
                                                                        variant="secondary"
                                                                        size="sm"
                                                                        disabled={isPending}
                                                                        onClick={() => openMarkDialog(row)}
                                                                    >
                                                                        <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                                                                        Mark Sent
                                                                    </Button>
                                                                )}
                                                            </div>
                                                        </TableCell>
                                                    </TableRow>
                                                )
                                            })
                                        )}
                                    </TableBody>
                                </Table>
                                    </div>
                                </>
                            )}
                        </CardContent>
                    </Card>
                </TabsContent>

                <TabsContent value="radar" className="space-y-4">
                    <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
                        <Card>
                            <CardHeader className="pb-2">
                                <CardDescription>Flagged Hospitals</CardDescription>
                                <CardTitle className="text-2xl tabular-nums">{data.radar.length}</CardTitle>
                            </CardHeader>
                        </Card>
                        {ONBOARDING_SIGNALS.map((signal) => (
                            <Card key={signal}>
                                <CardHeader className="pb-2">
                                    <CardDescription>{SIGNAL_META[signal].label}</CardDescription>
                                    <CardTitle className="text-2xl tabular-nums">
                                        {data.signalCounts[signal]}
                                    </CardTitle>
                                </CardHeader>
                            </Card>
                        ))}
                    </div>

                    <Card>
                        <CardHeader className="gap-4">
                            <div className="relative w-full sm:max-w-xs">
                                <Search
                                    className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground"
                                    aria-hidden="true"
                                />
                                <Input
                                    value={radarSearch}
                                    onChange={(e) => setRadarSearch(e.target.value)}
                                    placeholder="Search hospital, slug, email, phone..."
                                    aria-label="Search onboarding radar"
                                    className="pl-8"
                                />
                            </div>

                            <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by onboarding signal">
                                <button
                                    type="button"
                                    onClick={() => setSignalFilter('all')}
                                    className={cn(
                                        'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                                        signalFilter === 'all'
                                            ? 'border-teal-500/40 bg-teal-500/15 text-teal-800 dark:text-teal-200'
                                            : 'border-border bg-card text-muted-foreground hover:text-foreground',
                                    )}
                                >
                                    All
                                    <span className="tabular-nums opacity-80">{data.radar.length}</span>
                                </button>
                                {ONBOARDING_SIGNALS.map((signal) => {
                                    const active = signalFilter === signal
                                    return (
                                        <button
                                            key={signal}
                                            type="button"
                                            onClick={() => setSignalFilter(signal)}
                                            className={cn(
                                                'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                                                active
                                                    ? SIGNAL_META[signal].badgeClass
                                                    : 'border-border bg-card text-muted-foreground hover:text-foreground',
                                            )}
                                        >
                                            {SIGNAL_META[signal].label}
                                            <span className="tabular-nums opacity-80">
                                                {data.signalCounts[signal]}
                                            </span>
                                        </button>
                                    )
                                })}
                            </div>
                        </CardHeader>

                        <CardContent>
                            {filteredRadar.length === 0 ? (
                                <p className="py-10 text-center text-sm text-muted-foreground">
                                    No stuck hospitals match this filter.
                                </p>
                            ) : (
                                <>
                                    <div className="space-y-3 md:hidden">
                                        {filteredRadar.map((row) => {
                                            const checkInMessage = buildOnboardingCheckInMessage({
                                                clinicName: row.clinicName,
                                                signals: row.signals,
                                            })
                                            const waHref = row.contactPhone
                                                ? buildWhatsAppLink(
                                                      row.contactPhone,
                                                      checkInMessage,
                                                      row.defaultDialCode,
                                                  )
                                                : ''
                                            return (
                                                <div
                                                    key={row.clinicId}
                                                    className="space-y-3 rounded-lg border border-border bg-muted/20 p-3.5"
                                                >
                                                    <div className="flex items-start justify-between gap-2">
                                                        <div className="min-w-0">
                                                            <Link
                                                                href={`/admin/clinics/${row.clinicId}`}
                                                                className="break-words font-medium text-foreground hover:text-teal-700 hover:underline dark:hover:text-teal-300"
                                                            >
                                                                {row.clinicName}
                                                            </Link>
                                                            <div className="text-[11px] text-muted-foreground">
                                                                Created {formatDate(row.createdAt)}
                                                            </div>
                                                        </div>
                                                        <Badge variant="outline" className="shrink-0 tabular-nums">
                                                            {row.ageDays}d
                                                        </Badge>
                                                    </div>
                                                    <div className="flex flex-wrap gap-1.5">
                                                        {row.signals.map((signal) => (
                                                            <Badge
                                                                key={signal}
                                                                variant="outline"
                                                                className={SIGNAL_META[signal].badgeClass}
                                                            >
                                                                {SIGNAL_META[signal].label}
                                                            </Badge>
                                                        ))}
                                                    </div>
                                                    <div className="grid grid-cols-3 gap-2 text-[11px] text-muted-foreground">
                                                        <div>
                                                            <div>Staff</div>
                                                            <div className="font-medium tabular-nums text-foreground">
                                                                {row.nonOwnerStaffCount < 0 ? 'Unavailable' : row.nonOwnerStaffCount}
                                                            </div>
                                                        </div>
                                                        <div>
                                                            <div>Invites</div>
                                                            <div className="font-medium tabular-nums text-foreground">
                                                                {row.staleInviteCount < 0 ? 'Unavailable' : row.staleInviteCount}
                                                            </div>
                                                        </div>
                                                        <div>
                                                            <div>Active</div>
                                                            <div className="font-medium text-foreground">{formatDate(row.lastActivityAt)}</div>
                                                        </div>
                                                    </div>
                                                    <div className="space-y-0.5 text-xs">
                                                        <div className="text-foreground">{row.contactPhone || 'No phone'}</div>
                                                        <div className="break-all text-muted-foreground">{row.contactEmail || 'No email'}</div>
                                                    </div>
                                                    <div className="flex flex-wrap gap-2 pt-1">
                                                        {waHref && (
                                                            <Button asChild variant="outline" size="sm" className="flex-1">
                                                                <a href={waHref} target="_blank" rel="noopener noreferrer">
                                                                    <WhatsAppIcon className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                                                                    Check in
                                                                </a>
                                                            </Button>
                                                        )}
                                                        <Button asChild variant="secondary" size="sm" className="flex-1">
                                                            <Link href={`/admin/clinics/${row.clinicId}`}>
                                                                Hospital 360°
                                                            </Link>
                                                        </Button>
                                                    </div>
                                                </div>
                                            )
                                        })}
                                    </div>
                                    <div className="hidden overflow-x-auto md:block">
                                        <Table>
                                            <TableHeader>
                                                <TableRow>
                                                    <TableHead>Hospital</TableHead>
                                                    <TableHead>Age</TableHead>
                                                    <TableHead>Signals</TableHead>
                                            <TableHead>Onboarding Details</TableHead>
                                            <TableHead>Contact</TableHead>
                                            <TableHead className="text-right">Actions</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {filteredRadar.length === 0 ? (
                                            <TableRow>
                                                <TableCell
                                                    colSpan={6}
                                                    className="py-10 text-center text-sm text-muted-foreground"
                                                >
                                                    No stuck hospitals match this filter.
                                                </TableCell>
                                            </TableRow>
                                        ) : (
                                            filteredRadar.map((row) => {
                                                const checkInMessage = buildOnboardingCheckInMessage({
                                                    clinicName: row.clinicName,
                                                    signals: row.signals,
                                                })
                                                const waHref = row.contactPhone
                                                    ? buildWhatsAppLink(
                                                          row.contactPhone,
                                                          checkInMessage,
                                                          row.defaultDialCode,
                                                      )
                                                    : ''

                                                return (
                                                    <TableRow key={row.clinicId}>
                                                        <TableCell className="min-w-[180px]">
                                                            <Link
                                                                href={`/admin/clinics/${row.clinicId}`}
                                                                className="font-medium text-foreground hover:text-teal-700 hover:underline dark:hover:text-teal-300"
                                                            >
                                                                {row.clinicName}
                                                            </Link>
                                                            <div className="text-[11px] text-muted-foreground">
                                                                Created {formatDate(row.createdAt)}
                                                            </div>
                                                        </TableCell>
                                                        <TableCell className="whitespace-nowrap text-sm tabular-nums">
                                                            {row.ageDays}d
                                                        </TableCell>
                                                        <TableCell className="min-w-[220px]">
                                                            <div className="flex flex-wrap gap-1.5">
                                                                {row.signals.map((signal) => (
                                                                    <Badge
                                                                        key={signal}
                                                                        variant="outline"
                                                                        className={SIGNAL_META[signal].badgeClass}
                                                                    >
                                                                        {SIGNAL_META[signal].label}
                                                                    </Badge>
                                                                ))}
                                                            </div>
                                                        </TableCell>
                                                        <TableCell className="min-w-[180px] text-xs text-muted-foreground">
                                                            <div>
                                                                Non-owner staff:{' '}
                                                                <span className="font-medium text-foreground tabular-nums">
                                                                    {row.nonOwnerStaffCount < 0
                                                                        ? 'Unavailable'
                                                                        : row.nonOwnerStaffCount}
                                                                </span>
                                                            </div>
                                                            <div>
                                                                Stale invites:{' '}
                                                                <span className="font-medium text-foreground tabular-nums">
                                                                    {row.staleInviteCount < 0
                                                                        ? 'Unavailable'
                                                                        : row.staleInviteCount}
                                                                </span>
                                                            </div>
                                                            <div>
                                                                Last active:{' '}
                                                                <span className="text-foreground">
                                                                    {formatDate(row.lastActivityAt)}
                                                                </span>
                                                            </div>
                                                        </TableCell>
                                                        <TableCell className="min-w-[160px] text-xs">
                                                            <div className="text-foreground">
                                                                {row.contactPhone || 'No phone'}
                                                            </div>
                                                            <div className="truncate text-muted-foreground" title={row.contactEmail ?? ''}>
                                                                {row.contactEmail || 'No email'}
                                                            </div>
                                                        </TableCell>
                                                        <TableCell className="whitespace-nowrap text-right">
                                                            <div className="inline-flex items-center justify-end gap-2">
                                                                {waHref && (
                                                                    <Button asChild variant="outline" size="sm">
                                                                        <a
                                                                            href={waHref}
                                                                            target="_blank"
                                                                            rel="noopener noreferrer"
                                                                        >
                                                                            <WhatsAppIcon className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                                                                            Check in
                                                                        </a>
                                                                    </Button>
                                                                )}
                                                                <Button asChild variant="secondary" size="sm">
                                                                    <Link href={`/admin/clinics/${row.clinicId}`}>
                                                                        Hospital 360°
                                                                    </Link>
                                                                </Button>
                                                            </div>
                                                        </TableCell>
                                                    </TableRow>
                                                )
                                            })
                                        )}
                                    </TableBody>
                                </Table>
                                    </div>
                                </>
                            )}
                        </CardContent>
                    </Card>
                </TabsContent>
            </Tabs>

            <Dialog open={Boolean(markTarget)} onOpenChange={(open) => !open && setMarkTarget(null)}>
                <DialogContent className="sm:max-w-md">
                    <form onSubmit={handleMarkSubmit} className="space-y-4">
                        <DialogHeader>
                            <DialogTitle>Mark Renewal Reminder Sent</DialogTitle>
                            <DialogDescription>
                                {markTarget
                                    ? `Log that a renewal reminder was sent to ${markTarget.clinicName}.`
                                    : ''}
                            </DialogDescription>
                        </DialogHeader>

                        <div className="space-y-3">
                            <div className="space-y-1.5">
                                <Label htmlFor="reminder-bucket">Reminder Bucket</Label>
                                <Select
                                    value={String(markBucket)}
                                    onValueChange={(value) =>
                                        setMarkBucket(Number(value) as ReminderBucketValue)
                                    }
                                >
                                    <SelectTrigger id="reminder-bucket">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {REMINDER_BUCKET_VALUES.map((bucketValue) => (
                                            <SelectItem key={bucketValue} value={String(bucketValue)}>
                                                D{bucketValue} ({bucketValue === 1 ? '≤ 1 day / overdue' : `≤ ${bucketValue} days`})
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>

                            <div className="space-y-1.5">
                                <Label htmlFor="reminder-channel">Channel</Label>
                                <Select
                                    value={markChannel}
                                    onValueChange={(value) => setMarkChannel(value as ReminderChannel)}
                                >
                                    <SelectTrigger id="reminder-channel">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {REMINDER_CHANNELS.map((channel) => (
                                            <SelectItem key={channel} value={channel}>
                                                {CHANNEL_LABELS[channel]}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                        </div>

                        <DialogFooter>
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => setMarkTarget(null)}
                                disabled={isPending}
                            >
                                Cancel
                            </Button>
                            <Button type="submit" disabled={isPending}>
                                {isPending && (
                                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                                )}
                                Confirm Sent
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>
        </div>
    )
}
