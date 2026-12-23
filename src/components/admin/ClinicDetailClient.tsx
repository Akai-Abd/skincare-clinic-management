'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
    AlertTriangle,
    ArrowLeft,
    CalendarPlus,
    ExternalLink,
    FileText,
    Loader2,
    MessageCircle,
    Plus,
    RefreshCw,
    ShieldAlert,
    Tag,
    Trash2,
    Users,
} from 'lucide-react'
import { toast } from 'sonner'
import {
    addAdminClinicNote,
    deleteAdminClinicNote,
    getAdminClinicDetail,
    getClinicOffboardPrecheck,
    offboardClinic,
    type AdminClinicDetailDTO,
    type ClinicOffboardPrecheckDTO,
} from '@/actions/admin-clinics'
import {
    extendClinicSubscription,
    setClinicSubscriptionStatus,
} from '@/actions/saas-admin'
import {
    CLINIC_SUBSCRIPTION_STATUSES,
    type ClinicSubscriptionStatusValue,
} from '@/lib/licensing/saas-admin-schema'
import { buildWhatsAppLink } from '@/lib/whatsapp'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
} from '@/components/ui/card'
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
import { Separator } from '@/components/ui/separator'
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

interface ClinicDetailClientProps {
    initialData: AdminClinicDetailDTO
    canManage: boolean
    canDelete: boolean
    canViewBilling: boolean
    canViewAudit: boolean
}

const PRESET_TAGS = [
    'pilot',
    'vip',
    'churn-risk',
    'onboarding',
    'billing-followup',
] as const

const STATUS_BADGE_CLASS: Record<ClinicSubscriptionStatusValue, string> = {
    active: 'border-emerald-300 bg-emerald-100 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300',
    trial: 'border-blue-300 bg-blue-100 text-blue-800 dark:border-blue-500/30 dark:bg-blue-500/15 dark:text-blue-300',
    grace_read_only: 'border-amber-300 bg-amber-100 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300',
    expired: 'border-border bg-muted text-muted-foreground',
    suspended: 'border-red-300 bg-red-100 text-red-800 dark:border-red-500/30 dark:bg-red-500/15 dark:text-red-300',
}

const ORDER_STATUS_CLASS: Record<string, string> = {
    approved: 'border-emerald-300 bg-emerald-100 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300',
    utr_submitted: 'border-blue-300 bg-blue-100 text-blue-800 dark:border-blue-500/30 dark:bg-blue-500/15 dark:text-blue-300',
    pending_payment: 'border-amber-300 bg-amber-100 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300',
    rejected: 'border-red-300 bg-red-100 text-red-800 dark:border-red-500/30 dark:bg-red-500/15 dark:text-red-300',
    cancelled: 'border-border bg-muted text-muted-foreground',
}

function formatDate(iso: string | null): string {
    if (!iso) return '—'
    const parsed = new Date(iso)
    if (Number.isNaN(parsed.getTime())) return '—'
    return new Intl.DateTimeFormat('en-IN', {
        dateStyle: 'medium',
        timeZone: 'Asia/Kolkata',
    }).format(parsed)
}

function formatDateTime(iso: string | null): string {
    if (!iso) return '—'
    const parsed = new Date(iso)
    if (Number.isNaN(parsed.getTime())) return '—'
    return new Intl.DateTimeFormat('en-IN', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'Asia/Kolkata',
    }).format(parsed)
}

function formatMoney(amount: number, currency: string): string {
    try {
        return new Intl.NumberFormat('en-IN', {
            style: 'currency',
            currency: currency || 'INR',
            maximumFractionDigits: 2,
        }).format(amount)
    } catch {
        return `${currency || 'INR'} ${amount.toFixed(2)}`
    }
}

function formatCount(value: number | null): string {
    return value === null ? 'Unavailable' : String(value)
}

function QuotaCard({
    label,
    used,
    limit,
}: {
    label: string
    used: number | null
    limit: number | null
}) {
    const hasLimit = typeof limit === 'number' && limit > 0
    const isUnavailable = used === null
    const pct = !isUnavailable && hasLimit ? Math.round((used / limit) * 100) : 0
    const clampedPct = Math.min(100, Math.max(0, pct))
    const isOver = !isUnavailable && hasLimit && used > limit
    const isAtLimit = !isUnavailable && hasLimit && used === limit
    const isNear = !isUnavailable && hasLimit && pct >= 80 && used < limit

    const barColor = isOver
        ? 'bg-red-600 dark:bg-red-500'
        : isAtLimit || isNear
          ? 'bg-amber-500 dark:bg-amber-400'
          : 'bg-teal-600 dark:bg-teal-500'

    return (
        <Card className={isOver ? 'border-red-300 dark:border-red-500/40' : undefined}>
            <CardContent className="space-y-2 p-4">
                <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-muted-foreground">{label}</span>
                    {isOver && (
                        <Badge
                            variant="outline"
                            className="border-red-300 bg-red-100 text-[10px] text-red-800 dark:border-red-500/30 dark:bg-red-500/15 dark:text-red-300"
                        >
                            Over limit
                        </Badge>
                    )}
                    {isAtLimit && (
                        <Badge
                            variant="outline"
                            className="border-amber-300 bg-amber-100 text-[10px] text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300"
                        >
                            At limit
                        </Badge>
                    )}
                </div>
                <div className="text-lg font-semibold text-foreground">
                    {isUnavailable ? 'Unavailable' : hasLimit ? `${used} / ${limit}` : String(used)}
                </div>
                <div
                    role="progressbar"
                    aria-label={`${label} quota usage`}
                    aria-valuenow={isUnavailable ? 0 : clampedPct}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    className="h-2 w-full overflow-hidden rounded-full bg-muted"
                >
                    <div
                        className={`h-full transition-all ${barColor}`}
                        style={{ width: `${hasLimit && !isUnavailable ? clampedPct : 0}%` }}
                    />
                </div>
            </CardContent>
        </Card>
    )
}

