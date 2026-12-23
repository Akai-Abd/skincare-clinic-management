'use client'

import { useMemo, useState, useTransition, type FormEvent } from 'react'
import Image from 'next/image'
import { useRouter } from 'next/navigation'
import {
    AlertCircle,
    CheckCircle2,
    Copy,
    ExternalLink,
    KeyRound,
    Loader2,
    MessageCircle,
    RefreshCw,
    ShieldCheck,
    Tag,
    X,
} from 'lucide-react'
import { toast } from 'sonner'
import {
    activateLicenseKey,
    createSubscriptionOrder,
    requestLicenseTransfer,
    submitOrderUtr,
    validateCouponPublic,
} from '@/actions/subscriptions'
import {
    calculateOrderPricing,
    type CouponRule,
    type SubscriptionStatus,
} from '@/lib/licensing/subscription-policy'
import {
    buildSubscriptionWhatsAppMessage,
    buildUpiPaymentUri,
    normalizeUtr,
    UTR_REGEX,
    type ClinicSubscriptionSummaryDTO,
    type SubscriptionOrderDTO,
    type SubscriptionOrderStatus,
} from '@/lib/licensing/subscription-schema'
import { buildWhatsAppLink } from '@/lib/whatsapp'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'

interface SubscriptionManagerProps {
    initialSummary: ClinicSubscriptionSummaryDTO
    initialPlanSlug?: string
    initialCouponCode?: string
}

const STATUS_META: Record<
    SubscriptionStatus,
    { label: string; badgeClass: string; description: string }
> = {
    trial: {
        label: 'Trial',
        badgeClass: 'bg-amber-100 text-amber-800 border-amber-300',
        description: 'Full access is enabled. Activate a paid plan to avoid interruption.',
    },
    active: {
        label: 'Active',
        badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-300',
        description: 'Your subscription is active with full read and write access.',
    },
    grace_read_only: {
        label: 'Grace (Read-Only)',
        badgeClass: 'bg-amber-100 text-amber-900 border-amber-400',
        description: 'Clinical reads and CSV exports remain available while renewal is pending.',
    },
    expired: {
        label: 'Expired (Read-Only)',
        badgeClass: 'bg-red-100 text-red-800 border-red-300',
        description: 'Writes are paused. Your records and exports stay accessible — renew to resume writes.',
    },
    suspended: {
        label: 'Suspended (Read-Only)',
        badgeClass: 'bg-red-100 text-red-900 border-red-400',
        description: 'Account writes are suspended. Contact support to restore full access.',
    },
}

const ORDER_STATUS_META: Record<SubscriptionOrderStatus, { label: string; className: string }> = {
    pending_payment: { label: 'Awaiting Payment', className: 'bg-amber-100 text-amber-800 border-amber-300' },
    utr_submitted: { label: 'Under Review', className: 'bg-blue-100 text-blue-800 border-blue-300' },
    approved: { label: 'Approved', className: 'bg-emerald-100 text-emerald-800 border-emerald-300' },
    rejected: { label: 'Rejected', className: 'bg-red-100 text-red-800 border-red-300' },
    cancelled: { label: 'Cancelled', className: 'bg-slate-100 text-slate-700 border-slate-300' },
}

function formatMoney(amount: number, currency = 'INR'): string {
    const safeCurrency = currency?.trim() || 'INR'
    const formatted = new Intl.NumberFormat('en-IN', {
        minimumFractionDigits: 0,
        maximumFractionDigits: 2,
    }).format(amount)
    return safeCurrency === 'INR' ? `₹${formatted}` : `${safeCurrency} ${formatted}`
}

function formatDate(iso: string | null): string {
    if (!iso) return '—'
    const date = new Date(iso)
    if (Number.isNaN(date.getTime())) return '—'
    return date.toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
    })
}

