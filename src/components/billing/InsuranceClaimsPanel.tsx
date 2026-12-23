"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { format, isValid, parseISO } from "date-fns"
import { toast } from "sonner"
import { Loader2, ShieldPlus } from "lucide-react"
import {
    createInsuranceClaim,
    updateInsuranceClaimStatus,
    type InsuranceClaimRecord,
} from "@/actions/revenue-ops"
import { CLAIM_STATUS_TRANSITIONS, type ClaimStatus } from "@/lib/billing/revenue-ops-schema"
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

interface InvoiceOption {
    id: string
    invoice_number: string
    patient_id: string
    total: number
}

interface InsuranceClaimsPanelProps {
    claims: InsuranceClaimRecord[]
    invoices: InvoiceOption[]
    currency: string
    locale: string
    canWriteBilling: boolean
    loadError?: string | null
}

const CLAIM_STATUS_LABELS: Record<ClaimStatus, string> = {
    draft: "Draft",
    submitted: "Submitted",
    pre_auth: "Pre-Auth",
    approved: "Approved",
    rejected: "Rejected",
    settled: "Settled",
}

const NO_INVOICE_VALUE = "__none__"

function formatDate(value: string | null | undefined): string {
    if (!value) return "—"
    const parsed = parseISO(value)
    if (!isValid(parsed)) {
        const fallback = new Date(value)
        return isValid(fallback) ? format(fallback, "dd MMM yyyy") : "—"
    }
    return format(parsed, "dd MMM yyyy")
}

function getClaimBadgeVariant(
    status: ClaimStatus
): "default" | "secondary" | "destructive" | "outline" {
    if (status === "settled" || status === "approved") return "default"
    if (status === "rejected") return "destructive"
    if (status === "submitted" || status === "pre_auth") return "secondary"
    return "outline"
}

