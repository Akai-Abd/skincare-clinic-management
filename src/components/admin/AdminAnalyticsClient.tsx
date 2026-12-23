'use client'

import { useMemo, useState, useTransition } from 'react'
import {
    AlertTriangle,
    ArrowUpRight,
    Download,
    Loader2,
    Percent,
    Receipt,
    TicketPercent,
    TrendingUp,
    Users,
} from 'lucide-react'
import {
    Bar,
    BarChart,
    CartesianGrid,
    Legend,
    ResponsiveContainer,
    Tooltip,
    XAxis,
    YAxis,
} from 'recharts'
import { toast } from 'sonner'
import {
    getAdminAnalyticsData,
    type AdminAnalyticsPayload,
} from '@/actions/admin-analytics'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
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
import { exportToCSV } from '@/lib/export-csv'
import type { BillingIntervalValue } from '@/lib/licensing/admin-analytics-schema'

interface AdminAnalyticsClientProps {
    initialData: AdminAnalyticsPayload
    initialError?: string | null
    initialNowIso: string
}

const MONTH_NAMES = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
] as const

const WINDOW_OPTIONS = [
    { value: 6, label: '6 Months' },
    { value: 12, label: '12 Months' },
    { value: 24, label: '24 Months' },
] as const

const INTERVAL_LABEL: Record<BillingIntervalValue, string> = {
    monthly: 'Monthly',
    half_yearly: '6-Month',
    yearly: 'Yearly',
}

function formatMonthLabel(monthKey: string): string {
    const match = /^(\d{4})-(\d{2})$/.exec(monthKey)
    if (!match) return monthKey
    const year = match[1].slice(2)
    const monthIndex = Number(match[2]) - 1
    const name = MONTH_NAMES[monthIndex] ?? match[2]
    return `${name} '${year}`
}

function formatMoney(amount: number, currency: string): string {
    const locale = currency === 'INR' ? 'en-IN' : 'en-US'
    try {
        return new Intl.NumberFormat(locale, {
            style: 'currency',
            currency,
            maximumFractionDigits: 2,
        }).format(amount)
    } catch {
        return `${currency} ${amount.toFixed(2)}`
    }
}

function formatCompactMoney(amount: number, currency: string): string {
    const locale = currency === 'INR' ? 'en-IN' : 'en-US'
    try {
        return new Intl.NumberFormat(locale, {
            style: 'currency',
            currency,
            notation: 'compact',
            maximumFractionDigits: 1,
        }).format(amount)
    } catch {
        return `${currency} ${Math.round(amount)}`
    }
}

