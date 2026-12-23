import Link from 'next/link'
import {
    Activity,
    AlertTriangle,
    ArrowRight,
    BarChart3,
    BellRing,
    Building2,
    Clock,
    IndianRupee,
    KeyRound,
    Package,
    TicketPercent,
} from 'lucide-react'
import { formatAuditActorLabel } from '@/lib/auth/admin-query-helpers'
import { resolveAdminRolePermission } from '@/lib/auth/admin-rbac'
import { requirePlatformAdminPage } from '@/lib/auth/require-platform-admin'
import { getAdminOverviewData } from '@/actions/saas-admin'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table'

export const dynamic = 'force-dynamic'

export const metadata = {
    title: 'SaaS Admin Overview',
}

function formatCurrency(amount: number, currency = 'INR'): string {
    const code = currency.trim().toUpperCase() || 'INR'
    try {
        return new Intl.NumberFormat(code === 'INR' ? 'en-IN' : 'en-US', {
            style: 'currency',
            currency: code,
            minimumFractionDigits: 0,
            maximumFractionDigits: 2,
        }).format(amount)
    } catch {
        return `${code} ${amount.toFixed(2)}`
    }
}

function formatDateTime(iso: string): string {
    return new Intl.DateTimeFormat('en-IN', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'Asia/Kolkata',
    }).format(new Date(iso))
}

const ORDER_STATUS_CLASS: Record<string, string> = {
    pending_payment: 'border-amber-300 bg-amber-100 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300',
    utr_submitted: 'border-blue-300 bg-blue-100 text-blue-800 dark:border-blue-500/30 dark:bg-blue-500/15 dark:text-blue-300',
    approved: 'border-emerald-300 bg-emerald-100 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300',
    rejected: 'border-red-300 bg-red-100 text-red-800 dark:border-red-500/30 dark:bg-red-500/15 dark:text-red-300',
    cancelled: 'border-border bg-muted text-muted-foreground',
}

const CRON_STATUS_CLASS: Record<'ok' | 'partial_error' | 'error', string> = {
    ok: 'border-emerald-300 bg-emerald-100 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300',
    partial_error: 'border-amber-300 bg-amber-100 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300',
    error: 'border-red-300 bg-red-100 text-red-800 dark:border-red-500/30 dark:bg-red-500/15 dark:text-red-300',
}

