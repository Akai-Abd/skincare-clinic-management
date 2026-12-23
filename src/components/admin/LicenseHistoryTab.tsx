'use client'

import { useMemo, useState } from 'react'
import { Ban, Download, MessageCircle, Search } from 'lucide-react'
import { toast } from 'sonner'
import type { AdminClinicLicenseDTO } from '@/actions/platform-admin'
import {
    classifyLicenseStatus,
    LICENSE_HISTORY_CSV_HEADERS,
    type LicenseHistoryFilter,
    type LicenseHistoryStatus,
} from '@/lib/licensing/admin-issuer-schema'
import { exportToCSV } from '@/lib/export-csv'
import { buildWhatsAppLink } from '@/lib/whatsapp'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table'
import { cn } from '@/lib/utils'

interface LicenseHistoryTabProps {
    licenses: AdminClinicLicenseDTO[]
    referenceNowMs: number
    isMutating: boolean
    formatDateTime: (iso: string | null) => string
    canRevoke?: boolean
    onRevoke: (license: AdminClinicLicenseDTO) => void
}

const HISTORY_FILTERS: { value: LicenseHistoryFilter; label: string }[] = [
    { value: 'all', label: 'All' },
    { value: 'active', label: 'Active' },
    { value: 'expiring_soon', label: 'Expiring ≤7d' },
    { value: 'expired', label: 'Expired' },
    { value: 'revoked', label: 'Revoked' },
]

const STATUS_BADGE_META: Record<LicenseHistoryStatus, { label: string; className: string }> = {
    active: {
        label: 'Active',
        className: 'border-emerald-300 bg-emerald-100 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300',
    },
    expiring_soon: {
        label: 'Expiring ≤7d',
        className: 'border-amber-300 bg-amber-100 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300',
    },
    expired: {
        label: 'Expired',
        className: 'border-border bg-muted text-muted-foreground',
    },
    revoked: {
        label: 'Revoked',
        className: 'border-red-300 bg-red-100 text-red-800 dark:border-red-500/30 dark:bg-red-500/15 dark:text-red-300',
    },
}

const TYPE_LABEL_MAP = {
    order: 'Order',
    manual: 'Manual',
    transfer: 'Transfer',
} as const

