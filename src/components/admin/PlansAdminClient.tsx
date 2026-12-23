'use client'

import { useState, useTransition } from 'react'
import { AlertTriangle, Loader2, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import {
    deleteAdminPlan,
    listAdminPlans,
    upsertAdminPlan,
    type AdminPlanDTO,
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
import { Textarea } from '@/components/ui/textarea'

interface PlansAdminClientProps {
    initialPlans: AdminPlanDTO[]
    initialError?: string | null
}

interface PlanFormState {
    id?: string
    slug: string
    name: string
    description: string
    billingInterval: 'monthly' | 'half_yearly' | 'yearly'
    durationDays: string
    basePrice: string
    currency: string
    gstPercent: string
    featuresText: string
    maxProviders: string
    maxStaff: string
    maxLocations: string
    maxSpecialties: string
    maxTransfers: string
    isHighlighted: boolean
    isActive: boolean
    sortOrder: string
}

const EMPTY_PLAN_FORM: PlanFormState = {
    slug: '',
    name: '',
    description: '',
    billingInterval: 'monthly',
    durationDays: '30',
    basePrice: '999',
    currency: 'INR',
    gstPercent: '18',
    featuresText: '',
    maxProviders: '2',
    maxStaff: '5',
    maxLocations: '1',
    maxSpecialties: '5',
    maxTransfers: '1',
    isHighlighted: false,
    isActive: true,
    sortOrder: '10',
}

function toFormState(plan: AdminPlanDTO): PlanFormState {
    return {
        id: plan.id,
        slug: plan.slug,
        name: plan.name,
        description: plan.description,
        billingInterval: plan.billingInterval,
        durationDays: String(plan.durationDays),
        basePrice: String(plan.basePrice),
        currency: plan.currency,
        gstPercent: String(plan.gstPercent),
        featuresText: plan.features.join('\n'),
        maxProviders: String(plan.maxProviders),
        maxStaff: String(plan.maxStaff),
        maxLocations: String(plan.maxLocations),
        maxSpecialties: String(plan.maxSpecialties),
        maxTransfers: String(plan.maxTransfers),
        isHighlighted: plan.isHighlighted,
        isActive: plan.isActive,
        sortOrder: String(plan.sortOrder),
    }
}

function hasSensitivePlanChanges(plan: AdminPlanDTO | null, form: PlanFormState): boolean {
    if (!plan) return false
    return (
        form.billingInterval !== plan.billingInterval ||
        Number(form.durationDays) !== plan.durationDays ||
        Number(form.basePrice) !== plan.basePrice ||
        form.currency.trim().toUpperCase() !== plan.currency.trim().toUpperCase() ||
        Number(form.gstPercent) !== plan.gstPercent ||
        Number(form.maxProviders) !== plan.maxProviders ||
        Number(form.maxStaff) !== plan.maxStaff ||
        Number(form.maxLocations) !== plan.maxLocations ||
        Number(form.maxSpecialties) !== plan.maxSpecialties ||
        Number(form.maxTransfers) !== plan.maxTransfers
    )
}

function canDeletePlan(plan: AdminPlanDTO): boolean {
    return plan.totalSubscriptionCount === 0 && plan.orderCount === 0
}

function getDeletePlanDisabledReason(plan: AdminPlanDTO): string | undefined {
    if (plan.totalSubscriptionCount === null || plan.orderCount === null) {
        return 'Usage counts are currently unavailable; deletion is disabled for safety.'
    }
    if (plan.totalSubscriptionCount > 0 || plan.orderCount > 0) {
        return `Cannot delete: ${plan.totalSubscriptionCount} subscription(s) and ${plan.orderCount} order(s) reference this plan. Hide it instead.`
    }
    return undefined
}

export function PlansAdminClient({ initialPlans, initialError }: PlansAdminClientProps) {
    const [plans, setPlans] = useState<AdminPlanDTO[]>(initialPlans)
    const [error, setError] = useState<string | null>(initialError ?? null)
    const [dialogOpen, setDialogOpen] = useState(false)
    const [editingPlan, setEditingPlan] = useState<AdminPlanDTO | null>(null)
    const [planPendingDelete, setPlanPendingDelete] = useState<AdminPlanDTO | null>(null)
    const [form, setForm] = useState<PlanFormState>(EMPTY_PLAN_FORM)
    const [isPending, startTransition] = useTransition()

    const countsError = plans.find((plan) => Boolean(plan.countsError))?.countsError ?? null
    const showSubscriberWarning =
        editingPlan !== null &&
        (editingPlan.subscriberCount ?? 0) > 0 &&
        hasSensitivePlanChanges(editingPlan, form)

    const openCreate = () => {
        setEditingPlan(null)
        setForm(EMPTY_PLAN_FORM)
        setDialogOpen(true)
    }

    const openEdit = (plan: AdminPlanDTO) => {
        setEditingPlan(plan)
        setForm(toFormState(plan))
        setDialogOpen(true)
    }

    const handleConfirmDelete = (e: React.MouseEvent<HTMLButtonElement>) => {
        e.preventDefault()
        if (!planPendingDelete || isPending) return
        const target = planPendingDelete
        startTransition(async () => {
            const res = await deleteAdminPlan(target.id)
            if (!res.success) {
                toast.error(res.error)
                setPlanPendingDelete(null)
                return
            }
            toast.success(`Deleted plan "${target.name}"`)
            setPlanPendingDelete(null)
            const refreshed = await listAdminPlans()
            if (refreshed.success) {
                setPlans(refreshed.data)
                setError(null)
            } else {
                setPlans((prev) => prev.filter((item) => item.id !== target.id))
            }
        })
    }

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault()
        const features = form.featuresText
            .split('\n')
            .map((line) => line.trim())
            .filter((line) => line.length > 0)

        startTransition(async () => {
            const res = await upsertAdminPlan({
                id: form.id,
                slug: form.slug,
                name: form.name,
                description: form.description,
                billingInterval: form.billingInterval,
                durationDays: Number(form.durationDays),
                basePrice: Number(form.basePrice),
                currency: form.currency,
                gstPercent: Number(form.gstPercent),
                features,
                maxProviders: Number(form.maxProviders),
                maxStaff: Number(form.maxStaff),
                maxLocations: Number(form.maxLocations),
                maxSpecialties: Number(form.maxSpecialties),
                maxTransfers: Number(form.maxTransfers),
                isHighlighted: form.isHighlighted,
                isActive: form.isActive,
                sortOrder: Number(form.sortOrder),
            })

            if (!res.success) {
                toast.error(res.error)
                return
            }

            toast.success(form.id ? 'Plan updated' : 'Plan created')
            setDialogOpen(false)
            const refreshed = await listAdminPlans()
            if (refreshed.success) {
                setPlans(refreshed.data)
                setError(null)
            }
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
                        <CardTitle className="text-base">Subscription Plans ({plans.length})</CardTitle>
                        <CardDescription>
                            Changes propagate immediately to{' '}
                            <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs text-foreground">/pricing</code>{' '}
                            and new checkout orders.
                        </CardDescription>
                    </div>
                    <Button size="sm" onClick={openCreate} className="w-full shrink-0 bg-teal-700 text-white hover:bg-teal-800 sm:w-auto dark:bg-teal-600 dark:hover:bg-teal-500">
                        <Plus className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                        New Plan
                    </Button>
                </CardHeader>
                <CardContent>
                    {plans.length === 0 ? (
                        <p className="py-10 text-center text-sm text-muted-foreground">No subscription plans configured yet.</p>
                    ) : (
                        <>
                            <div className="space-y-3 md:hidden">
                                {plans.map((plan) => (
                                    <div key={plan.id} className="space-y-3 rounded-lg border border-border bg-muted/20 p-3.5">
                                        <div className="flex items-start justify-between gap-2">
                                            <div className="min-w-0">
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                    <span className="font-medium text-foreground">{plan.name}</span>
                                                    {plan.isHighlighted && (
                                                        <Badge variant="outline" className="border-teal-300 bg-teal-50 text-teal-800 dark:border-teal-500/30 dark:bg-teal-500/15 dark:text-teal-300">
                                                            Popular
                                                        </Badge>
                                                    )}
                                                </div>
                                                <div className="break-all font-mono text-xs text-muted-foreground">{plan.slug}</div>
                                            </div>
                                            <Badge
                                                variant="outline"
                                                className={
                                                    plan.isActive
                                                        ? 'shrink-0 border-emerald-300 bg-emerald-100 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300'
                                                        : 'shrink-0 border-border bg-muted text-muted-foreground'
                                                }
                                            >
                                                {plan.isActive ? 'Active' : 'Hidden'}
                                            </Badge>
                                        </div>
                                        <div className="grid grid-cols-2 gap-2 text-xs">
                                            <div>
                                                <div className="text-[11px] uppercase tracking-wide text-muted-foreground">Pricing</div>
                                                <div className="font-medium text-foreground">
                                                    {plan.currency} {new Intl.NumberFormat('en-IN').format(plan.basePrice)}
                                                </div>
                                                <div className="text-[11px] text-muted-foreground">
                                                    {plan.durationDays}d · {plan.gstPercent}% GST
                                                </div>
                                            </div>
                                            <div>
                                                <div className="text-[11px] uppercase tracking-wide text-muted-foreground">Subscribers</div>
                                                {plan.subscriberCount === null ? (
                                                    <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300">
                                                        Unavailable
                                                    </Badge>
                                                ) : (
                                                    <div className="font-medium text-foreground">{plan.subscriberCount} active/trial</div>
                                                )}
                                                <div className="text-[11px] text-muted-foreground">
                                                    {plan.orderCount === null
                                                        ? 'Orders unavailable'
                                                        : `${plan.orderCount} order${plan.orderCount === 1 ? '' : 's'}`}
                                                </div>
                                            </div>
                                            <div className="col-span-2 text-muted-foreground">
                                                {plan.maxProviders} providers · {plan.maxStaff} staff · {plan.maxLocations} locs · {plan.maxTransfers} transfers
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-2 pt-1">
                                            <Button size="sm" variant="outline" className="flex-1" onClick={() => openEdit(plan)}>
                                                <Pencil className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                                                Edit
                                            </Button>
                                            <Button
                                                size="sm"
                                                variant="outline"
                                                disabled={isPending || !canDeletePlan(plan)}
                                                title={getDeletePlanDisabledReason(plan)}
                                                aria-label={`Delete plan ${plan.name}`}
                                                onClick={() => setPlanPendingDelete(plan)}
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
                                    <TableHead>Plan</TableHead>
                                    <TableHead>Pricing</TableHead>
                                    <TableHead>Quotas</TableHead>
                                    <TableHead>Subscribers</TableHead>
                                    <TableHead>Status</TableHead>
                                    <TableHead className="text-right">Action</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {plans.map((plan) => (
                                    <TableRow key={plan.id}>
                                        <TableCell>
                                            <div className="flex items-center gap-2">
                                                <span className="font-medium text-foreground">{plan.name}</span>
                                                {plan.isHighlighted && (
                                                    <Badge variant="outline" className="border-teal-300 bg-teal-50 text-teal-800 dark:border-teal-500/30 dark:bg-teal-500/15 dark:text-teal-300">
                                                        Popular
                                                    </Badge>
                                                )}
                                            </div>
                                            <div className="font-mono text-xs text-muted-foreground">{plan.slug}</div>
                                        </TableCell>
                                        <TableCell>
                                            <div className="text-sm font-medium text-foreground">
                                                {plan.currency} {new Intl.NumberFormat('en-IN').format(plan.basePrice)}
                                            </div>
                                            <div className="text-xs text-muted-foreground">
                                                {plan.durationDays}d · {plan.gstPercent}% GST
                                            </div>
                                        </TableCell>
                                        <TableCell className="text-xs text-muted-foreground">
                                            {plan.maxProviders} providers · {plan.maxStaff} staff · {plan.maxLocations} locs · {plan.maxTransfers} transfers
                                        </TableCell>
                                        <TableCell>
                                            {plan.subscriberCount === null ? (
                                                <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300">
                                                    Unavailable
                                                </Badge>
                                            ) : (
                                                <Badge
                                                    variant="outline"
                                                    title="Includes active, trial, and grace read-only subscriptions"
                                                    className={
                                                        plan.subscriberCount > 0
                                                            ? 'border-teal-300 bg-teal-50 text-teal-800 dark:border-teal-500/30 dark:bg-teal-500/15 dark:text-teal-300'
                                                            : 'border-border bg-muted text-muted-foreground'
                                                    }
                                                >
                                                    {plan.subscriberCount} active/trial
                                                </Badge>
                                            )}
                                            <div className="mt-0.5 text-[11px] text-muted-foreground">
                                                {plan.orderCount === null
                                                    ? 'Orders unavailable'
                                                    : `${plan.orderCount} order${plan.orderCount === 1 ? '' : 's'}`}
                                            </div>
                                        </TableCell>
                                        <TableCell>
                                            <Badge
                                                variant="outline"
                                                className={
                                                    plan.isActive
                                                        ? 'border-emerald-300 bg-emerald-100 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300'
                                                        : 'border-border bg-muted text-muted-foreground'
                                                }
                                            >
                                                {plan.isActive ? 'Active' : 'Hidden'}
                                            </Badge>
                                        </TableCell>
                                        <TableCell className="text-right">
                                            <div className="inline-flex items-center justify-end gap-2">
                                                <Button size="sm" variant="outline" onClick={() => openEdit(plan)}>
                                                    <Pencil className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                                                    Edit
                                                </Button>
                                                <Button
                                                    size="sm"
                                                    variant="outline"
                                                    disabled={isPending || !canDeletePlan(plan)}
                                                    title={getDeletePlanDisabledReason(plan)}
                                                    aria-label={`Delete plan ${plan.name}`}
                                                    onClick={() => setPlanPendingDelete(plan)}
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

            <Dialog
                open={dialogOpen}
                onOpenChange={(open) => {
                    setDialogOpen(open)
                    if (!open) setEditingPlan(null)
                }}
            >
                <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
                    <DialogHeader>
                        <DialogTitle>{form.id ? 'Edit Subscription Plan' : 'Create Subscription Plan'}</DialogTitle>
                        <DialogDescription>
                            All fields are validated server-side before saving.
                            {editingPlan && editingPlan.subscriberCount !== null && (
                                <>
                                    {' '}
                                    Currently {editingPlan.subscriberCount} active/trial/grace subscriber
                                    {editingPlan.subscriberCount === 1 ? '' : 's'} on this plan.
                                </>
                            )}
                        </DialogDescription>
                    </DialogHeader>
                    <form onSubmit={handleSubmit} className="space-y-4">
                        {showSubscriberWarning && editingPlan && (
                            <div
                                role="alert"
                                className="flex items-start gap-2.5 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-950/40 dark:text-amber-200"
                            >
                                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                                <span>
                                    <strong>Active subscribers affected:</strong>{' '}
                                    {editingPlan.subscriberCount} hospital
                                    {editingPlan.subscriberCount === 1 ? '' : 's'} currently hold this plan.
                                    Changes to price, duration, GST, or quotas apply immediately to new/renewal
                                    checkouts and quota enforcement.
                                </span>
                            </div>
                        )}
                        <div className="grid gap-3 sm:grid-cols-2">
                            <div className="space-y-1.5">
                                <Label htmlFor="plan-name">Name</Label>
                                <Input
                                    id="plan-name"
                                    required
                                    value={form.name}
                                    onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                                />
                            </div>
                            <div className="space-y-1.5">
                                <Label htmlFor="plan-slug">Slug</Label>
                                <Input
                                    id="plan-slug"
                                    required
                                    placeholder="clinic-pro-monthly"
                                    value={form.slug}
                                    onChange={(e) => setForm((f) => ({ ...f, slug: e.target.value }))}
                                />
                            </div>
                        </div>

                        <div className="space-y-1.5">
                            <Label htmlFor="plan-desc">Description</Label>
                            <Input
                                id="plan-desc"
                                value={form.description}
                                onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                            />
                        </div>

                        <div className="grid gap-3 sm:grid-cols-3">
                            <div className="space-y-1.5">
                                <Label htmlFor="plan-interval">Interval</Label>
                                <Select
                                    value={form.billingInterval}
                                    onValueChange={(v) =>
                                        setForm((f) => ({ ...f, billingInterval: v as PlanFormState['billingInterval'] }))
                                    }
                                >
                                    <SelectTrigger id="plan-interval">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="monthly">Monthly</SelectItem>
                                        <SelectItem value="half_yearly">6-Month</SelectItem>
                                        <SelectItem value="yearly">Yearly</SelectItem>
                                    </SelectContent>
                                </Select>
                            </div>
                            <div className="space-y-1.5">
                                <Label htmlFor="plan-days">Duration (days)</Label>
                                <Input
                                    id="plan-days"
                                    type="number"
                                    min={1}
                                    required
                                    value={form.durationDays}
                                    onChange={(e) => setForm((f) => ({ ...f, durationDays: e.target.value }))}
                                />
                            </div>
                            <div className="space-y-1.5">
                                <Label htmlFor="plan-sort">Sort order</Label>
                                <Input
                                    id="plan-sort"
                                    type="number"
                                    min={0}
                                    required
                                    value={form.sortOrder}
                                    onChange={(e) => setForm((f) => ({ ...f, sortOrder: e.target.value }))}
                                />
                            </div>
                        </div>

                        <div className="grid gap-3 sm:grid-cols-3">
                            <div className="space-y-1.5">
                                <Label htmlFor="plan-price">Base price</Label>
                                <Input
                                    id="plan-price"
                                    type="number"
                                    min={0}
                                    step="0.01"
                                    required
                                    value={form.basePrice}
                                    onChange={(e) => setForm((f) => ({ ...f, basePrice: e.target.value }))}
                                />
                            </div>
                            <div className="space-y-1.5">
                                <Label htmlFor="plan-gst">GST %</Label>
                                <Input
                                    id="plan-gst"
                                    type="number"
                                    min={0}
                                    max={100}
                                    step="0.01"
                                    required
                                    value={form.gstPercent}
                                    onChange={(e) => setForm((f) => ({ ...f, gstPercent: e.target.value }))}
                                />
                            </div>
                            <div className="space-y-1.5">
                                <Label htmlFor="plan-currency">Currency</Label>
                                <Input
                                    id="plan-currency"
                                    maxLength={3}
                                    required
                                    value={form.currency}
                                    onChange={(e) => setForm((f) => ({ ...f, currency: e.target.value.toUpperCase() }))}
                                />
                            </div>
                        </div>

                        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                            <div className="space-y-1.5">
                                <Label htmlFor="plan-providers">Providers</Label>
                                <Input id="plan-providers" type="number" min={1} required value={form.maxProviders} onChange={(e) => setForm((f) => ({ ...f, maxProviders: e.target.value }))} />
                            </div>
                            <div className="space-y-1.5">
                                <Label htmlFor="plan-staff">Staff</Label>
                                <Input id="plan-staff" type="number" min={1} required value={form.maxStaff} onChange={(e) => setForm((f) => ({ ...f, maxStaff: e.target.value }))} />
                            </div>
                            <div className="space-y-1.5">
                                <Label htmlFor="plan-locs">Locations</Label>
                                <Input id="plan-locs" type="number" min={1} required value={form.maxLocations} onChange={(e) => setForm((f) => ({ ...f, maxLocations: e.target.value }))} />
                            </div>
                            <div className="space-y-1.5">
                                <Label htmlFor="plan-specs">Specialties</Label>
                                <Input id="plan-specs" type="number" min={1} required value={form.maxSpecialties} onChange={(e) => setForm((f) => ({ ...f, maxSpecialties: e.target.value }))} />
                            </div>
                            <div className="col-span-2 space-y-1.5 sm:col-span-1">
                                <Label htmlFor="plan-transfers">Transfers</Label>
                                <Input id="plan-transfers" type="number" min={0} required value={form.maxTransfers} onChange={(e) => setForm((f) => ({ ...f, maxTransfers: e.target.value }))} />
                            </div>
                        </div>

                        <div className="space-y-1.5">
                            <Label htmlFor="plan-features">Features (one per line)</Label>
                            <Textarea
                                id="plan-features"
                                rows={4}
                                value={form.featuresText}
                                onChange={(e) => setForm((f) => ({ ...f, featuresText: e.target.value }))}
                            />
                        </div>

                        <div className="flex flex-wrap gap-6">
                            <label className="flex items-center gap-2 text-sm text-foreground">
                                <Switch
                                    checked={form.isActive}
                                    onCheckedChange={(checked) => setForm((f) => ({ ...f, isActive: checked }))}
                                />
                                Active (public on /pricing)
                            </label>
                            <label className="flex items-center gap-2 text-sm text-foreground">
                                <Switch
                                    checked={form.isHighlighted}
                                    onCheckedChange={(checked) => setForm((f) => ({ ...f, isHighlighted: checked }))}
                                />
                                Highlight as popular
                            </label>
                        </div>

                        <DialogFooter>
                            <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
                                Cancel
                            </Button>
                            <Button type="submit" disabled={isPending} className="bg-teal-700 text-white hover:bg-teal-800">
                                {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
                                {form.id ? 'Save Changes' : 'Create Plan'}
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>

            <AlertDialog
                open={planPendingDelete !== null}
                onOpenChange={(open) => {
                    if (!open && !isPending) setPlanPendingDelete(null)
                }}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Delete unused plan?</AlertDialogTitle>
                        <AlertDialogDescription>
                            This permanently deletes{' '}
                            <span className="font-medium text-foreground">{planPendingDelete?.name}</span>{' '}
                            (<span className="font-mono text-xs">{planPendingDelete?.slug}</span>). Only plans
                            with zero subscriptions and zero orders can be deleted.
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
                            Delete Plan
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    )
}
