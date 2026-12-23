'use client'

import { useState, useTransition } from 'react'
import { Loader2, Pencil, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { listAdminPlans, upsertAdminPlan, type AdminPlanDTO } from '@/actions/saas-admin'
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

export function PlansAdminClient({ initialPlans, initialError }: PlansAdminClientProps) {
    const [plans, setPlans] = useState<AdminPlanDTO[]>(initialPlans)
    const [error, setError] = useState<string | null>(initialError ?? null)
    const [dialogOpen, setDialogOpen] = useState(false)
    const [form, setForm] = useState<PlanFormState>(EMPTY_PLAN_FORM)
    const [isPending, startTransition] = useTransition()

    const openCreate = () => {
        setForm(EMPTY_PLAN_FORM)
        setDialogOpen(true)
    }

    const openEdit = (plan: AdminPlanDTO) => {
        setForm(toFormState(plan))
        setDialogOpen(true)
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
                    <Button size="sm" onClick={openCreate} className="bg-teal-700 text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500">
                        <Plus className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                        New Plan
                    </Button>
                </CardHeader>
                <CardContent className="overflow-x-auto">
                    {plans.length === 0 ? (
                        <p className="py-10 text-center text-sm text-muted-foreground">No subscription plans configured yet.</p>
                    ) : (
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>Plan</TableHead>
                                    <TableHead>Pricing</TableHead>
                                    <TableHead>Quotas</TableHead>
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
                                            <Button size="sm" variant="outline" onClick={() => openEdit(plan)}>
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
                <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
                    <DialogHeader>
                        <DialogTitle>{form.id ? 'Edit Subscription Plan' : 'Create Subscription Plan'}</DialogTitle>
                        <DialogDescription>All fields are validated server-side before saving.</DialogDescription>
                    </DialogHeader>
                    <form onSubmit={handleSubmit} className="space-y-4">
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
                            <div className="space-y-1.5">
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
        </div>
    )
}
