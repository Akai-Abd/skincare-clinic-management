"use client"

import { useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import { format, isValid, parseISO } from "date-fns"
import { toast } from "sonner"
import { ArrowLeftRight, Loader2 } from "lucide-react"
import {
    recordInventoryMovement,
    type InventoryMovementRecord,
} from "@/actions/inventory-ledger"
import {
    MOVEMENT_TYPES,
    normalizeMovementDelta,
    type InventoryMovementType,
} from "@/lib/inventory/ledger-schema"
import type { Medicine } from "@/types"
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

interface InventoryLedgerPanelProps {
    medicines: Medicine[]
    movements: InventoryMovementRecord[]
    canWriteInventory: boolean
    loadError?: string | null
}

const ALL_MEDICINES = "__all__"
const ALL_TYPES = "__all__"

const MOVEMENT_LABELS: Record<InventoryMovementType, string> = {
    restock: "Restock",
    dispense: "Dispense",
    adjustment: "Adjustment",
    expired: "Expired",
    return: "Return",
}

function getMovementBadgeVariant(
    type: InventoryMovementType
): "default" | "secondary" | "destructive" | "outline" {
    if (type === "restock" || type === "return") return "default"
    if (type === "expired") return "destructive"
    if (type === "dispense") return "secondary"
    return "outline"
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

export function InventoryLedgerPanel({
    medicines,
    movements,
    canWriteInventory,
    loadError,
}: InventoryLedgerPanelProps) {
    const router = useRouter()
    const [medicineFilter, setMedicineFilter] = useState<string>(ALL_MEDICINES)
    const [typeFilter, setTypeFilter] = useState<string>(ALL_TYPES)

    const [dialogOpen, setDialogOpen] = useState(false)
    const [selectedMedicineId, setSelectedMedicineId] = useState<string>("")
    const [movementType, setMovementType] = useState<InventoryMovementType>("restock")
    const [quantityInput, setQuantityInput] = useState("")
    const [batchNumber, setBatchNumber] = useState("")
    const [reason, setReason] = useState("")
    const [submitting, setSubmitting] = useState(false)

    const medicineNameById = useMemo(() => {
        const map = new Map<string, string>()
        for (const med of medicines) {
            map.set(med.id, med.name)
        }
        return map
    }, [medicines])

    const selectedMedicine = useMemo(
        () => medicines.find((m) => m.id === selectedMedicineId) ?? null,
        [medicines, selectedMedicineId]
    )

    const filteredMovements = useMemo(() => {
        return movements.filter((entry) => {
            if (medicineFilter !== ALL_MEDICINES && entry.medicine_id !== medicineFilter) {
                return false
            }
            if (typeFilter !== ALL_TYPES && entry.movement_type !== typeFilter) {
                return false
            }
            return true
        })
    }, [movements, medicineFilter, typeFilter])

    const parsedQuantity = Number(quantityInput)
    const previewNormalized =
        quantityInput.trim() !== "" && Number.isFinite(parsedQuantity)
            ? normalizeMovementDelta(movementType, parsedQuantity)
            : null

    function openDialog() {
        const defaultMedId =
            medicineFilter !== ALL_MEDICINES
                ? medicineFilter
                : medicines[0]?.id ?? ""
        setSelectedMedicineId(defaultMedId)
        setMovementType("restock")
        setQuantityInput("")
        setBatchNumber("")
        setReason("")
        setDialogOpen(true)
    }

    async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault()

        if (!selectedMedicineId) {
            toast.error("Please select a medicine")
            return
        }

        const numericQty = Number(quantityInput)
        const normalized = normalizeMovementDelta(movementType, numericQty)
        if (!normalized.ok) {
            toast.error(normalized.error)
            return
        }

        if (movementType === "adjustment" && !reason.trim()) {
            toast.error("A reason is required for stock adjustments")
            return
        }

        setSubmitting(true)
        try {
            const res = await recordInventoryMovement({
                medicine_id: selectedMedicineId,
                movement_type: movementType,
                quantity_delta: normalized.delta,
                batch_number: batchNumber.trim() || null,
                reason: reason.trim() || null,
            })

            if (!res.success) {
                toast.error(res.error || "Failed to record inventory movement")
                return
            }

            toast.success("Inventory movement recorded")
            setDialogOpen(false)
            router.refresh()
        } catch {
            toast.error("Failed to record inventory movement")
        } finally {
            setSubmitting(false)
        }
    }

    return (
        <div className="space-y-4">
            {loadError && (
                <div
                    role="alert"
                    className="rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
                >
                    {loadError}
                </div>
            )}

            <Card>
                <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                        <CardTitle>Inventory Movement Ledger</CardTitle>
                        <CardDescription>
                            Append-only stock audit trail across restocks, dispenses, returns, expiries, and adjustments.
                        </CardDescription>
                    </div>
                    {canWriteInventory && (
                        <Button
                            onClick={openDialog}
                            disabled={medicines.length === 0}
                            className="w-full sm:w-auto"
                        >
                            <ArrowLeftRight className="mr-2 h-4 w-4" />
                            Record Movement
                        </Button>
                    )}
                </CardHeader>

                <CardContent className="space-y-4">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                        <Select value={medicineFilter} onValueChange={setMedicineFilter}>
                            <SelectTrigger className="w-full sm:w-[240px]">
                                <SelectValue placeholder="Filter by medicine" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value={ALL_MEDICINES}>All Medicines</SelectItem>
                                {medicines.map((med) => (
                                    <SelectItem key={med.id} value={med.id}>
                                        {med.name}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>

                        <Select value={typeFilter} onValueChange={setTypeFilter}>
                            <SelectTrigger className="w-full sm:w-[190px]">
                                <SelectValue placeholder="Filter by type" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value={ALL_TYPES}>All Types</SelectItem>
                                {MOVEMENT_TYPES.map((type) => (
                                    <SelectItem key={type} value={type}>
                                        {MOVEMENT_LABELS[type]}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>

                    {loadError ? (
                        <div className="rounded-md border px-4 py-8 text-center text-sm text-destructive">
                            Unable to display inventory movements. Please refresh the page.
                        </div>
                    ) : filteredMovements.length === 0 ? (
                        <div className="rounded-md border px-4 py-8 text-center text-sm text-muted-foreground">
                            No inventory movements recorded yet.
                        </div>
                    ) : (
                        <>
                            <div className="space-y-2.5 md:hidden">
                                {filteredMovements.map((entry) => {
                                    const medName =
                                        entry.medicine?.name ||
                                        medicineNameById.get(entry.medicine_id) ||
                                        "Unknown Medicine"
                                    const isPositive = entry.quantity_delta > 0
                                    return (
                                        <div key={entry.id} className="space-y-1.5 rounded-lg border border-border bg-muted/20 p-3 text-xs">
                                            <div className="flex items-start justify-between gap-2">
                                                <div className="min-w-0">
                                                    <div className="break-words text-sm font-medium text-foreground">{medName}</div>
                                                    <div className="text-[11px] text-muted-foreground">{formatDateTime(entry.created_at)}</div>
                                                </div>
                                                <span
                                                    className={`shrink-0 font-mono text-sm font-semibold ${
                                                        isPositive
                                                            ? "text-emerald-600 dark:text-emerald-400"
                                                            : "text-destructive"
                                                    }`}
                                                >
                                                    {isPositive ? `+${entry.quantity_delta}` : String(entry.quantity_delta)}
                                                </span>
                                            </div>
                                            <div className="flex flex-wrap items-center gap-1.5">
                                                <Badge variant={getMovementBadgeVariant(entry.movement_type)}>
                                                    {MOVEMENT_LABELS[entry.movement_type] ?? entry.movement_type}
                                                </Badge>
                                                {entry.batch_number && (
                                                    <span className="font-mono text-[11px] text-muted-foreground">
                                                        Batch: {entry.batch_number}
                                                    </span>
                                                )}
                                            </div>
                                            {entry.reason && (
                                                <div className="break-words text-muted-foreground">{entry.reason}</div>
                                            )}
                                        </div>
                                    )
                                })}
                            </div>
                            <div className="hidden overflow-x-auto rounded-md border md:block">
                                <Table>
                                    <TableHeader>
                                        <TableRow>
                                            <TableHead>Date</TableHead>
                                            <TableHead>Medicine</TableHead>
                                            <TableHead>Type</TableHead>
                                            <TableHead className="text-right">Qty Delta</TableHead>
                                            <TableHead>Batch</TableHead>
                                            <TableHead>Reason</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {filteredMovements.map((entry) => {
                                        const medName =
                                            entry.medicine?.name ||
                                            medicineNameById.get(entry.medicine_id) ||
                                            "Unknown Medicine"
                                        const isPositive = entry.quantity_delta > 0
                                        return (
                                            <TableRow key={entry.id}>
                                                <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                                                    {formatDateTime(entry.created_at)}
                                                </TableCell>
                                                <TableCell className="font-medium">
                                                    {medName}
                                                </TableCell>
                                                <TableCell>
                                                    <Badge variant={getMovementBadgeVariant(entry.movement_type)}>
                                                        {MOVEMENT_LABELS[entry.movement_type] ?? entry.movement_type}
                                                    </Badge>
                                                </TableCell>
                                                <TableCell
                                                    className={`text-right font-mono font-semibold whitespace-nowrap ${
                                                        isPositive
                                                            ? "text-emerald-600 dark:text-emerald-400"
                                                            : "text-destructive"
                                                    }`}
                                                >
                                                    {isPositive
                                                        ? `+${entry.quantity_delta}`
                                                        : String(entry.quantity_delta)}
                                                </TableCell>
                                                <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                                                    {entry.batch_number || "—"}
                                                </TableCell>
                                                <TableCell className="max-w-[260px] truncate text-xs text-muted-foreground">
                                                    {entry.reason || "—"}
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

            <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Record Inventory Movement</DialogTitle>
                        <DialogDescription>
                            Entries are append-only and update medicine stock atomically.
                        </DialogDescription>
                    </DialogHeader>

                    <form onSubmit={handleSubmit} className="space-y-4">
                        <div className="space-y-2">
                            <Label htmlFor="ledger-medicine">Medicine</Label>
                            <Select
                                value={selectedMedicineId}
                                onValueChange={setSelectedMedicineId}
                            >
                                <SelectTrigger id="ledger-medicine" className="w-full">
                                    <SelectValue placeholder="Select medicine" />
                                </SelectTrigger>
                                <SelectContent>
                                    {medicines.map((med) => (
                                        <SelectItem key={med.id} value={med.id}>
                                            {med.name} (Stock: {med.stock ?? 0})
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>

                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                            <div className="space-y-2">
                                <Label htmlFor="ledger-type">Movement Type</Label>
                                <Select
                                    value={movementType}
                                    onValueChange={(value) =>
                                        setMovementType(value as InventoryMovementType)
                                    }
                                >
                                    <SelectTrigger id="ledger-type" className="w-full">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="restock">Restock (+)</SelectItem>
                                        <SelectItem value="dispense">Dispense (-)</SelectItem>
                                        <SelectItem value="return">Return (+)</SelectItem>
                                        <SelectItem value="expired">Expired (-)</SelectItem>
                                        <SelectItem value="adjustment">Adjustment (+/-)</SelectItem>
                                    </SelectContent>
                                </Select>
                            </div>

                            <div className="space-y-2">
                                <Label htmlFor="ledger-quantity">
                                    {movementType === "adjustment" ? "Quantity Delta" : "Quantity"}
                                </Label>
                                <Input
                                    id="ledger-quantity"
                                    type="number"
                                    step="1"
                                    placeholder={movementType === "adjustment" ? "e.g. -2 or 5" : "e.g. 10"}
                                    value={quantityInput}
                                    onChange={(e) => setQuantityInput(e.target.value)}
                                    required
                                />
                            </div>
                        </div>

                        {selectedMedicine && (
                            <p className="text-xs text-muted-foreground">
                                Current stock: <span className="font-medium">{selectedMedicine.stock ?? 0}</span>
                                {previewNormalized?.ok && (
                                    <>
                                        {" "}
                                        &rarr; Projected stock:{" "}
                                        <span
                                            className={`font-medium ${
                                                (selectedMedicine.stock ?? 0) + previewNormalized.delta < 0
                                                    ? "text-destructive"
                                                    : ""
                                            }`}
                                        >
                                            {(selectedMedicine.stock ?? 0) + previewNormalized.delta}
                                        </span>{" "}
                                        ({previewNormalized.delta > 0
                                            ? `+${previewNormalized.delta}`
                                            : previewNormalized.delta}
                                        )
                                    </>
                                )}
                            </p>
                        )}

                        <div className="space-y-2">
                            <Label htmlFor="ledger-batch">Batch Number (Optional)</Label>
                            <Input
                                id="ledger-batch"
                                maxLength={100}
                                placeholder="e.g. BATCH-2026-04"
                                value={batchNumber}
                                onChange={(e) => setBatchNumber(e.target.value)}
                            />
                        </div>

                        <div className="space-y-2">
                            <Label htmlFor="ledger-reason">
                                Reason {movementType === "adjustment" ? "(Required)" : "(Optional)"}
                            </Label>
                            <Textarea
                                id="ledger-reason"
                                rows={2}
                                maxLength={500}
                                placeholder={
                                    movementType === "adjustment"
                                        ? "Explain why stock is being adjusted"
                                        : "Supplier delivery, prescription dispense, or expiry note"
                                }
                                value={reason}
                                onChange={(e) => setReason(e.target.value)}
                                required={movementType === "adjustment"}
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
                                {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                                Save Movement
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>
        </div>
    )
}
