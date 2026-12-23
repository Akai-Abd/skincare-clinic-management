'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import {
    AlertTriangle,
    Check,
    CheckCircle2,
    Copy,
    KeyRound,
    Lock,
    Pencil,
    Plus,
    RefreshCw,
    Shield,
    ShieldAlert,
    ShieldCheck,
    Trash2,
    UserCog,
} from 'lucide-react'
import { toast } from 'sonner'
import {
    listLicenseSigningKeys,
    listPlatformAdmins,
    registerLicenseSigningKey,
    removePlatformAdmin,
    updateLicenseSigningKeyStatus,
    upsertPlatformAdmin,
    type LicenseSigningKeyDTO,
    type LicenseSigningKeysOverviewDTO,
    type PlatformAdminRowDTO,
    type PlatformAdminsOverviewDTO,
} from '@/actions/admin-governance'
import type { PlatformAdminRole } from '@/lib/auth/admin-rbac'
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
import { Switch } from '@/components/ui/switch'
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

interface GovernanceSettingsClientProps {
    initialAdminsOverview: PlatformAdminsOverviewDTO
    initialAdminsError: string | null
    initialKeysOverview: LicenseSigningKeysOverviewDTO
    initialKeysError: string | null
}

const ROLE_LABELS: Readonly<Record<PlatformAdminRole, string>> = {
    super_admin: 'Super Admin',
    billing_desk: 'Billing Desk',
    support: 'Support',
}

const ROLE_BADGE_CLASSES: Readonly<Record<PlatformAdminRole, string>> = {
    super_admin:
        'border-teal-500/30 bg-teal-500/12 text-teal-700 dark:border-teal-400/30 dark:bg-teal-500/15 dark:text-teal-200',
    billing_desk:
        'border-blue-500/30 bg-blue-500/12 text-blue-700 dark:border-blue-400/30 dark:bg-blue-500/15 dark:text-blue-200',
    support:
        'border-slate-500/30 bg-slate-500/12 text-slate-700 dark:border-slate-400/30 dark:bg-slate-500/15 dark:text-slate-200',
}

const KEY_STATUS_BADGE_CLASSES: Readonly<Record<'active' | 'retiring' | 'retired', string>> = {
    active: 'border-emerald-500/30 bg-emerald-500/12 text-emerald-700 dark:border-emerald-400/30 dark:bg-emerald-500/15 dark:text-emerald-200',
    retiring:
        'border-amber-500/30 bg-amber-500/12 text-amber-700 dark:border-amber-400/30 dark:bg-amber-500/15 dark:text-amber-200',
    retired:
        'border-rose-500/30 bg-rose-500/12 text-rose-700 dark:border-rose-400/30 dark:bg-rose-500/15 dark:text-rose-200',
}

const ROLLOVER_CHECKLIST = `Doctors Pro ECDSA P-256 License Key Rollover Checklist
1. Generate a new ECDSA P-256 (prime256v1) key pair offline in a secure environment.
   - Private key: PKCS#8 PEM (keep strictly secret, never commit or paste into DB/UI).
   - Public key: SPKI PEM (safe to register in Governance & Keys).
2. Register the NEW public key in /admin/settings -> License Key Rotation with a new key ID (e.g., dpro-key-2) and status "active".
3. Ensure the CURRENT public key (e.g., dpro-key-1) is also registered in the keyring so existing active tokens keep verifying after env swap.
4. Update deployment environment variables:
   - Configured license key ID -> dpro-key-2
   - Signing private key PEM env var -> <new private key PEM>
   - Verification public key PEM env var -> <new public key PEM>
5. Redeploy and confirm /admin/settings shows env key pair status "Matched" and the new key ID tagged "Active Env Signing Key".
6. Transition the old key ID (dpro-key-1) from "active" -> "retiring" while existing customer licenses renew.
7. Once all licenses signed with the old key have expired or been reissued, sign in with MFA (AAL2) and transition dpro-key-1 to "retired" (terminal; blocks verification even if env still references it).`

function formatDateTime(iso: string | null | undefined): string {
    if (!iso) return '—'
    const parsed = Date.parse(iso)
    if (!Number.isFinite(parsed)) return '—'
    return new Intl.DateTimeFormat('en-IN', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'Asia/Kolkata',
    }).format(new Date(parsed)) + ' IST'
}

function formatFingerprintShort(hex: string): string {
    if (!hex) return 'Invalid key'
    return `${hex.slice(0, 8)}…${hex.slice(-8)}`
}

