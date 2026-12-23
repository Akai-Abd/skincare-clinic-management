"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { format, isValid, parseISO } from "date-fns"
import { toast } from "sonner"
import { Loader2, Minus, PackagePlus, Plus, UserPlus } from "lucide-react"
import {
    assignPatientPackage,
    consumePatientPackageSession,
    createPackage,
    type PackageRecord,
    type PatientPackageRecord,
} from "@/actions/revenue-ops"
import { PatientCombobox } from "@/components/patients/PatientCombobox"
import { formatCurrency } from "@/lib/utils"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select"
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"

interface PackagesPanelProps {
    packages: PackageRecord[]
    patientPackages: PatientPackageRecord[]
    currency: string
    locale: string
    canWriteBilling: boolean
    canManageCatalog: boolean
    catalogLoadError?: string | null
    assignmentsLoadError?: string | null
}

function formatDate(value: string | null | undefined): string {
    if (!value) return "No expiry"
    const parsed = parseISO(value)
    if (!isValid(parsed)) {
        const fallback = new Date(value)
        return isValid(fallback) ? format(fallback, "dd MMM yyyy") : "—"
    }
    return format(parsed, "dd MMM yyyy")
}

export function PackagesPanel({
    packages,
    patientPackages,
    currency,
    locale,
    canWriteBilling,
    canManageCatalog,
    catalogLoadError,
    assignmentsLoadError,
}: PackagesPanelProps) {
    const router = useRouter()
    const [createOpen, setCreateOpen] = useState(false)
    const [assignOpen, setAssignOpen] = useState(false)
    const [savingCreate, setSavingCreate] = useState(false)
    const [savingAssign, setSavingAssign] = useState(false)
    const [updatingId, setUpdatingId] = useState<string | null>(null)

    // Create package form state
    const [name, setName] = useState("")
    const [description, setDescription] = useState("")
    const [totalSessions, setTotalSessions] = useState("5")
    const [price, setPrice] = useState("")
    const [validityDays, setValidityDays] = useState("365")

    // Assign package form state
    const [patientId, setPatientId] = useState("")
    const [selectedPackageId, setSelectedPackageId] = useState("")
    const [amountPaid, setAmountPaid] = useState("0")

    const activePackages = packages.filter((pkg) => pkg.is_active)

    function openCreateDialog() {
        setName("")
        setDescription("")
        setTotalSessions("5")
        setPrice("")
        setValidityDays("365")
        setCreateOpen(true)
    }

    function openAssignDialog() {
        const first = activePackages[0]
        setPatientId("")
        setSelectedPackageId(first?.id ?? "")
        setAmountPaid(first ? String(first.price) : "0")
        setAssignOpen(true)
    }

    function handleSelectPackage(pkgId: string) {
        setSelectedPackageId(pkgId)
        const pkg = activePackages.find((item) => item.id === pkgId)
        if (pkg) {
            setAmountPaid(String(pkg.price))
        }
    }

    async function handleCreatePackage(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault()
        const sessions = Number(totalSessions)
        const numericPrice = Number(price)
        const validity = validityDays.trim() ? Number(validityDays) : null

        if (!Number.isInteger(sessions) || sessions < 1 || sessions > 1000) {
            toast.error("Total sessions must be an integer between 1 and 1000")
            return
        }
        if (!Number.isFinite(numericPrice) || numericPrice <= 0) {
            toast.error("Package price must be greater than zero")
            return
        }
        if (validity !== null && (!Number.isInteger(validity) || validity < 1 || validity > 3650)) {
            toast.error("Validity days must be an integer between 1 and 3650")
            return
        }

        setSavingCreate(true)
        try {
            const res = await createPackage({
                name: name.trim(),
                description: description.trim() || null,
                total_sessions: sessions,
                price: numericPrice,
                validity_days: validity,
            })
            if (!res.success) {
                toast.error(res.error || "Failed to create package")
                return
            }
            toast.success("Package created")
            setCreateOpen(false)
            router.refresh()
        } catch {
            toast.error("Failed to create package")
        } finally {
            setSavingCreate(false)
        }
    }

    async function handleAssignPackage(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault()
        const numericPaid = Number(amountPaid)
        if (!patientId) {
            toast.error("Please select a patient")
            return
        }
        if (!selectedPackageId) {
            toast.error("Please select a package")
            return
        }
        if (!Number.isFinite(numericPaid) || numericPaid < 0) {
            toast.error("Amount paid must be zero or greater")
            return
        }

        setSavingAssign(true)
        try {
            const res = await assignPatientPackage({
                patient_id: patientId,
                package_id: selectedPackageId,
                amount_paid: numericPaid,
            })
            if (!res.success) {
                toast.error(res.error || "Failed to assign package")
                return
            }
            toast.success("Package assigned to patient")
            setAssignOpen(false)
            router.refresh()
        } catch {
            toast.error("Failed to assign package")
        } finally {
            setSavingAssign(false)
        }
    }

    async function handleSessionDelta(patientPackageId: string, delta: 1 | -1) {
        setUpdatingId(patientPackageId)
        try {
            const res = await consumePatientPackageSession({
                patient_package_id: patientPackageId,
                delta,
            })
            if (!res.success) {
                toast.error(res.error || "Failed to update session count")
                return
            }
            toast.success(delta === 1 ? "Session marked used" : "Session restored")
            router.refresh()
        } catch {
            toast.error("Failed to update session count")
        } finally {
            setUpdatingId(null)
        }
    }

    return (
        <div className="space-y-4">
            <Card>
                <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                        <CardTitle>Package Catalog</CardTitle>
                        <CardDescription>
                            Multi-session treatment bundles offered by your hospital.
                        </CardDescription>
                    </div>
                    {canManageCatalog && (
                        <Button
                            type="button"
                            size="sm"
                            className="w-full sm:w-auto"
                            onClick={openCreateDialog}
                        >
                            <PackagePlus className="mr-2 h-4 w-4" />
                            New Package
                        </Button>
                    )}
                </CardHeader>
                <CardContent className="space-y-4">
                    {catalogLoadError && (
                        <div
                            role="alert"
                            className="rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
                        >
                            {catalogLoadError}
                        </div>
                    )}
                    {catalogLoadError ? (
                        <p className="py-8 text-center text-sm text-destructive">
                            Unable to display package catalog. Please refresh the page.
                        </p>
                    ) : packages.length === 0 ? (
                        <p className="py-8 text-center text-sm text-muted-foreground">
                            No treatment packages created yet.
                        </p>
                    ) : (
                        <>
                            <div className="space-y-2.5 md:hidden">
                                {packages.map((pkg) => (
                                    <div key={pkg.id} className="space-y-2 rounded-lg border border-border bg-muted/20 p-3 text-xs">
                                        <div className="flex items-start justify-between gap-2">
                                            <div className="min-w-0">
                                                <div className="break-words text-sm font-medium text-foreground">{pkg.name}</div>
                                                {pkg.description && (
                                                    <div className="break-words text-muted-foreground">{pkg.description}</div>
                                                )}
                                            </div>
                                            <Badge variant={pkg.is_active ? "default" : "secondary"} className="shrink-0">
                                                {pkg.is_active ? "Active" : "Inactive"}
                                            </Badge>
                                        </div>
                                        <div className="grid grid-cols-3 gap-2 tabular-nums">
                                            <div>
                                                <div className="text-[11px] text-muted-foreground">Sessions</div>
                                                <div className="font-medium text-foreground">{pkg.total_sessions}</div>
                                            </div>
                                            <div>
                                                <div className="text-[11px] text-muted-foreground">Price</div>
                                                <div className="font-medium text-foreground">
                                                    {formatCurrency(Number(pkg.price) || 0, currency, locale)}
                                                </div>
                                            </div>
                                            <div className="text-right">
                                                <div className="text-[11px] text-muted-foreground">Validity</div>
                                                <div className="text-foreground">
                                                    {pkg.validity_days ? `${pkg.validity_days}d` : "No expiry"}
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                ))}
                            </div>
                            <div className="hidden overflow-x-auto rounded-md border md:block">
                                <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>Name</TableHead>
                                        <TableHead>Sessions</TableHead>
                                        <TableHead>Price</TableHead>
                                        <TableHead>Validity</TableHead>
                                        <TableHead>Status</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {packages.map((pkg) => (
                                        <TableRow key={pkg.id}>
                                            <TableCell>
                                                <div className="font-medium">{pkg.name}</div>
                                                {pkg.description && (
                                                    <div className="text-xs text-muted-foreground">
                                                        {pkg.description}
                                                    </div>
                                                )}
                                            </TableCell>
                                            <TableCell>{pkg.total_sessions}</TableCell>
                                            <TableCell className="whitespace-nowrap">
                                                {formatCurrency(
                                                    Number(pkg.price) || 0,
                                                    currency,
                                                    locale
                                                )}
                                            </TableCell>
                                            <TableCell>
                                                {pkg.validity_days
                                                    ? `${pkg.validity_days} days`
                                                    : "No expiry"}
                                            </TableCell>
                                            <TableCell>
                                                <Badge
                                                    variant={pkg.is_active ? "default" : "secondary"}
                                                >
                                                    {pkg.is_active ? "Active" : "Inactive"}
                                                </Badge>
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
                <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                        <CardTitle>Assigned Patient Packages</CardTitle>
                        <CardDescription>
                            Track remaining sessions and expiry for enrolled patients.
                        </CardDescription>
                    </div>
                    {canWriteBilling && (
                        <Button
                            type="button"
                            size="sm"
                            className="w-full sm:w-auto"
                            disabled={
                                activePackages.length === 0 ||
                                Boolean(catalogLoadError) ||
                                Boolean(assignmentsLoadError)
                            }
                            onClick={openAssignDialog}
                        >
                            <UserPlus className="mr-2 h-4 w-4" />
                            Assign Package
                        </Button>
                    )}
                </CardHeader>
                <CardContent className="space-y-4">
                    {assignmentsLoadError && (
                        <div
                            role="alert"
                            className="rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
                        >
                            {assignmentsLoadError}
                        </div>
                    )}
                    {assignmentsLoadError ? (
                        <div className="rounded-md border px-4 py-8 text-center text-sm text-destructive">
                            Unable to display assigned packages. Please refresh the page.
                        </div>
                    ) : patientPackages.length === 0 ? (
                        <div className="rounded-md border px-4 py-8 text-center text-sm text-muted-foreground">
                            No packages assigned to patients yet.
                        </div>
                    ) : (
                        <>
                            <div className="space-y-3 md:hidden">
                                {patientPackages.map((item) => {
                                    const remaining = Math.max(0, item.sessions_total - item.sessions_used)
                                    const isBusy = updatingId === item.id
                                    return (
                                        <div key={item.id} className="space-y-2.5 rounded-lg border border-border bg-muted/20 p-3.5 text-xs">
                                            <div className="flex items-start justify-between gap-2">
                                                <div className="min-w-0">
                                                    <div className="break-words text-sm font-medium text-foreground">
                                                        {item.patient?.full_name || "Unknown Patient"}
                                                    </div>
                                                    <div className="break-words text-muted-foreground">
                                                        {item.package?.name || "Package"}
                                                    </div>
                                                </div>
                                                <Badge
                                                    className="shrink-0"
                                                    variant={
                                                        item.status === "completed"
                                                            ? "default"
                                                            : item.status === "active"
                                                              ? "secondary"
                                                              : "outline"
                                                    }
                                                >
                                                    {item.status}
                                                </Badge>
                                            </div>
                                            <div className="grid grid-cols-3 gap-2 tabular-nums">
                                                <div>
                                                    <div className="text-[11px] text-muted-foreground">Sessions</div>
                                                    <div className="font-medium text-foreground">
                                                        {item.sessions_used}/{item.sessions_total} ({remaining})
                                                    </div>
                                                </div>
                                                <div>
                                                    <div className="text-[11px] text-muted-foreground">Paid</div>
                                                    <div className="font-medium text-foreground">
                                                        {formatCurrency(Number(item.amount_paid) || 0, currency, locale)}
                                                    </div>
                                                </div>
                                                <div className="text-right">
                                                    <div className="text-[11px] text-muted-foreground">Expires</div>
                                                    <div className="text-foreground">{formatDate(item.expires_at)}</div>
                                                </div>
                                            </div>
                                            {canWriteBilling && item.status === "active" && (
                                                <div className="flex gap-2 pt-1">
                                                    <Button
                                                        type="button"
                                                        variant="outline"
                                                        size="sm"
                                                        className="flex-1"
                                                        aria-label="Restore 1 session"
                                                        disabled={isBusy || item.sessions_used <= 0}
                                                        onClick={() => handleSessionDelta(item.id, -1)}
                                                    >
                                                        <Minus className="mr-1 h-3.5 w-3.5" />
                                                        Restore 1
                                                    </Button>
                                                    <Button
                                                        type="button"
                                                        size="sm"
                                                        className="flex-1"
                                                        disabled={isBusy || remaining <= 0}
                                                        onClick={() => handleSessionDelta(item.id, 1)}
                                                    >
                                                        {isBusy ? (
                                                            <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                                                        ) : (
                                                            <Plus className="mr-1 h-3.5 w-3.5" />
                                                        )}
                                                        Use 1
                                                    </Button>
                                                </div>
                                            )}
                                        </div>
                                    )
                                })}
                            </div>
                            <div className="hidden overflow-x-auto rounded-md border md:block">
                                <Table>
                                    <TableHeader>
                                        <TableRow>
                                            <TableHead>Patient</TableHead>
                                            <TableHead>Package</TableHead>
                                            <TableHead>Sessions</TableHead>
                                            <TableHead>Paid</TableHead>
                                            <TableHead>Expires</TableHead>
                                            <TableHead>Status</TableHead>
                                            {canWriteBilling && (
                                                <TableHead className="text-right">Actions</TableHead>
                                            )}
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {patientPackages.map((item) => {
                                        const remaining = Math.max(
                                            0,
                                            item.sessions_total - item.sessions_used
                                        )
                                        const isBusy = updatingId === item.id
                                        return (
                                            <TableRow key={item.id}>
                                                <TableCell className="font-medium">
                                                    {item.patient?.full_name || "Unknown Patient"}
                                                </TableCell>
                                                <TableCell>
                                                    {item.package?.name || "Package"}
                                                </TableCell>
                                                <TableCell className="whitespace-nowrap">
                                                    {item.sessions_used} / {item.sessions_total}{" "}
                                                    <span className="text-xs text-muted-foreground">
                                                        ({remaining} left)
                                                    </span>
                                                </TableCell>
                                                <TableCell className="whitespace-nowrap">
                                                    {formatCurrency(
                                                        Number(item.amount_paid) || 0,
                                                        currency,
                                                        locale
                                                    )}
                                                </TableCell>
                                                <TableCell className="whitespace-nowrap">
                                                    {formatDate(item.expires_at)}
                                                </TableCell>
                                                <TableCell>
                                                    <Badge
                                                        variant={
                                                            item.status === "completed"
                                                                ? "default"
                                                                : item.status === "active"
                                                                  ? "secondary"
                                                                  : "outline"
                                                        }
                                                    >
                                                        {item.status}
                                                    </Badge>
                                                </TableCell>
                                                {canWriteBilling && (
                                                    <TableCell className="text-right">
                                                        {item.status === "active" ? (
                                                            <div className="flex justify-end gap-1.5">
                                                                <Button
                                                                    type="button"
                                                                    variant="outline"
                                                                    size="icon"
                                                                    aria-label="Restore 1 session"
                                                                    disabled={
                                                                        isBusy ||
                                                                        item.sessions_used <= 0
                                                                    }
                                                                    onClick={() =>
                                                                        handleSessionDelta(
                                                                            item.id,
                                                                            -1
                                                                        )
                                                                    }
                                                                >
                                                                    <Minus className="h-3.5 w-3.5" />
                                                                </Button>
                                                                <Button
                                                                    type="button"
                                                                    size="sm"
                                                                    disabled={
                                                                        isBusy || remaining <= 0
                                                                    }
                                                                    onClick={() =>
                                                                        handleSessionDelta(
                                                                            item.id,
                                                                            1
                                                                        )
                                                                    }
                                                                >
                                                                    {isBusy ? (
                                                                        <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                                                                    ) : (
                                                                        <Plus className="mr-1 h-3.5 w-3.5" />
                                                                    )}
                                                                    Use 1
                                                                </Button>
                                                            </div>
                                                        ) : (
                                                            <span className="text-xs text-muted-foreground">
                                                                —
                                                            </span>
                                                        )}
                                                    </TableCell>
                                                )}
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

            {canManageCatalog && (
                <Dialog open={createOpen} onOpenChange={setCreateOpen}>
                    <DialogContent>
                        <DialogHeader>
                            <DialogTitle>Create Treatment Package</DialogTitle>
                            <DialogDescription>
                                Define a reusable multi-session package for your hospital catalog.
                            </DialogDescription>
                        </DialogHeader>
                        <form onSubmit={handleCreatePackage} className="space-y-4">
                            <div className="space-y-2">
                                <Label htmlFor="pkg-name">Package Name</Label>
                                <Input
                                    id="pkg-name"
                                    value={name}
                                    onChange={(e) => setName(e.target.value)}
                                    maxLength={160}
                                    placeholder="e.g. Physiotherapy 10-Session Pack"
                                    required
                                />
                            </div>
                            <div className="space-y-2">
                                <Label htmlFor="pkg-description">Description (optional)</Label>
                                <Textarea
                                    id="pkg-description"
                                    value={description}
                                    onChange={(e) => setDescription(e.target.value)}
                                    maxLength={1000}
                                    rows={2}
                                />
                            </div>
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                                <div className="space-y-2">
                                    <Label htmlFor="pkg-sessions">Sessions</Label>
                                    <Input
                                        id="pkg-sessions"
                                        type="number"
                                        min="1"
                                        max="1000"
                                        step="1"
                                        value={totalSessions}
                                        onChange={(e) => setTotalSessions(e.target.value)}
                                        required
                                    />
                                </div>
                                <div className="space-y-2">
                                    <Label htmlFor="pkg-price">Price</Label>
                                    <Input
                                        id="pkg-price"
                                        type="number"
                                        inputMode="decimal"
                                        min="0.01"
                                        step="0.01"
                                        value={price}
                                        onChange={(e) => setPrice(e.target.value)}
                                        required
                                    />
                                </div>
                                <div className="space-y-2">
                                    <Label htmlFor="pkg-validity">Validity (days)</Label>
                                    <Input
                                        id="pkg-validity"
                                        type="number"
                                        min="1"
                                        max="3650"
                                        step="1"
                                        value={validityDays}
                                        onChange={(e) => setValidityDays(e.target.value)}
                                    />
                                </div>
                            </div>
                            <DialogFooter>
                                <Button
                                    type="button"
                                    variant="outline"
                                    onClick={() => setCreateOpen(false)}
                                    disabled={savingCreate}
                                >
                                    Cancel
                                </Button>
                                <Button type="submit" disabled={savingCreate}>
                                    {savingCreate && (
                                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                    )}
                                    Create Package
                                </Button>
                            </DialogFooter>
                        </form>
                    </DialogContent>
                </Dialog>
            )}

            {canWriteBilling && (
                <Dialog open={assignOpen} onOpenChange={setAssignOpen}>
                    <DialogContent>
                        <DialogHeader>
                            <DialogTitle>Assign Package to Patient</DialogTitle>
                            <DialogDescription>
                                Enroll a patient in an active treatment package.
                            </DialogDescription>
                        </DialogHeader>
                        <form onSubmit={handleAssignPackage} className="space-y-4">
                            <div className="space-y-2">
                                <Label>Patient</Label>
                                <PatientCombobox
                                    value={patientId}
                                    onChange={setPatientId}
                                    placeholder="Search patient..."
                                />
                            </div>
                            <div className="space-y-2">
                                <Label htmlFor="assign-package-select">Package</Label>
                                <Select
                                    value={selectedPackageId}
                                    onValueChange={handleSelectPackage}
                                >
                                    <SelectTrigger id="assign-package-select" className="w-full">
                                        <SelectValue placeholder="Select package" />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {activePackages.map((pkg) => (
                                            <SelectItem key={pkg.id} value={pkg.id}>
                                                {pkg.name} ({pkg.total_sessions} sessions —{" "}
                                                {formatCurrency(
                                                    Number(pkg.price) || 0,
                                                    currency,
                                                    locale
                                                )}
                                                )
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                            <div className="space-y-2">
                                <Label htmlFor="assign-amount-paid">Amount Paid</Label>
                                <Input
                                    id="assign-amount-paid"
                                    type="number"
                                    inputMode="decimal"
                                    min="0"
                                    step="0.01"
                                    value={amountPaid}
                                    onChange={(e) => setAmountPaid(e.target.value)}
                                    required
                                />
                            </div>
                            <DialogFooter>
                                <Button
                                    type="button"
                                    variant="outline"
                                    onClick={() => setAssignOpen(false)}
                                    disabled={savingAssign}
                                >
                                    Cancel
                                </Button>
                                <Button type="submit" disabled={savingAssign}>
                                    {savingAssign && (
                                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                    )}
                                    Assign Package
                                </Button>
                            </DialogFooter>
                        </form>
                    </DialogContent>
                </Dialog>
            )}
        </div>
    )
}