export default async function AdminOverviewPage() {
    const admin = await requirePlatformAdminPage()
    const canReadRenewals = resolveAdminRolePermission(admin.role, 'renewals:read')
    const canReadAnalytics = resolveAdminRolePermission(admin.role, 'analytics:read')
    const canManagePlans = resolveAdminRolePermission(admin.role, 'plans:manage')
    const canManageCoupons = resolveAdminRolePermission(admin.role, 'coupons:manage')
    const canReadAudit = resolveAdminRolePermission(admin.role, 'audit:read')
    const canOpenSubscriptionsConsole = resolveAdminRolePermission(admin.role, 'subscriptions:read')
    const result = await getAdminOverviewData()

    if (!result.success) {
        return (
            <div className="space-y-6">
                <div>
                    <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                        Overview
                    </h1>
                    <p className="text-sm text-muted-foreground">
                        Platform-wide SaaS metrics, orders, and recent operator activity.
                    </p>
                </div>
                <div
                    role="alert"
                    className="flex flex-col gap-3 rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-900 dark:border-red-500/40 dark:bg-red-950/50 dark:text-red-200 sm:flex-row sm:items-center sm:justify-between"
                >
                    <div className="flex items-start gap-2.5">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" aria-hidden="true" />
                        <span>{result.error}</span>
                    </div>
                    {canReadAudit && (
                        <Button asChild size="sm" variant="outline" className="w-full shrink-0 border-red-300 bg-background text-red-900 hover:bg-red-100 sm:w-auto dark:border-red-500/40 dark:text-red-200 dark:hover:bg-red-950">
                            <Link href="/admin/audit">Check Audit &amp; Health</Link>
                        </Button>
                    )}
                </div>
            </div>
        )
    }

    const {
        metrics,
        currencyBreakdowns,
        statusDriftCount,
        expiringIn14DaysCount,
        lastCronRun,
        stuckClinicsCount,
        recentOrders,
        recentAudit,
        missingRequiredEnvCount,
    } = result.data

    const hasMultipleMrrCurrencies = currencyBreakdowns.mrrByCurrency.length > 1
    const hasMultipleRevCurrencies = currencyBreakdowns.revenueByCurrency.length > 1
    const primaryMrrCurrency = currencyBreakdowns.mrrByCurrency[0]?.currency ?? 'INR'
    const primaryRevCurrency = currencyBreakdowns.revenueByCurrency[0]?.currency ?? primaryMrrCurrency

    const mrrValue = hasMultipleMrrCurrencies
        ? `${currencyBreakdowns.mrrByCurrency.length} currencies`
        : formatCurrency(
              currencyBreakdowns.mrrByCurrency[0]?.estimatedMrrBase ?? metrics.estimatedMrr,
              primaryMrrCurrency,
          )

    const revenueSub = hasMultipleRevCurrencies
        ? `${currencyBreakdowns.revenueByCurrency.reduce((sum, item) => sum + item.orderCount, 0)} approved orders this month (multi-currency)`
        : `${formatCurrency(metrics.revenueThisMonthBase, primaryRevCurrency)} base + ${formatCurrency(metrics.revenueThisMonthGst, primaryRevCurrency)} GST this month`

    const statCards = [
        {
            label: 'Estimated MRR (excl. GST)',
            value: mrrValue,
            sub: revenueSub,
            icon: IndianRupee,
            tone: 'text-emerald-700 bg-emerald-50 border-emerald-200 dark:text-emerald-300 dark:bg-emerald-500/15 dark:border-emerald-500/30',
            currencyBadges:
                hasMultipleMrrCurrencies || hasMultipleRevCurrencies
                    ? [
                          ...currencyBreakdowns.mrrByCurrency.map((item) => ({
                              key: `mrr-${item.currency}`,
                              label: `MRR ${formatCurrency(item.estimatedMrrBase, item.currency)}`,
                          })),
                          ...currencyBreakdowns.revenueByCurrency.map((item) => ({
                              key: `rev-${item.currency}`,
                              label: `Rev ${formatCurrency(item.baseAmount, item.currency)} + ${formatCurrency(item.gstAmount, item.currency)} GST`,
                          })),
                      ]
                    : [],
        },
        {
            label: 'Active / Trial Hospitals',
            value: `${metrics.activeCount} / ${metrics.trialCount}`,
            sub: `${metrics.totalClinics} total · ${metrics.noSubscriptionCount} no sub · ${metrics.suspendedCount} suspended`,
            icon: Building2,
            tone: 'text-teal-700 bg-teal-50 border-teal-200 dark:text-teal-300 dark:bg-teal-500/15 dark:border-teal-500/30',
            currencyBadges: [],
        },
        {
            label: 'Pending UTR Reviews',
            value: String(metrics.pendingOrdersCount),
            sub: `${metrics.activeLicensesCount} active signed licenses`,
            icon: KeyRound,
            tone:
                metrics.pendingOrdersCount > 0
                    ? 'text-blue-700 bg-blue-50 border-blue-200 dark:text-blue-300 dark:bg-blue-500/15 dark:border-blue-500/30'
                    : 'text-muted-foreground bg-muted border-border',
            currencyBadges: [],
        },
        {
            label: 'Expiring in 7d / 14d',
            value: `${metrics.expiringIn7DaysCount} / ${expiringIn14DaysCount}`,
            sub: `${metrics.graceCount} grace · ${metrics.expiredCount} expired`,
            icon: Clock,
            tone:
                metrics.expiringIn7DaysCount > 0
                    ? 'text-amber-700 bg-amber-50 border-amber-200 dark:text-amber-300 dark:bg-amber-500/15 dark:border-amber-500/30'
                    : 'text-muted-foreground bg-muted border-border',
            currencyBadges: [],
        },
    ]

    return (
        <div className="space-y-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                <div>
                    <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                        Overview
                    </h1>
                    <p className="text-sm text-muted-foreground">
                        Platform-wide SaaS metrics, orders, hospitals, and operational readiness.
                    </p>
                </div>
                <div className="flex flex-wrap gap-2">
                    {canReadRenewals && (
                        <Button asChild size="sm" variant="outline">
                            <Link href="/admin/renewals">
                                <BellRing className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                                Renewals &amp; Radar
                            </Link>
                        </Button>
                    )}
                    {canReadAnalytics && (
                        <Button asChild size="sm" variant="outline">
                            <Link href="/admin/analytics">
                                <BarChart3 className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                                Analytics
                            </Link>
                        </Button>
                    )}
                    {canManagePlans && (
                        <Button asChild size="sm" variant="outline">
                            <Link href="/admin/plans">
                                <Package className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                                Plans
                            </Link>
                        </Button>
                    )}
                    {canManageCoupons && (
                        <Button asChild size="sm" variant="outline">
                            <Link href="/admin/coupons">
                                <TicketPercent className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                                Coupons
                            </Link>
                        </Button>
                    )}
                    {canOpenSubscriptionsConsole && (
                        <Button asChild size="sm" className="bg-teal-700 text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500">
                            <Link href="/admin/subscriptions">
                                <KeyRound className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                                License Console
                            </Link>
                        </Button>
                    )}
                </div>
            </div>

            {missingRequiredEnvCount > 0 && (
                <div
                    role="alert"
                    className="flex flex-col gap-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-950/50 dark:text-amber-200 sm:flex-row sm:items-center sm:justify-between"
                >
                    <div className="flex items-start gap-2.5">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden="true" />
                        <span>
                            {missingRequiredEnvCount} required environment variable
                            {missingRequiredEnvCount === 1 ? ' is' : 's are'} missing in this deployment.
                        </span>
                    </div>
                    {canReadAudit && (
                        <Button asChild size="sm" variant="outline" className="w-full shrink-0 border-amber-400 bg-background text-amber-900 hover:bg-amber-100 sm:w-auto dark:border-amber-500/40 dark:text-amber-200 dark:hover:bg-amber-950">
                            <Link href="/admin/audit">View Readiness Checklist</Link>
                        </Button>
                    )}
                </div>
            )}

            {statusDriftCount > 0 && (
                <div
                    role="alert"
                    className="flex flex-col gap-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-950/50 dark:text-amber-200 sm:flex-row sm:items-center sm:justify-between"
                >
                    <div className="flex items-start gap-2.5">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden="true" />
                        <span>
                            {statusDriftCount} subscription{statusDriftCount === 1 ? ' has' : 's have'} drifted from
                            their expiry-evaluated status.
                        </span>
                    </div>
                    {canReadAudit && (
                        <Button asChild size="sm" variant="outline" className="w-full shrink-0 border-amber-400 bg-background text-amber-900 hover:bg-amber-100 sm:w-auto dark:border-amber-500/40 dark:text-amber-200 dark:hover:bg-amber-950">
                            <Link href="/admin/audit">Reconcile Status Drift</Link>
                        </Button>
                    )}
                </div>
            )}

            <div className="grid gap-3 min-[420px]:grid-cols-2 sm:gap-4 xl:grid-cols-4">
                {statCards.map((stat) => {
                    const Icon = stat.icon
                    return (
                        <Card key={stat.label} className="min-w-0">
                            <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pb-2">
                                <CardTitle className="text-xs font-medium text-muted-foreground sm:text-sm">
                                    {stat.label}
                                </CardTitle>
                                <span className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${stat.tone}`}>
                                    <Icon className="h-4 w-4" aria-hidden="true" />
                                </span>
                            </CardHeader>
                            <CardContent>
                                <div className="break-words text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                                    {stat.value}
                                </div>
                                <p className="mt-1 text-xs text-muted-foreground">{stat.sub}</p>
                                {stat.currencyBadges.length > 0 && (
                                    <div className="mt-2 flex flex-wrap gap-1.5">
                                        {stat.currencyBadges.map((badge) => (
                                            <Badge key={badge.key} variant="outline" className="text-[11px] font-normal">
                                                {badge.label}
                                            </Badge>
                                        ))}
                                    </div>
                                )}
                            </CardContent>
                        </Card>
                    )
                })}
            </div>

            <div className="grid gap-4 md:grid-cols-2">
                <Card>
                    <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex items-start gap-3">
                            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-teal-200 bg-teal-50 text-teal-700 dark:border-teal-500/30 dark:bg-teal-500/15 dark:text-teal-300">
                                <BellRing className="h-4 w-4" aria-hidden="true" />
                            </span>
                            <div>
                                <div className="text-sm font-medium text-foreground">
                                    {stuckClinicsCount === null
                                        ? 'Onboarding radar unavailable'
                                        : `${stuckClinicsCount} hospital${stuckClinicsCount === 1 ? '' : 's'} flagged in onboarding radar`}
                                </div>
                                <div className="text-xs text-muted-foreground">
                                    Missing subscription, no specialty, stale invites, or solo &gt;3 days.
                                </div>
                            </div>
                        </div>
                        {canReadRenewals && (
                            <Button asChild size="sm" variant="outline" className="w-full shrink-0 sm:w-auto">
                                <Link href="/admin/renewals">
                                    Open radar
                                    <ArrowRight className="ml-1.5 h-3.5 w-3.5" aria-hidden="true" />
                                </Link>
                            </Button>
                        )}
                    </CardContent>
                </Card>

                <Card>
                    <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex items-start gap-3">
                            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-muted text-muted-foreground">
                                <Activity className="h-4 w-4" aria-hidden="true" />
                            </span>
                            <div>
                                <div className="flex flex-wrap items-center gap-2 text-sm font-medium text-foreground">
                                    <span>Last Reminder Cron Run</span>
                                    {lastCronRun ? (
                                        <Badge variant="outline" className={CRON_STATUS_CLASS[lastCronRun.status]}>
                                            {lastCronRun.status.replace(/_/g, ' ')}
                                        </Badge>
                                    ) : (
                                        <Badge variant="outline" className="border-border bg-muted text-muted-foreground">
                                            none
                                        </Badge>
                                    )}
                                </div>
                                <div className="text-xs text-muted-foreground">
                                    {lastCronRun
                                        ? `${formatDateTime(lastCronRun.startedAt)}${lastCronRun.durationMs !== null ? ` · ${lastCronRun.durationMs}ms` : ''}`
                                        : 'No cron executions recorded yet.'}
                                </div>
                            </div>
                        </div>
                        {canReadAudit && (
                            <Button asChild size="sm" variant="outline" className="w-full shrink-0 sm:w-auto">
                                <Link href="/admin/audit">
                                    View health
                                    <ArrowRight className="ml-1.5 h-3.5 w-3.5" aria-hidden="true" />
                                </Link>
                            </Button>
                        )}
                    </CardContent>
                </Card>
            </div>

            <div className="grid gap-6 xl:grid-cols-2">
                <Card className="min-w-0">
                    <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0">
                            <CardTitle className="text-base">Recent Subscription Orders</CardTitle>
                            <CardDescription>Latest UPI orders across all hospitals.</CardDescription>
                        </div>
                        {canOpenSubscriptionsConsole && (
                            <Link
                                href="/admin/subscriptions"
                                className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-teal-700 hover:underline dark:text-teal-400"
                            >
                                Open queue
                                <ArrowRight className="h-3 w-3" aria-hidden="true" />
                            </Link>
                        )}
                    </CardHeader>
                    <CardContent>
                        {recentOrders.length === 0 ? (
                            <p className="py-6 text-center text-sm text-muted-foreground">
                                No subscription orders yet.
                            </p>
                        ) : (
                            <>
                                <div className="space-y-3 md:hidden">
                                    {recentOrders.map((order) => (
                                        <div
                                            key={order.id}
                                            className="rounded-lg border border-border bg-muted/30 p-3 space-y-2"
                                        >
                                            <div className="flex items-start justify-between gap-2">
                                                <div className="min-w-0">
                                                    <div className="truncate text-sm font-medium text-foreground">
                                                        {order.clinicName}
                                                    </div>
                                                    <div className="text-xs text-muted-foreground">
                                                        {order.planName}
                                                    </div>
                                                </div>
                                                <Badge
                                                    variant="outline"
                                                    className={`shrink-0 ${ORDER_STATUS_CLASS[order.status] ?? 'border-border bg-muted text-muted-foreground'}`}
                                                >
                                                    {order.status.replace(/_/g, ' ')}
                                                </Badge>
                                            </div>
                                            <div className="flex items-center justify-between gap-2 text-xs">
                                                <span className="font-mono text-muted-foreground">
                                                    {order.orderNumber}
                                                </span>
                                                <span className="font-semibold tabular-nums text-foreground">
                                                    {formatCurrency(order.totalAmount, order.currency)}
                                                </span>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                                <div className="hidden overflow-x-auto md:block">
                                    <Table>
                                        <TableHeader>
                                            <TableRow>
                                                <TableHead>Order</TableHead>
                                                <TableHead>Hospital</TableHead>
                                                <TableHead>Amount</TableHead>
                                                <TableHead>Status</TableHead>
                                            </TableRow>
                                        </TableHeader>
                                        <TableBody>
                                            {recentOrders.map((order) => (
                                                <TableRow key={order.id}>
                                                    <TableCell className="font-mono text-xs text-muted-foreground">
                                                        {order.orderNumber}
                                                    </TableCell>
                                                    <TableCell>
                                                        <div className="text-sm font-medium text-foreground">{order.clinicName}</div>
                                                        <div className="text-xs text-muted-foreground">{order.planName}</div>
                                                    </TableCell>
                                                    <TableCell className="text-sm text-foreground">
                                                        {formatCurrency(order.totalAmount, order.currency)}
                                                    </TableCell>
                                                    <TableCell>
                                                        <Badge
                                                            variant="outline"
                                                            className={ORDER_STATUS_CLASS[order.status] ?? 'border-border bg-muted text-muted-foreground'}
                                                        >
                                                            {order.status.replace(/_/g, ' ')}
                                                        </Badge>
                                                    </TableCell>
                                                </TableRow>
                                            ))}
                                        </TableBody>
                                    </Table>
                                </div>
                            </>
                        )}
                    </CardContent>
                </Card>

                <Card className="min-w-0">
                    <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0">
                            <CardTitle className="text-base">Recent Audit Activity</CardTitle>
                            <CardDescription>Immutable log of latest platform &amp; hospital events.</CardDescription>
                        </div>
                        {canReadAudit && (
                            <Link
                                href="/admin/audit"
                                className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-teal-700 hover:underline dark:text-teal-400"
                            >
                                View all
                                <ArrowRight className="h-3 w-3" aria-hidden="true" />
                            </Link>
                        )}
                    </CardHeader>
                    <CardContent className="space-y-3">
                        {recentAudit.length === 0 ? (
                            <p className="py-6 text-center text-sm text-muted-foreground">
                                No audit events recorded yet.
                            </p>
                        ) : (
                            recentAudit.map((entry) => (
                                <div
                                    key={entry.id}
                                    className="flex flex-col gap-1 rounded-lg border border-border bg-muted/40 px-3 py-2.5 sm:flex-row sm:items-start sm:justify-between sm:gap-3"
                                >
                                    <div className="min-w-0">
                                        <div className="break-words text-sm font-medium text-foreground">
                                            {entry.action} · <span className="font-mono text-xs text-muted-foreground">{entry.resourceType}</span>
                                        </div>
                                        <div className="break-words text-xs text-muted-foreground">
                                            {entry.clinicName ?? 'Platform'} · {formatAuditActorLabel(entry.actorEmail, entry.hasActorUser)}
                                        </div>
                                    </div>
                                    <div className="shrink-0 text-[11px] text-muted-foreground sm:text-right">
                                        {formatDateTime(entry.createdAt)}
                                    </div>
                                </div>
                            ))
                        )}
                    </CardContent>
                </Card>
            </div>
        </div>
    )
}
