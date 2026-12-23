'use client'

import { useMemo, useState, useTransition } from 'react'
import {
    AlertCircle,
    ArrowRightLeft,
    CheckCircle2,
    ClipboardCheck,
    Copy,
    History,
    KeyRound,
    Loader2,
    MessageCircle,
    RefreshCw,
    XCircle,
} from 'lucide-react'
import { toast } from 'sonner'
import {
    approveSubscriptionOrder,
    listPendingSubscriptionOrders,
    rejectSubscriptionOrder,
    revokeClinicLicense,
    type AdminClinicLicenseDTO,
    type AdminClinicOptionDTO,
    type AdminPlanOptionDTO,
    type AdminSubscriptionOrderDTO,
    type AdminSubscriptionQueueData,
} from '@/actions/platform-admin'
import type { SubscriptionOrderStatus } from '@/lib/licensing/subscription-schema'
import { buildWhatsAppLink } from '@/lib/whatsapp'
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
import { Label } from '@/components/ui/label'
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { buildLicenseIssuedWhatsAppMessage } from '@/lib/licensing/subscription-schema'
import { IssueLicenseTab } from './IssueLicenseTab'
import { TransferLicenseTab } from './TransferLicenseTab'
import { LicenseHistoryTab } from './LicenseHistoryTab'

interface SubscriptionAdminClientProps {
    initialData: AdminSubscriptionQueueData
    initialError?: string | null
    initialNowIso: string
}

type OrderFilter = 'all' | 'utr_submitted' | 'approved' | 'rejected' | 'pending_payment'

interface IssuedLicenseModalState {
    orderNumber: string
    clinicName: string
    subscriptionId: string
    planName: string | null
    contactWhatsapp: string | null
    licenseToken: string
    expiresAt: string
    dbExpiresAt: string | null
    expiryWarning: string | null
}

const ORDER_STATUS_META: Record<SubscriptionOrderStatus, { label: string; className: string }> = {
    pending_payment: {
        label: 'Awaiting Payment',
        className: 'border-amber-300 bg-amber-100 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300',
    },
    utr_submitted: {
        label: 'Under Review',
        className: 'border-blue-300 bg-blue-100 text-blue-800 dark:border-blue-500/30 dark:bg-blue-500/15 dark:text-blue-300',
    },
    approved: {
        label: 'Approved',
        className: 'border-emerald-300 bg-emerald-100 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300',
    },
    rejected: {
        label: 'Rejected',
        className: 'border-red-300 bg-red-100 text-red-800 dark:border-red-500/30 dark:bg-red-500/15 dark:text-red-300',
    },
    cancelled: {
        label: 'Cancelled',
        className: 'border-border bg-muted text-muted-foreground',
    },
}

const FILTER_OPTIONS: { value: OrderFilter; label: string }[] = [
    { value: 'utr_submitted', label: 'Under Review' },
    { value: 'all', label: 'All' },
    { value: 'approved', label: 'Approved' },
    { value: 'rejected', label: 'Rejected' },
    { value: 'pending_payment', label: 'Awaiting Payment' },
]

function formatMoney(amount: number, currency = 'INR'): string {
    const safeCurrency = currency?.trim() || 'INR'
    const formatted = new Intl.NumberFormat('en-IN', {
        minimumFractionDigits: 0,
        maximumFractionDigits: 2,
    }).format(amount)
    return safeCurrency === 'INR' ? `₹${formatted}` : `${safeCurrency} ${formatted}`
}

function formatDateTime(iso: string | null): string {
    if (!iso) return '—'
    const date = new Date(iso)
    if (Number.isNaN(date.getTime())) return '—'
    return date.toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Asia/Kolkata',
        timeZoneName: 'short',
    })
}

