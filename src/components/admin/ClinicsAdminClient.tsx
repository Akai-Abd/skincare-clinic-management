'use client'

import { useMemo, useState, useTransition } from 'react'
import { CalendarPlus, Loader2, RefreshCw, Search, ShieldAlert } from 'lucide-react'
import { toast } from 'sonner'
import {
    extendClinicSubscription,
    listAdminClinics,
    setClinicSubscriptionStatus,
    type AdminClinicDirectoryRow,
    type AdminClinicsData,
} from '@/actions/saas-admin'
import {
    CLINIC_SUBSCRIPTION_STATUSES,
    type ClinicSubscriptionStatusValue,
} from '@/lib/licensing/saas-admin-schema'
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
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'

interface ClinicsAdminClientProps {
    initialData: AdminClinicsData
    initialError?: string | null
}

const STATUS_BADGE_CLASS: Record<ClinicSubscriptionStatusValue, string> = {
    active: 'border-emerald-300 bg-emerald-100 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300',
    trial: 'border-blue-300 bg-blue-100 text-blue-800 dark:border-blue-500/30 dark:bg-blue-500/15 dark:text-blue-300',
    grace_read_only: 'border-amber-300 bg-amber-100 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300',
    expired: 'border-border bg-muted text-muted-foreground',
    suspended: 'border-red-300 bg-red-100 text-red-800 dark:border-red-500/30 dark:bg-red-500/15 dark:text-red-300',
}

function formatDate(iso: string | null): string {
    if (!iso) return '—'
    return new Intl.DateTimeFormat('en-IN', {
        dateStyle: 'medium',
        timeZone: 'Asia/Kolkata',
    }).format(new Date(iso))
}