export function SubscriptionManager({
    initialSummary,
    initialPlanSlug,
    initialCouponCode,
}: SubscriptionManagerProps) {
    const router = useRouter()
    const [isRefreshing, startRefresh] = useTransition()

    const {
        clinicName,
        accountHolderName,
        accountEmail,
        subscription,
        access,
        plans,
        orders,
        licenses,
        upiConfig,
    } = initialSummary
    const statusMeta = STATUS_META[access.state]

    const defaultPlanSlug =
        (initialPlanSlug && plans.some((plan) => plan.slug === initialPlanSlug)
            ? initialPlanSlug
            : null) ||
        plans.find((plan) => plan.isHighlighted)?.slug ||
        plans[0]?.slug ||
        ''
    const [selectedPlanSlug, setSelectedPlanSlug] = useState(defaultPlanSlug)
    const [couponInput, setCouponInput] = useState(initialCouponCode?.trim().toUpperCase() || '')
    const [appliedCoupon, setAppliedCoupon] = useState<{ code: string; rule: CouponRule } | null>(null)
    const [couponError, setCouponError] = useState<string | null>(null)
    const [checkingCoupon, setCheckingCoupon] = useState(false)

    const [billingName, setBillingName] = useState(clinicName)
    const [contactWhatsapp, setContactWhatsapp] = useState(
        orders.find((order) => order.contactWhatsapp)?.contactWhatsapp || '',
    )
    const [billingAddress, setBillingAddress] = useState('')
    const [orderError, setOrderError] = useState<string | null>(null)
    const [creatingOrder, setCreatingOrder] = useState(false)
    const [whatsAppPrompt, setWhatsAppPrompt] = useState<{
        title: string
        url: string
        message: string
    } | null>(null)

    const [utrByOrder, setUtrByOrder] = useState<Record<string, string>>({})
    const [utrErrorByOrder, setUtrErrorByOrder] = useState<Record<string, string>>({})
    const [submittingUtrOrderId, setSubmittingUtrOrderId] = useState<string | null>(null)

    const [licenseKey, setLicenseKey] = useState('')
    const [licenseError, setLicenseError] = useState<string | null>(null)
    const [activatingLicense, setActivatingLicense] = useState(false)

    const [transferReason, setTransferReason] = useState('')
    const [transferError, setTransferError] = useState<string | null>(null)
    const [transferResult, setTransferResult] = useState<{
        referenceCode: string
        message: string
        whatsappUrl: string | null
    } | null>(null)
    const [submittingTransfer, setSubmittingTransfer] = useState(false)

    const selectedPlan = useMemo(
        () => plans.find((plan) => plan.slug === selectedPlanSlug) ?? plans[0] ?? null,
        [plans, selectedPlanSlug],
    )

    const pricingPreview = useMemo(() => {
        if (!selectedPlan) return null
        return calculateOrderPricing(
            selectedPlan.basePrice,
            selectedPlan.gstPercent,
            appliedCoupon?.rule ?? null,
        )
    }, [selectedPlan, appliedCoupon])

    const pendingOrders = useMemo(
        () => orders.filter((order) => order.status === 'pending_payment'),
        [orders],
    )

    const supportWhatsAppUrl = useMemo(() => {
        if (!upiConfig.supportWhatsApp) return ''
        const message = [
            `Hello, I need help with my subscription for ${clinicName}.`,
            accountHolderName ? `Account Holder: ${accountHolderName}` : null,
            accountEmail ? `Account Email: ${accountEmail}` : null,
            subscription?.installationId ? `Subscription ID: ${subscription.installationId}` : null,
            `Status: ${statusMeta.label}`,
        ]
            .filter(Boolean)
            .join('\n')
        return buildWhatsAppLink(upiConfig.supportWhatsApp, message)
    }, [
        accountEmail,
        accountHolderName,
        clinicName,
        statusMeta.label,
        subscription?.installationId,
        upiConfig.supportWhatsApp,
    ])

    function refreshSummary() {
        startRefresh(() => {
            router.refresh()
        })
    }

    async function handleCopyText(value: string, label: string) {
        try {
            await navigator.clipboard.writeText(value)
            toast.success(`${label} copied`)
        } catch {
            toast.error(`Could not copy ${label.toLowerCase()}`)
        }
    }

    async function handleApplyCoupon() {
        setCouponError(null)
        const trimmed = couponInput.trim()
        if (!trimmed) {
            setCouponError('Enter a coupon code first')
            return
        }
        setCheckingCoupon(true)
        try {
            const res = await validateCouponPublic(trimmed, selectedPlan?.slug)
            if (!res.ok) {
                setAppliedCoupon(null)
                setCouponError(res.error)
                return
            }
            setAppliedCoupon({ code: res.code, rule: res.coupon })
            toast.success(`Coupon ${res.code} applied`)
        } finally {
            setCheckingCoupon(false)
        }
    }

    async function handleSelectPlan(slug: string) {
        setSelectedPlanSlug(slug)
        if (!appliedCoupon) return
        setCouponError(null)
        const res = await validateCouponPublic(appliedCoupon.code, slug)
        if (!res.ok) {
            setAppliedCoupon(null)
            setCouponError(res.error)
        }
    }

    async function handleCreateOrder(event: FormEvent) {
        event.preventDefault()
        setOrderError(null)
        if (!selectedPlan) {
            setOrderError('Select a subscription plan')
            return
        }
        setCreatingOrder(true)
        try {
            const res = await createSubscriptionOrder({
                planSlug: selectedPlan.slug,
                couponCode: appliedCoupon?.code,
                contactWhatsapp,
                billingName,
                billingAddress,
            })
            if (!res.success) {
                setOrderError(res.error)
                return
            }
            toast.success(`Order ${res.orderNumber} created. Opening WhatsApp with your subscription details...`)
            const message = buildSubscriptionWhatsAppMessage({
                clinicName,
                accountHolderName,
                accountEmail,
                billingName: res.billingName,
                contactWhatsapp: res.contactWhatsapp,
                billingAddress: res.billingAddress,
                orderNumber: res.orderNumber,
                subscriptionId: res.subscriptionId,
                planName: res.planName,
                durationDays: res.durationDays,
                couponCode: res.couponCode,
                baseAmount: res.baseAmount,
                discountAmount: res.discountAmount,
                gstPercent: res.gstPercent,
                gstAmount: res.gstAmount,
                totalAmount: res.totalAmount,
                currency: res.currency,
                utrNumber: null,
                statusLabel: 'Awaiting Payment',
            })
            const whatsappUrl = upiConfig.supportWhatsApp
                ? buildWhatsAppLink(upiConfig.supportWhatsApp, message)
                : ''
            setWhatsAppPrompt({
                title: `Order ${res.orderNumber} Ready — Share on WhatsApp`,
                url: whatsappUrl,
                message,
            })
            if (whatsappUrl) {
                window.open(whatsappUrl, '_blank', 'noopener,noreferrer')
            }
            setAppliedCoupon(null)
            setCouponInput('')
            setBillingAddress('')
            refreshSummary()
        } finally {
            setCreatingOrder(false)
        }
    }

    async function handleSubmitUtr(order: SubscriptionOrderDTO) {
        const rawUtr = utrByOrder[order.id] ?? ''
        const normalized = normalizeUtr(rawUtr)
        if (!UTR_REGEX.test(normalized)) {
            setUtrErrorByOrder((prev) => ({
                ...prev,
                [order.id]: 'UTR must be 8–22 letters or digits with no spaces',
            }))
            return
        }
        setUtrErrorByOrder((prev) => ({ ...prev, [order.id]: '' }))
        setSubmittingUtrOrderId(order.id)
        try {
            const res = await submitOrderUtr({ orderId: order.id, utrNumber: normalized })
            if (!res.success) {
                setUtrErrorByOrder((prev) => ({ ...prev, [order.id]: res.error }))
                return
            }
            toast.success(`UTR submitted for ${order.orderNumber}. Opening WhatsApp to notify support...`)
            const message = buildSubscriptionWhatsAppMessage({
                clinicName,
                accountHolderName,
                accountEmail,
                billingName: order.billingName,
                contactWhatsapp: order.contactWhatsapp,
                billingAddress: order.billingAddress,
                orderNumber: order.orderNumber,
                subscriptionId: subscription?.installationId,
                planName: order.planName,
                durationDays: order.planDurationDays,
                baseAmount: order.baseAmount,
                discountAmount: order.discountAmount,
                gstPercent: order.gstPercent,
                gstAmount: order.gstAmount,
                totalAmount: order.totalAmount,
                currency: order.currency,
                utrNumber: normalized,
                statusLabel: 'UTR Submitted (Under Review)',
            })
            const whatsappUrl = upiConfig.supportWhatsApp
                ? buildWhatsAppLink(upiConfig.supportWhatsApp, message)
                : ''
            setWhatsAppPrompt({
                title: `UTR Submitted for ${order.orderNumber} — Share on WhatsApp`,
                url: whatsappUrl,
                message,
            })
            if (whatsappUrl) {
                window.open(whatsappUrl, '_blank', 'noopener,noreferrer')
            }
            setUtrByOrder((prev) => ({ ...prev, [order.id]: '' }))
            refreshSummary()
        } finally {
            setSubmittingUtrOrderId(null)
        }
    }

    async function handleActivateLicense(event: FormEvent) {
        event.preventDefault()
        setLicenseError(null)
        if (!licenseKey.trim()) {
            setLicenseError('Paste your ECDSA-signed license key')
            return
        }
        setActivatingLicense(true)
        try {
            const res = await activateLicenseKey({ licenseKey })
            if (!res.success) {
                setLicenseError(res.error)
                return
            }
            toast.success(`License activated until ${formatDate(res.expiresAt)}`)
            setLicenseKey('')
            refreshSummary()
        } finally {
            setActivatingLicense(false)
        }
    }

    async function handleRequestTransfer(event: FormEvent) {
        event.preventDefault()
        setTransferError(null)
        setTransferResult(null)
        setSubmittingTransfer(true)
        try {
            const res = await requestLicenseTransfer({ reason: transferReason })
            if (!res.success) {
                setTransferError(res.error)
                return
            }
            setTransferResult({
                referenceCode: res.referenceCode,
                message: res.message,
                whatsappUrl: res.whatsappUrl,
            })
            setTransferReason('')
            toast.success(`Transfer request logged (${res.referenceCode})`)
        } finally {
            setSubmittingTransfer(false)
        }
    }

    return (
        <div className="space-y-6 max-w-6xl">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                    <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Subscription & Licensing</h1>
                    <p className="text-sm text-muted-foreground">
                        Manage your plan, complete direct UPI payments, submit UTR references, and activate signed license keys.
                    </p>
                </div>
                <div className="flex flex-wrap gap-2">
                    {supportWhatsAppUrl && (
                        <Button variant="outline" asChild>
                            <a href={supportWhatsAppUrl} target="_blank" rel="noopener noreferrer">
                                <MessageCircle className="mr-2 h-4 w-4" />
                                WhatsApp Support
                            </a>
                        </Button>
                    )}
                    <Button variant="outline" onClick={refreshSummary} disabled={isRefreshing}>
                        {isRefreshing ? (
                            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        ) : (
                            <RefreshCw className="mr-2 h-4 w-4" />
                        )}
                        Refresh
                    </Button>
                </div>
            </div>

            {whatsAppPrompt && (
                <Card className="border-emerald-300 bg-emerald-50/40 dark:bg-emerald-950/15">
                    <CardHeader className="pb-3 flex flex-row items-start justify-between gap-2 space-y-0">
                        <div className="space-y-1">
                            <CardTitle className="text-base flex items-center gap-2 text-emerald-900 dark:text-emerald-200">
                                <MessageCircle className="h-4 w-4 shrink-0" />
                                {whatsAppPrompt.title}
                            </CardTitle>
                            <CardDescription>
                                If WhatsApp did not open automatically, click below to send your full account &amp; Subscription ID details.
                            </CardDescription>
                        </div>
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 shrink-0"
                            onClick={() => setWhatsAppPrompt(null)}
                            aria-label="Dismiss WhatsApp prompt"
                        >
                            <X className="h-4 w-4" />
                        </Button>
                    </CardHeader>
                    <CardContent className="flex flex-wrap gap-2">
                        {whatsAppPrompt.url && (
                            <Button size="sm" asChild>
                                <a href={whatsAppPrompt.url} target="_blank" rel="noopener noreferrer">
                                    <MessageCircle className="mr-2 h-4 w-4" />
                                    Open WhatsApp with Details
                                </a>
                            </Button>
                        )}
                        <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => handleCopyText(whatsAppPrompt.message, 'Order details')}
                        >
                            <Copy className="mr-2 h-4 w-4" />
                            Copy Full Details
                        </Button>
                    </CardContent>
                </Card>
            )}

            {/* Status & Subscription ID */}
            <Card>
                <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                            <CardTitle className="text-lg">{subscription?.planName || 'No Active Plan'}</CardTitle>
                            <Badge variant="outline" className={statusMeta.badgeClass}>
                                {statusMeta.label}
                            </Badge>
                        </div>
                        <CardDescription>{statusMeta.description}</CardDescription>
                    </div>
                    <div className="text-sm sm:text-right space-y-0.5 shrink-0">
                        <p className="text-muted-foreground">
                            Access:{' '}
                            <span className="font-medium text-foreground">
                                {access.canWrite ? 'Full Read & Write' : 'Read-Only (Exports Enabled)'}
                            </span>
                        </p>
                        <p className="text-muted-foreground">
                            Valid until:{' '}
                            <span className="font-medium text-foreground">
                                {formatDate(subscription?.expiresAt ?? null)}
                            </span>
                            {access.daysRemaining !== null && (
                                <span className="ml-1 text-xs">
                                    ({access.daysRemaining} {access.daysRemaining === 1 ? 'day' : 'days'} left)
                                </span>
                            )}
                        </p>
                    </div>
                </CardHeader>
                <CardContent>
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between rounded-md border bg-muted/40 px-4 py-3">
                        <div className="min-w-0">
                            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                                Subscription ID
                            </p>
                            <p className="font-mono text-sm font-semibold break-all">
                                {subscription?.installationId || 'Generated automatically when you create your first order'}
                            </p>
                        </div>
                        {subscription?.installationId && (
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="w-full sm:w-auto shrink-0"
                                onClick={() => handleCopyText(subscription.installationId, 'Subscription ID')}
                            >
                                <Copy className="mr-2 h-3.5 w-3.5" />
                                Copy ID
                            </Button>
                        )}
                    </div>
                </CardContent>
            </Card>

            {/* Pending Orders: UPI Payment + UTR Submission */}
            {pendingOrders.length > 0 && (
                <div className="space-y-4">
                    <h2 className="text-lg font-semibold">Pending Payments</h2>
                    {pendingOrders.map((order) => {
                        const upiUri =
                            upiConfig.configured && upiConfig.vpa
                                ? buildUpiPaymentUri({
                                      vpa: upiConfig.vpa,
                                      payeeName: upiConfig.payeeName || "Doctor's Pro",
                                      amount: order.totalAmount,
                                      currency: order.currency,
                                      note: order.orderNumber,
                                  })
                                : ''
                        const orderWhatsAppUrl = upiConfig.supportWhatsApp
                            ? buildWhatsAppLink(
                                  upiConfig.supportWhatsApp,
                                  buildSubscriptionWhatsAppMessage({
                                      clinicName,
                                      accountHolderName,
                                      accountEmail,
                                      billingName: order.billingName,
                                      contactWhatsapp: order.contactWhatsapp,
                                      billingAddress: order.billingAddress,
                                      orderNumber: order.orderNumber,
                                      subscriptionId: subscription?.installationId,
                                      planName: order.planName,
                                      durationDays: order.planDurationDays,
                                      baseAmount: order.baseAmount,
                                      discountAmount: order.discountAmount,
                                      gstPercent: order.gstPercent,
                                      gstAmount: order.gstAmount,
                                      totalAmount: order.totalAmount,
                                      currency: order.currency,
                                      utrNumber: order.utrNumber,
                                      statusLabel: ORDER_STATUS_META[order.status].label,
                                  }),
                              )
                            : ''
                        const orderUtrError = utrErrorByOrder[order.id]
                        const isSubmitting = submittingUtrOrderId === order.id

                        return (
                            <Card key={order.id} className="border-amber-300 bg-amber-50/30 dark:bg-amber-950/10">
                                <CardHeader className="pb-3">
                                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                                        <div>
                                            <CardTitle className="text-base font-mono">{order.orderNumber}</CardTitle>
                                            <CardDescription>
                                                {order.planName || 'Subscription Plan'} · Created {formatDate(order.createdAt)}
                                            </CardDescription>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <span className="text-lg font-bold">
                                                {formatMoney(order.totalAmount, order.currency)}
                                            </span>
                                            <Badge variant="outline" className={ORDER_STATUS_META[order.status].className}>
                                                {ORDER_STATUS_META[order.status].label}
                                            </Badge>
                                        </div>
                                    </div>
                                </CardHeader>
                                <CardContent className="space-y-4">
                                    <div className="rounded-md border bg-background p-4 space-y-3">
                                        <p className="text-sm font-medium">Step 1: Complete Direct UPI Payment</p>
                                        {upiConfig.configured && upiConfig.vpa ? (
                                            <div className="space-y-4 text-sm">
                                                <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center">
                                                    <div className="shrink-0 overflow-hidden rounded-lg border bg-white p-2 shadow-sm">
                                                        <Image
                                                            src="/images/upi-qr.jpg"
                                                            alt="Scan to pay with any UPI app"
                                                            width={192}
                                                            height={192}
                                                            className="h-44 w-44 object-contain sm:h-48 sm:w-48"
                                                        />
                                                    </div>
                                                    <div className="grid w-full grid-cols-1 gap-3 sm:grid-cols-2">
                                                        <div>
                                                            <p className="text-xs text-muted-foreground">UPI ID</p>
                                                            <div className="flex items-center gap-1.5">
                                                                <span className="font-mono font-medium break-all">
                                                                    {upiConfig.vpa}
                                                                </span>
                                                                <Button
                                                                    type="button"
                                                                    variant="ghost"
                                                                    size="icon"
                                                                    className="h-6 w-6 shrink-0"
                                                                    onClick={() => handleCopyText(upiConfig.vpa!, 'UPI ID')}
                                                                    aria-label="Copy UPI ID"
                                                                >
                                                                    <Copy className="h-3.5 w-3.5" />
                                                                </Button>
                                                            </div>
                                                        </div>
                                                        <div>
                                                            <p className="text-xs text-muted-foreground">Payee Name</p>
                                                            <p className="font-medium">{upiConfig.payeeName || "Doctor's Pro"}</p>
                                                        </div>
                                                        <div>
                                                            <p className="text-xs text-muted-foreground">Reference / Note</p>
                                                            <p className="font-mono font-medium">{order.orderNumber}</p>
                                                        </div>
                                                        <div>
                                                            <p className="text-xs text-muted-foreground">Amount</p>
                                                            <p className="font-semibold">
                                                                {formatMoney(order.totalAmount, order.currency)}
                                                            </p>
                                                        </div>
                                                    </div>
                                                </div>
                                                <div className="flex flex-wrap gap-2">
                                                    {upiUri && (
                                                        <Button size="sm" asChild>
                                                            <a href={upiUri}>
                                                                <ExternalLink className="mr-2 h-3.5 w-3.5" />
                                                                Pay {formatMoney(order.totalAmount, order.currency)} via UPI App
                                                            </a>
                                                        </Button>
                                                    )}
                                                    {orderWhatsAppUrl && (
                                                        <Button size="sm" variant="outline" asChild>
                                                            <a href={orderWhatsAppUrl} target="_blank" rel="noopener noreferrer">
                                                                <MessageCircle className="mr-2 h-3.5 w-3.5" />
                                                                Send Payment Details on WhatsApp
                                                            </a>
                                                        </Button>
                                                    )}
                                                </div>
                                            </div>
                                        ) : (
                                            <div className="space-y-2 text-sm text-muted-foreground">
                                                <p>
                                                    Direct UPI payment details are not yet configured on this server.
                                                    Contact support with order{' '}
                                                    <span className="font-mono font-medium text-foreground">
                                                        {order.orderNumber}
                                                    </span>{' '}
                                                    to receive payment instructions, then submit your UTR reference below.
                                                </p>
                                                {orderWhatsAppUrl && (
                                                    <Button size="sm" variant="outline" asChild>
                                                        <a href={orderWhatsAppUrl} target="_blank" rel="noopener noreferrer">
                                                            <MessageCircle className="mr-2 h-3.5 w-3.5" />
                                                            Request Payment Details on WhatsApp
                                                        </a>
                                                    </Button>
                                                )}
                                            </div>
                                        )}
                                    </div>

                                    <div className="rounded-md border bg-background p-4 space-y-3">
                                        <Label htmlFor={`utr-${order.id}`} className="text-sm font-medium block">
                                            Step 2: Submit UTR / Reference Number
                                        </Label>
                                        <div className="flex flex-col gap-2 sm:flex-row">
                                            <Input
                                                id={`utr-${order.id}`}
                                                placeholder="e.g. 412345678901"
                                                value={utrByOrder[order.id] ?? ''}
                                                onChange={(e) =>
                                                    setUtrByOrder((prev) => ({
                                                        ...prev,
                                                        [order.id]: e.target.value,
                                                    }))
                                                }
                                                className="font-mono uppercase"
                                                autoComplete="off"
                                            />
                                            <Button
                                                type="button"
                                                onClick={() => handleSubmitUtr(order)}
                                                disabled={isSubmitting}
                                                className="shrink-0"
                                            >
                                                {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                                                Submit UTR
                                            </Button>
                                        </div>
                                        <p className="text-xs text-muted-foreground">
                                            Enter the 8–22 character alphanumeric UTR from your UPI receipt. Duplicate UTRs are rejected automatically.
                                        </p>
                                        {orderUtrError && (
                                            <p role="alert" className="flex items-center gap-1.5 text-sm text-destructive">
                                                <AlertCircle className="h-4 w-4 shrink-0" />
                                                {orderUtrError}
                                            </p>
                                        )}
                                    </div>
                                </CardContent>
                            </Card>
                        )
                    })}
                </div>
            )}

            {/* Create New Order */}
            <Card>
                <CardHeader>
                    <CardTitle className="text-lg">Create Subscription Order</CardTitle>
                    <CardDescription>
                        Choose a plan and optional coupon. All discounts and 18% GST totals are calculated securely on the server.
                    </CardDescription>
                </CardHeader>
                <CardContent>
                    {plans.length === 0 ? (
                        <p className="text-sm text-muted-foreground">
                            No active subscription plans are currently available. Please contact support.
                        </p>
                    ) : (
                        <form onSubmit={handleCreateOrder} className="space-y-6">
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                {plans.map((plan) => {
                                    const isSelected = selectedPlan?.slug === plan.slug
                                    return (
                                        <button
                                            key={plan.id}
                                            type="button"
                                            aria-pressed={isSelected}
                                            onClick={() => handleSelectPlan(plan.slug)}
                                            className={cn(
                                                'rounded-lg border p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                                                isSelected
                                                    ? 'border-primary bg-primary/5 ring-1 ring-primary'
                                                    : 'hover:border-primary/50',
                                            )}
                                        >
                                            <div className="flex items-start justify-between gap-2">
                                                <p className="font-semibold">{plan.name}</p>
                                                {plan.isHighlighted && (
                                                    <Badge variant="secondary" className="text-xs shrink-0">
                                                        Popular
                                                    </Badge>
                                                )}
                                            </div>
                                            <p className="mt-2 text-2xl font-bold">
                                                {formatMoney(plan.basePrice, plan.currency)}
                                            </p>
                                            <p className="text-xs text-muted-foreground">
                                                + {plan.gstPercent}% GST · {plan.durationDays} days
                                            </p>
                                            <p className="mt-2 text-xs text-muted-foreground">
                                                {plan.maxProviders} providers · {plan.maxStaff} staff · {plan.maxLocations} location(s)
                                            </p>
                                        </button>
                                    )
                                })}
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                <div className="space-y-2">
                                    <Label htmlFor="billing-name">Billing Name</Label>
                                    <Input
                                        id="billing-name"
                                        required
                                        value={billingName}
                                        onChange={(e) => setBillingName(e.target.value)}
                                        placeholder="Hospital or Legal Name"
                                    />
                                </div>
                                <div className="space-y-2">
                                    <Label htmlFor="contact-whatsapp">Contact WhatsApp Number</Label>
                                    <Input
                                        id="contact-whatsapp"
                                        required
                                        value={contactWhatsapp}
                                        onChange={(e) => setContactWhatsapp(e.target.value)}
                                        placeholder="+91 9876543210"
                                    />
                                </div>
                            </div>

                            <div className="space-y-2">
                                <Label htmlFor="billing-address">Billing Address (Optional)</Label>
                                <Textarea
                                    id="billing-address"
                                    rows={2}
                                    value={billingAddress}
                                    onChange={(e) => setBillingAddress(e.target.value)}
                                    placeholder="Address for GST invoice"
                                />
                            </div>

                            <div className="space-y-2">
                                <Label htmlFor="coupon-code">Coupon Code (Optional)</Label>
                                <div className="flex flex-col gap-2 sm:flex-row sm:max-w-md">
                                    <Input
                                        id="coupon-code"
                                        value={couponInput}
                                        onChange={(e) => setCouponInput(e.target.value)}
                                        placeholder="Enter coupon code"
                                        className="uppercase font-mono"
                                    />
                                    <Button
                                        type="button"
                                        variant="outline"
                                        onClick={handleApplyCoupon}
                                        disabled={checkingCoupon}
                                        className="shrink-0"
                                    >
                                        {checkingCoupon ? (
                                            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                        ) : (
                                            <Tag className="mr-2 h-4 w-4" />
                                        )}
                                        Apply
                                    </Button>
                                </div>
                                {appliedCoupon && (
                                    <div className="flex items-center gap-2 text-xs text-emerald-700">
                                        <CheckCircle2 className="h-3.5 w-3.5" />
                                        <span>Applied coupon {appliedCoupon.code}</span>
                                        <button
                                            type="button"
                                            className="inline-flex items-center text-muted-foreground hover:text-foreground"
                                            onClick={() => setAppliedCoupon(null)}
                                            aria-label="Remove coupon"
                                        >
                                            <X className="h-3.5 w-3.5" />
                                        </button>
                                    </div>
                                )}
                                {couponError && (
                                    <p role="alert" className="text-xs text-destructive">
                                        {couponError}
                                    </p>
                                )}
                            </div>

                            {selectedPlan && pricingPreview && (
                                <div className="rounded-md border bg-muted/40 p-4 space-y-1.5 text-sm max-w-md">
                                    <div className="flex justify-between">
                                        <span className="text-muted-foreground">Base Price</span>
                                        <span>{formatMoney(pricingPreview.baseAmount, selectedPlan.currency)}</span>
                                    </div>
                                    {pricingPreview.discountAmount > 0 && (
                                        <div className="flex justify-between text-emerald-700">
                                            <span>Coupon Discount</span>
                                            <span>-{formatMoney(pricingPreview.discountAmount, selectedPlan.currency)}</span>
                                        </div>
                                    )}
                                    <div className="flex justify-between">
                                        <span className="text-muted-foreground">GST ({selectedPlan.gstPercent}%)</span>
                                        <span>{formatMoney(pricingPreview.gstAmount, selectedPlan.currency)}</span>
                                    </div>
                                    <div className="flex justify-between border-t pt-2 font-semibold">
                                        <span>Total Payable</span>
                                        <span>{formatMoney(pricingPreview.totalAmount, selectedPlan.currency)}</span>
                                    </div>
                                </div>
                            )}

                            {orderError && (
                                <p role="alert" className="flex items-center gap-1.5 text-sm text-destructive">
                                    <AlertCircle className="h-4 w-4 shrink-0" />
                                    {orderError}
                                </p>
                            )}

                            <Button type="submit" disabled={creatingOrder || !selectedPlan}>
                                {creatingOrder && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                                Create Order & Get Payment Instructions
                            </Button>
                        </form>
                    )}
                </CardContent>
            </Card>

            {/* Manual License Key Activation & Transfer Request */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <Card>
                    <CardHeader>
                        <CardTitle className="flex items-center gap-2 text-lg">
                            <KeyRound className="h-5 w-5" />
                            Activate Signed License Key
                        </CardTitle>
                        <CardDescription>
                            Paste an ECDSA-signed activation key issued for this hospital and Subscription ID.
                        </CardDescription>
                    </CardHeader>
                    <CardContent>
                        <form onSubmit={handleActivateLicense} className="space-y-4">
                            <div className="space-y-2">
                                <Label htmlFor="license-key-input">License Key</Label>
                                <Textarea
                                    id="license-key-input"
                                    rows={4}
                                    value={licenseKey}
                                    onChange={(e) => setLicenseKey(e.target.value)}
                                    placeholder="DPRO1.<payload>.<signature>"
                                    className="font-mono text-xs break-all"
                                />
                            </div>
                            {licenseError && (
                                <p role="alert" className="flex items-center gap-1.5 text-sm text-destructive">
                                    <AlertCircle className="h-4 w-4 shrink-0" />
                                    {licenseError}
                                </p>
                            )}
                            <Button type="submit" disabled={activatingLicense}>
                                {activatingLicense ? (
                                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                ) : (
                                    <ShieldCheck className="mr-2 h-4 w-4" />
                                )}
                                Verify & Activate License
                            </Button>
                        </form>
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader>
                        <CardTitle className="text-lg">Request License Transfer</CardTitle>
                        <CardDescription>
                            Moving to a new server or installation? Log a transfer request for our team to review.
                        </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-4">
                        <form onSubmit={handleRequestTransfer} className="space-y-4">
                            <div className="space-y-2">
                                <Label htmlFor="transfer-reason">Reason for Transfer / Deactivation</Label>
                                <Textarea
                                    id="transfer-reason"
                                    rows={4}
                                    required
                                    value={transferReason}
                                    onChange={(e) => setTransferReason(e.target.value)}
                                    placeholder="Briefly describe why you need your Subscription ID transferred..."
                                />
                            </div>
                            {transferError && (
                                <p role="alert" className="flex items-center gap-1.5 text-sm text-destructive">
                                    <AlertCircle className="h-4 w-4 shrink-0" />
                                    {transferError}
                                </p>
                            )}
                            <Button type="submit" variant="outline" disabled={submittingTransfer}>
                                {submittingTransfer && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                                Submit Transfer Request
                            </Button>
                        </form>

                        {transferResult && (
                            <div className="rounded-md border border-emerald-300 bg-emerald-50/50 dark:bg-emerald-950/10 p-3 space-y-2 text-sm">
                                <p className="font-medium text-emerald-900 dark:text-emerald-200">
                                    Reference: <span className="font-mono">{transferResult.referenceCode}</span>
                                </p>
                                <div className="flex flex-wrap gap-2">
                                    <Button
                                        type="button"
                                        size="sm"
                                        variant="outline"
                                        onClick={() => handleCopyText(transferResult.message, 'Transfer details')}
                                    >
                                        <Copy className="mr-1.5 h-3.5 w-3.5" />
                                        Copy Message
                                    </Button>
                                    {transferResult.whatsappUrl && (
                                        <Button size="sm" asChild>
                                            <a
                                                href={transferResult.whatsappUrl}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                            >
                                                <MessageCircle className="mr-1.5 h-3.5 w-3.5" />
                                                Send via WhatsApp
                                            </a>
                                        </Button>
                                    )}
                                </div>
                            </div>
                        )}
                    </CardContent>
                </Card>
            </div>

            {/* Order History */}
            <Card>
                <CardHeader>
                    <CardTitle className="text-lg">Order History</CardTitle>
                </CardHeader>
                <CardContent>
                    {orders.length === 0 ? (
                        <p className="text-sm text-muted-foreground">No subscription orders yet.</p>
                    ) : (
                        <div className="overflow-x-auto">
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>Order #</TableHead>
                                        <TableHead>Plan</TableHead>
                                        <TableHead>Total (incl. GST)</TableHead>
                                        <TableHead>Status</TableHead>
                                        <TableHead>UTR</TableHead>
                                        <TableHead>Date</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {orders.map((order) => (
                                        <TableRow key={order.id}>
                                            <TableCell className="font-mono text-xs whitespace-nowrap">
                                                {order.orderNumber}
                                            </TableCell>
                                            <TableCell className="whitespace-nowrap">
                                                {order.planName || 'Plan'}
                                            </TableCell>
                                            <TableCell className="whitespace-nowrap">
                                                <div>{formatMoney(order.totalAmount, order.currency)}</div>
                                                {order.discountAmount > 0 && (
                                                    <div className="text-xs text-muted-foreground">
                                                        Saved {formatMoney(order.discountAmount, order.currency)}
                                                    </div>
                                                )}
                                            </TableCell>
                                            <TableCell>
                                                <Badge
                                                    variant="outline"
                                                    className={ORDER_STATUS_META[order.status].className}
                                                >
                                                    {ORDER_STATUS_META[order.status].label}
                                                </Badge>
                                                {order.rejectionReason && (
                                                    <p className="mt-1 text-xs text-destructive max-w-xs">
                                                        {order.rejectionReason}
                                                    </p>
                                                )}
                                            </TableCell>
                                            <TableCell className="font-mono text-xs whitespace-nowrap">
                                                {order.utrNumber || '—'}
                                            </TableCell>
                                            <TableCell className="text-xs whitespace-nowrap text-muted-foreground">
                                                {formatDate(order.createdAt)}
                                            </TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        </div>
                    )}
                </CardContent>
            </Card>

            {/* Issued Licenses */}
            <Card>
                <CardHeader>
                    <CardTitle className="text-lg">Issued Licenses</CardTitle>
                </CardHeader>
                <CardContent>
                    {licenses.length === 0 ? (
                        <p className="text-sm text-muted-foreground">No license keys have been issued yet.</p>
                    ) : (
                        <div className="overflow-x-auto">
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>Key ID</TableHead>
                                        <TableHead>Plan</TableHead>
                                        <TableHead>Subscription ID</TableHead>
                                        <TableHead>Issued</TableHead>
                                        <TableHead>Expires</TableHead>
                                        <TableHead>Status</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {licenses.map((lic) => (
                                        <TableRow key={lic.id}>
                                            <TableCell className="font-mono text-xs whitespace-nowrap">
                                                {lic.keyId}
                                            </TableCell>
                                            <TableCell className="whitespace-nowrap">
                                                {lic.planSlug || '—'}
                                            </TableCell>
                                            <TableCell className="font-mono text-xs whitespace-nowrap">
                                                {lic.installationId}
                                            </TableCell>
                                            <TableCell className="text-xs whitespace-nowrap text-muted-foreground">
                                                {formatDate(lic.issuedAt)}
                                            </TableCell>
                                            <TableCell className="text-xs whitespace-nowrap text-muted-foreground">
                                                {formatDate(lic.expiresAt)}
                                            </TableCell>
                                            <TableCell>
                                                {lic.revokedAt ? (
                                                    <Badge variant="outline" className="bg-red-100 text-red-800 border-red-300">
                                                        Revoked
                                                    </Badge>
                                                ) : (
                                                    <Badge variant="outline" className="bg-emerald-100 text-emerald-800 border-emerald-300">
                                                        Issued
                                                    </Badge>
                                                )}
                                            </TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        </div>
                    )}
                </CardContent>
            </Card>
        </div>
    )
}