export function GovernanceSettingsClient({
    initialAdminsOverview,
    initialAdminsError,
    initialKeysOverview,
    initialKeysError,
}: GovernanceSettingsClientProps) {
    const [adminsOverview, setAdminsOverview] = useState(initialAdminsOverview)
    const [adminsError, setAdminsError] = useState<string | null>(initialAdminsError)
    const [keysOverview, setKeysOverview] = useState(initialKeysOverview)
    const [keysError, setKeysError] = useState<string | null>(initialKeysError)
    const [isPending, startTransition] = useTransition()

    // Admin dialog state
    const [adminDialogOpen, setAdminDialogOpen] = useState(false)
    const [editingAdminId, setEditingAdminId] = useState<string | undefined>(undefined)
    const [adminEmail, setAdminEmail] = useState('')
    const [adminRole, setAdminRole] = useState<PlatformAdminRole>('support')
    const [adminRequireAal2, setAdminRequireAal2] = useState(false)
    const [adminIsActive, setAdminIsActive] = useState(true)
    const [adminNotes, setAdminNotes] = useState('')
    const [adminFormError, setAdminFormError] = useState<string | null>(null)
    const [adminToRemove, setAdminToRemove] = useState<PlatformAdminRowDTO | null>(null)

    // Key dialog state
    const [keyDialogOpen, setKeyDialogOpen] = useState(false)
    const [keyIdInput, setKeyIdInput] = useState('')
    const [keyLabelInput, setKeyLabelInput] = useState('')
    const [keyStatusInput, setKeyStatusInput] = useState<'active' | 'retiring'>('active')
    const [keyPemInput, setKeyPemInput] = useState('')
    const [keyFormError, setKeyFormError] = useState<string | null>(null)
    const [keyToRetire, setKeyToRetire] = useState<LicenseSigningKeyDTO | null>(null)
    const [copiedChecklist, setCopiedChecklist] = useState(false)
    const [copiedKeyId, setCopiedKeyId] = useState<string | null>(null)
    const checklistTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
    const fingerprintTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

    useEffect(() => {
        return () => {
            if (checklistTimerRef.current) {
                clearTimeout(checklistTimerRef.current)
            }
            if (fingerprintTimerRef.current) {
                clearTimeout(fingerprintTimerRef.current)
            }
        }
    }, [])

    const currentAal = adminsOverview.currentOperator.aal?.trim().toLowerCase() ?? null
    const isCurrentAal2 = currentAal === 'aal2'
    const activeMfaEnforcedCount = adminsOverview.admins.filter(
        (admin) => admin.isActive && admin.requireAal2,
    ).length
    const activeKeysCount = keysOverview.keys.filter((key) => key.status === 'active').length
    const retiringKeysCount = keysOverview.keys.filter((key) => key.status === 'retiring').length
    const retiredKeysCount = keysOverview.keys.filter((key) => key.status === 'retired').length

    const refreshAdmins = () => {
        startTransition(async () => {
            const res = await listPlatformAdmins()
            if (res.success) {
                setAdminsOverview(res.data)
                setAdminsError(null)
            } else {
                setAdminsError(res.error)
                toast.error(res.error)
            }
        })
    }

    const refreshKeys = () => {
        startTransition(async () => {
            const res = await listLicenseSigningKeys()
            if (res.success) {
                setKeysOverview(res.data)
                setKeysError(null)
            } else {
                setKeysError(res.error)
                toast.error(res.error)
            }
        })
    }

    const openCreateAdminDialog = () => {
        setEditingAdminId(undefined)
        setAdminEmail('')
        setAdminRole('support')
        setAdminRequireAal2(false)
        setAdminIsActive(true)
        setAdminNotes('')
        setAdminFormError(null)
        setAdminDialogOpen(true)
    }

    const openEditAdminDialog = (row: PlatformAdminRowDTO) => {
        setEditingAdminId(row.id)
        setAdminEmail(row.email)
        setAdminRole(row.role)
        setAdminRequireAal2(row.requireAal2)
        setAdminIsActive(row.isActive)
        setAdminNotes(row.notes)
        setAdminFormError(null)
        setAdminDialogOpen(true)
    }

    const handleSaveAdmin = () => {
        setAdminFormError(null)
        startTransition(async () => {
            const res = await upsertPlatformAdmin({
                id: editingAdminId,
                email: adminEmail,
                role: adminRole,
                requireAal2: adminRequireAal2,
                isActive: adminIsActive,
                notes: adminNotes,
            })
            if (!res.success) {
                setAdminFormError(res.error)
                return
            }
            toast.success(editingAdminId ? 'Operator updated' : 'Operator saved')
            setAdminDialogOpen(false)
            const refreshed = await listPlatformAdmins()
            if (refreshed.success) {
                setAdminsOverview(refreshed.data)
                setAdminsError(null)
            } else {
                setAdminsError(refreshed.error)
                toast.warning(`Saved, but unable to refresh operator roster: ${refreshed.error}`)
            }
        })
    }

    const handleConfirmRemoveAdmin = () => {
        if (!adminToRemove) return
        const target = adminToRemove
        startTransition(async () => {
            const res = await removePlatformAdmin(target.id)
            setAdminToRemove(null)
            if (!res.success) {
                toast.error(res.error)
                return
            }
            toast.success('Operator removed')
            const refreshed = await listPlatformAdmins()
            if (refreshed.success) {
                setAdminsOverview(refreshed.data)
                setAdminsError(null)
            } else {
                setAdminsError(refreshed.error)
                toast.warning(`Removed, but unable to refresh operator roster: ${refreshed.error}`)
            }
        })
    }

    const openRegisterKeyDialog = () => {
        setKeyIdInput('')
        setKeyLabelInput('')
        setKeyStatusInput('active')
        setKeyPemInput('')
        setKeyFormError(null)
        setKeyDialogOpen(true)
    }

    const handleRegisterKey = () => {
        setKeyFormError(null)
        if (/private\s+key/i.test(keyPemInput)) {
            setKeyFormError('Private keys are strictly rejected. Paste only the SPKI PUBLIC KEY PEM.')
            return
        }
        startTransition(async () => {
            const res = await registerLicenseSigningKey({
                keyId: keyIdInput,
                publicKeyPem: keyPemInput,
                label: keyLabelInput,
                status: keyStatusInput,
            })
            if (!res.success) {
                setKeyFormError(res.error)
                return
            }
            toast.success(`Registered key ${res.data.keyId}`)
            setKeyDialogOpen(false)
            const refreshed = await listLicenseSigningKeys()
            if (refreshed.success) {
                setKeysOverview(refreshed.data)
                setKeysError(null)
            } else {
                setKeysError(refreshed.error)
                toast.warning(`Registered, but unable to refresh keyring: ${refreshed.error}`)
            }
        })
    }

    const handleKeyStatusChange = (
        keyId: string,
        status: 'active' | 'retiring' | 'retired',
    ) => {
        startTransition(async () => {
            const res = await updateLicenseSigningKeyStatus({ keyId, status })
            if (!res.success) {
                toast.error(res.error)
                return
            }
            toast.success(`Key ${keyId} marked ${status}`)
            const refreshed = await listLicenseSigningKeys()
            if (refreshed.success) {
                setKeysOverview(refreshed.data)
                setKeysError(null)
            } else {
                setKeysError(refreshed.error)
                toast.warning(`Updated, but unable to refresh keyring: ${refreshed.error}`)
            }
        })
    }

    const handleConfirmRetireKey = () => {
        if (!keyToRetire) return
        const target = keyToRetire
        setKeyToRetire(null)
        handleKeyStatusChange(target.keyId, 'retired')
    }

    const handleCopyChecklist = async () => {
        try {
            await navigator.clipboard.writeText(ROLLOVER_CHECKLIST)
            setCopiedChecklist(true)
            toast.success('Rollover checklist copied')
            if (checklistTimerRef.current) {
                clearTimeout(checklistTimerRef.current)
            }
            checklistTimerRef.current = setTimeout(() => setCopiedChecklist(false), 2000)
        } catch {
            toast.error('Unable to copy checklist')
        }
    }

    const handleCopyFingerprint = async (keyId: string, fingerprint: string) => {
        if (!fingerprint) return
        try {
            await navigator.clipboard.writeText(fingerprint)
            setCopiedKeyId(keyId)
            toast.success('Fingerprint copied')
            if (fingerprintTimerRef.current) {
                clearTimeout(fingerprintTimerRef.current)
            }
            fingerprintTimerRef.current = setTimeout(
                () => setCopiedKeyId((prev) => (prev === keyId ? null : prev)),
                2000,
            )
        } catch {
            toast.error('Unable to copy fingerprint')
        }
    }

    return (
        <Tabs defaultValue="roles" className="space-y-6">
            <TabsList className="grid w-full grid-cols-2 sm:max-w-md">
                <TabsTrigger value="roles" className="gap-1.5 px-2 text-xs sm:gap-2 sm:px-3 sm:text-sm">
                    <UserCog className="hidden h-4 w-4 min-[400px]:inline" aria-hidden="true" />
                    Admin Roles &amp; MFA
                </TabsTrigger>
                <TabsTrigger value="keys" className="gap-1.5 px-2 text-xs sm:gap-2 sm:px-3 sm:text-sm">
                    <KeyRound className="hidden h-4 w-4 min-[400px]:inline" aria-hidden="true" />
                    License Key Rotation
                </TabsTrigger>
            </TabsList>

            {/* ==================== TAB 1: ADMIN ROLES & MFA ==================== */}
            <TabsContent value="roles" className="space-y-6">
                {/* Current session MFA status banner */}
                <Card
                    className={
                        isCurrentAal2
                            ? 'border-emerald-500/30 bg-emerald-500/5'
                            : 'border-amber-500/35 bg-amber-500/5'
                    }
                >
                    <CardContent className="flex flex-col gap-3 pt-5 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex items-start gap-3">
                            {isCurrentAal2 ? (
                                <ShieldCheck
                                    className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-300"
                                    aria-hidden="true"
                                />
                            ) : (
                                <ShieldAlert
                                    className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-300"
                                    aria-hidden="true"
                                />
                            )}
                            <div className="space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                    <span className="break-all text-sm font-semibold text-foreground">
                                        Your session: {adminsOverview.currentOperator.email}
                                    </span>
                                    <Badge
                                        variant="outline"
                                        className={ROLE_BADGE_CLASSES[adminsOverview.currentOperator.role]}
                                    >
                                        {ROLE_LABELS[adminsOverview.currentOperator.role]}
                                    </Badge>
                                    <Badge
                                        variant="outline"
                                        className={
                                            isCurrentAal2
                                                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-200'
                                                : 'border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-200'
                                        }
                                    >
                                        MFA: {currentAal ? currentAal.toUpperCase() : 'UNKNOWN'}
                                    </Badge>
                                    {adminsOverview.currentOperator.isEnvAllowlisted && (
                                        <Badge variant="outline" className="border-teal-500/30 text-teal-700 dark:text-teal-200">
                                            Env Bootstrap
                                        </Badge>
                                    )}
                                </div>
                                <p className="text-xs text-muted-foreground">
                                    {isCurrentAal2
                                        ? 'Your session is verified at AAL2. Destructive actions (removing operators, retiring signing keys) are unlocked.'
                                        : 'Your session is not at AAL2. You can manage roles and mark keys retiring, but permanent deletion and irreversible key retirement require MFA (AAL2) verification.'}
                                </p>
                            </div>
                        </div>
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="w-full shrink-0 sm:w-auto"
                            disabled={isPending}
                            onClick={refreshAdmins}
                            aria-label="Refresh operator roster"
                        >
                            <RefreshCw className={`mr-2 h-3.5 w-3.5 ${isPending ? 'animate-spin' : ''}`} aria-hidden="true" />
                            Refresh
                        </Button>
                    </CardContent>
                </Card>

                {adminsError && (
                    <div
                        role="alert"
                        className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
                    >
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>{adminsError}</span>
                    </div>
                )}

                {!adminsOverview.tableAvailable && !adminsError && (
                    <div
                        role="alert"
                        className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-800 dark:text-amber-200"
                    >
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>
                            The <code>platform_admins</code> table is not available yet. Apply migration{' '}
                            <code>20261244_admin_panel_enhancements.sql</code> to enable DB-managed operator roles.
                        </span>
                    </div>
                )}

                {/* KPI summary row */}
                <div className="grid grid-cols-1 gap-3 min-[460px]:grid-cols-3 sm:gap-4">
                    <Card>
                        <CardHeader className="pb-2">
                            <CardDescription>Env Bootstrap Super Admins</CardDescription>
                            <CardTitle className="text-3xl tabular-nums">
                                {adminsOverview.envAdminCount}
                            </CardTitle>
                        </CardHeader>
                        <CardContent className="text-xs text-muted-foreground">
                            Count only — allowlist email addresses are never exposed to the browser.
                        </CardContent>
                    </Card>
                    <Card>
                        <CardHeader className="pb-2">
                            <CardDescription>DB-Managed Operators</CardDescription>
                            <CardTitle className="text-3xl tabular-nums">
                                {adminsOverview.admins.length}
                            </CardTitle>
                        </CardHeader>
                        <CardContent className="text-xs text-muted-foreground">
                            {adminsOverview.admins.filter((a) => a.isActive).length} active,{' '}
                            {adminsOverview.admins.filter((a) => !a.isActive).length} inactive
                        </CardContent>
                    </Card>
                    <Card>
                        <CardHeader className="pb-2">
                            <CardDescription>MFA (AAL2) Enforced</CardDescription>
                            <CardTitle className="text-3xl tabular-nums">
                                {activeMfaEnforcedCount}
                            </CardTitle>
                        </CardHeader>
                        <CardContent className="text-xs text-muted-foreground">
                            Active operators required to pass AAL2 on every admin request.
                        </CardContent>
                    </Card>
                </div>

                {/* Roster table */}
                <Card>
                    <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                            <CardTitle>Operator Roster</CardTitle>
                            <CardDescription>
                                Assign least-privilege roles and optional per-account AAL2 MFA gates.
                            </CardDescription>
                        </div>
                        <Button
                            type="button"
                            size="sm"
                            className="w-full shrink-0 sm:w-auto"
                            disabled={!adminsOverview.tableAvailable || isPending}
                            onClick={openCreateAdminDialog}
                        >
                            <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
                            Add Operator
                        </Button>
                    </CardHeader>
                    <CardContent>
                        {adminsOverview.admins.length === 0 ? (
                            <div className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
                                No DB-managed operators configured yet. Env-bootstrapped super admins retain full access.
                            </div>
                        ) : (
                            <>
                                <div className="space-y-3 md:hidden">
                                    {adminsOverview.admins.map((row) => (
                                        <div key={row.id} className="space-y-2.5 rounded-lg border border-border bg-muted/20 p-3.5 text-xs">
                                            <div className="flex items-start justify-between gap-2">
                                                <div className="min-w-0">
                                                    <div className="break-all font-medium text-foreground">
                                                        {row.email}
                                                        {row.email === adminsOverview.currentOperator.email && (
                                                            <span className="ml-1.5 text-muted-foreground">(you)</span>
                                                        )}
                                                    </div>
                                                    <div className="mt-1 flex flex-wrap gap-1.5">
                                                        <Badge variant="outline" className={ROLE_BADGE_CLASSES[row.role]}>
                                                            {ROLE_LABELS[row.role]}
                                                        </Badge>
                                                        <Badge
                                                            variant="outline"
                                                            className={
                                                                row.requireAal2
                                                                    ? 'border-emerald-500/30 bg-emerald-500/12 text-emerald-700 dark:text-emerald-200'
                                                                    : 'text-muted-foreground'
                                                            }
                                                        >
                                                            <Lock className="mr-1 h-3 w-3" aria-hidden="true" />
                                                            {row.requireAal2 ? 'AAL2 Required' : 'Optional'}
                                                        </Badge>
                                                        <Badge
                                                            variant="outline"
                                                            className={
                                                                row.isActive
                                                                    ? 'border-emerald-500/30 bg-emerald-500/12 text-emerald-700 dark:text-emerald-200'
                                                                    : 'border-slate-500/30 bg-slate-500/10 text-muted-foreground'
                                                            }
                                                        >
                                                            {row.isActive ? 'Active' : 'Inactive'}
                                                        </Badge>
                                                    </div>
                                                </div>
                                                <div className="flex shrink-0 items-center gap-1">
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        size="sm"
                                                        className="h-9 w-9 p-0"
                                                        disabled={isPending}
                                                        aria-label={`Edit operator ${row.email}`}
                                                        onClick={() => openEditAdminDialog(row)}
                                                    >
                                                        <Pencil className="h-4 w-4" aria-hidden="true" />
                                                    </Button>
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        size="sm"
                                                        className="h-9 w-9 p-0 text-destructive hover:text-destructive"
                                                        disabled={isPending}
                                                        aria-label={`Remove operator ${row.email}`}
                                                        onClick={() => setAdminToRemove(row)}
                                                    >
                                                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                                                    </Button>
                                                </div>
                                            </div>
                                            {row.notes && (
                                                <p className="break-words text-muted-foreground">{row.notes}</p>
                                            )}
                                            <div className="text-[11px] text-muted-foreground">
                                                Updated {formatDateTime(row.updatedAt)}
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
                                            <TableHead>MFA Gate</TableHead>
                                            <TableHead>Status</TableHead>
                                            <TableHead>Notes</TableHead>
                                            <TableHead>Updated</TableHead>
                                            <TableHead className="text-right">Actions</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {adminsOverview.admins.map((row) => (
                                            <TableRow key={row.id}>
                                                <TableCell className="font-medium whitespace-nowrap">
                                                    {row.email}
                                                    {row.email === adminsOverview.currentOperator.email && (
                                                        <span className="ml-2 text-xs text-muted-foreground">(you)</span>
                                                    )}
                                                </TableCell>
                                                <TableCell>
                                                    <Badge variant="outline" className={ROLE_BADGE_CLASSES[row.role]}>
                                                        {ROLE_LABELS[row.role]}
                                                    </Badge>
                                                </TableCell>
                                                <TableCell>
                                                    <Badge
                                                        variant="outline"
                                                        className={
                                                            row.requireAal2
                                                                ? 'border-emerald-500/30 bg-emerald-500/12 text-emerald-700 dark:text-emerald-200'
                                                                : 'text-muted-foreground'
                                                        }
                                                    >
                                                        <Lock className="mr-1 h-3 w-3" aria-hidden="true" />
                                                        {row.requireAal2 ? 'AAL2 Required' : 'Optional'}
                                                    </Badge>
                                                </TableCell>
                                                <TableCell>
                                                    <Badge
                                                        variant="outline"
                                                        className={
                                                            row.isActive
                                                                ? 'border-emerald-500/30 bg-emerald-500/12 text-emerald-700 dark:text-emerald-200'
                                                                : 'border-slate-500/30 bg-slate-500/10 text-muted-foreground'
                                                        }
                                                    >
                                                        {row.isActive ? 'Active' : 'Inactive'}
                                                    </Badge>
                                                </TableCell>
                                                <TableCell className="max-w-[200px] truncate text-xs text-muted-foreground" title={row.notes}>
                                                    {row.notes || '—'}
                                                </TableCell>
                                                <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                                                    {formatDateTime(row.updatedAt)}
                                                </TableCell>
                                                <TableCell className="text-right whitespace-nowrap">
                                                    <div className="inline-flex items-center gap-1">
                                                        <Button
                                                            type="button"
                                                            variant="ghost"
                                                            size="sm"
                                                            disabled={isPending}
                                                            aria-label={`Edit operator ${row.email}`}
                                                            onClick={() => openEditAdminDialog(row)}
                                                        >
                                                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                                                        </Button>
                                                        <Button
                                                            type="button"
                                                            variant="ghost"
                                                            size="sm"
                                                            disabled={isPending}
                                                            aria-label={`Remove operator ${row.email}`}
                                                            className="text-destructive hover:text-destructive"
                                                            onClick={() => setAdminToRemove(row)}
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

                {/* Role permissions summary */}
                <Card>
                    <CardHeader>
                        <CardTitle className="flex items-center gap-2 text-base">
                            <Shield className="h-4 w-4 shrink-0 text-teal-600 dark:text-teal-300" aria-hidden="true" />
                            RBAC Permission Summary
                        </CardTitle>
                        <CardDescription>
                            Env-bootstrapped allowlist operators always resolve to Super Admin for bootstrap recovery.
                        </CardDescription>
                    </CardHeader>
                    <CardContent>
                        <div className="space-y-3 md:hidden">
                            <div className="space-y-1.5 rounded-lg border border-border bg-muted/20 p-3">
                                <Badge variant="outline" className={ROLE_BADGE_CLASSES.super_admin}>
                                    Super Admin
                                </Badge>
                                <p className="text-xs text-muted-foreground">
                                    Full access including hospital offboarding, license revocation, governance/RBAC management, and ECDSA key rotation.
                                </p>
                            </div>
                            <div className="space-y-1.5 rounded-lg border border-border bg-muted/20 p-3">
                                <Badge variant="outline" className={ROLE_BADGE_CLASSES.billing_desk}>
                                    Billing Desk
                                </Badge>
                                <p className="text-xs text-muted-foreground">
                                    Overview, hospitals read, renewals, analytics, plans, coupons, UTR order approvals, manual license issuance, transfers, and GST tax invoices (no license revocation or hospital offboarding).
                                </p>
                            </div>
                            <div className="space-y-1.5 rounded-lg border border-border bg-muted/20 p-3">
                                <Badge variant="outline" className={ROLE_BADGE_CLASSES.support}>
                                    Support
                                </Badge>
                                <p className="text-xs text-muted-foreground">
                                    Read-only access to overview, hospitals, subscriptions &amp; licenses, GST tax invoices, renewals radar, and audit logs.
                                </p>
                            </div>
                        </div>
                        <div className="hidden overflow-x-auto md:block">
                            <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>Role</TableHead>
                                    <TableHead>Capabilities</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                <TableRow>
                                    <TableCell className="whitespace-nowrap">
                                        <Badge variant="outline" className={ROLE_BADGE_CLASSES.super_admin}>
                                            Super Admin
                                        </Badge>
                                    </TableCell>
                                    <TableCell className="whitespace-normal text-xs text-muted-foreground">
                                        Full access including hospital offboarding, license revocation, governance/RBAC management, and ECDSA key rotation.
                                    </TableCell>
                                </TableRow>
                                <TableRow>
                                    <TableCell className="whitespace-nowrap">
                                        <Badge variant="outline" className={ROLE_BADGE_CLASSES.billing_desk}>
                                            Billing Desk
                                        </Badge>
                                    </TableCell>
                                    <TableCell className="whitespace-normal text-xs text-muted-foreground">
                                        Overview, hospitals read, renewals, analytics, plans, coupons, UTR order approvals, manual license issuance, transfers, and GST tax invoices (no license revocation or hospital offboarding).
                                    </TableCell>
                                </TableRow>
                                <TableRow>
                                    <TableCell className="whitespace-nowrap">
                                        <Badge variant="outline" className={ROLE_BADGE_CLASSES.support}>
                                            Support
                                        </Badge>
                                    </TableCell>
                                    <TableCell className="whitespace-normal text-xs text-muted-foreground">
                                        Read-only access to overview, hospitals, subscriptions &amp; licenses, GST tax invoices, renewals radar, and audit logs.
                                    </TableCell>
                                </TableRow>
                            </TableBody>
                        </Table>
                        </div>
                    </CardContent>
                </Card>
            </TabsContent>

            {/* ==================== TAB 2: LICENSE KEY ROTATION ==================== */}
            <TabsContent value="keys" className="space-y-6">
                {/* Env key pair status banner */}
                <Card
                    className={
                        keysOverview.envKeyPairStatus.matches === true
                            ? 'border-emerald-500/30 bg-emerald-500/5'
                            : keysOverview.envKeyPairStatus.matches === false
                              ? 'border-destructive/40 bg-destructive/5'
                              : 'border-amber-500/35 bg-amber-500/5'
                    }
                >
                    <CardContent className="flex flex-col gap-3 pt-5 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex items-start gap-3">
                            {keysOverview.envKeyPairStatus.matches === true ? (
                                <CheckCircle2
                                    className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-300"
                                    aria-hidden="true"
                                />
                            ) : (
                                <AlertTriangle
                                    className={`mt-0.5 h-5 w-5 shrink-0 ${
                                        keysOverview.envKeyPairStatus.matches === false
                                            ? 'text-destructive'
                                            : 'text-amber-600 dark:text-amber-300'
                                    }`}
                                    aria-hidden="true"
                                />
                            )}
                            <div className="space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                    <span className="text-sm font-semibold text-foreground">
                                        Env Key ID:{' '}
                                        <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">
                                            {keysOverview.configuredEnvKeyId}
                                        </code>
                                    </span>
                                    <Badge
                                        variant="outline"
                                        className={
                                            keysOverview.envKeyPairStatus.matches === true
                                                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-200'
                                                : keysOverview.envKeyPairStatus.matches === false
                                                  ? 'border-destructive/40 bg-destructive/15 text-destructive'
                                                  : 'border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-200'
                                        }
                                    >
                                        {keysOverview.envKeyPairStatus.matches === true
                                            ? 'Env Key Pair Matched'
                                            : keysOverview.envKeyPairStatus.matches === false
                                              ? 'Env Key Pair Mismatch'
                                              : 'Env Key Pair Incomplete'}
                                    </Badge>
                                </div>
                                <p className="text-xs text-muted-foreground">
                                    Verification checks active &amp; retiring public keys in the DB keyring plus the env fallback key (unless explicitly marked retired in DB). Private key material is never returned to the browser.
                                </p>
                            </div>
                        </div>
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="w-full shrink-0 sm:w-auto"
                            disabled={isPending}
                            onClick={refreshKeys}
                            aria-label="Refresh license keyring"
                        >
                            <RefreshCw className={`mr-2 h-3.5 w-3.5 ${isPending ? 'animate-spin' : ''}`} aria-hidden="true" />
                            Refresh
                        </Button>
                    </CardContent>
                </Card>

                {keysError && (
                    <div
                        role="alert"
                        className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
                    >
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>{keysError}</span>
                    </div>
                )}

                {!keysOverview.tableAvailable && !keysError && (
                    <div
                        role="alert"
                        className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-800 dark:text-amber-200"
                    >
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>
                            The <code>license_signing_keys</code> table is not available yet. Apply migration{' '}
                            <code>20261244_admin_panel_enhancements.sql</code> to enable DB-managed key rotation.
                        </span>
                    </div>
                )}

                {/* Key status counts */}
                <div className="grid grid-cols-1 gap-3 min-[460px]:grid-cols-3 sm:gap-4">
                    <Card>
                        <CardHeader className="pb-2">
                            <CardDescription>Active Keys</CardDescription>
                            <CardTitle className="text-3xl tabular-nums">{activeKeysCount}</CardTitle>
                        </CardHeader>
                        <CardContent className="text-xs text-muted-foreground">
                            Accepted for offline ECDSA token verification.
                        </CardContent>
                    </Card>
                    <Card>
                        <CardHeader className="pb-2">
                            <CardDescription>Retiring Keys</CardDescription>
                            <CardTitle className="text-3xl tabular-nums">{retiringKeysCount}</CardTitle>
                        </CardHeader>
                        <CardContent className="text-xs text-muted-foreground">
                            Accepted during grace rollover while old licenses renew.
                        </CardContent>
                    </Card>
                    <Card>
                        <CardHeader className="pb-2">
                            <CardDescription>Retired Keys</CardDescription>
                            <CardTitle className="text-3xl tabular-nums">{retiredKeysCount}</CardTitle>
                        </CardHeader>
                        <CardContent className="text-xs text-muted-foreground">
                            Terminally blocked even if still present in env fallback.
                        </CardContent>
                    </Card>
                </div>

                {/* Keyring table */}
                <Card>
                    <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                            <CardTitle>Public Keyring Registry</CardTitle>
                            <CardDescription>
                                Status workflow: active → retiring → retired (retirement is permanent and requires AAL2 MFA).
                            </CardDescription>
                        </div>
                        <Button
                            type="button"
                            size="sm"
                            className="w-full shrink-0 sm:w-auto"
                            disabled={!keysOverview.tableAvailable || isPending}
                            onClick={openRegisterKeyDialog}
                        >
                            <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
                            Register Public Key
                        </Button>
                    </CardHeader>
                    <CardContent>
                        {keysOverview.keys.length === 0 ? (
                            <div className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
                                No public keys registered in the DB yet. Verification currently falls back to the environment public key.
                            </div>
                        ) : (
                            <>
                                <div className="space-y-3 md:hidden">
                                    {keysOverview.keys.map((keyRow) => (
                                        <div key={keyRow.keyId} className="space-y-2.5 rounded-lg border border-border bg-muted/20 p-3.5 text-xs">
                                            <div className="flex items-start justify-between gap-2">
                                                <div className="min-w-0">
                                                    <div className="break-all font-mono text-xs font-semibold text-foreground">
                                                        {keyRow.keyId}
                                                    </div>
                                                    <div className="text-muted-foreground">{keyRow.label || '—'}</div>
                                                </div>
                                                <Badge
                                                    variant="outline"
                                                    className={`shrink-0 ${KEY_STATUS_BADGE_CLASSES[keyRow.status]}`}
                                                >
                                                    {keyRow.status}
                                                </Badge>
                                            </div>
                                            {(keyRow.isCurrentlyEnvSigningKey || keyRow.isEnvFallbackKey) && (
                                                <div className="flex flex-wrap gap-1">
                                                    {keyRow.isCurrentlyEnvSigningKey && (
                                                        <Badge
                                                            variant="outline"
                                                            className="border-teal-500/40 bg-teal-500/12 text-[11px] text-teal-700 dark:text-teal-200"
                                                        >
                                                            Active Env Signing Key
                                                        </Badge>
                                                    )}
                                                    {keyRow.isEnvFallbackKey && (
                                                        <Badge
                                                            variant="outline"
                                                            className="border-blue-500/30 bg-blue-500/10 text-[11px] text-blue-700 dark:text-blue-200"
                                                        >
                                                            Env Fallback Key
                                                        </Badge>
                                                    )}
                                                </div>
                                            )}
                                            <div className="flex items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
                                                <span title={keyRow.fingerprintSha256}>
                                                    {formatFingerprintShort(keyRow.fingerprintSha256)}
                                                </span>
                                                {keyRow.fingerprintSha256 && (
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        size="sm"
                                                        className="h-7 w-7 p-0"
                                                        aria-label={`Copy fingerprint for ${keyRow.keyId}`}
                                                        onClick={() =>
                                                            handleCopyFingerprint(
                                                                keyRow.keyId,
                                                                keyRow.fingerprintSha256,
                                                            )
                                                        }
                                                    >
                                                        {copiedKeyId === keyRow.keyId ? (
                                                            <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                                                        ) : (
                                                            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                                                        )}
                                                    </Button>
                                                )}
                                            </div>
                                            <div className="text-[11px] text-muted-foreground">
                                                <div>{formatDateTime(keyRow.createdAt)}</div>
                                                {keyRow.retiredAt && (
                                                    <div className="text-rose-600 dark:text-rose-300">
                                                        Retired: {formatDateTime(keyRow.retiredAt)}
                                                    </div>
                                                )}
                                            </div>
                                            <div className="flex flex-wrap gap-2 pt-1">
                                                {keyRow.status === 'active' && (
                                                    <Button
                                                        type="button"
                                                        variant="outline"
                                                        size="sm"
                                                        className="w-full"
                                                        disabled={isPending}
                                                        onClick={() =>
                                                            handleKeyStatusChange(keyRow.keyId, 'retiring')
                                                        }
                                                    >
                                                        Mark Retiring
                                                    </Button>
                                                )}
                                                {keyRow.status === 'retiring' && (
                                                    <>
                                                        <Button
                                                            type="button"
                                                            variant="outline"
                                                            size="sm"
                                                            className="flex-1"
                                                            disabled={isPending}
                                                            onClick={() =>
                                                                handleKeyStatusChange(keyRow.keyId, 'active')
                                                            }
                                                        >
                                                            Restore Active
                                                        </Button>
                                                        <Button
                                                            type="button"
                                                            variant="destructive"
                                                            size="sm"
                                                            className="flex-1"
                                                            disabled={isPending}
                                                            onClick={() => setKeyToRetire(keyRow)}
                                                        >
                                                            Retire Key
                                                        </Button>
                                                    </>
                                                )}
                                                {keyRow.status === 'retired' && (
                                                    <span className="text-xs text-muted-foreground">Terminal</span>
                                                )}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                                <div className="hidden overflow-x-auto md:block">
                                    <Table>
                                        <TableHeader>
                                            <TableRow>
                                                <TableHead>Key ID</TableHead>
                                                <TableHead>Label &amp; Env Match</TableHead>
                                            <TableHead>Status</TableHead>
                                            <TableHead>SHA-256 Fingerprint</TableHead>
                                            <TableHead>Created / Retired</TableHead>
                                            <TableHead className="text-right">Workflow Actions</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {keysOverview.keys.map((keyRow) => (
                                            <TableRow key={keyRow.keyId}>
                                                <TableCell className="whitespace-nowrap font-mono text-xs font-semibold">
                                                    {keyRow.keyId}
                                                </TableCell>
                                                <TableCell>
                                                    <div className="flex flex-col gap-1">
                                                        <span className="text-sm">{keyRow.label || '—'}</span>
                                                        <div className="flex flex-wrap gap-1">
                                                            {keyRow.isCurrentlyEnvSigningKey && (
                                                                <Badge
                                                                    variant="outline"
                                                                    className="border-teal-500/40 bg-teal-500/12 text-[11px] text-teal-700 dark:text-teal-200"
                                                                >
                                                                    Active Env Signing Key
                                                                </Badge>
                                                            )}
                                                            {keyRow.isEnvFallbackKey && (
                                                                <Badge
                                                                    variant="outline"
                                                                    className="border-blue-500/30 bg-blue-500/10 text-[11px] text-blue-700 dark:text-blue-200"
                                                                >
                                                                    Env Fallback Key
                                                                </Badge>
                                                            )}
                                                        </div>
                                                    </div>
                                                </TableCell>
                                                <TableCell>
                                                    <Badge
                                                        variant="outline"
                                                        className={KEY_STATUS_BADGE_CLASSES[keyRow.status]}
                                                    >
                                                        {keyRow.status}
                                                    </Badge>
                                                </TableCell>
                                                <TableCell className="whitespace-nowrap">
                                                    <div className="inline-flex items-center gap-1.5 font-mono text-xs text-muted-foreground">
                                                        <span title={keyRow.fingerprintSha256}>
                                                            {formatFingerprintShort(keyRow.fingerprintSha256)}
                                                        </span>
                                                        {keyRow.fingerprintSha256 && (
                                                            <Button
                                                                type="button"
                                                                variant="ghost"
                                                                size="sm"
                                                                className="h-6 w-6 p-0"
                                                                aria-label={`Copy fingerprint for ${keyRow.keyId}`}
                                                                onClick={() =>
                                                                    handleCopyFingerprint(
                                                                        keyRow.keyId,
                                                                        keyRow.fingerprintSha256,
                                                                    )
                                                                }
                                                            >
                                                                {copiedKeyId === keyRow.keyId ? (
                                                                    <Check className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                                                                ) : (
                                                                    <Copy className="h-3 w-3" aria-hidden="true" />
                                                                )}
                                                            </Button>
                                                        )}
                                                    </div>
                                                </TableCell>
                                                <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                                                    <div>{formatDateTime(keyRow.createdAt)}</div>
                                                    {keyRow.retiredAt && (
                                                        <div className="text-rose-600 dark:text-rose-300">
                                                            Retired: {formatDateTime(keyRow.retiredAt)}
                                                        </div>
                                                    )}
                                                </TableCell>
                                                <TableCell className="text-right whitespace-nowrap">
                                                    {keyRow.status === 'active' && (
                                                        <Button
                                                            type="button"
                                                            variant="outline"
                                                            size="sm"
                                                            disabled={isPending}
                                                            onClick={() =>
                                                                handleKeyStatusChange(keyRow.keyId, 'retiring')
                                                            }
                                                        >
                                                            Mark Retiring
                                                        </Button>
                                                    )}
                                                    {keyRow.status === 'retiring' && (
                                                        <div className="inline-flex items-center gap-2">
                                                            <Button
                                                                type="button"
                                                                variant="outline"
                                                                size="sm"
                                                                disabled={isPending}
                                                                onClick={() =>
                                                                    handleKeyStatusChange(keyRow.keyId, 'active')
                                                                }
                                                            >
                                                                Restore Active
                                                            </Button>
                                                            <Button
                                                                type="button"
                                                                variant="destructive"
                                                                size="sm"
                                                                disabled={isPending}
                                                                onClick={() => setKeyToRetire(keyRow)}
                                                            >
                                                                Retire Key
                                                            </Button>
                                                        </div>
                                                    )}
                                                    {keyRow.status === 'retired' && (
                                                        <span className="text-xs text-muted-foreground">
                                                            Terminal
                                                        </span>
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

                {/* Copyable rollover checklist */}
                <Card>
                    <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                            <CardTitle className="text-base">Zero-Downtime Key Rollover Checklist</CardTitle>
                            <CardDescription>
                                Follow this sequence when rotating ECDSA P-256 signing keys across deployments.
                            </CardDescription>
                        </div>
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="w-full shrink-0 sm:w-auto"
                            onClick={handleCopyChecklist}
                        >
                            {copiedChecklist ? (
                                <Check className="mr-2 h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                            ) : (
                                <Copy className="mr-2 h-3.5 w-3.5" aria-hidden="true" />
                            )}
                            {copiedChecklist ? 'Copied' : 'Copy Checklist'}
                        </Button>
                    </CardHeader>
                    <CardContent>
                        <pre className="overflow-x-auto whitespace-pre-wrap break-words rounded-lg border bg-muted/40 p-3 font-mono text-[11px] leading-relaxed text-foreground sm:p-4 sm:text-xs">
                            {ROLLOVER_CHECKLIST}
                        </pre>
                    </CardContent>
                </Card>
            </TabsContent>

            {/* ==================== DIALOG: ADD / EDIT OPERATOR ==================== */}
            <Dialog open={adminDialogOpen} onOpenChange={setAdminDialogOpen}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle>
                            {editingAdminId ? 'Edit Platform Operator' : 'Add Platform Operator'}
                        </DialogTitle>
                        <DialogDescription>
                            Operators must have a confirmed Supabase Auth email before accessing the admin console.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-4 py-2">
                        {adminFormError && (
                            <div
                                role="alert"
                                className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                            >
                                {adminFormError}
                            </div>
                        )}
                        <div className="space-y-1.5">
                            <Label htmlFor="admin-email">Email Address</Label>
                            <Input
                                id="admin-email"
                                type="email"
                                value={adminEmail}
                                onChange={(e) => setAdminEmail(e.target.value)}
                                placeholder="operator@clinicdomain.com"
                                autoComplete="off"
                            />
                        </div>
                        <div className="space-y-1.5">
                            <Label htmlFor="admin-role">Role</Label>
                            <Select
                                value={adminRole}
                                onValueChange={(value) => setAdminRole(value as PlatformAdminRole)}
                            >
                                <SelectTrigger id="admin-role" aria-label="Operator role">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="super_admin">Super Admin</SelectItem>
                                    <SelectItem value="billing_desk">Billing Desk</SelectItem>
                                    <SelectItem value="support">Support</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                        <div className="flex items-center justify-between rounded-lg border p-3">
                            <div className="space-y-0.5 pr-3">
                                <Label htmlFor="admin-aal2" className="text-sm font-medium">
                                    Require MFA (AAL2)
                                </Label>
                                <p className="text-xs text-muted-foreground">
                                    Blocks console access unless session completed MFA.
                                </p>
                            </div>
                            <Switch
                                id="admin-aal2"
                                checked={adminRequireAal2}
                                onCheckedChange={setAdminRequireAal2}
                            />
                        </div>
                        <div className="flex items-center justify-between rounded-lg border p-3">
                            <div className="space-y-0.5 pr-3">
                                <Label htmlFor="admin-active" className="text-sm font-medium">
                                    Active Account
                                </Label>
                                <p className="text-xs text-muted-foreground">
                                    Deactivate to revoke DB access without deleting history.
                                </p>
                            </div>
                            <Switch
                                id="admin-active"
                                checked={adminIsActive}
                                onCheckedChange={setAdminIsActive}
                            />
                        </div>
                        <div className="space-y-1.5">
                            <Label htmlFor="admin-notes">Notes (optional)</Label>
                            <Textarea
                                id="admin-notes"
                                value={adminNotes}
                                onChange={(e) => setAdminNotes(e.target.value)}
                                rows={2}
                                placeholder="Team or responsibility note..."
                            />
                        </div>
                    </div>
                    <DialogFooter>
                        <Button
                            type="button"
                            variant="outline"
                            disabled={isPending}
                            onClick={() => setAdminDialogOpen(false)}
                        >
                            Cancel
                        </Button>
                        <Button type="button" disabled={isPending} onClick={handleSaveAdmin}>
                            {isPending ? 'Saving...' : 'Save Operator'}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* ==================== DIALOG: REGISTER PUBLIC KEY ==================== */}
            <Dialog open={keyDialogOpen} onOpenChange={setKeyDialogOpen}>
                <DialogContent className="sm:max-w-lg">
                    <DialogHeader>
                        <DialogTitle>Register ECDSA P-256 Public Key</DialogTitle>
                        <DialogDescription>
                            Paste only a PEM-encoded SPKI public key (prime256v1). Private keys are strictly rejected.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-4 py-2">
                        {keyFormError && (
                            <div
                                role="alert"
                                className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                            >
                                {keyFormError}
                            </div>
                        )}
                        <div className="grid gap-4 sm:grid-cols-2">
                            <div className="space-y-1.5">
                                <Label htmlFor="key-id">Key ID</Label>
                                <Input
                                    id="key-id"
                                    value={keyIdInput}
                                    onChange={(e) => setKeyIdInput(e.target.value)}
                                    placeholder="dpro-key-2"
                                    className="font-mono text-xs"
                                    autoComplete="off"
                                />
                            </div>
                            <div className="space-y-1.5">
                                <Label htmlFor="key-status">Initial Status</Label>
                                <Select
                                    value={keyStatusInput}
                                    onValueChange={(value) =>
                                        setKeyStatusInput(value as 'active' | 'retiring')
                                    }
                                >
                                    <SelectTrigger id="key-status" aria-label="Initial key status">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="active">Active</SelectItem>
                                        <SelectItem value="retiring">Retiring</SelectItem>
                                    </SelectContent>
                                </Select>
                            </div>
                        </div>
                        <div className="space-y-1.5">
                            <Label htmlFor="key-label">Label (optional)</Label>
                            <Input
                                id="key-label"
                                value={keyLabelInput}
                                onChange={(e) => setKeyLabelInput(e.target.value)}
                                placeholder="2027 annual rotation key"
                            />
                        </div>
                        <div className="space-y-1.5">
                            <Label htmlFor="key-pem">SPKI Public Key PEM</Label>
                            <Textarea
                                id="key-pem"
                                value={keyPemInput}
                                onChange={(e) => setKeyPemInput(e.target.value)}
                                rows={6}
                                placeholder={'-----BEGIN PUBLIC KEY-----\n...\n-----END PUBLIC KEY-----'}
                                className="font-mono text-xs"
                                spellCheck={false}
                            />
                        </div>
                    </div>
                    <DialogFooter>
                        <Button
                            type="button"
                            variant="outline"
                            disabled={isPending}
                            onClick={() => setKeyDialogOpen(false)}
                        >
                            Cancel
                        </Button>
                        <Button type="button" disabled={isPending} onClick={handleRegisterKey}>
                            {isPending ? 'Validating & Saving...' : 'Register Key'}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* ==================== ALERT: REMOVE OPERATOR ==================== */}
            <AlertDialog
                open={Boolean(adminToRemove)}
                onOpenChange={(open) => {
                    if (!open) setAdminToRemove(null)
                }}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Remove platform operator?</AlertDialogTitle>
                        <AlertDialogDescription>
                            This permanently deletes the DB role row for{' '}
                            <strong>{adminToRemove?.email}</strong>. You can deactivate them instead to preserve
                            audit context. Permanent removal requires MFA (AAL2) step-up verification.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={isPending}>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            disabled={isPending}
                            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                            onClick={handleConfirmRemoveAdmin}
                        >
                            Remove Operator
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>

            {/* ==================== ALERT: RETIRE SIGNING KEY ==================== */}
            <AlertDialog
                open={Boolean(keyToRetire)}
                onOpenChange={(open) => {
                    if (!open) setKeyToRetire(null)
                }}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Permanently retire key {keyToRetire?.keyId}?</AlertDialogTitle>
                        <AlertDialogDescription>
                            Retiring a signing key is terminal and cannot be undone. Tokens signed with{' '}
                            <strong>{keyToRetire?.keyId}</strong> will immediately fail verification even if
                            the environment fallback still references it. This action requires MFA (AAL2)
                            step-up verification.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={isPending}>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            disabled={isPending}
                            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                            onClick={handleConfirmRetireKey}
                        >
                            Retire Key
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </Tabs>
    )
}
