'use client'

import { useState, useTransition } from 'react'
import {
    Activity,
    AlertCircle,
    CheckCircle2,
    ChevronLeft,
    ChevronRight,
    Database,
    Download,
    KeyRound,
    Loader2,
    RefreshCw,
    Search,
} from 'lucide-react'
import { toast } from 'sonner'
import {
    exportAdminAuditCsv,
    listAdminAuditAndHealth,
    reconcileDriftedSubscriptionStatuses,
    type AdminAuditAndHealthData,
} from '@/actions/saas-admin'
import { formatAuditActorLabel } from '@/lib/auth/admin-query-helpers'
import { exportToCSV } from '@/lib/export-csv'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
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

interface AuditHealthClientProps {
    initialData: AdminAuditAndHealthData
    canReconcile?: boolean
    initialError?: string | null
}

const AUDIT_ACTIONS = [
    'view',
    'create',
    'update',
    'delete',
    'export',
    'sign',
    'print',
    'invite',
    'login',
    'override',
] as const

const CRON_STATUS_CLASS: Record<'ok' | 'partial_error' | 'error', string> = {
    ok: 'border-emerald-300 bg-emerald-100 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300',
    partial_error: 'border-amber-300 bg-amber-100 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300',
    error: 'border-red-300 bg-red-100 text-red-800 dark:border-red-500/30 dark:bg-red-500/15 dark:text-red-300',
}

const AUDIT_CSV_HEADERS = [
    { label: 'Timestamp (UTC)', key: 'createdAt' },
    { label: 'Action', key: 'action' },
    { label: 'Resource Type', key: 'resourceType' },
    { label: 'Resource ID', key: 'resourceId' },
    { label: 'Hospital', key: 'clinicName' },
    { label: 'Actor Email', key: 'actorEmail' },
    { label: 'Summary', key: 'metadataSummary' },
]

function formatDateTime(iso: string): string {
    return new Intl.DateTimeFormat('en-IN', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'Asia/Kolkata',
    }).format(new Date(iso))
}

function formatCronMetricsSummary(metrics: Record<string, number | string | boolean | null>): string {
    const parts: string[] = []
    if (typeof metrics.recallsMarked === 'number') parts.push(`recalls: ${metrics.recallsMarked}`)
    if (typeof metrics.appointmentsFound === 'number') parts.push(`appts: ${metrics.appointmentsFound}`)
    if (typeof metrics.dispatched === 'number') parts.push(`dispatched: ${metrics.dispatched}`)
    if (typeof metrics.expiringSubscriptionsFound === 'number') parts.push(`expiring: ${metrics.expiringSubscriptionsFound}`)
    if (typeof metrics.driftedSubscriptionsCount === 'number') parts.push(`drifted: ${metrics.driftedSubscriptionsCount}`)
    if (typeof metrics.failedChunks === 'number' && metrics.failedChunks > 0) parts.push(`failedChunks: ${metrics.failedChunks}`)
    if (typeof metrics.subUpdateFailedChunks === 'number' && metrics.subUpdateFailedChunks > 0) {
        parts.push(`subFailed: ${metrics.subUpdateFailedChunks}`)
    }
    return parts.length > 0 ? parts.join(' · ') : '—'
}

