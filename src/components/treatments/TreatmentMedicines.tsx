"use client"

import { useState, useEffect } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Label } from "@/components/ui/label"
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from "@/components/ui/dialog"
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "@/components/ui/table"
import { Plus, Pill, Trash2, Loader2 } from "lucide-react"
import { TreatmentMedicine } from "@/types"
import { getClinicMedicines } from "@/actions/clinic-lookups"
import { addMedicineToTreatment, removeMedicineFromTreatment } from "@/actions/treatment-medicines"
import { toast } from "sonner"
import { useRouter } from "next/navigation"

interface CatalogItem {
    id: string
    name: string
    type?: string
    default_dosage?: string
    default_frequency?: string
    default_instructions?: string
    category?: string
}

interface TreatmentMedicinesProps {
    treatmentId: string
    patientId: string
    medicines: TreatmentMedicine[]
}

export function TreatmentMedicines({ treatmentId, patientId, medicines: initialMedicines }: TreatmentMedicinesProps) {
    const router = useRouter()
    const [medicines, setMedicines] = useState(initialMedicines)
    const [catalogMedicines, setCatalogMedicines] = useState<CatalogItem[]>([])
    const [open, setOpen] = useState(false)
    const [loading, setLoading] = useState(false)
    const [allergyWarning, setAllergyWarning] = useState<string | null>(null)
    const [overrideReason, setOverrideReason] = useState("")

    const [newMedicine, setNewMedicine] = useState({
        medicine_name: "",
        medicine_type: "",
        dosage: "",
        frequency: "",
        duration: "",
        special_instructions: "",
        quantity: "",
    })

    useEffect(() => {
        let cancelled = false
        getClinicMedicines().then(data => {
            if (!cancelled) setCatalogMedicines(data as CatalogItem[])
        })
        return () => { cancelled = true }
    }, [])

    function handleCatalogSelect(medicineName: string) {
        const med = catalogMedicines.find(m => m.name === medicineName)
        if (med) {
            setNewMedicine({
                ...newMedicine,
                medicine_name: med.name,
                medicine_type: med.type || "",
                dosage: med.default_dosage || "",
                frequency: med.default_frequency || "",
                special_instructions: med.default_instructions || "",
            })
        }
    }

    async function handleAddMedicine() {
        if (!newMedicine.medicine_name.trim()) {
            toast.error("Please select or enter a medicine name")
            return
        }

        setLoading(true)
        setAllergyWarning(null)
        try {
            const res = await addMedicineToTreatment({
                treatment_id: treatmentId,
                patient_id: patientId,
                medicine_name: newMedicine.medicine_name,
                medicine_type: newMedicine.medicine_type,
                dosage: newMedicine.dosage,
                frequency: newMedicine.frequency,
                duration: newMedicine.duration,
                special_instructions: newMedicine.special_instructions,
                quantity: newMedicine.quantity,
                allergy_override_reason: overrideReason.trim() || undefined,
            })

            if (res.error || !res.data) {
                if (res.allergyConflicts && res.allergyConflicts.length > 0) {
                    setAllergyWarning(res.error || "Severe drug allergy conflict detected.")
                }
                toast.error(res.error || "Failed to add medicine")
                return
            }

            toast.success("Medicine added to treatment")
            setMedicines(prev => [...prev, res.data as TreatmentMedicine])
            setNewMedicine({ medicine_name: "", medicine_type: "", dosage: "", frequency: "", duration: "", special_instructions: "", quantity: "" })
            setOverrideReason("")
            setAllergyWarning(null)
            setOpen(false)
            router.refresh()
        } catch (error) {
            toast.error("Failed to add medicine")
            console.error(error)
        } finally {
            setLoading(false)
        }
    }

    async function handleRemoveMedicine(id: string) {
        try {
            const res = await removeMedicineFromTreatment(id, treatmentId)

            if (res.error) {
                toast.error(res.error || "Failed to remove medicine")
                return
            }

            toast.success("Medicine removed")
            setMedicines(medicines.filter(m => m.id !== id))
            router.refresh()
        } catch (_error) {
            toast.error("An error occurred")
        }
    }

    return (
        <Card className="md:col-span-2">
            <CardHeader>
                <div className="flex items-center justify-between">
                    <CardTitle className="flex items-center gap-2">
                        <Pill className="h-5 w-5" />
                        Prescribed Medicines
                    </CardTitle>
                    <Dialog open={open} onOpenChange={setOpen}>
                        <DialogTrigger asChild>
                            <Button size="sm">
                                <Plus className="mr-2 h-4 w-4" /> Add Medicine
                            </Button>
                        </DialogTrigger>
                        <DialogContent className="max-w-lg">
                            <DialogHeader>
                                <DialogTitle>Add Medicine to Treatment</DialogTitle>
                                <DialogDescription>Select from catalog or enter manually.</DialogDescription>
                            </DialogHeader>
                            <div className="space-y-4 pt-2">
                                <div className="grid gap-3 grid-cols-2">
                                    <div className="space-y-2 col-span-2">
                                        <Label>Medicine Name</Label>
                                        <Select
                                            value={newMedicine.medicine_name}
                                            onValueChange={(val) => { handleCatalogSelect(val) }}
                                        >
                                            <SelectTrigger>
                                                <SelectValue placeholder="Select from catalog" />
                                            </SelectTrigger>
                                            <SelectContent>
                                                {catalogMedicines.map(m => (
                                                    <SelectItem key={m.id} value={m.name}>{m.name}</SelectItem>
                                                ))}
                                            </SelectContent>
                                        </Select>
                                    </div>
                                    <div className="space-y-2">
                                        <Label>Dosage</Label>
                                        <Input
                                            placeholder="e.g. 500mg"
                                            value={newMedicine.dosage}
                                            onChange={(e) => setNewMedicine({ ...newMedicine, dosage: e.target.value })}
                                        />
                                    </div>
                                    <div className="space-y-2">
                                        <Label>Frequency</Label>
                                        <Input
                                            placeholder="e.g. Twice daily"
                                            value={newMedicine.frequency}
                                            onChange={(e) => setNewMedicine({ ...newMedicine, frequency: e.target.value })}
                                        />
                                    </div>
                                    <div className="space-y-2">
                                        <Label>Duration</Label>
                                        <Input
                                            placeholder="e.g. 7 days"
                                            value={newMedicine.duration}
                                            onChange={(e) => setNewMedicine({ ...newMedicine, duration: e.target.value })}
                                        />
                                    </div>
                                    <div className="space-y-2">
                                        <Label>Quantity</Label>
                                        <Input
                                            placeholder="e.g. 14 tablets"
                                            value={newMedicine.quantity}
                                            onChange={(e) => setNewMedicine({ ...newMedicine, quantity: e.target.value })}
                                        />
                                    </div>
                                </div>
                                <div className="space-y-2">
                                    <Label>Special Instructions</Label>
                                    <Textarea
                                        placeholder="Take after meals, avoid sunlight..."
                                        className="resize-none h-16"
                                        value={newMedicine.special_instructions}
                                        onChange={(e) => setNewMedicine({ ...newMedicine, special_instructions: e.target.value })}
                                    />
                                </div>
                                {allergyWarning && (
                                    <div role="alert" className="rounded-md border border-rose-500/40 bg-rose-500/10 p-3 space-y-2 text-xs text-rose-700 dark:text-rose-200">
                                        <p className="font-medium">{allergyWarning}</p>
                                        <Input
                                            placeholder="Document clinical override reason to proceed..."
                                            value={overrideReason}
                                            onChange={(e) => setOverrideReason(e.target.value)}
                                        />
                                    </div>
                                )}
                                <Button onClick={handleAddMedicine} disabled={loading} className="w-full">
                                    {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                                    Add Medicine
                                </Button>
                            </div>
                        </DialogContent>
                    </Dialog>
                </div>
            </CardHeader>
            <CardContent>
                {medicines.length === 0 ? (
                    <p className="text-center text-muted-foreground text-sm py-6">No medicines added yet. Click &quot;Add Medicine&quot; to get started.</p>
                ) : (
                    <div className="border rounded-md">
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>Medicine</TableHead>
                                    <TableHead>Dosage</TableHead>
                                    <TableHead>Frequency</TableHead>
                                    <TableHead>Duration</TableHead>
                                    <TableHead>Instructions</TableHead>
                                    <TableHead className="text-right">Action</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {medicines.map((med) => (
                                    <TableRow key={med.id}>
                                        <TableCell className="font-medium">{med.medicine_name}</TableCell>
                                        <TableCell>{med.dosage || '—'}</TableCell>
                                        <TableCell>{med.frequency || '—'}</TableCell>
                                        <TableCell>{med.duration || '—'}</TableCell>
                                        <TableCell className="text-muted-foreground max-w-[200px] truncate">{med.special_instructions || '—'}</TableCell>
                                        <TableCell className="text-right">
                                            <AlertDialog>
                                                <AlertDialogTrigger asChild>
                                                    <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-destructive">
                                                        <Trash2 className="h-4 w-4" />
                                                    </Button>
                                                </AlertDialogTrigger>
                                                <AlertDialogContent>
                                                    <AlertDialogHeader>
                                                        <AlertDialogTitle>Remove medicine?</AlertDialogTitle>
                                                        <AlertDialogDescription>
                                                            This will remove <strong>{med.medicine_name}</strong> from this treatment.
                                                        </AlertDialogDescription>
                                                    </AlertDialogHeader>
                                                    <AlertDialogFooter>
                                                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                                                        <AlertDialogAction onClick={() => handleRemoveMedicine(med.id)} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                                                            Remove
                                                        </AlertDialogAction>
                                                    </AlertDialogFooter>
                                                </AlertDialogContent>
                                            </AlertDialog>
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    </div>
                )}
            </CardContent>
        </Card>
    )
}