export function InsuranceClaimsPanel({
    claims,
    invoices,
    currency,
    locale,
    canWriteBilling,
    loadError,
}: InsuranceClaimsPanelProps) {
    const router = useRouter()

    // Create claim dialog
    const [createOpen, setCreateOpen] = useState(false)
    const [savingCreate, setSavingCreate] = useState(false)
    const [patientId, setPatientId] = useState("")
    const [invoiceId, setInvoiceId] = useState<string>(NO_INVOICE_VALUE)
    const [insurerName, setInsurerName] = useState("")
    const [policyNumber, setPolicyNumber] = useState("")
    const [claimReference, setClaimReference] = useState("")
    const [claimedAmount, setClaimedAmount] = useState("")
    const [initialStatus, setInitialStatus] = useState<"draft" | "submitted" | "pre_auth">("draft")
    const [notes, setNotes] = useState("")

    // Transition claim dialog
    const [activeClaim, setActiveClaim] = useState<InsuranceClaimRecord | null>(null)
    const [targetStatus, setTargetStatus] = useState<ClaimStatus | null>(null)
    const [approvedAmount, setApprovedAmount] = useState("")
    const [transitionReference, setTransitionReference] = useState("")
    const [transitionNotes, setTransitionNotes] = useState("")
    const [savingTransition, setSavingTransition] = useState(false)

    const patientInvoices = patientId
        ? invoices.filter((inv) => inv.patient_id === patientId)
        : []

    function openCreateDialog() {
        setPatientId("")
        setInvoiceId(NO_INVOICE_VALUE)
        setInsurerName("")
        setPolicyNumber("")
        setClaimReference("")
        setClaimedAmount("")
        setInitialStatus("draft")
        setNotes("")
        setCreateOpen(true)
    }

    function handlePatientChange(nextPatientId: string) {
        setPatientId(nextPatientId)
        setInvoiceId(NO_INVOICE_VALUE)
    }

    function handleInvoiceChange(nextInvoiceId: string) {
        setInvoiceId(nextInvoiceId)
        if (nextInvoiceId !== NO_INVOICE_VALUE) {
            const matched = patientInvoices.find((inv) => inv.id === nextInvoiceId)
            if (matched && !claimedAmount) {
                setClaimedAmount(String(matched.total))
            }
        }
    }

    function openTransitionDialog(claim: InsuranceClaimRecord, nextStatus: ClaimStatus) {
        setActiveClaim(claim)
        setTargetStatus(nextStatus)
        const existingApproved = Number(claim.approved_amount ?? 0)
        setApprovedAmount(
            nextStatus === "approved" || nextStatus === "settled"
                ? String(existingApproved > 0 ? existingApproved : claim.claimed_amount)
                : ""
        )
        setTransitionReference(claim.claim_reference || "")
        setTransitionNotes(claim.notes || "")
    }

    async function handleCreateClaim(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault()
        const numericClaimed = Number(claimedAmount)
        if (!patientId) {
            toast.error("Please select a patient")
            return
        }
        if (!insurerName.trim()) {
            toast.error("Insurer name is required")
            return
        }
        if (!Number.isFinite(numericClaimed) || numericClaimed <= 0) {
            toast.error("Claimed amount must be greater than zero")
            return
        }

        setSavingCreate(true)
        try {
            const res = await createInsuranceClaim({
                patient_id: patientId,
                invoice_id: invoiceId === NO_INVOICE_VALUE ? null : invoiceId,
                insurer_name: insurerName.trim(),
                policy_number: policyNumber.trim() || null,
                claim_reference: claimReference.trim() || null,
                claimed_amount: numericClaimed,
                status: initialStatus,
                notes: notes.trim() || null,
            })
            if (!res.success) {
                toast.error(res.error || "Failed to create insurance claim")
                return
            }
            toast.success("Insurance claim created")
            setCreateOpen(false)
            router.refresh()
        } catch {
            toast.error("Failed to create insurance claim")
        } finally {
            setSavingCreate(false)
        }
    }

    async function handleTransitionClaim(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (!activeClaim || !targetStatus) return

        const needsAmount = targetStatus === "approved" || targetStatus === "settled"
        let parsedApproved: number | undefined
        if (needsAmount) {
            const numeric = Number(approvedAmount)
            if (!Number.isFinite(numeric) || numeric < 0) {
                toast.error("Enter a valid approved amount")
                return
            }
            if (numeric > Number(activeClaim.claimed_amount)) {
                toast.error("Approved amount cannot exceed claimed amount")
                return
            }
            parsedApproved = numeric
        }

        setSavingTransition(true)
        try {
            const res = await updateInsuranceClaimStatus({
                claim_id: activeClaim.id,
                status: targetStatus,
                approved_amount: parsedApproved,
                claim_reference: transitionReference.trim() || null,
                notes: transitionNotes.trim() || null,
            })
            if (!res.success) {
                toast.error(res.error || "Failed to update claim status")
                return
            }
            toast.success(`Claim moved to ${CLAIM_STATUS_LABELS[targetStatus]}`)
            setActiveClaim(null)
            setTargetStatus(null)
            router.refresh()
        } catch {
            toast.error("Failed to update claim status")
        } finally {
            setSavingTransition(false)
        }
    }

    return (
        <div className="space-y-4">
            <Card>
                <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                        <CardTitle>Insurance &amp; TPA Claims</CardTitle>
                        <CardDescription>
                            Track pre-authorizations, approvals, rejections, and settlements.
                        </CardDescription>
                    </div>
                    {canWriteBilling && (
                        <Button
                            type="button"
                            size="sm"
                            className="w-full sm:w-auto"
                            disabled={Boolean(loadError)}
                            onClick={openCreateDialog}
                        >
                            <ShieldPlus className="mr-2 h-4 w-4" />
                            New Claim
                        </Button>
                    )}
                </CardHeader>
                <CardContent className="space-y-4">
                    {loadError && (
                        <div
                            role="alert"
                            className="rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
                        >
                            {loadError}
                        </div>
                    )}
                    {loadError ? (
                        <div className="rounded-md border px-4 py-8 text-center text-sm text-destructive">
                            Unable to display insurance claims. Please refresh the page.
                        </div>
                    ) : claims.length === 0 ? (
                        <div className="rounded-md border px-4 py-8 text-center text-sm text-muted-foreground">
                            No insurance claims found.
                        </div>
                    ) : (
                        <>
                            <div className="space-y-3 md:hidden">
                                {claims.map((claim) => {
                                    const nextStatuses = CLAIM_STATUS_TRANSITIONS[claim.status] ?? []
                                    return (
                                        <div
                                            key={claim.id}
                                            className="space-y-2.5 rounded-lg border border-border bg-muted/20 p-3.5 text-xs"
                                        >
                                            <div className="flex items-start justify-between gap-2">
                                                <div className="min-w-0">
                                                    <div className="break-words text-sm font-medium text-foreground">
                                                        {claim.patient?.full_name || "Unknown Patient"}
                                                    </div>
                                                    <div className="break-words text-muted-foreground">
                                                        {claim.insurer_name}
                                                    </div>
                                                </div>
                                                <Badge
                                                    variant={getClaimBadgeVariant(claim.status)}
                                                    className="shrink-0"
                                                >
                                                    {CLAIM_STATUS_LABELS[claim.status]}
                                                </Badge>
                                            </div>
                                            {(claim.policy_number || claim.claim_reference || claim.invoice?.invoice_number) && (
                                                <div className="break-all font-mono text-[11px] text-muted-foreground">
                                                    {[
                                                        claim.invoice?.invoice_number,
                                                        claim.policy_number,
                                                        claim.claim_reference,
                                                    ]
                                                        .filter(Boolean)
                                                        .join(" · ")}
                                                </div>
                                            )}
                                            <div className="grid grid-cols-3 gap-2 tabular-nums">
                                                <div>
                                                    <div className="text-[11px] text-muted-foreground">Claimed</div>
                                                    <div className="font-medium text-foreground">
                                                        {formatCurrency(Number(claim.claimed_amount) || 0, currency, locale)}
                                                    </div>
                                                </div>
                                                <div>
                                                    <div className="text-[11px] text-muted-foreground">Approved</div>
                                                    <div className="font-medium text-foreground">
                                                        {formatCurrency(Number(claim.approved_amount ?? 0), currency, locale)}
                                                    </div>
                                                </div>
                                                <div className="text-right">
                                                    <div className="text-[11px] text-muted-foreground">Submitted</div>
                                                    <div className="text-foreground">{formatDate(claim.submitted_at)}</div>
                                                </div>
                                            </div>
                                            {canWriteBilling && nextStatuses.length > 0 && (
                                                <div className="flex flex-wrap gap-1.5 pt-1">
                                                    {nextStatuses.map((next) => (
                                                        <Button
                                                            key={next}
                                                            type="button"
                                                            variant={next === "rejected" ? "outline" : "secondary"}
                                                            size="sm"
                                                            className="flex-1"
                                                            onClick={() => openTransitionDialog(claim, next)}
                                                        >
                                                            {CLAIM_STATUS_LABELS[next]}
                                                        </Button>
                                                    ))}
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
                                            <TableHead>Insurer</TableHead>
                                            <TableHead>Invoice</TableHead>
                                            <TableHead>Claimed</TableHead>
                                            <TableHead>Approved</TableHead>
                                            <TableHead>Status</TableHead>
                                            <TableHead>Submitted</TableHead>
                                            {canWriteBilling && (
                                                <TableHead className="text-right">Actions</TableHead>
                                            )}
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {claims.map((claim) => {
                                        const nextStatuses =
                                            CLAIM_STATUS_TRANSITIONS[claim.status] ?? []
                                        return (
                                            <TableRow key={claim.id}>
                                                <TableCell className="font-medium">
                                                    {claim.patient?.full_name || "Unknown Patient"}
                                                </TableCell>
                                                <TableCell>
                                                    <div>{claim.insurer_name}</div>
                                                    {(claim.policy_number ||
                                                        claim.claim_reference) && (
                                                        <div className="text-xs text-muted-foreground">
                                                            {[
                                                                claim.policy_number,
                                                                claim.claim_reference,
                                                            ]
                                                                .filter(Boolean)
                                                                .join(" · ")}
                                                        </div>
                                                    )}
                                                </TableCell>
                                                <TableCell className="whitespace-nowrap text-muted-foreground">
                                                    {claim.invoice?.invoice_number || "—"}
                                                </TableCell>
                                                <TableCell className="whitespace-nowrap">
                                                    {formatCurrency(
                                                        Number(claim.claimed_amount) || 0,
                                                        currency,
                                                        locale
                                                    )}
                                                </TableCell>
                                                <TableCell className="whitespace-nowrap">
                                                    {formatCurrency(
                                                        Number(claim.approved_amount ?? 0),
                                                        currency,
                                                        locale
                                                    )}
                                                </TableCell>
                                                <TableCell>
                                                    <Badge
                                                        variant={getClaimBadgeVariant(claim.status)}
                                                    >
                                                        {CLAIM_STATUS_LABELS[claim.status]}
                                                    </Badge>
                                                </TableCell>
                                                <TableCell className="whitespace-nowrap text-muted-foreground">
                                                    {formatDate(claim.submitted_at)}
                                                </TableCell>
                                                {canWriteBilling && (
                                                    <TableCell className="text-right">
                                                        {nextStatuses.length === 0 ? (
                                                            <span className="text-xs text-muted-foreground">
                                                                —
                                                            </span>
                                                        ) : (
                                                            <div className="flex flex-wrap justify-end gap-1.5">
                                                                {nextStatuses.map((next) => (
                                                                    <Button
                                                                        key={next}
                                                                        type="button"
                                                                        variant={
                                                                            next === "rejected"
                                                                                ? "outline"
                                                                                : "secondary"
                                                                        }
                                                                        size="sm"
                                                                        onClick={() =>
                                                                            openTransitionDialog(
                                                                                claim,
                                                                                next
                                                                            )
                                                                        }
                                                                    >
                                                                        {CLAIM_STATUS_LABELS[next]}
                                                                    </Button>
                                                                ))}
                                                            </div>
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

            {canWriteBilling && (
                <Dialog open={createOpen} onOpenChange={setCreateOpen}>
                    <DialogContent>
                        <DialogHeader>
                            <DialogTitle>New Insurance Claim</DialogTitle>
                            <DialogDescription>
                                Submit a draft, pre-authorization, or claim against a patient
                                invoice.
                            </DialogDescription>
                        </DialogHeader>
                        <form onSubmit={handleCreateClaim} className="space-y-4">
                            <div className="space-y-2">
                                <Label>Patient</Label>
                                <PatientCombobox
                                    value={patientId}
                                    onChange={handlePatientChange}
                                    placeholder="Search patient..."
                                />
                            </div>
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                <div className="space-y-2">
                                    <Label htmlFor="claim-invoice">Invoice (optional)</Label>
                                    <Select
                                        value={invoiceId}
                                        onValueChange={handleInvoiceChange}
                                        disabled={!patientId || patientInvoices.length === 0}
                                    >
                                        <SelectTrigger id="claim-invoice" className="w-full">
                                            <SelectValue placeholder="No linked invoice" />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value={NO_INVOICE_VALUE}>
                                                No linked invoice
                                            </SelectItem>
                                            {patientInvoices.map((inv) => (
                                                <SelectItem key={inv.id} value={inv.id}>
                                                    {inv.invoice_number} (
                                                    {formatCurrency(
                                                        Number(inv.total) || 0,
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
                                    <Label htmlFor="claim-initial-status">Initial Status</Label>
                                    <Select
                                        value={initialStatus}
                                        onValueChange={(value) =>
                                            setInitialStatus(
                                                value as "draft" | "submitted" | "pre_auth"
                                            )
                                        }
                                    >
                                        <SelectTrigger id="claim-initial-status" className="w-full">
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="draft">Draft</SelectItem>
                                            <SelectItem value="pre_auth">Pre-Auth</SelectItem>
                                            <SelectItem value="submitted">Submitted</SelectItem>
                                        </SelectContent>
                                    </Select>
                                </div>
                            </div>
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                <div className="space-y-2">
                                    <Label htmlFor="claim-insurer">Insurer / TPA Name</Label>
                                    <Input
                                        id="claim-insurer"
                                        value={insurerName}
                                        onChange={(e) => setInsurerName(e.target.value)}
                                        maxLength={160}
                                        required
                                    />
                                </div>
                                <div className="space-y-2">
                                    <Label htmlFor="claim-amount">Claimed Amount</Label>
                                    <Input
                                        id="claim-amount"
                                        type="number"
                                        inputMode="decimal"
                                        min="0.01"
                                        step="0.01"
                                        value={claimedAmount}
                                        onChange={(e) => setClaimedAmount(e.target.value)}
                                        required
                                    />
                                </div>
                            </div>
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                <div className="space-y-2">
                                    <Label htmlFor="claim-policy">Policy Number (optional)</Label>
                                    <Input
                                        id="claim-policy"
                                        value={policyNumber}
                                        onChange={(e) => setPolicyNumber(e.target.value)}
                                        maxLength={100}
                                    />
                                </div>
                                <div className="space-y-2">
                                    <Label htmlFor="claim-ref">Claim Reference (optional)</Label>
                                    <Input
                                        id="claim-ref"
                                        value={claimReference}
                                        onChange={(e) => setClaimReference(e.target.value)}
                                        maxLength={100}
                                    />
                                </div>
                            </div>
                            <div className="space-y-2">
                                <Label htmlFor="claim-notes">Notes (optional)</Label>
                                <Textarea
                                    id="claim-notes"
                                    value={notes}
                                    onChange={(e) => setNotes(e.target.value)}
                                    maxLength={1000}
                                    rows={2}
                                />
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
                                    Create Claim
                                </Button>
                            </DialogFooter>
                        </form>
                    </DialogContent>
                </Dialog>
            )}

            {canWriteBilling && (
                <Dialog
                    open={Boolean(activeClaim && targetStatus)}
                    onOpenChange={(open) => {
                        if (!open) {
                            setActiveClaim(null)
                            setTargetStatus(null)
                        }
                    }}
                >
                    <DialogContent>
                        <DialogHeader>
                            <DialogTitle>
                                Move Claim to{" "}
                                {targetStatus ? CLAIM_STATUS_LABELS[targetStatus] : ""}
                            </DialogTitle>
                            <DialogDescription>
                                {activeClaim
                                    ? `${activeClaim.insurer_name} — claimed ${formatCurrency(
                                          Number(activeClaim.claimed_amount) || 0,
                                          currency,
                                          locale
                                      )}`
                                    : ""}
                            </DialogDescription>
                        </DialogHeader>
                        <form onSubmit={handleTransitionClaim} className="space-y-4">
                            {(targetStatus === "approved" || targetStatus === "settled") && (
                                <div className="space-y-2">
                                    <Label htmlFor="transition-approved">Approved Amount</Label>
                                    <Input
                                        id="transition-approved"
                                        type="number"
                                        inputMode="decimal"
                                        min="0"
                                        max={activeClaim?.claimed_amount}
                                        step="0.01"
                                        value={approvedAmount}
                                        onChange={(e) => setApprovedAmount(e.target.value)}
                                        required
                                    />
                                </div>
                            )}
                            <div className="space-y-2">
                                <Label htmlFor="transition-ref">Claim Reference (optional)</Label>
                                <Input
                                    id="transition-ref"
                                    value={transitionReference}
                                    onChange={(e) => setTransitionReference(e.target.value)}
                                    maxLength={100}
                                />
                            </div>
                            <div className="space-y-2">
                                <Label htmlFor="transition-notes">Notes (optional)</Label>
                                <Textarea
                                    id="transition-notes"
                                    value={transitionNotes}
                                    onChange={(e) => setTransitionNotes(e.target.value)}
                                    maxLength={1000}
                                    rows={2}
                                />
                            </div>
                            <DialogFooter>
                                <Button
                                    type="button"
                                    variant="outline"
                                    onClick={() => {
                                        setActiveClaim(null)
                                        setTargetStatus(null)
                                    }}
                                    disabled={savingTransition}
                                >
                                    Cancel
                                </Button>
                                <Button type="submit" disabled={savingTransition}>
                                    {savingTransition && (
                                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                    )}
                                    Confirm Status Update
                                </Button>
                            </DialogFooter>
                        </form>
                    </DialogContent>
                </Dialog>
            )}
        </div>
    )
}