export function AuditHealthClient({ initialData, canReconcile = false, initialError }: AuditHealthClientProps) {
    const [data, setData] = useState<AdminAuditAndHealthData>(initialData)
    const [error, setError] = useState<string | null>(initialError ?? null)

    const [search, setSearch] = useState('')
    const [actionFilter, setActionFilter] = useState('all')
    const [resourceType, setResourceType] = useState('')
    const [dateFrom, setDateFrom] = useState('')
    const [dateTo, setDateTo] = useState('')
    const [appliedFilters, setAppliedFilters] = useState({
        search: '',
        action: 'all',
        resourceType: '',
        dateFrom: '',
        dateTo: '',
    })

    const [isPending, startTransition] = useTransition()
    const [isReconciling, setIsReconciling] = useState(false)
    const [isExporting, setIsExporting] = useState(false)

    const buildQueryFilters = (page: number, filters = appliedFilters) => ({
        page,
        pageSize: data.pageSize,
        search: filters.search.trim() || undefined,
        action: filters.action !== 'all' ? filters.action : undefined,
        resourceType: filters.resourceType.trim() || undefined,
        dateFrom: filters.dateFrom || undefined,
        dateTo: filters.dateTo || undefined,
    })

    const loadPage = (page: number, filters = appliedFilters) => {
        startTransition(async () => {
            const res = await listAdminAuditAndHealth(buildQueryFilters(page, filters))
            if (res.success) {
                setData(res.data)
                setError(null)
            } else {
                setError(res.error)
                toast.error(res.error)
            }
        })
    }

    const handleApplyFilters = (e: React.FormEvent) => {
        e.preventDefault()
        const nextFilters = {
            search: search.trim(),
            action: actionFilter,
            resourceType: resourceType.trim(),
            dateFrom,
            dateTo,
        }
        setAppliedFilters(nextFilters)
        loadPage(1, nextFilters)
    }

    const handleResetFilters = () => {
        const empty = { search: '', action: 'all', resourceType: '', dateFrom: '', dateTo: '' }
        setSearch('')
        setActionFilter('all')
        setResourceType('')
        setDateFrom('')
        setDateTo('')
        setAppliedFilters(empty)
        loadPage(1, empty)
    }

    const handleReconcile = async () => {
        setIsReconciling(true)
        try {
            const res = await reconcileDriftedSubscriptionStatuses()
            if (!res.success) {
                toast.error(res.error)
                return
            }
            const { updatedCount, toGraceCount, toExpiredCount, failedCount, hasTruncatedData } = res.data
            const suffix = hasTruncatedData ? ' More drifted rows remain — re-run reconciliation.' : ''
            if (failedCount > 0) {
                toast.warning(
                    `Reconciled ${updatedCount} subscription(s) (${toGraceCount} grace, ${toExpiredCount} expired); ${failedCount} failed.${suffix}`,
                )
            } else {
                toast.success(
                    `Reconciled ${updatedCount} subscription(s) (${toGraceCount} grace, ${toExpiredCount} expired).${suffix}`,
                )
            }
            loadPage(data.page)
        } finally {
            setIsReconciling(false)
        }
    }

    const handleExportCsv = async () => {
        setIsExporting(true)
        try {
            const res = await exportAdminAuditCsv(buildQueryFilters(1, appliedFilters))
            if (!res.success) {
                toast.error(res.error)
                return
            }
            exportToCSV(
                res.data.filename,
                AUDIT_CSV_HEADERS,
                res.data.rows as unknown as Record<string, unknown>[],
            )
            toast.success(
                res.data.truncated || res.data.actorLookupTruncated
                    ? `Exported ${res.data.rows.length} row(s)${res.data.truncated ? ' (capped at maximum export limit)' : ''}${res.data.actorLookupTruncated ? ' — some actor emails exceeded lookup cap and are marked "Unknown actor".' : '.'}`
                    : `Exported ${res.data.rows.length} audit row(s).`,
            )
        } finally {
            setIsExporting(false)
        }
    }

    const missingRequired = data.envReadiness.filter((i) => i.required && !i.configured)
    const startRow = data.totalCount === 0 ? 0 : (data.page - 1) * data.pageSize + 1
    const endRow = Math.min(data.page * data.pageSize, data.totalCount)

    return (
        <div className="space-y-6">
            {error && (
                <div role="alert" className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900 dark:border-red-500/40 dark:bg-red-950/50 dark:text-red-200">
                    {error}
                </div>
            )}

            <Card>
                <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                        <CardTitle className="text-base">Live Health Diagnostics</CardTitle>
                        <CardDescription>
                            Real-time database latency, ECDSA key-pair match, subscription drift reconciliation, and cron history.
                        </CardDescription>
                    </div>
                    <Button variant="outline" size="sm" onClick={() => loadPage(data.page)} disabled={isPending} className="w-full shrink-0 sm:w-auto">
                        <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${isPending ? 'animate-spin' : ''}`} aria-hidden="true" />
                        Refresh
                    </Button>
                </CardHeader>
                <CardContent className="space-y-5">
                    <div className="grid gap-3 sm:grid-cols-3">
                        <div className="flex items-start justify-between gap-3 rounded-lg border border-border bg-muted/40 p-3">
                            <div className="min-w-0">
                                <div className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                                    <Database className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                                    Database Ping
                                </div>
                                <div className="mt-1 text-xs text-muted-foreground">
                                    {data.dbConnected
                                        ? `${data.dbPingMs ?? 0} ms response`
                                        : 'Unavailable or service key missing'}
                                </div>
                            </div>
                            <Badge
                                variant="outline"
                                className={
                                    data.dbConnected
                                        ? 'border-emerald-300 bg-emerald-100 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300'
                                        : 'border-red-300 bg-red-100 text-red-800 dark:border-red-500/30 dark:bg-red-500/15 dark:text-red-300'
                                }
                            >
                                {data.dbConnected ? 'Online' : 'Offline'}
                            </Badge>
                        </div>

                        <div className="flex items-start justify-between gap-3 rounded-lg border border-border bg-muted/40 p-3">
                            <div className="min-w-0">
                                <div className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                                    <KeyRound className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                                    ECDSA Key Pair
                                </div>
                                <div className="mt-1 text-xs text-muted-foreground">
                                    {!data.keyPairStatus.configured
                                        ? 'Private or public key missing'
                                        : data.keyPairStatus.matches
                                            ? 'Derived public key matches env'
                                            : 'Keys do not match'}
                                </div>
                            </div>
                            <Badge
                                variant="outline"
                                className={
                                    !data.keyPairStatus.configured
                                        ? 'border-amber-300 bg-amber-100 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300'
                                        : data.keyPairStatus.matches
                                            ? 'border-emerald-300 bg-emerald-100 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300'
                                            : 'border-red-300 bg-red-100 text-red-800 dark:border-red-500/30 dark:bg-red-500/15 dark:text-red-300'
                                }
                            >
                                {!data.keyPairStatus.configured
                                    ? 'Unset'
                                    : data.keyPairStatus.matches
                                        ? 'Match'
                                        : 'Mismatch'}
                            </Badge>
                        </div>

                        <div className="flex flex-col gap-2 rounded-lg border border-border bg-muted/40 p-3 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
                            <div className="min-w-0">
                                <div className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                                    <Activity className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                                    Drifted Subscriptions
                                </div>
                                <div className="mt-1 text-xs text-muted-foreground">
                                    {data.statusDriftCount === null
                                        ? 'Drift check unavailable'
                                        : `${data.statusDriftCount} stored status${data.statusDriftCount === 1 ? '' : 'es'} behind expiry`}
                                </div>
                            </div>
                            {canReconcile ? (
                                <Button
                                    type="button"
                                    size="sm"
                                    variant={data.statusDriftCount !== null && data.statusDriftCount > 0 ? 'default' : 'outline'}
                                    disabled={isReconciling || !data.dbConnected || data.statusDriftCount === null || data.statusDriftCount === 0}
                                    onClick={handleReconcile}
                                    className={
                                        data.statusDriftCount !== null && data.statusDriftCount > 0
                                            ? 'w-full shrink-0 bg-teal-700 text-white hover:bg-teal-800 sm:w-auto dark:bg-teal-600 dark:hover:bg-teal-500'
                                            : 'w-full shrink-0 sm:w-auto'
                                    }
                                >
                                    {isReconciling && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                                    Reconcile
                                </Button>
                            ) : (
                                <Badge variant="outline" className="w-fit shrink-0 border-border bg-muted text-muted-foreground">
                                    View only
                                </Badge>
                            )}
                        </div>
                    </div>

                    <div className="space-y-2">
                        <div className="text-sm font-medium text-foreground">Cron Run History</div>
                        {data.recentCronRuns.length === 0 ? (
                            <div className="rounded-lg border border-border">
                                <p className="py-6 text-center text-sm text-muted-foreground">
                                    No cron runs recorded yet (migration 20261244 enables run logging).
                                </p>
                            </div>
                        ) : (
                            <>
                                <div className="space-y-2.5 md:hidden">
                                    {data.recentCronRuns.map((run) => (
                                        <div key={run.id} className="space-y-1.5 rounded-lg border border-border bg-muted/20 p-3 text-xs">
                                            <div className="flex items-start justify-between gap-2">
                                                <span className="break-all font-mono font-medium text-foreground">{run.jobName}</span>
                                                <Badge variant="outline" className={`shrink-0 ${CRON_STATUS_CLASS[run.status]}`}>
                                                    {run.status.replace(/_/g, ' ')}
                                                </Badge>
                                            </div>
                                            <div className="flex flex-wrap items-center justify-between gap-2 text-muted-foreground">
                                                <span>{formatDateTime(run.startedAt)}</span>
                                                <span className="tabular-nums">{run.durationMs !== null ? `${run.durationMs} ms` : '—'}</span>
                                            </div>
                                            <div className="break-words font-mono text-[11px] text-muted-foreground">
                                                {formatCronMetricsSummary(run.metrics)}
                                            </div>
                                            {run.errorSummary && (
                                                <div className="break-words font-mono text-[11px] text-red-700 dark:text-red-400">
                                                    {run.errorSummary}
                                                </div>
                                            )}
                                        </div>
                                    ))}
                                </div>
                                <div className="hidden overflow-x-auto rounded-lg border border-border md:block">
                                    <Table>
                                    <TableHeader>
                                        <TableRow>
                                            <TableHead>Job</TableHead>
                                            <TableHead>Status</TableHead>
                                            <TableHead>Started (IST)</TableHead>
                                            <TableHead>Duration</TableHead>
                                            <TableHead>Metrics</TableHead>
                                            <TableHead>Error</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {data.recentCronRuns.map((run) => (
                                            <TableRow key={run.id}>
                                                <TableCell className="font-mono text-xs text-foreground">{run.jobName}</TableCell>
                                                <TableCell>
                                                    <Badge variant="outline" className={CRON_STATUS_CLASS[run.status]}>
                                                        {run.status.replace(/_/g, ' ')}
                                                    </Badge>
                                                </TableCell>
                                                <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                                                    {formatDateTime(run.startedAt)}
                                                </TableCell>
                                                <TableCell className="text-xs text-muted-foreground">
                                                    {run.durationMs !== null ? `${run.durationMs} ms` : '—'}
                                                </TableCell>
                                                <TableCell className="font-mono text-xs text-muted-foreground">
                                                    {formatCronMetricsSummary(run.metrics)}
                                                </TableCell>
                                                <TableCell className="font-mono text-xs text-muted-foreground">
                                                    {run.errorSummary ?? '—'}
                                                </TableCell>
                                            </TableRow>
                                        ))}
                                    </TableBody>
                                </Table>
                                </div>
                            </>
                        )}
                    </div>
                </CardContent>
            </Card>

            <Card>
                <CardHeader>
                    <CardTitle className="text-base">Deployment Environment Readiness</CardTitle>
                    <CardDescription>
                        Boolean presence checks only — secret values are never read into the browser.{' '}
                        {missingRequired.length === 0
                            ? 'All required keys are configured.'
                            : `${missingRequired.length} required key(s) missing.`}
                    </CardDescription>
                </CardHeader>
                <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {data.envReadiness.map((item) => (
                        <div
                            key={item.key}
                            className="flex items-start justify-between gap-3 rounded-lg border border-border bg-muted/40 p-3"
                        >
                            <div className="min-w-0">
                                <div className="text-sm font-medium text-foreground">{item.label}</div>
                                <div className="truncate font-mono text-[11px] text-muted-foreground">{item.key}</div>
                                <div className="mt-1 text-[11px] uppercase tracking-wide text-muted-foreground/80">
                                    {item.category} · {item.required ? 'Required' : 'Optional'}
                                </div>
                            </div>
                            {item.configured ? (
                                <Badge variant="outline" className="shrink-0 border-emerald-300 bg-emerald-100 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300">
                                    <CheckCircle2 className="mr-1 h-3 w-3" aria-hidden="true" />
                                    Set
                                </Badge>
                            ) : (
                                <Badge
                                    variant="outline"
                                    className={
                                        item.required
                                            ? 'shrink-0 border-red-300 bg-red-100 text-red-800 dark:border-red-500/30 dark:bg-red-500/15 dark:text-red-300'
                                            : 'shrink-0 border-amber-300 bg-amber-100 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300'
                                    }
                                >
                                    <AlertCircle className="mr-1 h-3 w-3" aria-hidden="true" />
                                    Missing
                                </Badge>
                            )}
                        </div>
                    ))}
                </CardContent>
            </Card>

            <Card>
                <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                        <CardTitle className="text-base">Immutable Audit Log ({data.totalCount})</CardTitle>
                        <CardDescription>Server-filtered platform &amp; hospital events (secrets and raw UTRs omitted).</CardDescription>
                    </div>
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="w-full shrink-0 sm:w-auto"
                        disabled={isExporting || !data.dbConnected}
                        onClick={handleExportCsv}
                    >
                        {isExporting ? (
                            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                            <Download className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        Export CSV
                    </Button>
                </CardHeader>
                <CardContent className="space-y-4">
                    <form onSubmit={handleApplyFilters} className="grid gap-3 sm:grid-cols-2 md:grid-cols-6">
                        <div className="relative sm:col-span-2 md:col-span-2">
                            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" aria-hidden="true" />
                            <Input
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                placeholder="Search hospital, actor, summary..."
                                aria-label="Search audit logs"
                                className="pl-9"
                            />
                        </div>
                        <Select value={actionFilter} onValueChange={setActionFilter}>
                            <SelectTrigger aria-label="Filter by audit action" className="w-full">
                                <SelectValue placeholder="All actions" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="all">All actions</SelectItem>
                                {AUDIT_ACTIONS.map((action) => (
                                    <SelectItem key={action} value={action}>
                                        {action}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                        <Input
                            value={resourceType}
                            onChange={(e) => setResourceType(e.target.value)}
                            placeholder="Resource type"
                            aria-label="Filter by resource type"
                        />
                        <Input
                            type="date"
                            value={dateFrom}
                            aria-label="Date from"
                            onChange={(e) => setDateFrom(e.target.value)}
                        />
                        <Input
                            type="date"
                            value={dateTo}
                            aria-label="Date to"
                            onChange={(e) => setDateTo(e.target.value)}
                        />
                        <div className="flex gap-2 sm:col-span-2 md:col-span-6">
                            <Button type="submit" size="sm" variant="outline" disabled={isPending} className="flex-1 sm:flex-initial">
                                Apply Filters
                            </Button>
                            <Button type="button" size="sm" variant="ghost" disabled={isPending} onClick={handleResetFilters} className="flex-1 sm:flex-initial">
                                Reset
                            </Button>
                        </div>
                    </form>

                    {data.auditSearchTruncated && (
                        <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 dark:border-amber-500/40 dark:bg-amber-950/50 dark:text-amber-200">
                            Search scanned the most recent matching window only. Narrow the date range, action, or resource type for complete results.
                        </div>
                    )}

                    {data.actorLookupTruncated && (
                        <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 dark:border-amber-500/40 dark:bg-amber-950/50 dark:text-amber-200">
                            Actor email attribution hit the per-request lookup cap. Unresolved human actions are labeled &quot;Unknown actor&quot; — narrow the date range for full email resolution.
                        </div>
                    )}

                    {data.auditLogs.length === 0 ? (
                        <p className="py-10 text-center text-sm text-muted-foreground">
                            No audit entries match the current filters.
                        </p>
                    ) : (
                        <>
                            <div className="space-y-2.5 md:hidden">
                                {data.auditLogs.map((entry) => (
                                    <div key={entry.id} className="space-y-1.5 rounded-lg border border-border bg-muted/20 p-3 text-xs">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <div className="font-medium text-foreground">
                                                {entry.action}{' '}
                                                <span className="font-mono text-[11px] font-normal text-muted-foreground">
                                                    {entry.resourceType}
                                                </span>
                                            </div>
                                            <span className="text-[11px] text-muted-foreground">
                                                {formatDateTime(entry.createdAt)}
                                            </span>
                                        </div>
                                        <div className="break-all text-foreground">
                                            {entry.clinicName ?? 'Platform'}{' '}
                                            <span className="text-muted-foreground">
                                                · {formatAuditActorLabel(entry.actorEmail, entry.hasActorUser)}
                                            </span>
                                        </div>
                                        <div className="break-words font-mono text-[11px] text-muted-foreground">
                                            {entry.metadataSummary}
                                        </div>
                                    </div>
                                ))}
                            </div>
                            <div className="hidden overflow-x-auto md:block">
                                <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>Time (IST)</TableHead>
                                        <TableHead>Action</TableHead>
                                        <TableHead>Scope / Actor</TableHead>
                                        <TableHead>Summary</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {data.auditLogs.map((entry) => (
                                        <TableRow key={entry.id}>
                                            <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                                                {formatDateTime(entry.createdAt)}
                                            </TableCell>
                                            <TableCell>
                                                <div className="text-sm font-medium text-foreground">{entry.action}</div>
                                                <div className="font-mono text-xs text-muted-foreground">{entry.resourceType}</div>
                                            </TableCell>
                                            <TableCell>
                                                <div className="text-sm text-foreground">{entry.clinicName ?? 'Platform'}</div>
                                                <div className="text-xs text-muted-foreground">{formatAuditActorLabel(entry.actorEmail, entry.hasActorUser)}</div>
                                            </TableCell>
                                            <TableCell className="font-mono text-xs text-muted-foreground">
                                                {entry.metadataSummary}
                                            </TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                            </div>
                        </>
                    )}

                    <div className="flex flex-col gap-3 border-t border-border pt-4 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
                        <div>
                            Showing {startRow}–{endRow} of {data.totalCount} event{data.totalCount === 1 ? '' : 's'}
                        </div>
                        <div className="flex items-center justify-between gap-1.5 sm:justify-end sm:gap-2">
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="px-2.5 sm:px-3"
                                disabled={isPending || data.page <= 1}
                                onClick={() => loadPage(data.page - 1)}
                            >
                                <ChevronLeft className="mr-0.5 h-3.5 w-3.5 sm:mr-1" aria-hidden="true" />
                                <span className="min-[420px]:hidden">Prev</span>
                                <span className="hidden min-[420px]:inline">Previous</span>
                            </Button>
                            <span className="whitespace-nowrap px-1 text-center font-medium text-foreground min-[420px]:min-w-[84px]">
                                <span className="min-[420px]:hidden">{data.page} / {data.totalPages}</span>
                                <span className="hidden min-[420px]:inline">Page {data.page} of {data.totalPages}</span>
                            </span>
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="px-2.5 sm:px-3"
                                disabled={isPending || data.page >= data.totalPages}
                                onClick={() => loadPage(data.page + 1)}
                            >
                                Next
                                <ChevronRight className="ml-0.5 h-3.5 w-3.5 sm:ml-1" aria-hidden="true" />
                            </Button>
                        </div>
                    </div>
                </CardContent>
            </Card>
        </div>
    )
}
