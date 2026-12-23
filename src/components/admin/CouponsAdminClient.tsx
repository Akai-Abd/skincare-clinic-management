'use client'

import { useState, useTransition } from 'react'
import { Loader2, Pencil, Plus } from 'lucide-react'
import { toast } from 'sonner'
import {
    listAdminCoupons,
    toggleAdminCouponActive,
    upsertAdminCoupon,
    type AdminCouponDTO,
} from '@/actions/saas-admin'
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

export function CouponsAdminClient({ initialCoupons, initialError }: CouponsAdminClientProps) {
    const [coupons, setCoupons] = useState<AdminCouponDTO[]>(initialCoupons)
    const [error, setError] = useState<string | null>(initialError ?? null)
    const [dialogOpen, setDialogOpen] = useState(false)
    const [form, setForm] = useState<CouponFormState>(EMPTY_COUPON)
    const [isPending, startTransition] = useTransition()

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

            <Card>
                <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                        <CardTitle className="text-base">Promo Coupons ({coupons.length})</CardTitle>
                        <CardDescription>Server-enforced discount codes for subscription checkout.</CardDescription>
                    </div>
                    <Button size="sm" onClick={openCreate} className="bg-teal-700 text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500">
                        <Plus className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                        New Coupon
                    </Button>
                </CardHeader>
                <CardContent className="overflow-x-auto">
                    {coupons.length === 0 ? (
                        <p className="py-10 text-center text-sm text-muted-foreground">No coupons created yet.</p>
                    ) : (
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
                                            {coupon.redemptionsCount} / {coupon.maxRedemptions ?? '∞'}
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
                                            <Button size="sm" variant="outline" onClick={() => openEdit(coupon)}>
                                                <Pencil className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                                                Edit
                                            </Button>
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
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
                        <div className="grid grid-cols-2 gap-3">
                            <div className="space-y-1.5">
                                <Label htmlFor="coupon-type">Discount type</Label>
                                <Select
                                    value={form.discountType}
                                    onValueChange={(v) => setForm((f) => ({ ...f, discountType: v as 'percent' | 'flat' }))}
                                >
                                    <SelectTrigger id="coupon-type">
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
                        <div className="grid grid-cols-2 gap-3">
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
                        <div className="grid grid-cols-2 gap-3">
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
        </div>
    )
}
