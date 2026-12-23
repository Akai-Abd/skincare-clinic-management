import Link from 'next/link'
import {
    AlertTriangle,
    ArrowRight,
    Building2,
    Clock,
    IndianRupee,
    KeyRound,
    Package,
    TicketPercent,
} from 'lucide-react'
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

function formatInr(amount: number): string {
    return `₹${new Intl.NumberFormat('en-IN', {
        minimumFractionDigits: 0,
        maximumFractionDigits: 2,
    }).format(amount)}`
}

function formatDateTime(iso: string): string {
    return new Intl.DateTimeFormat('en-IN', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'Asia/Kolkata',
    }).format(new Date(iso))
}

const ORDER_STATUS_CLASS: Record<string, string> = {
    pending_payment: 'border-amber-300 bg-amber-100 text-amber-800',
    utr_submitted: 'border-blue-300 bg-blue-100 text-blue-800',
    approved: 'border-emerald-300 bg-emerald-100 text-emerald-800',
    rejected: 'border-red-300 bg-red-100 text-red-800',
    cancelled: 'border-slate-300 bg-slate-100 text-slate-700',
}

export default async function AdminOverviewPage() {
    await requirePlatformAdminPage()
    const result = await getAdminOverviewData()

    if (!result.success) {
        return (
            <div className="space-y-6">
                <div>
                    <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
                        Overview
                    </h1>
                    <p className="text-sm text-slate-600">
                        Platform-wide SaaS metrics, orders, and recent operator activity.
                    </p>
                </div>
                <div
                    role="alert"
                    className="flex flex-col gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900 sm:flex-row sm:items-center sm:justify-between"
                >
                    <div className="flex items-start gap-2.5">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
                        <span>{result.error}</span>
                    </div>
                    <Button asChild size="sm" variant="outline" className="border-red-300 bg-white text-red-900 hover:bg-red-100">
                        <Link href="/admin/audit">Check Audit &amp; Health</Link>
                    </Button>
                </div>
            </div>
        )
    }

    const { metrics, recentOrders, recentAudit, missingRequiredEnvCount } = result.data

    const statCards = [
        {
            label: 'Estimated MRR',
            value: formatInr(metrics.estimatedMrr),
            sub: `${formatInr(metrics.revenueThisMonth)} collected this month`,
            icon: IndianRupee,
            tone: 'text-emerald-700 bg-emerald-50 border-emerald-200',
        },
        {
            label: 'Active / Trial Clinics',
            value: `${metrics.activeCount} / ${metrics.trialCount}`,
            sub: `${metrics.totalClinics} total clinics (${metrics.suspendedCount} suspended)`,
            icon: Building2,
            tone: 'text-teal-700 bg-teal-50 border-teal-200',
        },
        {
            label: 'Pending UTR Reviews',
            value: String(metrics.pendingOrdersCount),
            sub: `${metrics.activeLicensesCount} active signed licenses`,
            icon: KeyRound,
            tone:
                metrics.pendingOrdersCount > 0
                    ? 'text-blue-700 bg-blue-50 border-blue-200'
                    : 'text-slate-700 bg-slate-100 border-slate-200',
        },
        {
            label: 'Expiring in 7 Days',
            value: String(metrics.expiringIn7DaysCount),
            sub: `${metrics.graceCount} grace · ${metrics.expiredCount} expired`,
            icon: Clock,
            tone:
                metrics.expiringIn7DaysCount > 0
                    ? 'text-amber-700 bg-amber-50 border-amber-200'
                    : 'text-slate-700 bg-slate-100 border-slate-200',
        },
    ]

    return (
        <div className="space-y-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                <div>
                    <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
                        Overview
                    </h1>
                    <p className="text-sm text-slate-600">
                        Platform-wide SaaS metrics, orders, clinics, and operational readiness.
                    </p>
                </div>
                <div className="flex flex-wrap gap-2">
                    <Button asChild size="sm" variant="outline">
                        <Link href="/admin/plans">
                            <Package className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                            Manage Plans
                        </Link>
                    </Button>
                    <Button asChild size="sm" variant="outline">
                        <Link href="/admin/coupons">
                            <TicketPercent className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                            Manage Coupons
                        </Link>
                    </Button>
                    <Button asChild size="sm" className="bg-teal-700 text-white hover:bg-teal-800">
                        <Link href="/admin/subscriptions">
                            <KeyRound className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                            License Console
                        </Link>
                    </Button>
                </div>
            </div>

            {missingRequiredEnvCount > 0 && (
                <div
                    role="alert"
                    className="flex flex-col gap-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 sm:flex-row sm:items-center sm:justify-between"
                >
                    <div className="flex items-start gap-2.5">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
                        <span>
                            {missingRequiredEnvCount} required environment variable
                            {missingRequiredEnvCount === 1 ? ' is' : 's are'} missing in this deployment.
                        </span>
                    </div>
                    <Button asChild size="sm" variant="outline" className="border-amber-400 bg-white text-amber-900 hover:bg-amber-100">
                        <Link href="/admin/audit">View Readiness Checklist</Link>
                    </Button>
                </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {statCards.map((stat) => {
                    const Icon = stat.icon
                    return (
                        <Card key={stat.label} className="border-slate-200 bg-white shadow-sm">
                            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                                <CardTitle className="text-sm font-medium text-slate-600">
                                    {stat.label}
                                </CardTitle>
                                <span className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border ${stat.tone}`}>
                                    <Icon className="h-4 w-4" aria-hidden="true" />
                                </span>
                            </CardHeader>
                            <CardContent>
                                <div className="text-2xl font-semibold tracking-tight text-slate-900">
                                    {stat.value}
                                </div>
                                <p className="mt-1 text-xs text-slate-500">{stat.sub}</p>
                            </CardContent>
                        </Card>
                    )
                })}
            </div>

            <div className="grid gap-6 xl:grid-cols-2">
                <Card className="border-slate-200 bg-white shadow-sm">
                    <CardHeader className="flex flex-row items-center justify-between">
                        <div>
                            <CardTitle className="text-base">Recent Subscription Orders</CardTitle>
                            <CardDescription>Latest UPI orders across all clinics.</CardDescription>
                        </div>
                        <Link
                            href="/admin/subscriptions"
                            className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:underline"
                        >
                            Open queue
                            <ArrowRight className="h-3 w-3" aria-hidden="true" />
                        </Link>
                    </CardHeader>
                    <CardContent className="overflow-x-auto">
                        {recentOrders.length === 0 ? (
                            <p className="py-6 text-center text-sm text-slate-500">
                                No subscription orders yet.
                            </p>
                        ) : (
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>Order</TableHead>
                                        <TableHead>Clinic</TableHead>
                                        <TableHead>Amount</TableHead>
                                        <TableHead>Status</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {recentOrders.map((order) => (
                                        <TableRow key={order.id}>
                                            <TableCell className="font-mono text-xs text-slate-700">
                                                {order.orderNumber}
                                            </TableCell>
                                            <TableCell>
                                                <div className="text-sm font-medium text-slate-900">{order.clinicName}</div>
                                                <div className="text-xs text-slate-500">{order.planName}</div>
                                            </TableCell>
                                            <TableCell className="text-sm text-slate-800">
                                                {formatInr(order.totalAmount)}
                                            </TableCell>
                                            <TableCell>
                                                <Badge
                                                    variant="outline"
                                                    className={ORDER_STATUS_CLASS[order.status] ?? 'border-slate-300 bg-slate-100 text-slate-700'}
                                                >
                                                    {order.status.replace(/_/g, ' ')}
                                                </Badge>
                                            </TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        )}
                    </CardContent>
                </Card>

                <Card className="border-slate-200 bg-white shadow-sm">
                    <CardHeader className="flex flex-row items-center justify-between">
                        <div>
                            <CardTitle className="text-base">Recent Audit Activity</CardTitle>
                            <CardDescription>Immutable log of latest platform &amp; clinic events.</CardDescription>
                        </div>
                        <Link
                            href="/admin/audit"
                            className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:underline"
                        >
                            View all
                            <ArrowRight className="h-3 w-3" aria-hidden="true" />
                        </Link>
                    </CardHeader>
                    <CardContent className="space-y-3">
                        {recentAudit.length === 0 ? (
                            <p className="py-6 text-center text-sm text-slate-500">
                                No audit events recorded yet.
                            </p>
                        ) : (
                            recentAudit.map((entry) => (
                                <div
                                    key={entry.id}
                                    className="flex items-start justify-between gap-3 rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2.5"
                                >
                                    <div className="min-w-0">
                                        <div className="text-sm font-medium text-slate-900">
                                            {entry.action} · <span className="font-mono text-xs text-slate-600">{entry.resourceType}</span>
                                        </div>
                                        <div className="truncate text-xs text-slate-500">
                                            {entry.clinicName ?? 'Platform'} · {entry.actorEmail ?? 'System'}
                                        </div>
                                    </div>
                                    <div className="shrink-0 text-right text-[11px] text-slate-500">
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
