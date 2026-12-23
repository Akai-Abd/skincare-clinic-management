"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { format, isValid, parseISO } from "date-fns"
import { toast } from "sonner"
import { CreditCard, Loader2, RotateCcw } from "lucide-react"
import {
    recordInvoicePayment,
    type PaymentMethod,
    type PaymentRecord,
} from "@/actions/revenue-ops"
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

interface PaymentsPanelProps {
    invoiceId: string
    invoiceStatus: string
    paymentStatus?: string | null
    total: number
    amountPaid: number
    currency: string
    locale: string
    initialPayments: PaymentRecord[]
    canWriteBilling: boolean
    loadError?: string | null
}

const PAYMENT_METHOD_OPTIONS: { value: PaymentMethod; label: string }[] = [
    { value: "cash", label: "Cash" },
    { value: "upi", label: "UPI" },
    { value: "card", label: "Card" },
    { value: "bank_transfer", label: "Bank Transfer" },
    { value: "insurance", label: "Insurance" },
    { value: "cheque", label: "Cheque" },
    { value: "wallet", label: "Wallet" },
    { value: "other", label: "Other" },
]

function formatMethodLabel(method: string): string {
    return PAYMENT_METHOD_OPTIONS.find((opt) => opt.value === method)?.label ?? method
}

function formatDateTime(value: string | null | undefined): string {
    if (!value) return "—"
    const parsed = parseISO(value)
    if (!isValid(parsed)) {
        const fallback = new Date(value)
        return isValid(fallback) ? format(fallback, "dd MMM yyyy, HH:mm") : "—"
    }
    return format(parsed, "dd MMM yyyy, HH:mm")
}