export function AdminAnalyticsClient({
    initialData,
    initialError,
    initialNowIso,
}: AdminAnalyticsClientProps) {
    const [payload, setPayload] = useState<AdminAnalyticsPayload>(initialData)
    const [error, setError] = useState<string | null>(initialError ?? null)
    const [selectedCurrency, setSelectedCurrency] = useState<string>(() => {
        const currencies = initialData.analytics.currencies
        if (currencies.includes('INR')) return 'INR'
        return currencies[0] ?? 'INR'
    })
    const [isPending, startTransition] = useTransition()

    const { analytics, warnings } = payload
    const activeCurrency = analytics.currencies.includes(selectedCurrency)
        ? selectedCurrency
        : (analytics.currencies[0] ?? 'INR')
    const currencyData = analytics.byCurrency[activeCurrency] ?? {
        currency: activeCurrency,
        approvedOrderCount: 0,
        totalBaseRevenue: 0,
        totalGstRevenue: 0,
        totalGrossRevenue: 0,
        activePaidClinics: 0,
        estimatedMrrBase: 0,
        arpuBase: 0,
        couponOrdersCount: 0,
        couponRevenueTotal: 0,
        totalDiscountGiven: 0,
        monthlyRevenue: [],
        planBreakdown: [],
        gstSummary: [],
    }

    const chartData = useMemo(
        () =>
            currencyData.monthlyRevenue.map((point) => ({
                month: point.month,
                label: formatMonthLabel(point.month),
                baseAmount: point.baseAmount,
                gstAmount: point.gstAmount,
                totalAmount: point.totalAmount,
                orderCount: point.orderCount,
            })),
        [currencyData.monthlyRevenue],
    )

    const handleWindowChange = (nextMonths: number) => {
        if (nextMonths === analytics.monthsBack) return
        startTransition(async () => {
            const res = await getAdminAnalyticsData(nextMonths)
            if (!res.success) {
                toast.error(res.error)
                setError(res.error)
                return
            }
            setPayload(res.data)
            setError(null)
            if (!res.data.analytics.currencies.includes(selectedCurrency)) {
                setSelectedCurrency(
                    res.data.analytics.currencies.includes('INR')
                        ? 'INR'
                        : (res.data.analytics.currencies[0] ?? 'INR'),
                )
            }
        })
    }

    const handleExportGstCsv = () => {
        const exportDate = (payload.generatedAtIso || initialNowIso).slice(0, 10)
        exportToCSV(
            `doctors-pro-gst-summary-${activeCurrency.toLowerCase()}-${analytics.monthsBack}m-${exportDate}.csv`,
            [
                { label: 'Month (UTC)', key: 'month' },
                { label: 'Currency', key: 'currency' },
                { label: 'Approved Orders', key: 'orderCount' },
                { label: 'Taxable Base (Excl. GST)', key: 'taxableAmount' },
                { label: 'GST Amount', key: 'gstAmount' },
                { label: 'Gross Total', key: 'totalAmount' },
            ],
            currencyData.gstSummary.map((row) => ({
                month: row.month,
                currency: row.currency,
                orderCount: row.orderCount,
                taxableAmount: row.taxableAmount.toFixed(2),
                gstAmount: row.gstAmount.toFixed(2),
                totalAmount: row.totalAmount.toFixed(2),
            })),
        )
        toast.success(`Exported ${activeCurrency} GST summary CSV`)
    }

    const { kpis, orderStatusCounts } = analytics

    return (
        <div className="space-y-6">
            {error && (
                <div
                    role="alert"
                    className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900 dark:border-red-500/40 dark:bg-red-950/50 dark:text-red-200"
                >
                    {error}
                </div>
            )}

            {warnings.length > 0 && (
                <div
                    role="status"
                    className="flex items-start gap-2.5 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-950/40 dark:text-amber-200"
                >
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <div className="space-y-1">
                        {warnings.map((warning) => (
                            <p key={warning}>{warning}</p>
                        ))}
                    </div>
                </div>
            )}

            <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3 sm:flex-row sm:items-center sm:justify-between sm:p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-2">
                    <div className="flex items-center gap-2">
                        <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                            Currency
                        </span>
                        <Select value={activeCurrency} onValueChange={setSelectedCurrency}>
                            <SelectTrigger className="w-[110px]" aria-label="Select currency">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                {analytics.currencies.map((code) => (
                                    <SelectItem key={code} value={code}>
                                        {code}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 sm:ml-2">
                        <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                            Window
                        </span>
                        <div className="inline-flex flex-1 rounded-lg border border-border bg-muted/40 p-0.5 sm:flex-initial">
                            {WINDOW_OPTIONS.map((option) => {
                                const active = analytics.monthsBack === option.value
                                return (
                                    <button
                                        key={option.value}
                                        type="button"
                                        disabled={isPending}
                                        onClick={() => handleWindowChange(option.value)}
                                        className={
                                            active
                                                ? 'flex-1 whitespace-nowrap rounded-md bg-background px-2.5 py-1.5 text-xs font-medium text-foreground shadow-sm sm:flex-initial sm:px-3 sm:py-1'
                                                : 'flex-1 whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground sm:flex-initial sm:px-3 sm:py-1'
                                        }
                                    >
                                        {option.label}
                                    </button>
                                )
                            })}
                        </div>
                        {isPending && (
                            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-muted-foreground" aria-label="Loading analytics" />
                        )}
                    </div>
                </div>
                <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="w-full shrink-0 sm:w-auto"
                    onClick={handleExportGstCsv}
                    disabled={currencyData.gstSummary.length === 0}
                >
                    <Download className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                    Export Monthly GST CSV
                </Button>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                <Card>
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium text-muted-foreground">
                            Gross Revenue ({analytics.monthsBack}m · {activeCurrency})
                        </CardTitle>
                        <Receipt className="h-4 w-4 text-teal-600 dark:text-teal-400" aria-hidden="true" />
                    </CardHeader>
                    <CardContent>
                        <div className="text-2xl font-bold text-foreground">
                            {formatMoney(currencyData.totalGrossRevenue, activeCurrency)}
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">
                            Base {formatMoney(currencyData.totalBaseRevenue, activeCurrency)} · GST{' '}
                            {formatMoney(currencyData.totalGstRevenue, activeCurrency)} ({currencyData.approvedOrderCount}{' '}
                            orders)
                        </p>
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium text-muted-foreground">
                            Monthly ARPU (Base excl. GST)
                        </CardTitle>
                        <TrendingUp className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                    </CardHeader>
                    <CardContent>
                        <div className="text-2xl font-bold text-foreground">
                            {formatMoney(currencyData.arpuBase, activeCurrency)}
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">
                            MRR {formatMoney(currencyData.estimatedMrrBase, activeCurrency)} across{' '}
                            {currencyData.activePaidClinics} active {activeCurrency} hospital
                            {currencyData.activePaidClinics === 1 ? '' : 's'}
                        </p>
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium text-muted-foreground">
                            Trial → Paid Conversion
                        </CardTitle>
                        <Percent className="h-4 w-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                    </CardHeader>
                    <CardContent>
                        <div className="text-2xl font-bold text-foreground">
                            {kpis.trialToPaidConversionPct.toFixed(1)}%
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">
                            {kpis.totalPaidClinics} paid hospital{kpis.totalPaidClinics === 1 ? '' : 's'} ·{' '}
                            {kpis.totalClinics} total hospitals
                        </p>
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium text-muted-foreground">
                            Active vs Churned / Expired
                        </CardTitle>
                        <Users className="h-4 w-4 text-teal-600 dark:text-teal-400" aria-hidden="true" />
                    </CardHeader>
                    <CardContent>
                        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                            <span className="text-2xl font-bold text-foreground">{kpis.activeCount}</span>
                            <span className="text-sm text-muted-foreground">active</span>
                            <span className="text-muted-foreground">/</span>
                            <span className="text-xl font-semibold text-amber-700 dark:text-amber-400">
                                {kpis.churnedOrExpiredCount}
                            </span>
                            <span className="text-sm text-muted-foreground">expired/suspended</span>
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">
                            {kpis.trialCount} trial · {kpis.graceCount} grace read-only
                        </p>
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium text-muted-foreground">
                            Coupon-Attributed Revenue ({analytics.monthsBack}m · {activeCurrency})
                        </CardTitle>
                        <TicketPercent className="h-4 w-4 text-violet-600 dark:text-violet-400" aria-hidden="true" />
                    </CardHeader>
                    <CardContent>
                        <div className="text-2xl font-bold text-foreground">
                            {formatMoney(currencyData.couponRevenueTotal, activeCurrency)}
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">
                            {currencyData.couponOrdersCount} discounted order
                            {currencyData.couponOrdersCount === 1 ? '' : 's'} ·{' '}
                            {formatMoney(currencyData.totalDiscountGiven, activeCurrency)} discount given
                        </p>
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium text-muted-foreground">
                            Order Pipeline (All Time)
                        </CardTitle>
                        <ArrowUpRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                    </CardHeader>
                    <CardContent>
                        <div className="flex flex-wrap gap-2">
                            <Badge variant="outline" className="border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300">
                                {orderStatusCounts.approved} approved
                            </Badge>
                            <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300">
                                {orderStatusCounts.utrSubmitted} UTR submitted
                            </Badge>
                            <Badge variant="outline" className="text-muted-foreground">
                                {orderStatusCounts.pendingPayment} pending
                            </Badge>
                            <Badge variant="outline" className="border-red-300 bg-red-50 text-red-800 dark:border-red-500/30 dark:bg-red-500/15 dark:text-red-300">
                                {orderStatusCounts.rejected} rejected
                            </Badge>
                            <Badge variant="outline" className="text-muted-foreground">
                                {orderStatusCounts.cancelled} cancelled
                            </Badge>
                        </div>
                        <p className="mt-2 text-xs text-muted-foreground">
                            Revenue recognizes approved orders by review date (UTC).
                        </p>
                    </CardContent>
                </Card>
            </div>

            <Card>
                <CardHeader>
                    <CardTitle className="text-base">
                        Monthly Revenue Trend ({activeCurrency} · Base vs GST)
                    </CardTitle>
                    <CardDescription>
                        Last {analytics.monthsBack} UTC months of approved orders. Zero-revenue months remain visible.
                    </CardDescription>
                </CardHeader>
                <CardContent>
                    {currencyData.approvedOrderCount === 0 ? (
                        <div className="flex h-[280px] items-center justify-center rounded-lg border border-dashed border-border text-sm text-muted-foreground">
                            No approved {activeCurrency} orders in the last {analytics.monthsBack} months.
                        </div>
                    ) : (
                        <div className="h-[250px] w-full min-w-0 sm:h-[320px]">
                            <ResponsiveContainer width="100%" height="100%">
                                <BarChart data={chartData} margin={{ top: 8, right: 8, left: -8, bottom: 4 }}>
                                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                                    <XAxis
                                        dataKey="label"
                                        stroke="var(--muted-foreground)"
                                        fontSize={11}
                                        tickLine={false}
                                        axisLine={false}
                                        interval="preserveStartEnd"
                                        minTickGap={18}
                                    />
                                    <YAxis
                                        stroke="var(--muted-foreground)"
                                        fontSize={11}
                                        width={56}
                                        tickLine={false}
                                        axisLine={false}
                                        tickFormatter={(value) => formatCompactMoney(Number(value), activeCurrency)}
                                    />
                                    <Tooltip
                                        cursor={{ fill: 'var(--muted)', opacity: 0.35 }}
                                        contentStyle={{
                                            backgroundColor: 'var(--popover)',
                                            color: 'var(--popover-foreground)',
                                            border: '1px solid var(--border)',
                                            borderRadius: '8px',
                                            boxShadow: '0 4px 12px rgba(0,0,0,0.2)',
                                        }}
                                        labelStyle={{
                                            color: 'var(--popover-foreground)',
                                            fontWeight: 600,
                                            marginBottom: 4,
                                        }}
                                        formatter={(value, name) => [
                                            formatMoney(Number(value ?? 0), activeCurrency),
                                            name === 'baseAmount' ? 'Base (excl. GST)' : 'GST',
                                        ]}
                                    />
                                    <Legend
                                        formatter={(value) =>
                                            value === 'baseAmount' ? 'Base (excl. GST)' : 'GST'
                                        }
                                    />
                                    <Bar
                                        dataKey="baseAmount"
                                        stackId="revenue"
                                        fill="#0d9488"
                                        radius={[0, 0, 4, 4]}
                                    />
                                    <Bar
                                        dataKey="gstAmount"
                                        stackId="revenue"
                                        fill="#38bdf8"
                                        radius={[4, 4, 0, 0]}
                                    />
                                </BarChart>
                            </ResponsiveContainer>
                        </div>
                    )}
                </CardContent>
            </Card>

            <div className="grid gap-6 lg:grid-cols-2">
                <Card>
                    <CardHeader>
                        <CardTitle className="text-base">
                            Revenue by Plan &amp; Interval ({activeCurrency})
                        </CardTitle>
                        <CardDescription>
                            Approved order breakdown across the last {analytics.monthsBack} UTC months.
                        </CardDescription>
                    </CardHeader>
                    <CardContent>
                        {currencyData.planBreakdown.length === 0 ? (
                            <p className="py-8 text-center text-sm text-muted-foreground">
                                No approved {activeCurrency} plan revenue in this window.
                            </p>
                        ) : (
                            <>
                                <div className="space-y-2.5 md:hidden">
                                    {currencyData.planBreakdown.map((row) => (
                                        <div
                                            key={`${row.planId}-${row.billingInterval}-${row.currency}`}
                                            className="space-y-1.5 rounded-lg border border-border bg-muted/20 p-3 text-xs"
                                        >
                                            <div className="flex items-start justify-between gap-2">
                                                <div className="font-medium text-foreground">{row.planName}</div>
                                                <Badge variant="outline" className="shrink-0 whitespace-nowrap">
                                                    {INTERVAL_LABEL[row.billingInterval]}
                                                </Badge>
                                            </div>
                                            <div className="grid grid-cols-2 gap-1.5 tabular-nums text-muted-foreground">
                                                <div>Orders: <span className="text-foreground">{row.orderCount}</span></div>
                                                <div className="text-right font-semibold text-foreground">{formatMoney(row.totalAmount, row.currency)}</div>
                                                <div>Base: {formatMoney(row.baseAmount, row.currency)}</div>
                                                <div className="text-right">GST: {formatMoney(row.gstAmount, row.currency)}</div>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                                <div className="hidden overflow-x-auto md:block">
                                    <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>Plan</TableHead>
                                        <TableHead>Interval</TableHead>
                                        <TableHead className="text-right">Orders</TableHead>
                                        <TableHead className="text-right">Base</TableHead>
                                        <TableHead className="text-right">GST</TableHead>
                                        <TableHead className="text-right">Total</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {currencyData.planBreakdown.map((row) => (
                                        <TableRow key={`${row.planId}-${row.billingInterval}-${row.currency}`}>
                                            <TableCell className="font-medium text-foreground">
                                                {row.planName}
                                            </TableCell>
                                            <TableCell>
                                                <Badge variant="outline" className="whitespace-nowrap">
                                                    {INTERVAL_LABEL[row.billingInterval]}
                                                </Badge>
                                            </TableCell>
                                            <TableCell className="text-right tabular-nums text-foreground">
                                                {row.orderCount}
                                            </TableCell>
                                            <TableCell className="text-right tabular-nums text-muted-foreground">
                                                {formatMoney(row.baseAmount, row.currency)}
                                            </TableCell>
                                            <TableCell className="text-right tabular-nums text-muted-foreground">
                                                {formatMoney(row.gstAmount, row.currency)}
                                            </TableCell>
                                            <TableCell className="text-right font-medium tabular-nums text-foreground">
                                                {formatMoney(row.totalAmount, row.currency)}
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
                        <div>
                            <CardTitle className="text-base">
                                Monthly GST Filing Summary ({activeCurrency})
                            </CardTitle>
                            <CardDescription>
                                UTC monthly aggregates ready for CSV export (never mixes currencies).
                            </CardDescription>
                        </div>
                        <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="w-full shrink-0 sm:w-auto"
                            onClick={handleExportGstCsv}
                            disabled={currencyData.gstSummary.length === 0}
                        >
                            <Download className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                            CSV
                        </Button>
                    </CardHeader>
                    <CardContent>
                        <div className="space-y-2.5 md:hidden">
                            {currencyData.gstSummary.map((row) => (
                                <div
                                    key={`${row.currency}-${row.month}`}
                                    className="space-y-1.5 rounded-lg border border-border bg-muted/20 p-3 text-xs"
                                >
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="font-mono font-medium text-foreground">{row.month}</span>
                                        <span className="tabular-nums text-muted-foreground">{row.orderCount} orders</span>
                                    </div>
                                    <div className="grid grid-cols-3 gap-1.5 tabular-nums text-[11px]">
                                        <div>
                                            <div className="text-muted-foreground">Taxable</div>
                                            <div className="text-foreground">{formatMoney(row.taxableAmount, row.currency)}</div>
                                        </div>
                                        <div>
                                            <div className="text-muted-foreground">GST</div>
                                            <div className="text-foreground">{formatMoney(row.gstAmount, row.currency)}</div>
                                        </div>
                                        <div className="text-right">
                                            <div className="text-muted-foreground">Total</div>
                                            <div className="font-semibold text-foreground">{formatMoney(row.totalAmount, row.currency)}</div>
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                        <div className="hidden overflow-x-auto md:block">
                            <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>Month (UTC)</TableHead>
                                    <TableHead className="text-right">Orders</TableHead>
                                    <TableHead className="text-right">Taxable</TableHead>
                                    <TableHead className="text-right">GST</TableHead>
                                    <TableHead className="text-right">Total</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {currencyData.gstSummary.map((row) => (
                                    <TableRow key={`${row.currency}-${row.month}`}>
                                        <TableCell className="font-mono text-xs text-foreground">
                                            {row.month}
                                        </TableCell>
                                        <TableCell className="text-right tabular-nums text-foreground">
                                            {row.orderCount}
                                        </TableCell>
                                        <TableCell className="text-right tabular-nums text-muted-foreground">
                                            {formatMoney(row.taxableAmount, row.currency)}
                                        </TableCell>
                                        <TableCell className="text-right tabular-nums text-muted-foreground">
                                            {formatMoney(row.gstAmount, row.currency)}
                                        </TableCell>
                                        <TableCell className="text-right font-medium tabular-nums text-foreground">
                                            {formatMoney(row.totalAmount, row.currency)}
                                        </TableCell>
                                    </TableRow>
                                ))}
                                </TableBody>
                            </Table>
                        </div>
                    </CardContent>
                </Card>
            </div>
        </div>
    )
}