export function LicenseHistoryTab({
    licenses,
    referenceNowMs,
    isMutating,
    formatDateTime,
    canRevoke = true,
    onRevoke,
}: LicenseHistoryTabProps) {
    const [searchQuery, setSearchQuery] = useState('')
    const [statusFilter, setStatusFilter] = useState<LicenseHistoryFilter>('all')

    const enriched = useMemo(
        () =>
            licenses.map((license) => ({
                license,
                status: classifyLicenseStatus(license, referenceNowMs),
            })),
        [licenses, referenceNowMs],
    )

    const kpis = useMemo(() => {
        const total = enriched.length
        const active = enriched.filter(
            (item) => item.status === 'active' || item.status === 'expiring_soon',
        ).length
        const transfers = enriched.filter((item) => item.license.licenseType === 'transfer').length
        return { total, active, transfers }
    }, [enriched])

    const filtered = useMemo(() => {
        const q = searchQuery.trim().toLowerCase()
        return enriched.filter(({ license, status }) => {
            if (statusFilter !== 'all' && status !== statusFilter) {
                return false
            }
            if (!q) return true
            const haystack = [
                license.installationId,
                license.clinicName,
                license.clinicSlug ?? '',
                license.planSlug ?? '',
                license.clientMetadata.planName ?? '',
                license.clientMetadata.clientName ?? '',
                license.contactWhatsapp ?? '',
                license.clientMetadata.payment ?? '',
                license.clientMetadata.address ?? '',
                license.clientMetadata.notes ?? '',
                license.orderNumber ?? '',
            ]
                .join(' ')
                .toLowerCase()
            return haystack.includes(q)
        })
    }, [enriched, searchQuery, statusFilter])

    function handleExportCsv() {
        if (filtered.length === 0) {
            toast.info('No license records to export for this filter')
            return
        }
        const rows = filtered.map(({ license, status }) => ({
            issuedAt: license.issuedAt,
            installationId: license.installationId,
            planLabel: license.clientMetadata.planName || license.planSlug || '',
            clinicName: license.clinicName,
            clientName: license.clientMetadata.clientName || '',
            phone: license.contactWhatsapp || '',
            address: license.clientMetadata.address || '',
            payment: license.clientMetadata.payment || '',
            notes: license.clientMetadata.notes || '',
            expiresAt: license.expiresAt,
            status: STATUS_BADGE_META[status].label,
            licenseType: TYPE_LABEL_MAP[license.licenseType],
            keyId: license.keyId,
            revokedReason: license.revokedReason || '',
        }))
        exportToCSV(
            `doctors-pro-license-history-${new Date().toISOString().slice(0, 10)}.csv`,
            LICENSE_HISTORY_CSV_HEADERS,
            rows,
        )
        toast.success(`Exported ${rows.length} license records`)
    }

    return (
        <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-3 sm:gap-4">
                <Card>
                    <CardHeader className="pb-2">
                        <CardDescription>Total Keys</CardDescription>
                        <CardTitle className="text-2xl">{kpis.total}</CardTitle>
                    </CardHeader>
                </Card>
                <Card>
                    <CardHeader className="pb-2">
                        <CardDescription>Active (not expired)</CardDescription>
                        <CardTitle className="text-2xl text-emerald-700 dark:text-emerald-400">{kpis.active}</CardTitle>
                    </CardHeader>
                </Card>
                <Card>
                    <CardHeader className="pb-2">
                        <CardDescription>Transfers</CardDescription>
                        <CardTitle className="text-2xl text-indigo-700 dark:text-indigo-400">{kpis.transfers}</CardTitle>
                    </CardHeader>
                </Card>
            </div>

            <Card>
                <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                        <CardTitle>License Audit History</CardTitle>
                        <CardDescription>
                            Search issued keys, track transfers, revoke compromised licenses, or export a safe CSV backup.
                        </CardDescription>
                    </div>
                    <Button type="button" variant="outline" size="sm" onClick={handleExportCsv} className="w-full shrink-0 sm:w-auto">
                        <Download className="mr-2 h-4 w-4" />
                        Export CSV
                    </Button>
                </CardHeader>
                <CardContent className="space-y-4">
                    <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                        <div className="relative w-full max-w-md">
                            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                            <Input
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                placeholder="Subscription ID / clinic / client / phone…"
                                className="pl-9"
                                aria-label="Search license history"
                            />
                        </div>

                        <div className="flex flex-wrap gap-2">
                            {HISTORY_FILTERS.map((option) => {
                                const isActive = statusFilter === option.value
                                const count =
                                    option.value === 'all'
                                        ? enriched.length
                                        : enriched.filter((item) => item.status === option.value).length
                                return (
                                    <button
                                        key={option.value}
                                        type="button"
                                        onClick={() => setStatusFilter(option.value)}
                                        className={cn(
                                            'rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                                            isActive
                                                ? 'border-teal-700 bg-teal-700 text-white dark:border-teal-500 dark:bg-teal-600'
                                                : 'border-border bg-background text-foreground hover:bg-accent',
                                        )}
                                    >
                                        {option.label} ({count})
                                    </button>
                                )
                            })}
                        </div>
                    </div>

                    {filtered.length === 0 ? (
                        <div className="rounded-md border py-10 text-center text-sm text-muted-foreground">
                            No licenses match your search or status filter.
                        </div>
                    ) : (
                        <>
                            <div className="space-y-3 md:hidden">
                                {filtered.map(({ license, status }) => {
                                    const badge = STATUS_BADGE_META[status]
                                    const isRevoked = status === 'revoked'
                                    const whatsappText = [
                                        `Hi ${license.clientMetadata.clientName || license.clinicName},`,
                                        `regarding your Doctor's Pro license.`,
                                        `Subscription ID: ${license.installationId}`,
                                        `Valid Until: ${formatDateTime(license.expiresAt)}`,
                                    ].join(' ')
                                    return (
                                        <div key={license.id} className="space-y-2.5 rounded-lg border border-border bg-muted/20 p-3.5 text-xs">
                                            <div className="flex items-start justify-between gap-2">
                                                <div className="min-w-0">
                                                    <div className="break-words text-sm font-medium text-foreground">
                                                        {license.clinicName}
                                                    </div>
                                                    <div className="break-all font-mono text-[11px] text-muted-foreground">
                                                        {license.installationId}
                                                    </div>
                                                </div>
                                                <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
                                                    <Badge variant="outline" className={badge.className}>
                                                        {badge.label}
                                                    </Badge>
                                                    <Badge variant="secondary" className="text-[11px]">
                                                        {TYPE_LABEL_MAP[license.licenseType]}
                                                    </Badge>
                                                </div>
                                            </div>
                                            <div className="grid grid-cols-2 gap-2 text-[11px] text-muted-foreground">
                                                <div>
                                                    <div>Plan</div>
                                                    <div className="font-medium text-foreground">
                                                        {license.clientMetadata.planName || license.planSlug || '—'}
                                                    </div>
                                                </div>
                                                <div className="text-right">
                                                    <div>Expiry</div>
                                                    <div className="font-medium text-foreground">
                                                        {formatDateTime(license.expiresAt)}
                                                    </div>
                                                </div>
                                                <div>
                                                    <div>Issued</div>
                                                    <div className="text-foreground">{formatDateTime(license.issuedAt)}</div>
                                                </div>
                                                {license.contactWhatsapp ? (
                                                    <div className="text-right">
                                                        <div>Contact</div>
                                                        <div className="break-all text-foreground">{license.contactWhatsapp}</div>
                                                    </div>
                                                ) : null}
                                            </div>
                                            {(license.clientMetadata.clientName || license.clientMetadata.payment || license.clientMetadata.notes || license.orderNumber) ? (
                                                <div className="space-y-0.5 text-[11px] text-muted-foreground">
                                                    {license.clientMetadata.clientName ? <div>Client: <span className="text-foreground">{license.clientMetadata.clientName}</span></div> : null}
                                                    {license.orderNumber ? <div>Order: <span className="font-mono text-foreground">{license.orderNumber}</span></div> : null}
                                                    {license.clientMetadata.payment ? <div className="break-words">Payment: {license.clientMetadata.payment}</div> : null}
                                                    {license.clientMetadata.notes ? <div className="break-words">Note: {license.clientMetadata.notes}</div> : null}
                                                </div>
                                            ) : null}
                                            {isRevoked && license.revokedReason ? (
                                                <div className="break-words rounded border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] text-red-700 dark:border-red-500/30 dark:bg-red-950/40 dark:text-red-300">
                                                    {license.revokedReason}
                                                </div>
                                            ) : null}
                                            <div className="flex flex-wrap items-center gap-2 pt-1">
                                                {license.contactWhatsapp ? (
                                                    <Button type="button" size="sm" variant="outline" className="flex-1" asChild>
                                                        <a
                                                            href={buildWhatsAppLink(license.contactWhatsapp, whatsappText)}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                        >
                                                            <MessageCircle className="mr-1.5 h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
                                                            WhatsApp
                                                        </a>
                                                    </Button>
                                                ) : null}
                                                {!isRevoked && canRevoke ? (
                                                    <Button
                                                        type="button"
                                                        size="sm"
                                                        variant="outline"
                                                        className="flex-1 border-red-200 text-red-700 hover:bg-red-50 hover:text-red-800 dark:border-red-500/30 dark:text-red-400 dark:hover:bg-red-950/50 dark:hover:text-red-300"
                                                        onClick={() => onRevoke(license)}
                                                        disabled={isMutating}
                                                    >
                                                        <Ban className="mr-1 h-3.5 w-3.5" />
                                                        Revoke
                                                    </Button>
                                                ) : isRevoked ? (
                                                    <span className="text-[11px] text-muted-foreground">
                                                        Revoked {formatDateTime(license.revokedAt)}
                                                    </span>
                                                ) : null}
                                            </div>
                                        </div>
                                    )
                                })}
                            </div>
                            <div className="hidden max-h-[540px] overflow-auto rounded-md border md:block">
                                <Table>
                            <TableHeader className="sticky top-0 z-10 bg-muted">
                                <TableRow>
                                    <TableHead>Issued</TableHead>
                                    <TableHead>Subscription ID</TableHead>
                                    <TableHead>Plan</TableHead>
                                    <TableHead>Clinic / Hospital</TableHead>
                                    <TableHead>Client Name</TableHead>
                                    <TableHead>Phone / Contact</TableHead>
                                    <TableHead>Address</TableHead>
                                    <TableHead>Payment</TableHead>
                                    <TableHead>Notes</TableHead>
                                    <TableHead>Expiry</TableHead>
                                    <TableHead>Status</TableHead>
                                    <TableHead>Type</TableHead>
                                    <TableHead className="text-right">Actions</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {filtered.length === 0 ? (
                                    <TableRow>
                                        <TableCell
                                            colSpan={13}
                                            className="py-10 text-center text-sm text-muted-foreground"
                                        >
                                            No licenses match your search or status filter.
                                        </TableCell>
                                    </TableRow>
                                ) : (
                                    filtered.map(({ license, status }) => {
                                        const badge = STATUS_BADGE_META[status]
                                        const isRevoked = status === 'revoked'
                                        const whatsappText = [
                                            `Hi ${license.clientMetadata.clientName || license.clinicName},`,
                                            `regarding your Doctor's Pro license.`,
                                            `Subscription ID: ${license.installationId}`,
                                            `Valid Until: ${formatDateTime(license.expiresAt)}`,
                                        ].join(' ')
                                        return (
                                            <TableRow key={license.id}>
                                                <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                                                    {formatDateTime(license.issuedAt)}
                                                </TableCell>
                                                <TableCell className="font-mono text-xs whitespace-nowrap">
                                                    {license.installationId}
                                                </TableCell>
                                                <TableCell className="text-xs whitespace-nowrap">
                                                    {license.clientMetadata.planName || license.planSlug || '—'}
                                                </TableCell>
                                                <TableCell className="min-w-[150px]">
                                                    <div className="text-sm font-medium text-foreground">
                                                        {license.clinicName}
                                                    </div>
                                                    {license.orderNumber ? (
                                                        <div className="font-mono text-[11px] text-muted-foreground">
                                                            {license.orderNumber}
                                                        </div>
                                                    ) : null}
                                                </TableCell>
                                                <TableCell className="text-xs whitespace-nowrap">
                                                    {license.clientMetadata.clientName || '—'}
                                                </TableCell>
                                                <TableCell className="text-xs whitespace-nowrap">
                                                    {license.contactWhatsapp || '—'}
                                                </TableCell>
                                                <TableCell className="max-w-[160px] truncate text-xs" title={license.clientMetadata.address}>
                                                    {license.clientMetadata.address || '—'}
                                                </TableCell>
                                                <TableCell className="max-w-[140px] truncate text-xs" title={license.clientMetadata.payment}>
                                                    {license.clientMetadata.payment || '—'}
                                                </TableCell>
                                                <TableCell className="max-w-[160px] truncate text-xs" title={license.clientMetadata.notes}>
                                                    {license.clientMetadata.notes || '—'}
                                                </TableCell>
                                                <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                                                    {formatDateTime(license.expiresAt)}
                                                </TableCell>
                                                <TableCell className="whitespace-nowrap">
                                                    <Badge variant="outline" className={badge.className}>
                                                        {badge.label}
                                                    </Badge>
                                                    {isRevoked && license.revokedReason ? (
                                                        <div
                                                            className="mt-1 max-w-[160px] truncate text-[11px] text-red-700 dark:text-red-400"
                                                            title={license.revokedReason}
                                                        >
                                                            {license.revokedReason}
                                                        </div>
                                                    ) : null}
                                                </TableCell>
                                                <TableCell className="whitespace-nowrap">
                                                    <Badge variant="secondary" className="text-[11px]">
                                                        {TYPE_LABEL_MAP[license.licenseType]}
                                                    </Badge>
                                                </TableCell>
                                                <TableCell className="text-right whitespace-nowrap">
                                                    <div className="inline-flex items-center gap-1.5">
                                                        {license.contactWhatsapp ? (
                                                            <Button
                                                                type="button"
                                                                size="sm"
                                                                variant="ghost"
                                                                asChild
                                                                title="Message client on WhatsApp"
                                                            >
                                                                <a
                                                                    href={buildWhatsAppLink(
                                                                        license.contactWhatsapp,
                                                                        whatsappText,
                                                                    )}
                                                                    target="_blank"
                                                                    rel="noopener noreferrer"
                                                                >
                                                                    <MessageCircle className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
                                                                </a>
                                                            </Button>
                                                        ) : null}
                                                        {!isRevoked && canRevoke ? (
                                                            <Button
                                                                type="button"
                                                                size="sm"
                                                                variant="outline"
                                                                className="border-red-200 text-red-700 hover:bg-red-50 hover:text-red-800 dark:border-red-500/30 dark:text-red-400 dark:hover:bg-red-950/50 dark:hover:text-red-300"
                                                                onClick={() => onRevoke(license)}
                                                                disabled={isMutating}
                                                            >
                                                                <Ban className="mr-1 h-3.5 w-3.5" />
                                                                Revoke
                                                            </Button>
                                                        ) : isRevoked ? (
                                                            <span className="text-[11px] text-muted-foreground">
                                                                {formatDateTime(license.revokedAt)}
                                                            </span>
                                                        ) : null}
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
        </div>
    )
}