export function ClinicDetailClient({
    initialData,
    canManage,
    canDelete,
    canViewBilling,
    canViewAudit,
}: ClinicDetailClientProps) {
    const router = useRouter()
    const [data, setData] = useState<AdminClinicDetailDTO>(initialData)
    const [isRefreshing, startRefresh] = useTransition()

    // Extend / Status dialog state
    const [extendOpen, setExtendOpen] = useState(false)
    const [extendPlanId, setExtendPlanId] = useState(
        initialData.subscription?.planId || initialData.plans[0]?.id || '',
    )
    const [extendDays, setExtendDays] = useState('30')
    const [extendStatus, setExtendStatus] = useState<'active' | 'trial'>(
        initialData.subscription?.effectiveStatus === 'trial' ? 'trial' : 'active',
    )
    const [extendReason, setExtendReason] = useState('')
    const [isSubPending, startSubTransition] = useTransition()

    const [statusOpen, setStatusOpen] = useState(false)
    const [nextStatus, setNextStatus] = useState<ClinicSubscriptionStatusValue>(
        initialData.subscription?.effectiveStatus === 'suspended' ? 'active' : 'suspended',
    )
    const [statusReason, setStatusReason] = useState('')

    // Notes state
    const [noteText, setNoteText] = useState('')
    const [selectedTags, setSelectedTags] = useState<string[]>([])
    const [pendingDeleteNoteId, setPendingDeleteNoteId] = useState<string | null>(null)
    const [isNotePending, startNoteTransition] = useTransition()

    // Offboarding state
    const [precheck, setPrecheck] = useState<ClinicOffboardPrecheckDTO | null>(null)
    const [confirmSlug, setConfirmSlug] = useState('')
    const [allowWithPatients, setAllowWithPatients] = useState(false)
    const [offboardReason, setOffboardReason] = useState('')
    const [isOffboardPending, startOffboardTransition] = useTransition()

    const { clinic, owner, subscription, quotaUsage } = data
    const displayStatus = subscription?.effectiveStatus ?? subscription?.status ?? null
    const contactPhone = owner?.phone ?? clinic.phone ?? ''
    const whatsAppUrl = contactPhone
        ? buildWhatsAppLink(
              contactPhone,
              `Hi${owner?.fullName ? ` ${owner.fullName}` : ''}, reaching out from Doctor's Pro support regarding ${clinic.name}.`,
              clinic.defaultDialCode,
          )
        : ''

    const refreshDetail = () => {
        startRefresh(async () => {
            const res = await getAdminClinicDetail(clinic.id)
            if (res.success) {
                setData(res.data)
            } else {
                toast.error(res.error)
            }
        })
    }

    const toggleTag = (tag: string) => {
        setSelectedTags((prev) =>
            prev.includes(tag) ? prev.filter((item) => item !== tag) : [...prev, tag],
        )
    }

    const handleAddNote = (e: React.FormEvent) => {
        e.preventDefault()
        if (!noteText.trim()) return
        startNoteTransition(async () => {
            const res = await addAdminClinicNote({
                clinicId: clinic.id,
                note: noteText,
                tags: selectedTags,
            })
            if (!res.success) {
                toast.error(res.error)
                return
            }
            toast.success('Internal note added')
            setNoteText('')
            setSelectedTags([])
            setData((prev) => ({
                ...prev,
                notes: [res.data, ...prev.notes],
            }))
        })
    }

    const handleDeleteNote = (noteId: string) => {
        startNoteTransition(async () => {
            const res = await deleteAdminClinicNote(noteId, clinic.id)
            if (!res.success) {
                toast.error(res.error)
                return
            }
            toast.success('Internal note deleted')
            setPendingDeleteNoteId(null)
            setData((prev) => ({
                ...prev,
                notes: prev.notes.filter((note) => note.id !== noteId),
            }))
        })
    }

    const handleExtendSubmit = (e: React.FormEvent) => {
        e.preventDefault()
        startSubTransition(async () => {
            const res = await extendClinicSubscription({
                clinicId: clinic.id,
                planId: extendPlanId,
                addDays: Number(extendDays),
                status: extendStatus,
                reason: extendReason,
            })
            if (!res.success) {
                toast.error(res.error)
                return
            }
            toast.success(`Updated ${clinic.name} subscription`)
            setExtendOpen(false)
            setExtendReason('')
            const refreshed = await getAdminClinicDetail(clinic.id)
            if (refreshed.success) {
                setData(refreshed.data)
            } else {
                toast.warning('Subscription updated, but refreshing hospital details failed. Click Refresh to reload.')
            }
        })
    }

    const handleStatusSubmit = (e: React.FormEvent) => {
        e.preventDefault()
        startSubTransition(async () => {
            const res = await setClinicSubscriptionStatus({
                clinicId: clinic.id,
                status: nextStatus,
                reason: statusReason,
            })
            if (!res.success) {
                toast.error(res.error)
                return
            }
            toast.success(`Set ${clinic.name} to ${nextStatus.replace(/_/g, ' ')}`)
            setStatusOpen(false)
            setStatusReason('')
            const refreshed = await getAdminClinicDetail(clinic.id)
            if (refreshed.success) {
                setData(refreshed.data)
            } else {
                toast.warning('Status updated, but refreshing hospital details failed. Click Refresh to reload.')
            }
        })
    }

    const handleRunPrecheck = () => {
        startOffboardTransition(async () => {
            const res = await getClinicOffboardPrecheck(clinic.id)
            if (!res.success) {
                toast.error(res.error)
                return
            }
            setPrecheck(res.data)
            setConfirmSlug('')
            setAllowWithPatients(false)
            setOffboardReason('')
        })
    }

    const handleOffboardSubmit = (e: React.FormEvent) => {
        e.preventDefault()
        if (!precheck) return
        startOffboardTransition(async () => {
            const res = await offboardClinic({
                clinicId: clinic.id,
                confirmSlug,
                allowWithPatients,
                reason: offboardReason,
            })
            if (!res.success) {
                toast.error(res.error)
                return
            }
            toast.success(`Offboarded ${res.data.clinicName}`)
            router.push('/admin/clinics')
            router.refresh()
        })
    }

    const canSubmitOffboard = Boolean(
        precheck &&
            precheck.hasValidSlug &&
            precheck.clinicSlug &&
            !precheck.immutableCheckIncomplete &&
            !precheck.hasImmutableRecords &&
            confirmSlug.trim() === precheck.clinicSlug &&
            offboardReason.trim().length >= 5 &&
            (precheck.patientCount === 0 || allowWithPatients),
    )

    const locationSummary = [clinic.address, clinic.city, clinic.state, clinic.postalCode, clinic.countryCode]
        .filter(Boolean)
        .join(', ')

    return (
        <div className="space-y-6">
            {/* Header */}
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="space-y-2">
                    <Button asChild variant="ghost" size="sm" className="-ml-2 h-8 px-2 text-muted-foreground">
                        <Link href="/admin/clinics">
                            <ArrowLeft className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                            Back to hospitals
                        </Link>
                    </Button>
                    <div className="flex flex-wrap items-center gap-2.5">
                        <h1 className="break-words text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                            {clinic.name}
                        </h1>
                        {displayStatus ? (
                            <Badge variant="outline" className={STATUS_BADGE_CLASS[displayStatus]}>
                                {displayStatus.replace(/_/g, ' ')}
                            </Badge>
                        ) : (
                            <Badge variant="outline" className="border-border bg-muted text-muted-foreground">
                                No subscription
                            </Badge>
                        )}
                        {subscription?.isDrifted && (
                            <Badge
                                variant="outline"
                                title={`Stored: ${subscription.status ?? 'none'} → Effective: ${subscription.effectiveStatus ?? 'none'}`}
                                className="border-amber-300 bg-amber-100 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300"
                            >
                                Drift
                            </Badge>
                        )}
                    </div>
                    <p className="break-all text-xs text-muted-foreground">
                        Slug: <span className="font-mono text-foreground">{clinic.slug ?? '—'}</span>
                        {clinic.city ? ` · ${clinic.city}` : ''}
                        {subscription?.installationId ? (
                            <>
                                {' '}
                                · Install:{' '}
                                <span className="font-mono text-foreground">{subscription.installationId}</span>
                            </>
                        ) : null}
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    {whatsAppUrl && (
                        <Button asChild variant="outline" size="sm">
                            <a href={whatsAppUrl} target="_blank" rel="noopener noreferrer">
                                <MessageCircle className="mr-1.5 h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                                WhatsApp
                            </a>
                        </Button>
                    )}
                    <Button variant="outline" size="sm" onClick={refreshDetail} disabled={isRefreshing}>
                        <RefreshCw
                            className={`mr-1.5 h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
                            aria-hidden="true"
                        />
                        Refresh
                    </Button>
                </div>
            </div>

            {data.warnings.length > 0 && (
                <div
                    role="alert"
                    className="space-y-1 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-950/50 dark:text-amber-200"
                >
                    <div className="font-medium">Some data could not be loaded completely:</div>
                    <ul className="list-inside list-disc text-xs">
                        {data.warnings.map((warning) => (
                            <li key={warning}>{warning}</li>
                        ))}
                    </ul>
                </div>
            )}

            {/* Quota Usage Bars */}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
                <QuotaCard
                    label="Providers"
                    used={quotaUsage.providersUsed}
                    limit={quotaUsage.maxProviders}
                />
                <QuotaCard
                    label="Staff"
                    used={quotaUsage.staffUsed}
                    limit={quotaUsage.maxStaff}
                />
                <QuotaCard
                    label="Locations"
                    used={quotaUsage.locationsUsed}
                    limit={quotaUsage.maxLocations}
                />
                <QuotaCard
                    label="Specialties"
                    used={quotaUsage.specialtiesUsed}
                    limit={quotaUsage.maxSpecialties}
                />
                <Card className="col-span-2 lg:col-span-1">
                    <CardContent className="space-y-2 p-4">
                        <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                            <Users className="h-3.5 w-3.5" aria-hidden="true" />
                            Patient Records
                        </div>
                        <div className="text-lg font-semibold text-foreground">
                            {formatCount(quotaUsage.patientCount)}
                        </div>
                        <p className="text-[11px] text-muted-foreground">Count only (no PHI)</p>
                    </CardContent>
                </Card>
            </div>

            {/* Tabs */}
            <Tabs defaultValue="overview" className="space-y-4">
                <TabsList className="w-full justify-start overflow-x-auto sm:w-auto">
                    <TabsTrigger value="overview">Overview</TabsTrigger>
                    <TabsTrigger value="team">
                        Team &amp; Invites ({data.members.length + data.invitations.length})
                    </TabsTrigger>
                    <TabsTrigger value="billing">
                        Billing &amp; Licenses ({data.orders.length + data.licenses.length})
                    </TabsTrigger>
                    <TabsTrigger value="audit">Audit Log ({data.auditLogs.length})</TabsTrigger>
                    <TabsTrigger value="notes">Operator Notes ({data.notes.length})</TabsTrigger>
                </TabsList>

                {/* Overview Tab */}
                <TabsContent value="overview" className="space-y-4">
                    <div className="grid gap-4 lg:grid-cols-3">
                        <Card className="lg:col-span-2">
                            <CardHeader>
                                <CardTitle className="text-base">Hospital Profile</CardTitle>
                                <CardDescription>Tenant configuration, contact details, and enabled specialties.</CardDescription>
                            </CardHeader>
                            <CardContent className="grid gap-4 text-sm sm:grid-cols-2">
                                <div>
                                    <div className="text-xs text-muted-foreground">Hospital Name</div>
                                    <div className="font-medium text-foreground">{clinic.name}</div>
                                </div>
                                <div>
                                    <div className="text-xs text-muted-foreground">Slug</div>
                                    <div className="break-all font-mono text-foreground">{clinic.slug ?? '—'}</div>
                                </div>
                                <div className="sm:col-span-2">
                                    <div className="text-xs text-muted-foreground">Address</div>
                                    <div className="break-words text-foreground">{locationSummary || '—'}</div>
                                </div>
                                <div>
                                    <div className="text-xs text-muted-foreground">Email</div>
                                    <div className="break-all text-foreground">{clinic.email ?? '—'}</div>
                                </div>
                                <div>
                                    <div className="text-xs text-muted-foreground">Phone</div>
                                    <div className="break-all text-foreground">{clinic.phone ?? '—'}</div>
                                </div>
                                <div>
                                    <div className="text-xs text-muted-foreground">Timezone / Locale</div>
                                    <div className="text-foreground">
                                        {clinic.timezone} · {clinic.locale}
                                    </div>
                                </div>
                                <div>
                                    <div className="text-xs text-muted-foreground">Currency / Tax</div>
                                    <div className="break-words text-foreground">
                                        {clinic.currency} · {clinic.taxLabel}
                                        {clinic.taxNumber ? ` (${clinic.taxNumber})` : ''}
                                    </div>
                                </div>
                                <div>
                                    <div className="text-xs text-muted-foreground">Website</div>
                                    <div className="break-all text-foreground">{clinic.website ?? '—'}</div>
                                </div>
                                <div>
                                    <div className="text-xs text-muted-foreground">Onboarded</div>
                                    <div className="text-foreground">{formatDateTime(clinic.createdAt)}</div>
                                </div>
                                <div className="sm:col-span-2">
                                    <div className="mb-1.5 text-xs text-muted-foreground">Enabled Specialties</div>
                                    {clinic.enabledSpecialties.length === 0 ? (
                                        <span className="text-xs text-muted-foreground">None configured</span>
                                    ) : (
                                        <div className="flex flex-wrap gap-1.5">
                                            {clinic.enabledSpecialties.map((spec) => (
                                                <Badge key={spec} variant="secondary">
                                                    {spec.replace(/_/g, ' ')}
                                                </Badge>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </CardContent>
                        </Card>

                        <div className="space-y-4">
                            <Card>
                                <CardHeader>
                                    <CardTitle className="text-base">Owner Contact</CardTitle>
                                    <CardDescription>Primary hospital owner account details.</CardDescription>
                                </CardHeader>
                                <CardContent className="space-y-2.5 text-sm">
                                    {owner ? (
                                        <>
                                            <div>
                                                <div className="text-xs text-muted-foreground">Name</div>
                                                <div className="font-medium text-foreground">{owner.fullName ?? '—'}</div>
                                            </div>
                                            <div>
                                                <div className="text-xs text-muted-foreground">Email</div>
                                                <div className="break-all text-foreground">{owner.email ?? '—'}</div>
                                            </div>
                                            <div>
                                                <div className="text-xs text-muted-foreground">Phone</div>
                                                <div className="text-foreground">{owner.phone ?? '—'}</div>
                                            </div>
                                            {owner.primarySpecialty && (
                                                <div>
                                                    <div className="text-xs text-muted-foreground">Specialty</div>
                                                    <div className="text-foreground">
                                                        {owner.primarySpecialty.replace(/_/g, ' ')}
                                                    </div>
                                                </div>
                                            )}
                                            {owner.licensingBody && (
                                                <div>
                                                    <div className="text-xs text-muted-foreground">Licensing Body</div>
                                                    <div className="text-foreground">{owner.licensingBody}</div>
                                                </div>
                                            )}
                                        </>
                                    ) : (
                                        <p className="text-xs text-muted-foreground">No hospital owner membership found.</p>
                                    )}
                                </CardContent>
                            </Card>

                            <Card>
                                <CardHeader>
                                    <CardTitle className="text-base">Subscription</CardTitle>
                                    <CardDescription>Current plan state and operator overrides.</CardDescription>
                                </CardHeader>
                                <CardContent className="space-y-3 text-sm">
                                    {subscription ? (
                                        <>
                                            <div className="flex items-center justify-between gap-2">
                                                <span className="text-xs text-muted-foreground">Plan</span>
                                                <span className="font-medium text-foreground">
                                                    {subscription.planName ?? '—'}
                                                </span>
                                            </div>
                                            <div className="flex items-center justify-between gap-2">
                                                <span className="text-xs text-muted-foreground">Stored Status</span>
                                                <span className="text-foreground">
                                                    {subscription.status?.replace(/_/g, ' ') ?? '—'}
                                                </span>
                                            </div>
                                            <div className="flex items-center justify-between gap-2">
                                                <span className="text-xs text-muted-foreground">Effective Status</span>
                                                {subscription.effectiveStatus ? (
                                                    <Badge
                                                        variant="outline"
                                                        className={STATUS_BADGE_CLASS[subscription.effectiveStatus]}
                                                    >
                                                        {subscription.effectiveStatus.replace(/_/g, ' ')}
                                                    </Badge>
                                                ) : (
                                                    <span>—</span>
                                                )}
                                            </div>
                                            <div className="flex items-center justify-between gap-2">
                                                <span className="text-xs text-muted-foreground">Expires</span>
                                                <span className="text-foreground">{formatDate(subscription.expiresAt)}</span>
                                            </div>
                                            <div className="flex items-center justify-between gap-2">
                                                <span className="text-xs text-muted-foreground">Last Reminder</span>
                                                <span className="text-foreground">
                                                    {subscription.lastRemindedBucket !== null
                                                        ? `${subscription.lastRemindedBucket}d (${formatDate(subscription.lastRemindedAt)})`
                                                        : 'None'}
                                                </span>
                                            </div>
                                        </>
                                    ) : (
                                        <p className="text-xs text-muted-foreground">
                                            No subscription record exists for this hospital yet.
                                        </p>
                                    )}
                                    {canManage && (
                                        <>
                                            <Separator />
                                            <div className="flex flex-wrap gap-2">
                                                <Button
                                                    type="button"
                                                    size="sm"
                                                    variant="outline"
                                                    disabled={data.plans.length === 0}
                                                    onClick={() => {
                                                        setExtendPlanId(
                                                            subscription?.planId || data.plans[0]?.id || '',
                                                        )
                                                        setExtendStatus(
                                                            subscription?.effectiveStatus === 'trial'
                                                                ? 'trial'
                                                                : 'active',
                                                        )
                                                        setExtendOpen(true)
                                                    }}
                                                >
                                                    <CalendarPlus className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                                                    Extend
                                                </Button>
                                                {subscription && (
                                                    <Button
                                                        type="button"
                                                        size="sm"
                                                        variant="outline"
                                                        onClick={() => {
                                                            setNextStatus(
                                                                subscription.effectiveStatus === 'suspended'
                                                                    ? 'active'
                                                                    : 'suspended',
                                                            )
                                                            setStatusOpen(true)
                                                        }}
                                                    >
                                                        <ShieldAlert className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                                                        Status
                                                    </Button>
                                                )}
                                            </div>
                                        </>
                                    )}
                                </CardContent>
                            </Card>
                        </div>
                    </div>
                </TabsContent>

                {/* Team & Invites Tab */}
                <TabsContent value="team" className="space-y-4">
                    <Card>
                        <CardHeader>
                            <CardTitle className="text-base">Memberships ({data.members.length})</CardTitle>
                            <CardDescription>Hospital staff, providers, and owners.</CardDescription>
                        </CardHeader>
                        <CardContent>
                            {data.members.length === 0 ? (
                                <p className="py-6 text-center text-sm text-muted-foreground">No memberships found.</p>
                            ) : (
                                <>
                                    <div className="space-y-2.5 md:hidden">
                                        {data.members.map((member) => (
                                            <div key={member.id} className="space-y-1.5 rounded-lg border border-border bg-muted/20 p-3 text-xs">
                                                <div className="flex items-start justify-between gap-2">
                                                    <div className="min-w-0">
                                                        <div className="font-medium text-foreground">{member.fullName ?? 'Unnamed user'}</div>
                                                        <div className="break-all text-muted-foreground">{member.email ?? member.userId.slice(0, 8)}</div>
                                                    </div>
                                                    <Badge variant="secondary" className="shrink-0">{member.status}</Badge>
                                                </div>
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                    <span className="text-foreground">{member.role.replace(/_/g, ' ')}</span>
                                                    {member.isProvider && (
                                                        <Badge variant="outline" className="text-[10px]">Provider</Badge>
                                                    )}
                                                    <span className="text-muted-foreground">· Joined {formatDate(member.createdAt)}</span>
                                                </div>
                                                {member.specialtyKeys.length > 0 && (
                                                    <div className="text-muted-foreground">
                                                        {member.specialtyKeys.map((s) => s.replace(/_/g, ' ')).join(', ')}
                                                    </div>
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                    <div className="hidden overflow-x-auto md:block">
                                        <Table>
                                            <TableHeader>
                                                <TableRow>
                                                    <TableHead>Member</TableHead>
                                                    <TableHead>Role</TableHead>
                                                    <TableHead>Status</TableHead>
                                                    <TableHead>Specialties</TableHead>
                                                    <TableHead>Joined</TableHead>
                                                </TableRow>
                                            </TableHeader>
                                    <TableBody>
                                        {data.members.map((member) => (
                                            <TableRow key={member.id}>
                                                <TableCell>
                                                    <div className="font-medium text-foreground">
                                                        {member.fullName ?? 'Unnamed user'}
                                                    </div>
                                                    <div className="text-xs text-muted-foreground">
                                                        {member.email ?? member.userId.slice(0, 8)}
                                                    </div>
                                                </TableCell>
                                                <TableCell>
                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                        <span className="text-sm text-foreground">
                                                            {member.role.replace(/_/g, ' ')}
                                                        </span>
                                                        {member.isProvider && (
                                                            <Badge variant="outline" className="text-[10px]">
                                                                Provider
                                                            </Badge>
                                                        )}
                                                    </div>
                                                </TableCell>
                                                <TableCell>
                                                    <Badge variant="secondary">{member.status}</Badge>
                                                </TableCell>
                                                <TableCell className="text-xs text-muted-foreground">
                                                    {member.specialtyKeys.length > 0
                                                        ? member.specialtyKeys.map((s) => s.replace(/_/g, ' ')).join(', ')
                                                        : '—'}
                                                </TableCell>
                                                <TableCell className="text-xs text-muted-foreground">
                                                    {formatDate(member.createdAt)}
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

                    <Card>
                        <CardHeader>
                            <CardTitle className="text-base">
                                Pending Invitations ({data.invitations.length})
                            </CardTitle>
                            <CardDescription>Unaccepted hospital invitations.</CardDescription>
                        </CardHeader>
                        <CardContent>
                            {data.invitations.length === 0 ? (
                                <p className="py-6 text-center text-sm text-muted-foreground">
                                    No pending invitations.
                                </p>
                            ) : (
                                <>
                                    <div className="space-y-2.5 md:hidden">
                                        {data.invitations.map((invite) => (
                                            <div key={invite.id} className="space-y-1 rounded-lg border border-border bg-muted/20 p-3 text-xs">
                                                <div className="flex items-start justify-between gap-2">
                                                    <span className="break-all font-medium text-foreground">{invite.email}</span>
                                                    {invite.isExpired && (
                                                        <Badge
                                                            variant="outline"
                                                            className="shrink-0 border-amber-300 bg-amber-100 text-[10px] text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300"
                                                        >
                                                            Expired
                                                        </Badge>
                                                    )}
                                                </div>
                                                <div className="text-foreground">
                                                    {invite.role.replace(/_/g, ' ')}
                                                    {invite.isProvider ? ' (Provider)' : ''}
                                                </div>
                                                <div className="text-muted-foreground">
                                                    Invited {formatDate(invite.createdAt)} · Expires {formatDate(invite.expiresAt)}
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                    <div className="hidden overflow-x-auto md:block">
                                        <Table>
                                    <TableHeader>
                                        <TableRow>
                                            <TableHead>Email</TableHead>
                                            <TableHead>Role</TableHead>
                                            <TableHead>Invited</TableHead>
                                            <TableHead>Expires</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {data.invitations.map((invite) => (
                                            <TableRow key={invite.id}>
                                                <TableCell className="font-medium text-foreground">
                                                    {invite.email}
                                                </TableCell>
                                                <TableCell className="text-sm text-foreground">
                                                    {invite.role.replace(/_/g, ' ')}
                                                    {invite.isProvider ? ' (Provider)' : ''}
                                                </TableCell>
                                                <TableCell className="text-xs text-muted-foreground">
                                                    {formatDate(invite.createdAt)}
                                                </TableCell>
                                                <TableCell>
                                                    <div className="flex items-center gap-1.5 text-xs">
                                                        <span>{formatDate(invite.expiresAt)}</span>
                                                        {invite.isExpired && (
                                                            <Badge
                                                                variant="outline"
                                                                className="border-amber-300 bg-amber-100 text-[10px] text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300"
                                                            >
                                                                Expired
                                                            </Badge>
                                                        )}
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
                </TabsContent>

                {/* Billing & Licenses Tab */}
                <TabsContent value="billing" className="space-y-4">
                    {!canViewBilling ? (
                        <Card>
                            <CardContent className="py-8 text-center text-sm text-muted-foreground">
                                Billing and license history requires the subscriptions read permission.
                            </CardContent>
                        </Card>
                    ) : (
                        <>
                            <Card>
                                <CardHeader>
                                    <CardTitle className="text-base">
                                        Orders History ({data.orders.length})
                                    </CardTitle>
                                    <CardDescription>
                                        Subscription purchase orders (raw UTR references are hidden here for safety).
                                    </CardDescription>
                                </CardHeader>
                                <CardContent>
                                    {data.orders.length === 0 ? (
                                        <p className="py-6 text-center text-sm text-muted-foreground">
                                            No subscription orders found.
                                        </p>
                                    ) : (
                                        <>
                                            <div className="space-y-2.5 md:hidden">
                                                {data.orders.map((order) => (
                                                    <div key={order.id} className="space-y-2 rounded-lg border border-border bg-muted/20 p-3 text-xs">
                                                        <div className="flex items-start justify-between gap-2">
                                                            <div className="min-w-0">
                                                                <div className="font-mono font-medium text-foreground">{order.orderNumber}</div>
                                                                <div className="text-muted-foreground">{order.planName ?? '—'}</div>
                                                            </div>
                                                            <Badge
                                                                variant="outline"
                                                                className={`shrink-0 ${ORDER_STATUS_CLASS[order.status] ?? 'border-border bg-muted text-muted-foreground'}`}
                                                            >
                                                                {order.status.replace(/_/g, ' ')}
                                                            </Badge>
                                                        </div>
                                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                                            <div>
                                                                <div className="font-semibold tabular-nums text-foreground">{formatMoney(order.totalAmount, order.currency)}</div>
                                                                <div className="text-[11px] tabular-nums text-muted-foreground">
                                                                    {formatMoney(order.taxableAmount, order.currency)} + {formatMoney(order.gstAmount, order.currency)} GST
                                                                </div>
                                                            </div>
                                                            <div className="text-right text-[11px] text-muted-foreground">
                                                                <div>{formatDate(order.createdAt)}</div>
                                                                {order.reviewedAt && <div>Reviewed {formatDate(order.reviewedAt)}</div>}
                                                            </div>
                                                        </div>
                                                        {order.status === 'approved' && (
                                                            <Button asChild variant="outline" size="sm" className="w-full">
                                                                <Link href={`/admin/subscriptions/orders/${order.id}/invoice`}>
                                                                    <FileText className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                                                                    GST Invoice
                                                                    <ExternalLink className="ml-1 h-3 w-3" aria-hidden="true" />
                                                                </Link>
                                                            </Button>
                                                        )}
                                                    </div>
                                                ))}
                                            </div>
                                            <div className="hidden overflow-x-auto md:block">
                                                <Table>
                                            <TableHeader>
                                                <TableRow>
                                                    <TableHead>Order</TableHead>
                                                    <TableHead>Plan</TableHead>
                                                    <TableHead>Amount</TableHead>
                                                    <TableHead>Status</TableHead>
                                                    <TableHead>Created / Reviewed</TableHead>
                                                    <TableHead className="text-right">Invoice</TableHead>
                                                </TableRow>
                                            </TableHeader>
                                            <TableBody>
                                                {data.orders.map((order) => (
                                                    <TableRow key={order.id}>
                                                        <TableCell className="font-mono text-xs text-foreground">
                                                            {order.orderNumber}
                                                        </TableCell>
                                                        <TableCell className="text-sm text-foreground">
                                                            {order.planName ?? '—'}
                                                        </TableCell>
                                                        <TableCell>
                                                            <div className="text-sm font-medium text-foreground">
                                                                {formatMoney(order.totalAmount, order.currency)}
                                                            </div>
                                                            <div className="text-[11px] text-muted-foreground">
                                                                {formatMoney(order.taxableAmount, order.currency)} +{' '}
                                                                {formatMoney(order.gstAmount, order.currency)} GST
                                                            </div>
                                                        </TableCell>
                                                        <TableCell>
                                                            <Badge
                                                                variant="outline"
                                                                className={
                                                                    ORDER_STATUS_CLASS[order.status] ??
                                                                    'border-border bg-muted text-muted-foreground'
                                                                }
                                                            >
                                                                {order.status.replace(/_/g, ' ')}
                                                            </Badge>
                                                        </TableCell>
                                                        <TableCell className="text-xs text-muted-foreground">
                                                            <div>{formatDate(order.createdAt)}</div>
                                                            {order.reviewedAt && (
                                                                <div className="text-[11px]">
                                                                    Reviewed {formatDate(order.reviewedAt)}
                                                                </div>
                                                            )}
                                                        </TableCell>
                                                        <TableCell className="text-right">
                                                            {order.status === 'approved' ? (
                                                                <Button asChild variant="outline" size="sm">
                                                                    <Link
                                                                        href={`/admin/subscriptions/orders/${order.id}/invoice`}
                                                                    >
                                                                        <FileText
                                                                            className="mr-1 h-3.5 w-3.5"
                                                                            aria-hidden="true"
                                                                        />
                                                                        GST Invoice
                                                                        <ExternalLink
                                                                            className="ml-1 h-3 w-3"
                                                                            aria-hidden="true"
                                                                        />
                                                                    </Link>
                                                                </Button>
                                                            ) : (
                                                                <span className="text-xs text-muted-foreground">—</span>
                                                            )}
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

                            <Card>
                                <CardHeader>
                                    <CardTitle className="text-base">
                                        Licenses History ({data.licenses.length})
                                    </CardTitle>
                                    <CardDescription>
                                        Issued ECDSA-signed license records and transfer lineage.
                                    </CardDescription>
                                </CardHeader>
                                <CardContent>
                                    {data.licenses.length === 0 ? (
                                        <p className="py-6 text-center text-sm text-muted-foreground">
                                            No licenses issued yet.
                                        </p>
                                    ) : (
                                        <>
                                            <div className="space-y-2.5 md:hidden">
                                                {data.licenses.map((lic) => {
                                                    const isRevoked = Boolean(lic.revokedAt)
                                                    const isExpired = !isRevoked && lic.isExpired
                                                    return (
                                                        <div key={lic.id} className="space-y-1.5 rounded-lg border border-border bg-muted/20 p-3 text-xs">
                                                            <div className="flex items-start justify-between gap-2">
                                                                <div className="min-w-0">
                                                                    <div className="font-mono font-medium text-foreground">{lic.id.slice(0, 8)}…</div>
                                                                    <div className="text-muted-foreground">{lic.planSlug ?? '—'}</div>
                                                                </div>
                                                                {isRevoked ? (
                                                                    <Badge variant="outline" className="shrink-0 border-red-300 bg-red-100 text-red-800 dark:border-red-500/30 dark:bg-red-500/15 dark:text-red-300">
                                                                        Revoked
                                                                    </Badge>
                                                                ) : isExpired ? (
                                                                    <Badge variant="outline" className="shrink-0 border-border bg-muted text-muted-foreground">
                                                                        Expired
                                                                    </Badge>
                                                                ) : (
                                                                    <Badge variant="outline" className="shrink-0 border-emerald-300 bg-emerald-100 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300">
                                                                        Active
                                                                    </Badge>
                                                                )}
                                                            </div>
                                                            <div className="flex flex-wrap items-center gap-1.5">
                                                                <Badge variant="secondary">{lic.licenseType}</Badge>
                                                                <span className="font-mono text-[11px] text-muted-foreground">{lic.keyId}</span>
                                                                {lic.replacedLicenseId && (
                                                                    <span className="font-mono text-[11px] text-foreground">
                                                                        · Replaces {lic.replacedLicenseId.slice(0, 8)}…
                                                                    </span>
                                                                )}
                                                            </div>
                                                            <div className="text-[11px] text-muted-foreground">
                                                                Issued {formatDate(lic.issuedAt)} · Expires {formatDate(lic.expiresAt)}
                                                            </div>
                                                        </div>
                                                    )
                                                })}
                                            </div>
                                            <div className="hidden overflow-x-auto md:block">
                                                <Table>
                                            <TableHeader>
                                                <TableRow>
                                                    <TableHead>License</TableHead>
                                                    <TableHead>Type / Key</TableHead>
                                                    <TableHead>Lineage</TableHead>
                                                    <TableHead>Validity</TableHead>
                                                    <TableHead>Status</TableHead>
                                                </TableRow>
                                            </TableHeader>
                                            <TableBody>
                                                {data.licenses.map((lic) => {
                                                    const isRevoked = Boolean(lic.revokedAt)
                                                    const isExpired = !isRevoked && lic.isExpired
                                                    return (
                                                        <TableRow key={lic.id}>
                                                            <TableCell>
                                                                <div className="font-mono text-xs text-foreground">
                                                                    {lic.id.slice(0, 8)}…
                                                                </div>
                                                                <div className="text-[11px] text-muted-foreground">
                                                                    {lic.planSlug ?? '—'}
                                                                </div>
                                                            </TableCell>
                                                            <TableCell>
                                                                <Badge variant="secondary">
                                                                    {lic.licenseType}
                                                                </Badge>
                                                                <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                                                                    {lic.keyId}
                                                                </div>
                                                            </TableCell>
                                                            <TableCell className="text-xs text-muted-foreground">
                                                                {lic.replacedLicenseId ? (
                                                                    <span className="font-mono text-foreground">
                                                                        Replaces {lic.replacedLicenseId.slice(0, 8)}…
                                                                    </span>
                                                                ) : (
                                                                    '—'
                                                                )}
                                                            </TableCell>
                                                            <TableCell className="text-xs text-muted-foreground">
                                                                <div>Issued {formatDate(lic.issuedAt)}</div>
                                                                <div>Expires {formatDate(lic.expiresAt)}</div>
                                                            </TableCell>
                                                            <TableCell>
                                                                {isRevoked ? (
                                                                    <Badge
                                                                        variant="outline"
                                                                        className="border-red-300 bg-red-100 text-red-800 dark:border-red-500/30 dark:bg-red-500/15 dark:text-red-300"
                                                                    >
                                                                        Revoked
                                                                    </Badge>
                                                                ) : isExpired ? (
                                                                    <Badge
                                                                        variant="outline"
                                                                        className="border-border bg-muted text-muted-foreground"
                                                                    >
                                                                        Expired
                                                                    </Badge>
                                                                ) : (
                                                                    <Badge
                                                                        variant="outline"
                                                                        className="border-emerald-300 bg-emerald-100 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300"
                                                                    >
                                                                        Active
                                                                    </Badge>
                                                                )}
                                                            </TableCell>
                                                        </TableRow>
                                                    )
                                                })}
                                            </TableBody>
                                        </Table>
                                            </div>
                                        </>
                                    )}
                                </CardContent>
                            </Card>
                        </>
                    )}
                </TabsContent>

                {/* Audit Log Tab */}
                <TabsContent value="audit">
                    {!canViewAudit ? (
                        <Card>
                            <CardContent className="py-8 text-center text-sm text-muted-foreground">
                                Viewing the hospital audit log requires the audit read permission.
                            </CardContent>
                        </Card>
                    ) : (
                    <Card>
                        <CardHeader>
                            <CardTitle className="text-base">
                                Hospital Audit Log (Latest {data.auditLogs.length})
                            </CardTitle>
                            <CardDescription>Immutable compliance events scoped to this hospital.</CardDescription>
                        </CardHeader>
                        <CardContent>
                            {data.auditLogs.length === 0 ? (
                                <p className="py-6 text-center text-sm text-muted-foreground">
                                    No audit entries recorded for this hospital yet.
                                </p>
                            ) : (
                                <>
                                    <div className="space-y-2.5 md:hidden">
                                        {data.auditLogs.map((entry) => (
                                            <div key={entry.id} className="space-y-1.5 rounded-lg border border-border bg-muted/20 p-3 text-xs">
                                                <div className="flex flex-wrap items-center justify-between gap-2">
                                                    <Badge variant="outline">{entry.action}</Badge>
                                                    <span className="text-[11px] text-muted-foreground">{formatDateTime(entry.createdAt)}</span>
                                                </div>
                                                <div className="break-words text-foreground">
                                                    {entry.resourceType}
                                                    {entry.resourceId && (
                                                        <span className="ml-1.5 font-mono text-[11px] text-muted-foreground">
                                                            {entry.resourceId.slice(0, 12)}
                                                        </span>
                                                    )}
                                                </div>
                                                <div className="break-words text-muted-foreground">{entry.metadataSummary}</div>
                                            </div>
                                        ))}
                                    </div>
                                    <div className="hidden overflow-x-auto md:block">
                                        <Table>
                                    <TableHeader>
                                        <TableRow>
                                            <TableHead>Time</TableHead>
                                            <TableHead>Action</TableHead>
                                            <TableHead>Resource</TableHead>
                                            <TableHead>Summary</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {data.auditLogs.map((entry) => (
                                            <TableRow key={entry.id}>
                                                <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                                                    {formatDateTime(entry.createdAt)}
                                                </TableCell>
                                                <TableCell>
                                                    <Badge variant="outline">{entry.action}</Badge>
                                                </TableCell>
                                                <TableCell className="text-xs text-foreground">
                                                    <div>{entry.resourceType}</div>
                                                    {entry.resourceId && (
                                                        <div className="font-mono text-[11px] text-muted-foreground">
                                                            {entry.resourceId.slice(0, 12)}
                                                        </div>
                                                    )}
                                                </TableCell>
                                                <TableCell className="text-xs text-muted-foreground">
                                                    {entry.metadataSummary}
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
                    )}
                </TabsContent>

                {/* Operator Notes Tab */}
                <TabsContent value="notes" className="space-y-4">
                    <Card>
                        <CardHeader>
                            <CardTitle className="flex items-center gap-2 text-base">
                                <Tag className="h-4 w-4" aria-hidden="true" />
                                Internal Operator Notes &amp; Tags
                            </CardTitle>
                            <CardDescription>
                                Visible only to platform admins; never exposed to hospital tenants.
                            </CardDescription>
                        </CardHeader>
                        <CardContent className="space-y-5">
                            {!data.notesTableAvailable && (
                                <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900 dark:border-amber-500/40 dark:bg-amber-950/50 dark:text-amber-200">
                                    Internal notes require migration <span className="font-mono">20261244_admin_panel_enhancements.sql</span>.
                                </div>
                            )}

                            {canManage && data.notesTableAvailable && (
                                <form onSubmit={handleAddNote} className="space-y-3 rounded-lg border border-border bg-muted/30 p-4">
                                    <div className="space-y-1.5">
                                        <Label htmlFor="clinic-operator-note">Add internal note</Label>
                                        <Textarea
                                            id="clinic-operator-note"
                                            value={noteText}
                                            onChange={(e) => setNoteText(e.target.value)}
                                            placeholder="Record onboarding status, billing follow-up, or support context..."
                                            maxLength={2000}
                                            required
                                        />
                                    </div>
                                    <div className="space-y-1.5">
                                        <div className="text-xs font-medium text-muted-foreground">Tags</div>
                                        <div className="flex flex-wrap gap-2">
                                            {PRESET_TAGS.map((tag) => {
                                                const active = selectedTags.includes(tag)
                                                return (
                                                    <button
                                                        key={tag}
                                                        type="button"
                                                        onClick={() => toggleTag(tag)}
                                                        aria-pressed={active}
                                                        className={
                                                            active
                                                                ? 'rounded-full border border-teal-600 bg-teal-600 px-3 py-1 text-xs font-medium text-white'
                                                                : 'rounded-full border border-border bg-background px-3 py-1 text-xs font-medium text-foreground hover:bg-muted'
                                                        }
                                                    >
                                                        {tag}
                                                    </button>
                                                )
                                            })}
                                        </div>
                                    </div>
                                    <div className="flex justify-end">
                                        <Button
                                            type="submit"
                                            size="sm"
                                            disabled={isNotePending || !noteText.trim()}
                                            className="bg-teal-700 text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-700"
                                        >
                                            {isNotePending ? (
                                                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                                            ) : (
                                                <Plus className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                                            )}
                                            Save Note
                                        </Button>
                                    </div>
                                </form>
                            )}

                            {data.notes.length === 0 ? (
                                <p className="py-6 text-center text-sm text-muted-foreground">
                                    No internal notes recorded yet.
                                </p>
                            ) : (
                                <div className="space-y-3">
                                    {data.notes.map((note) => (
                                        <div
                                            key={note.id}
                                            className="rounded-lg border border-border bg-card p-4"
                                        >
                                            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
                                                <div className="min-w-0 space-y-2">
                                                    <p className="break-words whitespace-pre-wrap text-sm text-foreground">
                                                        {note.note}
                                                    </p>
                                                    {note.tags.length > 0 && (
                                                        <div className="flex flex-wrap gap-1.5">
                                                            {note.tags.map((tag) => (
                                                                <Badge key={tag} variant="secondary">
                                                                    {tag}
                                                                </Badge>
                                                            ))}
                                                        </div>
                                                    )}
                                                    <div className="text-[11px] text-muted-foreground">
                                                        {note.authorEmail} · {formatDateTime(note.createdAt)}
                                                    </div>
                                                </div>
                                                {canManage && (
                                                    <div className="shrink-0">
                                                        {pendingDeleteNoteId === note.id ? (
                                                            <div className="flex items-center gap-1.5">
                                                                <Button
                                                                    type="button"
                                                                    size="sm"
                                                                    variant="destructive"
                                                                    disabled={isNotePending}
                                                                    onClick={() => handleDeleteNote(note.id)}
                                                                >
                                                                    Confirm
                                                                </Button>
                                                                <Button
                                                                    type="button"
                                                                    size="sm"
                                                                    variant="ghost"
                                                                    onClick={() => setPendingDeleteNoteId(null)}
                                                                >
                                                                    Cancel
                                                                </Button>
                                                            </div>
                                                        ) : (
                                                            <Button
                                                                type="button"
                                                                size="sm"
                                                                variant="ghost"
                                                                aria-label="Delete operator note"
                                                                onClick={() => setPendingDeleteNoteId(note.id)}
                                                            >
                                                                <Trash2 className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                                                            </Button>
                                                        )}
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </CardContent>
                    </Card>
                </TabsContent>
            </Tabs>

            {/* Danger Zone */}
            <Card className="border-red-300 dark:border-red-500/40">
                <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-base text-red-900 dark:text-red-200">
                        <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                        Danger Zone — Safe Offboarding
                    </CardTitle>
                    <CardDescription>
                        Permanently removes this hospital and orphan owner auth accounts after pre-check verification and step-up MFA (AAL2 required).
                    </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                    {!canDelete ? (
                        <p className="text-sm text-muted-foreground">
                            Hospital offboarding requires the <span className="font-mono">super_admin</span> role (
                            <span className="font-mono">clinics:delete</span> permission).
                        </p>
                    ) : (
                        <>
                            <Button
                                type="button"
                                variant="outline"
                                disabled={isOffboardPending}
                                onClick={handleRunPrecheck}
                                className="border-red-300 text-red-900 hover:bg-red-50 dark:border-red-500/40 dark:text-red-200 dark:hover:bg-red-950/50"
                            >
                                {isOffboardPending && (
                                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                                )}
                                Run Offboarding Pre-check
                            </Button>

                            {precheck && (
                                <div className="space-y-4 rounded-lg border border-red-200 bg-red-50/50 p-4 dark:border-red-500/30 dark:bg-red-950/30">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className="text-sm font-medium text-foreground">
                                            Pre-check for {precheck.clinicName}
                                        </span>
                                        <Badge
                                            variant="outline"
                                            className={
                                                precheck.canSafeDelete
                                                    ? 'border-emerald-300 bg-emerald-100 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300'
                                                    : 'border-red-300 bg-red-100 text-red-800 dark:border-red-500/30 dark:bg-red-500/15 dark:text-red-300'
                                            }
                                        >
                                            {precheck.canSafeDelete ? 'Safe to delete' : 'Review warnings'}
                                        </Badge>
                                    </div>

                                    <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-3 lg:grid-cols-4">
                                        <div className="rounded-md border border-border bg-card p-2.5">
                                            <div className="text-muted-foreground">Patients</div>
                                            <div className="text-sm font-semibold text-foreground">
                                                {precheck.patientCount}
                                            </div>
                                        </div>
                                        <div className="rounded-md border border-border bg-card p-2.5">
                                            <div className="text-muted-foreground">Members</div>
                                            <div className="text-sm font-semibold text-foreground">
                                                {precheck.memberCount}
                                            </div>
                                        </div>
                                        <div className="rounded-md border border-border bg-card p-2.5">
                                            <div className="text-muted-foreground">Owners</div>
                                            <div className="text-sm font-semibold text-foreground">
                                                {precheck.ownerCount}
                                            </div>
                                        </div>
                                        <div className="rounded-md border border-border bg-card p-2.5">
                                            <div className="text-muted-foreground">Immutable Records</div>
                                            <div className="text-sm font-semibold text-foreground">
                                                {precheck.immutableCheckIncomplete
                                                    ? 'Unverified'
                                                    : precheck.hasImmutableRecords
                                                      ? 'Present'
                                                      : 'None'}
                                            </div>
                                        </div>
                                        <div className="rounded-md border border-border bg-card p-2.5">
                                            <div className="text-muted-foreground">Signed Consents</div>
                                            <div className="text-sm font-semibold text-foreground">
                                                {formatCount(precheck.signedConsentFormsCount)}
                                            </div>
                                        </div>
                                        <div className="rounded-md border border-border bg-card p-2.5">
                                            <div className="text-muted-foreground">Encounter Addenda</div>
                                            <div className="text-sm font-semibold text-foreground">
                                                {formatCount(precheck.encounterAddendaCount)}
                                            </div>
                                        </div>
                                        <div className="rounded-md border border-border bg-card p-2.5">
                                            <div className="text-muted-foreground">Inventory Movements</div>
                                            <div className="text-sm font-semibold text-foreground">
                                                {formatCount(precheck.inventoryMovementsCount)}
                                            </div>
                                        </div>
                                        <div className="rounded-md border border-border bg-card p-2.5">
                                            <div className="text-muted-foreground">Signed Encounters</div>
                                            <div className="text-sm font-semibold text-foreground">
                                                {formatCount(precheck.signedEncountersCount)}
                                            </div>
                                        </div>
                                    </div>

                                    {precheck.warnings.length > 0 && (
                                        <ul className="list-inside list-disc space-y-1 text-xs text-red-900 dark:text-red-200">
                                            {precheck.warnings.map((warning) => (
                                                <li key={warning}>{warning}</li>
                                            ))}
                                        </ul>
                                    )}

                                    {precheck.hasValidSlug && precheck.clinicSlug && !precheck.immutableCheckIncomplete && (
                                        <form onSubmit={handleOffboardSubmit} className="space-y-3 border-t border-red-200 pt-3 dark:border-red-500/30">
                                            {precheck.hasImmutableRecords && (
                                                <div
                                                    role="alert"
                                                    className="rounded-md border border-red-300 bg-red-100/80 px-3 py-2 text-xs text-red-900 dark:border-red-500/40 dark:bg-red-950/60 dark:text-red-200"
                                                >
                                                    Immutable clinical, consent, or inventory records block automated deletion. Archive or handle legally retained records before offboarding.
                                                </div>
                                            )}
                                            <div className="space-y-1.5">
                                                <Label htmlFor="offboard-confirm-slug">
                                                    Type <span className="font-mono font-semibold">{precheck.clinicSlug}</span> to confirm
                                                </Label>
                                                <Input
                                                    id="offboard-confirm-slug"
                                                    value={confirmSlug}
                                                    onChange={(e) => setConfirmSlug(e.target.value)}
                                                    placeholder={precheck.clinicSlug}
                                                    autoComplete="off"
                                                    required
                                                />
                                            </div>

                                            {precheck.patientCount > 0 && (
                                                <label className="flex items-start gap-2 text-xs text-foreground">
                                                    <input
                                                        type="checkbox"
                                                        checked={allowWithPatients}
                                                        onChange={(e) => setAllowWithPatients(e.target.checked)}
                                                        className="mt-0.5 h-4 w-4 rounded border-border accent-red-600"
                                                    />
                                                    <span>
                                                        I confirm deleting this hospital along with{' '}
                                                        <strong>{precheck.patientCount}</strong> patient record(s).
                                                    </span>
                                                </label>
                                            )}

                                            <div className="space-y-1.5">
                                                <Label htmlFor="offboard-reason">Reason (length audited)</Label>
                                                <Textarea
                                                    id="offboard-reason"
                                                    value={offboardReason}
                                                    onChange={(e) => setOffboardReason(e.target.value)}
                                                    minLength={5}
                                                    maxLength={500}
                                                    placeholder="e.g. Verified duplicate sandbox hospital requested by owner"
                                                    required
                                                />
                                            </div>

                                            <Button
                                                type="submit"
                                                variant="destructive"
                                                disabled={isOffboardPending || !canSubmitOffboard}
                                            >
                                                {isOffboardPending && (
                                                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                                                )}
                                                Permanently Offboard Hospital
                                            </Button>
                                        </form>
                                    )}
                                </div>
                            )}
                        </>
                    )}
                </CardContent>
            </Card>

            {/* Extend Subscription Dialog */}
            <Dialog open={extendOpen} onOpenChange={setExtendOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Extend / Activate Subscription</DialogTitle>
                        <DialogDescription>
                            Add days to {clinic.name}&apos;s subscription (audited to immutable log).
                        </DialogDescription>
                    </DialogHeader>
                    <form onSubmit={handleExtendSubmit} className="space-y-4">
                        <div className="space-y-2">
                            <Label htmlFor="detail-extend-plan">Plan</Label>
                            <Select value={extendPlanId} onValueChange={setExtendPlanId}>
                                <SelectTrigger id="detail-extend-plan">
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
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div className="space-y-2">
                                <Label htmlFor="detail-extend-days">Add days</Label>
                                <Input
                                    id="detail-extend-days"
                                    type="number"
                                    min={1}
                                    max={3650}
                                    required
                                    value={extendDays}
                                    onChange={(e) => setExtendDays(e.target.value)}
                                />
                            </div>
                            <div className="space-y-2">
                                <Label htmlFor="detail-extend-status">Status</Label>
                                <Select
                                    value={extendStatus}
                                    onValueChange={(v) => setExtendStatus(v as 'active' | 'trial')}
                                >
                                    <SelectTrigger id="detail-extend-status">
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
                            <Label htmlFor="detail-extend-reason">Reason</Label>
                            <Textarea
                                id="detail-extend-reason"
                                required
                                minLength={3}
                                maxLength={500}
                                placeholder="e.g. Verified offline transfer or courtesy extension"
                                value={extendReason}
                                onChange={(e) => setExtendReason(e.target.value)}
                            />
                        </div>
                        <DialogFooter>
                            <Button type="button" variant="outline" onClick={() => setExtendOpen(false)}>
                                Cancel
                            </Button>
                            <Button
                                type="submit"
                                disabled={isSubPending || !extendPlanId}
                                className="bg-teal-700 text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-700"
                            >
                                {isSubPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
                                Save Extension
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>

            {/* Change Status Dialog */}
            <Dialog open={statusOpen} onOpenChange={setStatusOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Update Subscription Status</DialogTitle>
                        <DialogDescription>
                            Change status for {clinic.name}. Action is recorded in the audit log.
                        </DialogDescription>
                    </DialogHeader>
                    <form onSubmit={handleStatusSubmit} className="space-y-4">
                        <div className="space-y-2">
                            <Label htmlFor="detail-next-status">New status</Label>
                            <Select
                                value={nextStatus}
                                onValueChange={(v) => setNextStatus(v as ClinicSubscriptionStatusValue)}
                            >
                                <SelectTrigger id="detail-next-status">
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
                            <Label htmlFor="detail-status-reason">Reason</Label>
                            <Textarea
                                id="detail-status-reason"
                                required
                                minLength={3}
                                maxLength={500}
                                placeholder="e.g. Suspended pending payment review"
                                value={statusReason}
                                onChange={(e) => setStatusReason(e.target.value)}
                            />
                        </div>
                        <DialogFooter>
                            <Button type="button" variant="outline" onClick={() => setStatusOpen(false)}>
                                Cancel
                            </Button>
                            <Button
                                type="submit"
                                disabled={isSubPending}
                                className="bg-teal-700 text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-700"
                            >
                                {isSubPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
                                Update Status
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>
        </div>
    )
}