export function SubscriptionAdminClient({
    initialData,
    initialError = null,
    initialNowIso,
}: SubscriptionAdminClientProps) {
    const [orders, setOrders] = useState<AdminSubscriptionOrderDTO[]>(initialData.orders)
    const [licenses, setLicenses] = useState<AdminClinicLicenseDTO[]>(initialData.licenses)
    const [clinics, setClinics] = useState<AdminClinicOptionDTO[]>(initialData.clinics ?? [])
    const [plans, setPlans] = useState<AdminPlanOptionDTO[]>(initialData.plans ?? [])
    const [loadError, setLoadError] = useState<string | null>(initialError)
    const [referenceNowMs, setReferenceNowMs] = useState<number>(() => Date.parse(initialNowIso))
    const [filter, setFilter] = useState<OrderFilter>('utr_submitted')
    const [activeTab, setActiveTab] = useState<string>('approvals')

    const [activeOrderId, setActiveOrderId] = useState<string | null>(null)
    const [issuedLicense, setIssuedLicense] = useState<IssuedLicenseModalState | null>(null)

    const [rejectTarget, setRejectTarget] = useState<AdminSubscriptionOrderDTO | null>(null)
    const [rejectReason, setRejectReason] = useState('')
    const [rejectError, setRejectError] = useState<string | null>(null)

    const [revokeTarget, setRevokeTarget] = useState<AdminClinicLicenseDTO | null>(null)
    const [revokeReason, setRevokeReason] = useState('')
    const [revokeError, setRevokeError] = useState<string | null>(null)

    const [isRefreshing, startRefresh] = useTransition()
    const [isMutating, startMutation] = useTransition()

    const counts = useMemo(() => {
        const pending = orders.filter((order) => order.status === 'utr_submitted').length
        const approved = orders.filter((order) => order.status === 'approved').length
        const activeLicenses = licenses.filter((license) => !license.revokedAt).length
        const revokedLicenses = licenses.filter((license) => Boolean(license.revokedAt)).length
        return { pending, approved, activeLicenses, revokedLicenses }
    }, [orders, licenses])

    const filteredOrders = useMemo(() => {
        if (filter === 'all') return orders
        return orders.filter((order) => order.status === filter)
    }, [orders, filter])

    function refreshQueue() {
        startRefresh(async () => {
            const res = await listPendingSubscriptionOrders()
            if (!res.success) {
                setLoadError(res.error)
                toast.error(res.error)
                return
            }
            setLoadError(null)
            setOrders(res.data.orders)
            setLicenses(res.data.licenses)
            setClinics(res.data.clinics ?? [])
            setPlans(res.data.plans ?? [])
            setReferenceNowMs(Date.now())
        })
    }

    function handleApprove(order: AdminSubscriptionOrderDTO) {
        setActiveOrderId(order.id)
        startMutation(async () => {
            const res = await approveSubscriptionOrder(order.id)
            setActiveOrderId(null)
            if (!res.success) {
                toast.error(res.error)
                return
            }

            setIssuedLicense({
                orderNumber: order.orderNumber,
                clinicName: order.clinicName,
                subscriptionId: res.subscriptionId,
                planName: order.planName,
                contactWhatsapp: order.contactWhatsapp,
                licenseToken: res.licenseToken,
                expiresAt: res.expiresAt,
                dbExpiresAt: res.dbExpiresAt,
                expiryWarning: res.expiryWarning,
            })
            toast.success(`Approved ${order.orderNumber} and issued license key`)
            refreshQueue()
        })
    }

    function openRejectDialog(order: AdminSubscriptionOrderDTO) {
        setRejectTarget(order)
        setRejectReason('')
        setRejectError(null)
    }

    function handleRejectSubmit() {
        if (!rejectTarget) return
        const trimmed = rejectReason.trim()
        if (trimmed.length < 3 || trimmed.length > 500) {
            setRejectError('Reason must be between 3 and 500 characters.')
            return
        }

        setRejectError(null)
        startMutation(async () => {
            const res = await rejectSubscriptionOrder(rejectTarget.id, trimmed)
            if (!res.success) {
                setRejectError(res.error)
                return
            }
            toast.success(`Rejected order ${rejectTarget.orderNumber}`)
            setRejectTarget(null)
            setRejectReason('')
            refreshQueue()
        })
    }

    function openRevokeDialog(license: AdminClinicLicenseDTO) {
        setRevokeTarget(license)
        setRevokeReason('')
        setRevokeError(null)
    }

    function handleRevokeSubmit() {
        if (!revokeTarget) return
        const trimmed = revokeReason.trim()
        if (trimmed.length < 3 || trimmed.length > 500) {
            setRevokeError('Reason must be between 3 and 500 characters.')
            return
        }

        setRevokeError(null)
        startMutation(async () => {
            const res = await revokeClinicLicense(revokeTarget.id, trimmed)
            if (!res.success) {
                setRevokeError(res.error)
                return
            }
            toast.success(`Revoked license for ${revokeTarget.clinicName}`)
            setRevokeTarget(null)
            setRevokeReason('')
            refreshQueue()
        })
    }

    async function handleCopyText(value: string, label: string) {
        try {
            await navigator.clipboard.writeText(value)
            toast.success(`${label} copied to clipboard`)
        } catch {
            toast.error(`Unable to copy ${label.toLowerCase()}; please copy manually`)
        }
    }

    const whatsappShareUrl = useMemo(() => {
        if (!issuedLicense?.contactWhatsapp) return ''
        const message = buildLicenseIssuedWhatsAppMessage({
            orderNumber: issuedLicense.orderNumber,
            clinicName: issuedLicense.clinicName,
            subscriptionId: issuedLicense.subscriptionId,
            planName: issuedLicense.planName,
            expiresLabel: formatDateTime(issuedLicense.expiresAt),
            licenseToken: issuedLicense.licenseToken,
        })
        return buildWhatsAppLink(issuedLicense.contactWhatsapp, message)
    }, [issuedLicense])

    return (
        <div className="space-y-6">
            {loadError ? (
                <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900 dark:border-red-500/40 dark:bg-red-950/50 dark:text-red-200"
                >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700 dark:text-red-400" />
                    <span>{loadError}</span>
                </div>
            ) : null}

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Card>
                    <CardHeader className="pb-2">
                        <CardDescription>Pending UTR Review</CardDescription>
                        <CardTitle className="text-2xl">{counts.pending}</CardTitle>
                    </CardHeader>
                </Card>
                <Card>
                    <CardHeader className="pb-2">
                        <CardDescription>Approved Orders</CardDescription>
                        <CardTitle className="text-2xl">{counts.approved}</CardTitle>
                    </CardHeader>
                </Card>
                <Card>
                    <CardHeader className="pb-2">
                        <CardDescription>Active Licenses</CardDescription>
                        <CardTitle className="text-2xl">{counts.activeLicenses}</CardTitle>
                    </CardHeader>
                </Card>
                <Card>
                    <CardHeader className="pb-2">
                        <CardDescription>Revoked Licenses</CardDescription>
                        <CardTitle className="text-2xl">{counts.revokedLicenses}</CardTitle>
                    </CardHeader>
                </Card>
            </div>

            <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <TabsList className="w-full justify-start overflow-x-auto sm:w-auto">
                        <TabsTrigger value="approvals" className="gap-1.5 whitespace-nowrap">
                            <ClipboardCheck className="h-4 w-4" />
                            Order Approvals
                            {counts.pending > 0 ? (
                                <Badge className="ml-1 bg-teal-700 px-1.5 py-0 text-[10px] text-white">
                                    {counts.pending}
                                </Badge>
                            ) : null}
                        </TabsTrigger>
                        <TabsTrigger value="issue" className="gap-1.5 whitespace-nowrap">
                            <KeyRound className="h-4 w-4" />
                            Issue License
                        </TabsTrigger>
                        <TabsTrigger value="transfer" className="gap-1.5 whitespace-nowrap">
                            <ArrowRightLeft className="h-4 w-4" />
                            Transfer License
                        </TabsTrigger>
                        <TabsTrigger value="history" className="gap-1.5 whitespace-nowrap">
                            <History className="h-4 w-4" />
                            History ({licenses.length})
                        </TabsTrigger>
                    </TabsList>

                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={refreshQueue}
                        disabled={isRefreshing || isMutating}
                        className="self-end sm:self-auto"
                    >
                        <RefreshCw className={cn('mr-2 h-4 w-4', isRefreshing && 'animate-spin')} />
                        Refresh
                    </Button>
                </div>

                <TabsContent value="approvals" className="space-y-4">
                    <Card>
                        <CardHeader>
                            <CardTitle>Subscription Orders Queue</CardTitle>
                            <CardDescription>
                                Match each UTR against bank statements before approving and issuing a license key.
                            </CardDescription>
                        </CardHeader>
                        <CardContent className="space-y-4">
                            <div className="flex flex-wrap gap-2">
                                {FILTER_OPTIONS.map((option) => {
                                    const count =
                                        option.value === 'all'
                                            ? orders.length
                                            : orders.filter((order) => order.status === option.value).length
                                    const isActive = filter === option.value
                                    return (
                                        <Button
                                            key={option.value}
                                            type="button"
                                            size="sm"
                                            variant={isActive ? 'default' : 'outline'}
                                            onClick={() => setFilter(option.value)}
                                        >
                                            {option.label} ({count})
                                        </Button>
                                    )
                                })}
                            </div>

                            <div className="overflow-x-auto rounded-md border">
                                <Table>
                                    <TableHeader>
                                        <TableRow>
                                            <TableHead>Order</TableHead>
                                            <TableHead>Clinic</TableHead>
                                            <TableHead>Plan</TableHead>
                                            <TableHead className="text-right">Total</TableHead>
                                            <TableHead>UTR</TableHead>
                                            <TableHead>Submitted</TableHead>
                                            <TableHead>Status</TableHead>
                                            <TableHead className="text-right">Actions</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {filteredOrders.length === 0 ? (
                                            <TableRow>
                                                <TableCell
                                                    colSpan={8}
                                                    className="py-8 text-center text-sm text-muted-foreground"
                                                >
                                                    No subscription orders match this filter.
                                                </TableCell>
                                            </TableRow>
                                        ) : (
                                            filteredOrders.map((order) => {
                                                const meta = ORDER_STATUS_META[order.status] ?? {
                                                    label: order.status,
                                                    className: 'border-border bg-muted text-muted-foreground',
                                                }
                                                const isApproving = isMutating && activeOrderId === order.id
                                                return (
                                                    <TableRow key={order.id}>
                                                        <TableCell className="font-mono text-xs font-medium whitespace-nowrap">
                                                            {order.orderNumber}
                                                        </TableCell>
                                                        <TableCell className="min-w-[160px]">
                                                            <div className="font-medium text-foreground">
                                                                {order.clinicName}
                                                            </div>
                                                            {order.clinicSlug ? (
                                                                <div className="text-xs text-muted-foreground">
                                                                    {order.clinicSlug}
                                                                </div>
                                                            ) : null}
                                                        </TableCell>
                                                        <TableCell className="whitespace-nowrap">
                                                            <div className="text-sm text-foreground">
                                                                {order.planName ?? order.planSlug ?? '—'}
                                                            </div>
                                                            {order.planDurationDays ? (
                                                                <div className="text-xs text-muted-foreground">
                                                                    {order.planDurationDays} days
                                                                </div>
                                                            ) : null}
                                                        </TableCell>
                                                        <TableCell className="text-right font-medium whitespace-nowrap">
                                                            {formatMoney(order.totalAmount, order.currency)}
                                                        </TableCell>
                                                        <TableCell className="whitespace-nowrap">
                                                            {order.utrNumber ? (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => handleCopyText(order.utrNumber!, 'UTR')}
                                                                    className="inline-flex items-center gap-1 rounded bg-muted px-2 py-0.5 font-mono text-xs text-foreground hover:bg-accent"
                                                                    title="Copy UTR"
                                                                >
                                                                    {order.utrNumber}
                                                                    <Copy className="h-3 w-3 text-muted-foreground" />
                                                                </button>
                                                            ) : (
                                                                <span className="text-xs text-muted-foreground">—</span>
                                                            )}
                                                        </TableCell>
                                                        <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                                                            {formatDateTime(order.utrSubmittedAt ?? order.createdAt)}
                                                        </TableCell>
                                                        <TableCell className="whitespace-nowrap">
                                                            <Badge variant="outline" className={meta.className}>
                                                                {meta.label}
                                                            </Badge>
                                                            {order.status === 'rejected' && order.rejectionReason ? (
                                                                <div
                                                                    className="mt-1 max-w-[200px] truncate text-xs text-red-700 dark:text-red-400"
                                                                    title={order.rejectionReason}
                                                                >
                                                                    {order.rejectionReason}
                                                                </div>
                                                            ) : null}
                                                        </TableCell>
                                                        <TableCell className="text-right whitespace-nowrap">
                                                            {order.status === 'utr_submitted' ? (
                                                                <div className="inline-flex items-center gap-2">
                                                                    <Button
                                                                        type="button"
                                                                        size="sm"
                                                                        onClick={() => handleApprove(order)}
                                                                        disabled={isMutating}
                                                                    >
                                                                        {isApproving ? (
                                                                            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                                                                        ) : (
                                                                            <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />
                                                                        )}
                                                                        Approve
                                                                    </Button>
                                                                    <Button
                                                                        type="button"
                                                                        size="sm"
                                                                        variant="outline"
                                                                        className="border-red-200 text-red-700 hover:bg-red-50 hover:text-red-800 dark:border-red-500/30 dark:text-red-400 dark:hover:bg-red-950/50 dark:hover:text-red-300"
                                                                        onClick={() => openRejectDialog(order)}
                                                                        disabled={isMutating}
                                                                    >
                                                                        <XCircle className="mr-1.5 h-3.5 w-3.5" />
                                                                        Reject
                                                                    </Button>
                                                                    {order.contactWhatsapp ? (
                                                                        <Button
                                                                            type="button"
                                                                            size="sm"
                                                                            variant="ghost"
                                                                            asChild
                                                                            title="Chat with client on WhatsApp"
                                                                        >
                                                                            <a
                                                                                href={buildWhatsAppLink(
                                                                                    order.contactWhatsapp,
                                                                                    `Hi ${order.billingName || order.clinicName}, regarding your Doctor's Pro order ${order.orderNumber}.`,
                                                                                )}
                                                                                target="_blank"
                                                                                rel="noopener noreferrer"
                                                                            >
                                                                                <MessageCircle className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
                                                                            </a>
                                                                        </Button>
                                                                    ) : null}
                                                                </div>
                                                            ) : (
                                                                <span className="text-xs text-muted-foreground">
                                                                    {order.reviewedByEmail ?? '—'}
                                                                </span>
                                                            )}
                                                        </TableCell>
                                                    </TableRow>
                                                )
                                            })
                                        )}
                                    </TableBody>
                                </Table>
                            </div>
                        </CardContent>
                    </Card>
                </TabsContent>

                <TabsContent value="issue">
                    <IssueLicenseTab
                        clinics={clinics}
                        plans={plans}
                        onRefresh={refreshQueue}
                        onIssued={(result) =>
                            setIssuedLicense({
                                ...result,
                                dbExpiresAt: null,
                                expiryWarning: null,
                            })
                        }
                    />
                </TabsContent>

                <TabsContent value="transfer">
                    <TransferLicenseTab
                        licenses={licenses}
                        referenceNowMs={referenceNowMs}
                        onRefresh={refreshQueue}
                        onIssued={(result) =>
                            setIssuedLicense({
                                ...result,
                                dbExpiresAt: null,
                                expiryWarning: null,
                            })
                        }
                    />
                </TabsContent>

                <TabsContent value="history">
                    <LicenseHistoryTab
                        licenses={licenses}
                        referenceNowMs={referenceNowMs}
                        isMutating={isMutating}
                        formatDateTime={formatDateTime}
                        onRevoke={openRevokeDialog}
                    />
                </TabsContent>
            </Tabs>

            {/* One-time Issued License Key Modal */}
            <Dialog
                open={Boolean(issuedLicense)}
                onOpenChange={(open) => {
                    if (!open) setIssuedLicense(null)
                }}
            >
                <DialogContent className="sm:max-w-xl">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2">
                            <KeyRound className="h-5 w-5 text-teal-700 dark:text-teal-400" />
                            License Key Issued
                        </DialogTitle>
                        <DialogDescription>
                            Copy and share this signed key with{' '}
                            <span className="font-medium text-foreground">
                                {issuedLicense?.clinicName}
                            </span>{' '}
                            for order{' '}
                            <span className="font-mono text-foreground">
                                {issuedLicense?.orderNumber}
                            </span>
                            . This token is shown once in this dialog.
                        </DialogDescription>
                    </DialogHeader>

                    {issuedLicense?.expiryWarning ? (
                        <div
                            role="alert"
                            className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-500/40 dark:bg-amber-950/50 dark:text-amber-200"
                        >
                            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" />
                            <span>{issuedLicense.expiryWarning}</span>
                        </div>
                    ) : null}

                    <div className="space-y-2">
                        <Label htmlFor="issued-license-token">Signed Activation Token</Label>
                        <Textarea
                            id="issued-license-token"
                            readOnly
                            rows={5}
                            value={issuedLicense?.licenseToken ?? ''}
                            className="font-mono text-xs break-all"
                        />
                        <p className="text-xs text-muted-foreground">
                            Expires: {formatDateTime(issuedLicense?.expiresAt ?? null)}
                            {issuedLicense?.dbExpiresAt &&
                            issuedLicense.dbExpiresAt !== issuedLicense.expiresAt
                                ? ` (DB: ${formatDateTime(issuedLicense.dbExpiresAt)})`
                                : ''}
                        </p>
                    </div>

                    <DialogFooter className="gap-2 sm:justify-between">
                        <div className="flex flex-wrap gap-2">
                            <Button
                                type="button"
                                onClick={() =>
                                    issuedLicense &&
                                    handleCopyText(issuedLicense.licenseToken, 'License key')
                                }
                            >
                                <Copy className="mr-2 h-4 w-4" />
                                Copy Key
                            </Button>
                            {whatsappShareUrl ? (
                                <Button type="button" variant="outline" asChild>
                                    <a
                                        href={whatsappShareUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                    >
                                        <MessageCircle className="mr-2 h-4 w-4" />
                                        Send Key to Client on WhatsApp
                                    </a>
                                </Button>
                            ) : null}
                        </div>
                        <Button
                            type="button"
                            variant="outline"
                            onClick={() => setIssuedLicense(null)}
                        >
                            Done
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Reject Order Dialog */}
            <Dialog
                open={Boolean(rejectTarget)}
                onOpenChange={(open) => {
                    if (!open && !isMutating) setRejectTarget(null)
                }}
            >
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Reject Subscription Order</DialogTitle>
                        <DialogDescription>
                            Provide a clear reason for rejecting{' '}
                            <span className="font-mono text-foreground">
                                {rejectTarget?.orderNumber}
                            </span>{' '}
                            ({rejectTarget?.clinicName}). This reason is visible to the clinic owner.
                        </DialogDescription>
                    </DialogHeader>

                    <div className="space-y-2">
                        <Label htmlFor="reject-order-reason">Rejection Reason (3–500 characters)</Label>
                        <Textarea
                            id="reject-order-reason"
                            rows={3}
                            maxLength={500}
                            value={rejectReason}
                            onChange={(event) => setRejectReason(event.target.value)}
                            placeholder="e.g., UTR could not be matched with received bank credits."
                        />
                        {rejectError ? (
                            <p role="alert" className="text-xs text-red-700 dark:text-red-400">
                                {rejectError}
                            </p>
                        ) : null}
                    </div>

                    <DialogFooter>
                        <Button
                            type="button"
                            variant="outline"
                            onClick={() => setRejectTarget(null)}
                            disabled={isMutating}
                        >
                            Cancel
                        </Button>
                        <Button
                            type="button"
                            variant="destructive"
                            onClick={handleRejectSubmit}
                            disabled={isMutating}
                        >
                            {isMutating ? (
                                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                            ) : null}
                            Confirm Reject
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Revoke License Dialog */}
            <Dialog
                open={Boolean(revokeTarget)}
                onOpenChange={(open) => {
                    if (!open && !isMutating) setRevokeTarget(null)
                }}
            >
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Revoke Clinic License</DialogTitle>
                        <DialogDescription>
                            Revoking this license for{' '}
                            <span className="font-medium text-foreground">
                                {revokeTarget?.clinicName}
                            </span>{' '}
                            blocks future activation of the signed token.
                        </DialogDescription>
                    </DialogHeader>

                    <div className="space-y-2">
                        <Label htmlFor="revoke-license-reason">Revocation Reason (3–500 characters)</Label>
                        <Textarea
                            id="revoke-license-reason"
                            rows={3}
                            maxLength={500}
                            value={revokeReason}
                            onChange={(event) => setRevokeReason(event.target.value)}
                            placeholder="e.g., Payment reversed or key re-issued after installation transfer."
                        />
                        {revokeError ? (
                            <p role="alert" className="text-xs text-red-700 dark:text-red-400">
                                {revokeError}
                            </p>
                        ) : null}
                    </div>

                    <DialogFooter>
                        <Button
                            type="button"
                            variant="outline"
                            onClick={() => setRevokeTarget(null)}
                            disabled={isMutating}
                        >
                            Cancel
                        </Button>
                        <Button
                            type="button"
                            variant="destructive"
                            onClick={handleRevokeSubmit}
                            disabled={isMutating}
                        >
                            {isMutating ? (
                                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                            ) : null}
                            Confirm Revoke
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    )
}
