'use client'

import { useRef, useState, useTransition } from 'react'
import { AlertTriangle, History, Loader2, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import {
    deleteAdminCoupon,
    listAdminCouponRedemptions,
    listAdminCoupons,
    toggleAdminCouponActive,
    upsertAdminCoupon,
    type AdminCouponDTO,
    type AdminCouponRedemptionDTO,
} from '@/actions/saas-admin'
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from '@/components/ui/alert-dialog'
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
import { Switch } from '@/components/ui/switch'
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table'

interface CouponsAdminClientProps {
    initialCoupons: AdminCouponDTO[]
    initialError?: string | null
}

interface CouponFormState {
    id?: string
    code: string
    discountType: 'percent' | 'flat'
    discountValue: string
    maxRedemptions: string
    minBaseAmount: string
    validFrom: string
    validUntil: string
    isActive: boolean
}

const EMPTY_COUPON: CouponFormState = {
    code: '',
    discountType: 'percent',
    discountValue: '10',
    maxRedemptions: '',
    minBaseAmount: '0',
    validFrom: '',
    validUntil: '',
    isActive: true,
}

function toDateInput(iso: string | null): string {
    if (!iso) return ''
    return iso.slice(0, 10)
}

function formatDate(iso: string | null): string {
    if (!iso) return '—'
    return new Intl.DateTimeFormat('en-IN', {
        dateStyle: 'medium',
        timeZone: 'Asia/Kolkata',
    }).format(new Date(iso))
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

function canDeleteCoupon(coupon: AdminCouponDTO): boolean {
    return coupon.redemptionsCount === 0 && coupon.orderCount === 0
}

function getDeleteCouponDisabledReason(coupon: AdminCouponDTO): string | undefined {
    if (coupon.orderCount === null) {
        return 'Order usage counts are currently unavailable; deletion is disabled for safety.'
    }
    if (coupon.redemptionsCount > 0 || coupon.orderCount > 0) {
        return `Cannot delete: ${coupon.redemptionsCount} redemption(s) and ${coupon.orderCount} order(s) reference this coupon. Disable it instead.`
    }
    return undefined
}

export function CouponsAdminClient({ initialCoupons, initialError }: CouponsAdminClientProps) {
    const [coupons, setCoupons] = useState<AdminCouponDTO[]>(initialCoupons)
    const [error, setError] = useState<string | null>(initialError ?? null)
    const [dialogOpen, setDialogOpen] = useState(false)
    const [form, setForm] = useState<CouponFormState>(EMPTY_COUPON)
    const [couponPendingDelete, setCouponPendingDelete] = useState<AdminCouponDTO | null>(null)
    const [redemptionsCoupon, setRedemptionsCoupon] = useState<AdminCouponDTO | null>(null)
    const [redemptions, setRedemptions] = useState<AdminCouponRedemptionDTO[]>([])
    const [redemptionsTruncated, setRedemptionsTruncated] = useState(false)
    const [redemptionsLoading, setRedemptionsLoading] = useState(false)
    const [redemptionsError, setRedemptionsError] = useState<string | null>(null)
    const [isPending, startTransition] = useTransition()
    const redemptionsRequestRef = useRef(0)

    const countsError = coupons.find((coupon) => Boolean(coupon.countsError))?.countsError ?? null

    const closeRedemptions = () => {
        redemptionsRequestRef.current += 1
        setRedemptionsCoupon(null)
    }

    const openRedemptions = (coupon: AdminCouponDTO) => {
        const requestId = redemptionsRequestRef.current + 1
        redemptionsRequestRef.current = requestId
        setRedemptionsCoupon(coupon)
        setRedemptions([])
        setRedemptionsTruncated(false)
        setRedemptionsError(null)
        setRedemptionsLoading(true)
        void listAdminCouponRedemptions(coupon.id)
            .then((res) => {
                if (redemptionsRequestRef.current !== requestId) return
                if (!res.success) {
                    setRedemptionsError(res.error)
                    return
                }
                setRedemptions(res.data.redemptions)
                setRedemptionsTruncated(res.data.truncated)
            })
            .catch(() => {
                if (redemptionsRequestRef.current !== requestId) return
                setRedemptionsError('Unable to load redemption history right now.')
            })
            .finally(() => {
                if (redemptionsRequestRef.current !== requestId) return
                setRedemptionsLoading(false)
            })
    }

    const handleConfirmDelete = (e: React.MouseEvent<HTMLButtonElement>) => {
        e.preventDefault()
        if (!couponPendingDelete || isPending) return
        const target = couponPendingDelete
        startTransition(async () => {
            const res = await deleteAdminCoupon(target.id)
            if (!res.success) {
                toast.error(res.error)
                setCouponPendingDelete(null)
                return
            }
            toast.success(`Deleted coupon ${target.code}`)
            setCouponPendingDelete(null)
            const refreshed = await listAdminCoupons()
            if (refreshed.success) {
                setCoupons(refreshed.data)
                setError(null)
            } else {
                setCoupons((prev) => prev.filter((item) => item.id !== target.id))
            }
        })
    }

    const openCreate = () => {
        setForm(EMPTY_COUPON)
        setDialogOpen(true)
    }

    const openEdit = (coupon: AdminCouponDTO) => {
        setForm({
            id: coupon.id,
            code: coupon.code,
            discountType: coupon.discountType,
            discountValue: String(coupon.discountValue),
            maxRedemptions: coupon.maxRedemptions === null ? '' : String(coupon.maxRedemptions),
            minBaseAmount: String(coupon.minBaseAmount),
            validFrom: toDateInput(coupon.validFrom),
            validUntil: toDateInput(coupon.validUntil),
            isActive: coupon.isActive,
        })
        setDialogOpen(true)
    }

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault()
        startTransition(async () => {
            const res = await upsertAdminCoupon({
                id: form.id,
                code: form.code,
                discountType: form.discountType,
                discountValue: Number(form.discountValue),
                maxRedemptions: form.maxRedemptions.trim() ? Number(form.maxRedemptions) : null,
                minBaseAmount: Number(form.minBaseAmount || '0'),
                validFrom: form.validFrom ? new Date(`${form.validFrom}T00:00:00.000Z`).toISOString() : null,
                validUntil: form.validUntil ? new Date(`${form.validUntil}T23:59:59.999Z`).toISOString() : null,
                isActive: form.isActive,
            })

            if (!res.success) {
                toast.error(res.error)
                return
            }

            toast.success(form.id ? 'Coupon updated' : 'Coupon created')
            setDialogOpen(false)
            const refreshed = await listAdminCoupons()
            if (refreshed.success) {
                setCoupons(refreshed.data)
                setError(null)
            }
        })
    }

    const handleToggle = (coupon: AdminCouponDTO, nextActive: boolean) => {
        startTransition(async () => {
            const res = await toggleAdminCouponActive(coupon.id, nextActive)
            if (!res.success) {
                toast.error(res.error)
                return
            }
            setCoupons((prev) =>
                prev.map((item) => (item.id === coupon.id ? { ...item, isActive: res.data.isActive } : item)),
            )
            toast.success(`${coupon.code} ${nextActive ? 'activated' : 'disabled'}`)
        })
    }

    return (
        <div className="space-y-6">
            {error && (
                <div role="alert" className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900 dark:border-red-500/40 dark:bg-red-950/50 dark:text-red-200">
                    {error}
                </div>
            )}

            {countsError && (
                <div role="status" className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-950/40 dark:text-amber-200">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{countsError}</span>
                </div>
            )}

            <Card>
                <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                        <CardTitle className="text-base">Promo Coupons ({coupons.length})</CardTitle>
                        <CardDescription>Server-enforced discount codes for subscription checkout.</CardDescription>
                    </div>
                    <Button size="sm" onClick={openCreate} className="w-full shrink-0 bg-teal-700 text-white hover:bg-teal-800 sm:w-auto dark:bg-teal-600 dark:hover:bg-teal-500">
                        <Plus className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                        New Coupon
                    </Button>
                </CardHeader>
                <CardContent>
                    {coupons.length === 0 ? (
                        <p className="py-10 text-center text-sm text-muted-foreground">No coupons created yet.</p>
                    ) : (
                        <>
                            <div className="space-y-3 md:hidden">
                                {coupons.map((coupon) => (
                                    <div key={coupon.id} className="space-y-3 rounded-lg border border-border bg-muted/20 p-3.5">
                                        <div className="flex items-start justify-between gap-2">
                                            <div className="min-w-0 space-y-1">
                                                <div className="break-all font-mono text-sm font-semibold text-foreground">
                                                    {coupon.code}
                                                </div>
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                    <Badge variant="outline" className="border-teal-200 bg-teal-50 text-teal-800 dark:border-teal-500/30 dark:bg-teal-500/15 dark:text-teal-300">
                                                        {coupon.discountType === 'percent'
                                                            ? `${coupon.discountValue}% off`
                                                            : `₹${coupon.discountValue} off`}
                                                    </Badge>
                                                    {coupon.minBaseAmount > 0 && (
                                                        <span className="text-[11px] text-muted-foreground">
                                                            Min base ₹{coupon.minBaseAmount}
                                                        </span>
                                                    )}
                                                </div>
                                            </div>
                                            <Switch
                                                checked={coupon.isActive}
                                                disabled={isPending}
                                                aria-label={`Toggle coupon ${coupon.code}`}
                                                onCheckedChange={(checked) => handleToggle(coupon, checked)}
                                            />
                                        </div>
                                        <div className="grid grid-cols-2 gap-2 text-xs">
                                            <div>
                                                <div className="text-[11px] uppercase tracking-wide text-muted-foreground">Usage</div>
                                                <div className="font-medium text-foreground">
                                                    {coupon.redemptionsCount} / {coupon.maxRedemptions ?? '∞'}
                                                </div>
                                                <div className="text-[11px] text-muted-foreground">
                                                    {coupon.orderCount === null
                                                        ? 'Orders unavailable'
                                                        : `${coupon.orderCount} order${coupon.orderCount === 1 ? '' : 's'}`}
                                                </div>
                                            </div>
                                            <div>
                                                <div className="text-[11px] uppercase tracking-wide text-muted-foreground">Validity</div>
                                                <div className="text-foreground">
                                                    {formatDate(coupon.validFrom)} → {formatDate(coupon.validUntil)}
                                                </div>
                                            </div>
                                        </div>
                                        <div className="flex flex-wrap items-center gap-2 pt-1">
                                            <Button
                                                size="sm"
                                                variant="outline"
                                                className="flex-1"
                                                onClick={() => openRedemptions(coupon)}
                                            >
                                                <History className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                                                Redemptions
                                            </Button>
                                            <Button size="sm" variant="outline" className="flex-1" onClick={() => openEdit(coupon)}>
                                                <Pencil className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                                                Edit
                                            </Button>
                                            <Button
                                                size="sm"
                                                variant="outline"
                                                disabled={isPending || !canDeleteCoupon(coupon)}
                                                title={getDeleteCouponDisabledReason(coupon)}
                                                aria-label={`Delete coupon ${coupon.code}`}
                                                onClick={() => setCouponPendingDelete(coupon)}
                                                className="text-red-700 hover:bg-red-50 hover:text-red-800 dark:text-red-400 dark:hover:bg-red-950/50 dark:hover:text-red-300"
                                            >
                                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                            </Button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                            <div className="hidden overflow-x-auto md:block">
                                <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>Code</TableHead>
                                    <TableHead>Discount</TableHead>
                                    <TableHead>Usage</TableHead>
                                    <TableHead>Validity</TableHead>
                                    <TableHead>Active</TableHead>
                                    <TableHead className="text-right">Action</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {coupons.map((coupon) => (
                                    <TableRow key={coupon.id}>
                                        <TableCell className="font-mono text-sm font-medium text-foreground">
                                            {coupon.code}
                                        </TableCell>
                                        <TableCell>
                                            <Badge variant="outline" className="border-teal-200 bg-teal-50 text-teal-800 dark:border-teal-500/30 dark:bg-teal-500/15 dark:text-teal-300">
                                                {coupon.discountType === 'percent'
                                                    ? `${coupon.discountValue}% off`
                                                    : `₹${coupon.discountValue} off`}
                                            </Badge>
                                            {coupon.minBaseAmount > 0 && (
                                                <div className="mt-0.5 text-[11px] text-muted-foreground">
                                                    Min base ₹{coupon.minBaseAmount}
                                                </div>
                                            )}
                                        </TableCell>
                                        <TableCell className="text-sm text-foreground">
                                            <div>
                                                {coupon.redemptionsCount} / {coupon.maxRedemptions ?? '∞'}
                                            </div>
                                            <div className="text-[11px] text-muted-foreground">
                                                {coupon.orderCount === null
                                                    ? 'Orders unavailable'
                                                    : `${coupon.orderCount} order${coupon.orderCount === 1 ? '' : 's'}`}
                                            </div>
                                        </TableCell>
                                        <TableCell className="text-xs text-muted-foreground">
                                            {formatDate(coupon.validFrom)} → {formatDate(coupon.validUntil)}
                                        </TableCell>
                                        <TableCell>
                                            <Switch
                                                checked={coupon.isActive}
                                                disabled={isPending}
                                                aria-label={`Toggle coupon ${coupon.code}`}
                                                onCheckedChange={(checked) => handleToggle(coupon, checked)}
                                            />
                                        </TableCell>
                                        <TableCell className="text-right">
                                            <div className="inline-flex items-center justify-end gap-2">
                                                <Button
                                                    size="sm"
                                                    variant="outline"
                                                    onClick={() => openRedemptions(coupon)}
                                                >
                                                    <History className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                                                    Redemptions
                                                </Button>
                                                <Button size="sm" variant="outline" onClick={() => openEdit(coupon)}>
                                                    <Pencil className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                                                    Edit
                                                </Button>
                                                <Button
                                                    size="sm"
                                                    variant="outline"
                                                    disabled={isPending || !canDeleteCoupon(coupon)}
                                                    title={getDeleteCouponDisabledReason(coupon)}
                                                    aria-label={`Delete coupon ${coupon.code}`}
                                                    onClick={() => setCouponPendingDelete(coupon)}
                                                    className="text-red-700 hover:bg-red-50 hover:text-red-800 dark:text-red-400 dark:hover:bg-red-950/50 dark:hover:text-red-300"
                                                >
                                                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                                </Button>
                                            </div>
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

            <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>{form.id ? 'Edit Coupon' : 'Create Coupon'}</DialogTitle>
                        <DialogDescription>Codes are automatically uppercased and validated server-side.</DialogDescription>
                    </DialogHeader>
                    <form onSubmit={handleSubmit} className="space-y-4">
                        <div className="space-y-1.5">
                            <Label htmlFor="coupon-code">Coupon code</Label>
                            <Input
                                id="coupon-code"
                                required
                                placeholder="LAUNCH20"
                                value={form.code}
                                onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))}
                            />
                        </div>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div className="space-y-1.5">
                                <Label htmlFor="coupon-type">Discount type</Label>
                                <Select
                                    value={form.discountType}
                                    onValueChange={(v) => setForm((f) => ({ ...f, discountType: v as 'percent' | 'flat' }))}
                                >
                                    <SelectTrigger id="coupon-type" className="w-full">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="percent">Percentage (%)</SelectItem>
                                        <SelectItem value="flat">Flat amount (₹)</SelectItem>
                                    </SelectContent>
                                </Select>
                            </div>
                            <div className="space-y-1.5">
                                <Label htmlFor="coupon-value">Value</Label>
                                <Input
                                    id="coupon-value"
                                    type="number"
                                    min={0.01}
                                    max={form.discountType === 'percent' ? 100 : 10000000}
                                    step="0.01"
                                    required
                                    value={form.discountValue}
                                    onChange={(e) => setForm((f) => ({ ...f, discountValue: e.target.value }))}
                                />
                            </div>
                        </div>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div className="space-y-1.5">
                                <Label htmlFor="coupon-max">Max redemptions (optional)</Label>
                                <Input
                                    id="coupon-max"
                                    type="number"
                                    min={1}
                                    placeholder="Unlimited"
                                    value={form.maxRedemptions}
                                    onChange={(e) => setForm((f) => ({ ...f, maxRedemptions: e.target.value }))}
                                />
                            </div>
                            <div className="space-y-1.5">
                                <Label htmlFor="coupon-min">Min base amount (₹)</Label>
                                <Input
                                    id="coupon-min"
                                    type="number"
                                    min={0}
                                    step="0.01"
                                    value={form.minBaseAmount}
                                    onChange={(e) => setForm((f) => ({ ...f, minBaseAmount: e.target.value }))}
                                />
                            </div>
                        </div>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div className="space-y-1.5">
                                <Label htmlFor="coupon-from">Valid from (optional)</Label>
                                <Input
                                    id="coupon-from"
                                    type="date"
                                    value={form.validFrom}
                                    onChange={(e) => setForm((f) => ({ ...f, validFrom: e.target.value }))}
                                />
                            </div>
                            <div className="space-y-1.5">
                                <Label htmlFor="coupon-until">Valid until (optional)</Label>
                                <Input
                                    id="coupon-until"
                                    type="date"
                                    value={form.validUntil}
                                    onChange={(e) => setForm((f) => ({ ...f, validUntil: e.target.value }))}
                                />
                            </div>
                        </div>
                        <label className="flex items-center gap-2 text-sm text-foreground">
                            <Switch
                                checked={form.isActive}
                                onCheckedChange={(checked) => setForm((f) => ({ ...f, isActive: checked }))}
                            />
                            Active
                        </label>
                        <DialogFooter>
                            <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
                                Cancel
                            </Button>
                            <Button type="submit" disabled={isPending} className="bg-teal-700 text-white hover:bg-teal-800">
                                {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
                                {form.id ? 'Save Coupon' : 'Create Coupon'}
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>

            <Dialog
                open={redemptionsCoupon !== null}
                onOpenChange={(open) => {
                    if (!open) closeRedemptions()
                }}
            >
                <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-3xl">
                    <DialogHeader>
                        <DialogTitle>
                            Redemptions for{' '}
                            <span className="font-mono">{redemptionsCoupon?.code}</span>
                        </DialogTitle>
                        <DialogDescription>
                            Subscription orders referencing this coupon (payment UTRs are omitted for privacy).
                        </DialogDescription>
                    </DialogHeader>
                    {redemptionsTruncated && (
                        <div role="status" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-500/40 dark:bg-amber-950/40 dark:text-amber-200">
                            Showing the most recent 1,000 orders referencing this coupon.
                        </div>
                    )}
                    {redemptionsLoading ? (
                        <div className="flex items-center justify-center py-10 text-sm text-muted-foreground">
                            <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                            Loading redemptions...
                        </div>
                    ) : redemptionsError ? (
                        <div role="alert" className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900 dark:border-red-500/40 dark:bg-red-950/50 dark:text-red-200">
                            {redemptionsError}
                        </div>
                    ) : redemptions.length === 0 ? (
                        <p className="py-10 text-center text-sm text-muted-foreground">
                            No orders have used this coupon yet.
                        </p>
                    ) : (
                        <>
                            <div className="space-y-2.5 sm:hidden">
                                {redemptions.map((item) => (
                                    <div key={item.orderId} className="space-y-1.5 rounded-lg border border-border bg-muted/20 p-3 text-xs">
                                        <div className="flex items-start justify-between gap-2">
                                            <div className="min-w-0">
                                                <div className="truncate font-medium text-foreground">{item.clinicName}</div>
                                                <div className="font-mono text-[11px] text-muted-foreground">{item.orderNumber}</div>
                                            </div>
                                            <Badge variant="outline" className="shrink-0 whitespace-nowrap">
                                                {item.status}
                                            </Badge>
                                        </div>
                                        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 pt-1 tabular-nums">
                                            <span className="text-muted-foreground">Base {formatMoney(item.baseAmount, item.currency)}</span>
                                            <span className="text-emerald-700 dark:text-emerald-400">-{formatMoney(item.discountAmount, item.currency)}</span>
                                            <span className="font-semibold text-foreground">{formatMoney(item.totalAmount, item.currency)}</span>
                                        </div>
                                        <div className="text-[11px] text-muted-foreground">{formatDate(item.createdAt)}</div>
                                    </div>
                                ))}
                            </div>
                            <div className="hidden overflow-x-auto sm:block">
                                <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>Order</TableHead>
                                        <TableHead>Hospital</TableHead>
                                        <TableHead>Status</TableHead>
                                        <TableHead className="text-right">Base</TableHead>
                                        <TableHead className="text-right">Discount</TableHead>
                                        <TableHead className="text-right">Total</TableHead>
                                        <TableHead>Date</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {redemptions.map((item) => (
                                        <TableRow key={item.orderId}>
                                            <TableCell className="font-mono text-xs text-foreground">
                                                {item.orderNumber}
                                            </TableCell>
                                            <TableCell className="text-sm text-foreground">
                                                {item.clinicName}
                                            </TableCell>
                                            <TableCell>
                                                <Badge variant="outline" className="whitespace-nowrap">
                                                    {item.status}
                                                </Badge>
                                            </TableCell>
                                            <TableCell className="text-right tabular-nums text-xs text-muted-foreground">
                                                {formatMoney(item.baseAmount, item.currency)}
                                            </TableCell>
                                            <TableCell className="text-right tabular-nums text-xs text-emerald-700 dark:text-emerald-400">
                                                -{formatMoney(item.discountAmount, item.currency)}
                                            </TableCell>
                                            <TableCell className="text-right tabular-nums text-xs font-medium text-foreground">
                                                {formatMoney(item.totalAmount, item.currency)}
                                            </TableCell>
                                            <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                                                {formatDate(item.createdAt)}
                                            </TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                            </div>
                        </>
                    )}
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={closeRedemptions}>
                            Close
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <AlertDialog
                open={couponPendingDelete !== null}
                onOpenChange={(open) => {
                    if (!open && !isPending) setCouponPendingDelete(null)
                }}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Delete unused coupon?</AlertDialogTitle>
                        <AlertDialogDescription>
                            This permanently deletes coupon{' '}
                            <span className="font-mono font-medium text-foreground">
                                {couponPendingDelete?.code}
                            </span>
                            . Only coupons with zero redemptions and zero linked orders can be deleted.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={isPending}>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            disabled={isPending}
                            onClick={handleConfirmDelete}
                            className="bg-red-600 text-white hover:bg-red-700"
                        >
                            {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
                            Delete Coupon
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    )
}