export function ClinicsAdminClient({ initialData, initialError }: ClinicsAdminClientProps) {
    const [data, setData] = useState<AdminClinicsData>(initialData)
    const [error, setError] = useState<string | null>(initialError ?? null)
    const [search, setSearch] = useState('')
    const [statusFilter, setStatusFilter] = useState<string>('all')
    const [isPending, startTransition] = useTransition()

    // Extend subscription dialog state
    const [extendClinic, setExtendClinic] = useState<AdminClinicDirectoryRow | null>(null)
    const [extendPlanId, setExtendPlanId] = useState('')
    const [extendDays, setExtendDays] = useState('30')
    const [extendStatus, setExtendStatus] = useState<'active' | 'trial'>('active')
    const [extendReason, setExtendReason] = useState('')

    // Status change dialog state
    const [statusClinic, setStatusClinic] = useState<AdminClinicDirectoryRow | null>(null)
    const [nextStatus, setNextStatus] = useState<ClinicSubscriptionStatusValue>('suspended')
    const [statusReason, setStatusReason] = useState('')

    const filteredClinics = useMemo(() => {
        const needle = search.trim().toLowerCase()
        return data.clinics.filter((clinic) => {
            if (statusFilter !== 'all') {
                if (statusFilter === 'none' && clinic.status !== null) return false
                if (statusFilter !== 'none' && clinic.status !== statusFilter) return false
            }
            if (!needle) return true
            return (
                clinic.name.toLowerCase().includes(needle) ||
                clinic.slug.toLowerCase().includes(needle) ||
                (clinic.email?.toLowerCase().includes(needle) ?? false) ||
                (clinic.installationId?.toLowerCase().includes(needle) ?? false)
            )
        })
    }, [data.clinics, search, statusFilter])

    const refresh = () => {
        startTransition(async () => {
            const res = await listAdminClinics()
            if (res.success) {
                setData(res.data)
                setError(null)
            } else {
                setError(res.error)
                toast.error(res.error)
            }
        })
    }

    const openExtendDialog = (clinic: AdminClinicDirectoryRow) => {
        setExtendClinic(clinic)
        setExtendPlanId(clinic.planId || data.plans[0]?.id || '')
        setExtendDays('30')
        setExtendStatus(clinic.status === 'trial' ? 'trial' : 'active')
        setExtendReason('')
    }

    const openStatusDialog = (clinic: AdminClinicDirectoryRow) => {
        setStatusClinic(clinic)
        setNextStatus(clinic.status === 'suspended' ? 'active' : 'suspended')
        setStatusReason('')
    }

    const handleExtendSubmit = (e: React.FormEvent) => {
        e.preventDefault()
        if (!extendClinic) return
        startTransition(async () => {
            const res = await extendClinicSubscription({
                clinicId: extendClinic.id,
                planId: extendPlanId,
                addDays: Number(extendDays),
                status: extendStatus,
                reason: extendReason,
            })
            if (!res.success) {
                toast.error(res.error)
                return
            }
            toast.success(`Updated ${extendClinic.name} subscription`)
            setExtendClinic(null)
            const refreshed = await listAdminClinics()
            if (refreshed.success) setData(refreshed.data)
        })
    }

    const handleStatusSubmit = (e: React.FormEvent) => {
        e.preventDefault()
        if (!statusClinic) return
        startTransition(async () => {
            const res = await setClinicSubscriptionStatus({
                clinicId: statusClinic.id,
                status: nextStatus,
                reason: statusReason,
            })
            if (!res.success) {
                toast.error(res.error)
                return
            }
            toast.success(`Set ${statusClinic.name} to ${nextStatus.replace(/_/g, ' ')}`)
            setStatusClinic(null)
            const refreshed = await listAdminClinics()
            if (refreshed.success) setData(refreshed.data)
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
                        <CardTitle className="text-base">Clinic Tenants ({filteredClinics.length})</CardTitle>
                        <CardDescription>Search clinics, inspect usage, extend subscriptions, or suspend access.</CardDescription>
                    </div>
                    <Button variant="outline" size="sm" onClick={refresh} disabled={isPending}>
                        <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${isPending ? 'animate-spin' : ''}`} aria-hidden="true" />
                        Refresh
                    </Button>
                </CardHeader>
                <CardContent className="space-y-4">
                    <div className="flex flex-col gap-3 sm:flex-row">
                        <div className="relative flex-1">
                            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" aria-hidden="true" />
                            <Input
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                placeholder="Search by clinic name, slug, email, or Subscription ID..."
                                className="pl-9"
                            />
                        </div>
                        <Select value={statusFilter} onValueChange={setStatusFilter}>
                            <SelectTrigger className="w-full sm:w-48">
                                <SelectValue placeholder="Filter status" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="all">All statuses</SelectItem>
                                {CLINIC_SUBSCRIPTION_STATUSES.map((status) => (
                                    <SelectItem key={status} value={status}>
                                        {status.replace(/_/g, ' ')}
                                    </SelectItem>
                                ))}
                                <SelectItem value="none">No subscription</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>

                    <div className="overflow-x-auto">
                        {filteredClinics.length === 0 ? (
                            <p className="py-10 text-center text-sm text-muted-foreground">
                                No clinics match the current filters.
                            </p>
                        ) : (
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>Clinic</TableHead>
                                        <TableHead>Plan &amp; Status</TableHead>
                                        <TableHead>Seats</TableHead>
                                        <TableHead>Expires</TableHead>
                                        <TableHead className="text-right">Actions</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {filteredClinics.map((clinic) => (
                                        <TableRow key={clinic.id}>
                                            <TableCell>
                                                <div className="font-medium text-foreground">{clinic.name}</div>
                                                <div className="text-xs text-muted-foreground">
                                                    {clinic.city ? `${clinic.city} · ` : ''}
                                                    {clinic.email ?? clinic.slug}
                                                </div>
                                                {clinic.installationId && (
                                                    <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                                                        {clinic.installationId}
                                                    </div>
                                                )}
                                            </TableCell>
                                            <TableCell>
                                                <div className="space-y-1">
                                                    <div className="text-sm text-foreground">{clinic.planName ?? '—'}</div>
                                                    {clinic.status ? (
                                                        <Badge variant="outline" className={STATUS_BADGE_CLASS[clinic.status]}>
                                                            {clinic.status.replace(/_/g, ' ')}
                                                        </Badge>
                                                    ) : (
                                                        <Badge variant="outline" className="border-border bg-muted text-muted-foreground">
                                                            none
                                                        </Badge>
                                                    )}
                                                </div>
                                            </TableCell>
                                            <TableCell className="text-xs text-muted-foreground">
                                                {clinic.providerCount} providers · {clinic.staffCount} staff
                                            </TableCell>
                                            <TableCell className="text-sm text-foreground">
                                                {formatDate(clinic.expiresAt)}
                                            </TableCell>
                                            <TableCell className="text-right">
                                                <div className="inline-flex flex-wrap justify-end gap-1.5">
                                                    <Button
                                                        type="button"
                                                        size="sm"
                                                        variant="outline"
                                                        disabled={data.plans.length === 0}
                                                        onClick={() => openExtendDialog(clinic)}
                                                    >
                                                        <CalendarPlus className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                                                        Extend
                                                    </Button>
                                                    {clinic.subscriptionId && (
                                                        <Button
                                                            type="button"
                                                            size="sm"
                                                            variant="outline"
                                                            onClick={() => openStatusDialog(clinic)}
                                                        >
                                                            <ShieldAlert className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                                                            Status
                                                        </Button>
                                                    )}
                                                </div>
                                            </TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        )}
                    </div>
                </CardContent>
            </Card>

            {/* Extend Subscription Dialog */}
            <Dialog open={Boolean(extendClinic)} onOpenChange={(open) => !open && setExtendClinic(null)}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Extend / Activate Subscription</DialogTitle>
                        <DialogDescription>
                            Add days to {extendClinic?.name}&apos;s subscription (audited to immutable log).
                        </DialogDescription>
                    </DialogHeader>
                    <form onSubmit={handleExtendSubmit} className="space-y-4">
                        <div className="space-y-2">
                            <Label htmlFor="extend-plan">Plan</Label>
                            <Select value={extendPlanId} onValueChange={setExtendPlanId}>
                                <SelectTrigger id="extend-plan">
                                    <SelectValue placeholder="Select plan" />
                                </SelectTrigger>
                                <SelectContent>
                                    {data.plans.map((plan) => (
                                        <SelectItem key={plan.id} value={plan.id}>
                                            {plan.name} ({plan.durationDays}d)
                                            {!plan.isActive ? ' [inactive]' : ''}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                            <div className="space-y-2">
                                <Label htmlFor="extend-days">Add days</Label>
                                <Input
                                    id="extend-days"
                                    type="number"
                                    min={1}
                                    max={3650}
                                    required
                                    value={extendDays}
                                    onChange={(e) => setExtendDays(e.target.value)}
                                />
                            </div>
                            <div className="space-y-2">
                                <Label htmlFor="extend-status">Status</Label>
                                <Select value={extendStatus} onValueChange={(v) => setExtendStatus(v as 'active' | 'trial')}>
                                    <SelectTrigger id="extend-status">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="active">Active</SelectItem>
                                        <SelectItem value="trial">Trial</SelectItem>
                                    </SelectContent>
                                </Select>
                            </div>
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="extend-reason">Reason</Label>
                            <Textarea
                                id="extend-reason"
                                required
                                minLength={3}
                                maxLength={500}
                                placeholder="e.g. Verified offline bank transfer or courtesy extension"
                                value={extendReason}
                                onChange={(e) => setExtendReason(e.target.value)}
                            />
                        </div>
                        <DialogFooter>
                            <Button type="button" variant="outline" onClick={() => setExtendClinic(null)}>
                                Cancel
                            </Button>
                            <Button type="submit" disabled={isPending || !extendPlanId} className="bg-teal-700 text-white hover:bg-teal-800">
                                {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
                                Save Extension
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>

            {/* Change Status Dialog */}
            <Dialog open={Boolean(statusClinic)} onOpenChange={(open) => !open && setStatusClinic(null)}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Update Subscription Status</DialogTitle>
                        <DialogDescription>
                            Change status for {statusClinic?.name}. Action is recorded in the audit log.
                        </DialogDescription>
                    </DialogHeader>
                    <form onSubmit={handleStatusSubmit} className="space-y-4">
                        <div className="space-y-2">
                            <Label htmlFor="next-status">New status</Label>
                            <Select value={nextStatus} onValueChange={(v) => setNextStatus(v as ClinicSubscriptionStatusValue)}>
                                <SelectTrigger id="next-status">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    {CLINIC_SUBSCRIPTION_STATUSES.map((status) => (
                                        <SelectItem key={status} value={status}>
                                            {status.replace(/_/g, ' ')}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="status-reason">Reason</Label>
                            <Textarea
                                id="status-reason"
                                required
                                minLength={3}
                                maxLength={500}
                                placeholder="e.g. Suspended pending payment review"
                                value={statusReason}
                                onChange={(e) => setStatusReason(e.target.value)}
                            />
                        </div>
                        <DialogFooter>
                            <Button type="button" variant="outline" onClick={() => setStatusClinic(null)}>
                                Cancel
                            </Button>
                            <Button type="submit" disabled={isPending} className="bg-teal-700 text-white hover:bg-teal-800">
                                {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
                                Update Status
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>
        </div>
    )
}