export function PaymentsPanel({
    invoiceId,
    invoiceStatus,
    paymentStatus,
    total,
    amountPaid,
    currency,
    locale,
    initialPayments,
    canWriteBilling,
    loadError,
}: PaymentsPanelProps) {
    const router = useRouter()
    const [dialogOpen, setDialogOpen] = useState(false)
    const [isRefund, setIsRefund] = useState(false)
    const [amount, setAmount] = useState("")
    const [method, setMethod] = useState<PaymentMethod>("upi")
    const [reference, setReference] = useState("")
    const [notes, setNotes] = useState("")
    const [submitting, setSubmitting] = useState(false)

    const safeTotal = Math.max(0, Number(total) || 0)
    const safePaid = Math.max(0, Number(amountPaid) || 0)
    const balanceDue = Math.max(0, Number((safeTotal - safePaid).toFixed(2)))

    const normalizedStatus = String(invoiceStatus || "").toLowerCase()
    const normalizedPayStatus = String(paymentStatus || "").toLowerCase()
    const isClosed =
        normalizedStatus === "cancelled" ||
        normalizedStatus === "void" ||
        normalizedStatus === "refunded" ||
        normalizedPayStatus === "cancelled" ||
        normalizedPayStatus === "void" ||
        normalizedPayStatus === "refunded"

    function openDialog(refundMode: boolean) {
        setIsRefund(refundMode)
        setAmount(refundMode ? "" : balanceDue > 0 ? String(balanceDue) : "")
        setMethod("upi")
        setReference("")
        setNotes("")
        setDialogOpen(true)
    }

    async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault()
        const numericAmount = Number(amount)
        if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
            toast.error("Enter a valid amount greater than zero")
            return
        }
        if (isRefund && numericAmount > safePaid) {
            toast.error("Refund amount cannot exceed amount paid")
            return
        }
        if (!isRefund && numericAmount > balanceDue) {
            toast.error("Payment amount cannot exceed remaining balance")
            return
        }

        setSubmitting(true)
        try {
            const res = await recordInvoicePayment({
                invoice_id: invoiceId,
                amount: numericAmount,
                method,
                reference: reference.trim() || null,
                is_refund: isRefund,
                notes: notes.trim() || null,
            })
            if (!res.success) {
                toast.error(res.error || "Failed to record transaction")
                return
            }
            toast.success(isRefund ? "Refund recorded" : "Payment recorded")
            setDialogOpen(false)
            router.refresh()
        } catch {
            toast.error("Failed to record transaction")
        } finally {
            setSubmitting(false)
        }
    }

    return (
        <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Card className="min-w-0">
                    <CardHeader className="pb-2">
                        <CardDescription>Invoice Total</CardDescription>
                        <CardTitle className="text-xl">
                            {formatCurrency(safeTotal, currency, locale)}
                        </CardTitle>
                    </CardHeader>
                </Card>
                <Card className="min-w-0">
                    <CardHeader className="pb-2">
                        <CardDescription>Net Paid</CardDescription>
                        <CardTitle className="text-xl text-emerald-600 dark:text-emerald-400">
                            {formatCurrency(safePaid, currency, locale)}
                        </CardTitle>
                    </CardHeader>
                </Card>
                <Card className="min-w-0">
                    <CardHeader className="pb-2">
                        <CardDescription>Balance Due</CardDescription>
                        <CardTitle className="text-xl">
                            {formatCurrency(balanceDue, currency, locale)}
                        </CardTitle>
                    </CardHeader>
                </Card>
            </div>

            <Card>
                <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                        <CardTitle>Payments &amp; Refunds</CardTitle>
                        <CardDescription>
                            Split payment ledger for this invoice. Entries are append-only.
                        </CardDescription>
                    </div>
                    {canWriteBilling && !isClosed && (
                        <div className="flex flex-col gap-2 sm:flex-row">
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="w-full sm:w-auto"
                                disabled={safePaid <= 0 || Boolean(loadError)}
                                onClick={() => openDialog(true)}
                            >
                                <RotateCcw className="mr-2 h-4 w-4" />
                                Record Refund
                            </Button>
                            <Button
                                type="button"
                                size="sm"
                                className="w-full sm:w-auto"
                                disabled={balanceDue <= 0 || Boolean(loadError)}
                                onClick={() => openDialog(false)}
                            >
                                <CreditCard className="mr-2 h-4 w-4" />
                                Record Payment
                            </Button>
                        </div>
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
                    <div className="rounded-md border overflow-x-auto">
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>Date</TableHead>
                                    <TableHead>Type</TableHead>
                                    <TableHead>Method</TableHead>
                                    <TableHead>Reference</TableHead>
                                    <TableHead>Notes</TableHead>
                                    <TableHead className="text-right">Amount</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {loadError ? (
                                    <TableRow>
                                        <TableCell
                                            colSpan={6}
                                            className="h-20 text-center text-destructive"
                                        >
                                            Unable to display payment history. Please refresh the
                                            page before recording a payment.
                                        </TableCell>
                                    </TableRow>
                                ) : initialPayments.length === 0 ? (
                                    <TableRow>
                                        <TableCell
                                            colSpan={6}
                                            className="h-20 text-center text-muted-foreground"
                                        >
                                            No payments recorded yet.
                                        </TableCell>
                                    </TableRow>
                                ) : (
                                    initialPayments.map((payment) => (
                                        <TableRow key={payment.id}>
                                            <TableCell className="whitespace-nowrap">
                                                {formatDateTime(payment.paid_at)}
                                            </TableCell>
                                            <TableCell>
                                                <Badge
                                                    variant={
                                                        payment.is_refund ? "destructive" : "secondary"
                                                    }
                                                >
                                                    {payment.is_refund ? "Refund" : "Payment"}
                                                </Badge>
                                            </TableCell>
                                            <TableCell>{formatMethodLabel(payment.method)}</TableCell>
                                            <TableCell className="text-muted-foreground">
                                                {payment.reference || "—"}
                                            </TableCell>
                                            <TableCell className="max-w-[240px] truncate text-muted-foreground">
                                                {payment.notes || "—"}
                                            </TableCell>
                                            <TableCell
                                                className={`whitespace-nowrap text-right font-medium ${
                                                    payment.is_refund
                                                        ? "text-destructive"
                                                        : "text-emerald-600 dark:text-emerald-400"
                                                }`}
                                            >
                                                {formatCurrency(
                                                    Number(payment.amount) || 0,
                                                    payment.currency || currency,
                                                    locale
                                                )}
                                            </TableCell>
                                        </TableRow>
                                    ))
                                )}
                            </TableBody>
                        </Table>
                    </div>
                </CardContent>
            </Card>

            {canWriteBilling && (
                <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
                    <DialogContent>
                        <DialogHeader>
                            <DialogTitle>
                                {isRefund ? "Record Refund" : "Record Split Payment"}
                            </DialogTitle>
                            <DialogDescription>
                                {isRefund
                                    ? `Refundable paid amount: ${formatCurrency(safePaid, currency, locale)}`
                                    : `Remaining balance due: ${formatCurrency(balanceDue, currency, locale)}`}
                            </DialogDescription>
                        </DialogHeader>
                        <form onSubmit={handleSubmit} className="space-y-4">
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                <div className="space-y-2">
                                    <Label htmlFor="payment-amount">Amount</Label>
                                    <Input
                                        id="payment-amount"
                                        type="number"
                                        inputMode="decimal"
                                        step="0.01"
                                        min="0.01"
                                        max={isRefund ? safePaid : balanceDue}
                                        value={amount}
                                        onChange={(e) => setAmount(e.target.value)}
                                        placeholder="0.00"
                                        required
                                    />
                                </div>
                                <div className="space-y-2">
                                    <Label htmlFor="payment-method">Method</Label>
                                    <Select
                                        value={method}
                                        onValueChange={(value) => setMethod(value as PaymentMethod)}
                                    >
                                        <SelectTrigger id="payment-method" className="w-full">
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            {PAYMENT_METHOD_OPTIONS.map((option) => (
                                                <SelectItem key={option.value} value={option.value}>
                                                    {option.label}
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                </div>
                            </div>
                            <div className="space-y-2">
                                <Label htmlFor="payment-reference">Reference / UTR (optional)</Label>
                                <Input
                                    id="payment-reference"
                                    value={reference}
                                    onChange={(e) => setReference(e.target.value)}
                                    maxLength={120}
                                    placeholder="UPI ref, card auth code, cheque #"
                                />
                            </div>
                            <div className="space-y-2">
                                <Label htmlFor="payment-notes">Notes (optional)</Label>
                                <Textarea
                                    id="payment-notes"
                                    value={notes}
                                    onChange={(e) => setNotes(e.target.value)}
                                    maxLength={500}
                                    rows={2}
                                    placeholder="Optional remarks"
                                />
                            </div>
                            <DialogFooter>
                                <Button
                                    type="button"
                                    variant="outline"
                                    onClick={() => setDialogOpen(false)}
                                    disabled={submitting}
                                >
                                    Cancel
                                </Button>
                                <Button type="submit" disabled={submitting}>
                                    {submitting && (
                                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                    )}
                                    {isRefund ? "Save Refund" : "Save Payment"}
                                </Button>
                            </DialogFooter>
                        </form>
                    </DialogContent>
                </Dialog>
            )}
        </div>
    )
}
