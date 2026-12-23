"use client"

import { useState } from "react"
import { format, isValid, parseISO } from "date-fns"
import { toast } from "sonner"
import {
    AlertTriangle,
    ChevronDown,
    ChevronUp,
    Loader2,
    Plus,
    RefreshCw,
} from "lucide-react"
import {
    getPregnancyAncVisits,
    saveAncVisit,
    type AncVisitRecord,
} from "@/actions/anc-visits"
import {
    FETAL_HEART_RATE_MAX,
    FETAL_HEART_RATE_MIN,
    FUNDAL_HEIGHT_CM_MAX,
    FUNDAL_HEIGHT_CM_MIN,
    GESTATIONAL_WEEKS_MAX,
    GESTATIONAL_WEEKS_MIN,
    WEIGHT_KG_MAX,
    WEIGHT_KG_MIN,
} from "@/lib/clinical/anc-schema"
import { Button } from "@/components/ui/button"
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"

interface AncVisitsPanelProps {
    pregnancyId: string
    patientId: string
    canWriteEncounters: boolean
}

function getTodayIsoDate(): string {
    return format(new Date(), "yyyy-MM-dd")
}

function createDefaultForm() {
    return {
        visit_date: getTodayIsoDate(),
        gestational_weeks: "",
        weight_kg: "",
        bp: "",
        fundal_height_cm: "",
        fetal_heart_rate: "",
        presentation: "",
        urine_protein: "",
        next_visit_date: "",
        notes: "",
    }
}

function formatVisitDate(value: string | null | undefined): string {
    if (!value) return "—"
    const parsed = /^\d{4}-\d{2}-\d{2}$/.test(value) ? parseISO(`${value}T00:00:00`) : parseISO(value)
    if (!isValid(parsed)) return value
    return format(parsed, "dd MMM yyyy")
}

function parseOptionalNumber(raw: string): number | null {
    const trimmed = raw.trim()
    if (!trimmed) return null
    return Number(trimmed)
}

export function AncVisitsPanel({
    pregnancyId,
    patientId,
    canWriteEncounters,
}: AncVisitsPanelProps) {
    const [isExpanded, setIsExpanded] = useState(false)
    const [hasLoaded, setHasLoaded] = useState(false)
    const [isLoading, setIsLoading] = useState(false)
    const [loadError, setLoadError] = useState<string | null>(null)
    const [visits, setVisits] = useState<AncVisitRecord[]>([])

    const [dialogOpen, setDialogOpen] = useState(false)
    const [isSaving, setIsSaving] = useState(false)
    const [form, setForm] = useState(createDefaultForm)

    async function loadVisits() {
        setIsLoading(true)
        setLoadError(null)
        try {
            const res = await getPregnancyAncVisits(pregnancyId)
            if (!res.success) {
                setLoadError(res.error || "Failed to load antenatal visits")
                setHasLoaded(true)
                return
            }
            setVisits(res.data)
            setHasLoaded(true)
        } catch {
            setLoadError("Failed to load antenatal visits")
            setHasLoaded(true)
        } finally {
            setIsLoading(false)
        }
    }

    function handleToggleExpand() {
        const nextExpanded = !isExpanded
        setIsExpanded(nextExpanded)
        if (nextExpanded && !hasLoaded && !isLoading) {
            void loadVisits()
        }
    }

    async function handleSaveVisit(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault()

        if (!form.visit_date) {
            toast.error("Visit date is required")
            return
        }

        const gestationalWeeks = parseOptionalNumber(form.gestational_weeks)
        if (
            gestationalWeeks !== null &&
            (!Number.isFinite(gestationalWeeks) ||
                gestationalWeeks < GESTATIONAL_WEEKS_MIN ||
                gestationalWeeks > GESTATIONAL_WEEKS_MAX)
        ) {
            toast.error(
                `Gestational weeks must be between ${GESTATIONAL_WEEKS_MIN} and ${GESTATIONAL_WEEKS_MAX}`
            )
            return
        }

        const weightKg = parseOptionalNumber(form.weight_kg)
        if (
            weightKg !== null &&
            (!Number.isFinite(weightKg) || weightKg < WEIGHT_KG_MIN || weightKg > WEIGHT_KG_MAX)
        ) {
            toast.error(`Weight must be between ${WEIGHT_KG_MIN} and ${WEIGHT_KG_MAX} kg`)
            return
        }

        const fundalHeightCm = parseOptionalNumber(form.fundal_height_cm)
        if (
            fundalHeightCm !== null &&
            (!Number.isFinite(fundalHeightCm) ||
                fundalHeightCm < FUNDAL_HEIGHT_CM_MIN ||
                fundalHeightCm > FUNDAL_HEIGHT_CM_MAX)
        ) {
            toast.error(
                `Fundal height must be between ${FUNDAL_HEIGHT_CM_MIN} and ${FUNDAL_HEIGHT_CM_MAX} cm`
            )
            return
        }

        const fetalHeartRate = parseOptionalNumber(form.fetal_heart_rate)
        if (
            fetalHeartRate !== null &&
            (!Number.isInteger(fetalHeartRate) ||
                fetalHeartRate < FETAL_HEART_RATE_MIN ||
                fetalHeartRate > FETAL_HEART_RATE_MAX)
        ) {
            toast.error(
                `Fetal heart rate must be a whole number between ${FETAL_HEART_RATE_MIN} and ${FETAL_HEART_RATE_MAX} bpm`
            )
            return
        }

        setIsSaving(true)
        try {
            const res = await saveAncVisit({
                pregnancy_id: pregnancyId,
                patient_id: patientId,
                visit_date: form.visit_date,
                gestational_weeks: gestationalWeeks,
                weight_kg: weightKg,
                bp: form.bp.trim() || null,
                fundal_height_cm: fundalHeightCm,
                fetal_heart_rate: fetalHeartRate,
                presentation: form.presentation.trim() || null,
                urine_protein: form.urine_protein.trim() || null,
                next_visit_date: form.next_visit_date || null,
                notes: form.notes.trim() || null,
            })

            if (!res.success) {
                toast.error(res.error || "Failed to save antenatal visit")
                return
            }

            toast.success("Antenatal visit recorded")
            setForm(createDefaultForm())
            setDialogOpen(false)
            setIsExpanded(true)
            await loadVisits()
        } catch {
            toast.error("Failed to save antenatal visit")
        } finally {
            setIsSaving(false)
        }
    }

    return (
        <div className="border-t pt-3 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={handleToggleExpand}
                    aria-expanded={isExpanded}
                    className="px-2 h-8 text-xs font-medium"
                >
                    {isExpanded ? (
                        <ChevronUp className="mr-1.5 h-4 w-4" />
                    ) : (
                        <ChevronDown className="mr-1.5 h-4 w-4" />
                    )}
                    Antenatal (ANC) Visits
                    {hasLoaded && !loadError ? ` (${visits.length})` : ""}
                </Button>

                {canWriteEncounters && (
                    <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
                        <DialogTrigger asChild>
                            <Button type="button" variant="outline" size="sm" className="h-8">
                                <Plus className="mr-1.5 h-3.5 w-3.5" />
                                Add ANC Visit
                            </Button>
                        </DialogTrigger>
                        <DialogContent className="sm:max-w-xl max-h-[90vh] overflow-y-auto">
                            <DialogHeader>
                                <DialogTitle>Record Antenatal (ANC) Visit</DialogTitle>
                                <DialogDescription>
                                    Log routine obstetric measurements and follow-up plan for this pregnancy.
                                </DialogDescription>
                            </DialogHeader>
                            <form onSubmit={handleSaveVisit} className="space-y-4 pt-2">
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <div className="space-y-2">
                                        <Label htmlFor={`anc-date-${pregnancyId}`}>Visit Date</Label>
                                        <Input
                                            id={`anc-date-${pregnancyId}`}
                                            type="date"
                                            required
                                            value={form.visit_date}
                                            onChange={(e) =>
                                                setForm((prev) => ({ ...prev, visit_date: e.target.value }))
                                            }
                                        />
                                    </div>
                                    <div className="space-y-2">
                                        <Label htmlFor={`anc-next-${pregnancyId}`}>Next Visit Date</Label>
                                        <Input
                                            id={`anc-next-${pregnancyId}`}
                                            type="date"
                                            value={form.next_visit_date}
                                            onChange={(e) =>
                                                setForm((prev) => ({ ...prev, next_visit_date: e.target.value }))
                                            }
                                        />
                                    </div>
                                    <div className="space-y-2">
                                        <Label htmlFor={`anc-weeks-${pregnancyId}`}>Gestational Weeks</Label>
                                        <Input
                                            id={`anc-weeks-${pregnancyId}`}
                                            type="number"
                                            step="0.1"
                                            min={GESTATIONAL_WEEKS_MIN}
                                            max={GESTATIONAL_WEEKS_MAX}
                                            placeholder="e.g. 28.5"
                                            value={form.gestational_weeks}
                                            onChange={(e) =>
                                                setForm((prev) => ({ ...prev, gestational_weeks: e.target.value }))
                                            }
                                        />
                                    </div>
                                    <div className="space-y-2">
                                        <Label htmlFor={`anc-weight-${pregnancyId}`}>Weight (kg)</Label>
                                        <Input
                                            id={`anc-weight-${pregnancyId}`}
                                            type="number"
                                            step="0.1"
                                            min={WEIGHT_KG_MIN}
                                            max={WEIGHT_KG_MAX}
                                            placeholder="e.g. 62.5"
                                            value={form.weight_kg}
                                            onChange={(e) =>
                                                setForm((prev) => ({ ...prev, weight_kg: e.target.value }))
                                            }
                                        />
                                    </div>
                                    <div className="space-y-2">
                                        <Label htmlFor={`anc-bp-${pregnancyId}`}>Blood Pressure</Label>
                                        <Input
                                            id={`anc-bp-${pregnancyId}`}
                                            maxLength={30}
                                            placeholder="e.g. 120/80"
                                            value={form.bp}
                                            onChange={(e) =>
                                                setForm((prev) => ({ ...prev, bp: e.target.value }))
                                            }
                                        />
                                    </div>
                                    <div className="space-y-2">
                                        <Label htmlFor={`anc-fh-${pregnancyId}`}>Fundal Height (cm)</Label>
                                        <Input
                                            id={`anc-fh-${pregnancyId}`}
                                            type="number"
                                            step="0.1"
                                            min={FUNDAL_HEIGHT_CM_MIN}
                                            max={FUNDAL_HEIGHT_CM_MAX}
                                            placeholder="e.g. 28"
                                            value={form.fundal_height_cm}
                                            onChange={(e) =>
                                                setForm((prev) => ({ ...prev, fundal_height_cm: e.target.value }))
                                            }
                                        />
                                    </div>
                                    <div className="space-y-2">
                                        <Label htmlFor={`anc-fhr-${pregnancyId}`}>Fetal Heart Rate (bpm)</Label>
                                        <Input
                                            id={`anc-fhr-${pregnancyId}`}
                                            type="number"
                                            step="1"
                                            min={FETAL_HEART_RATE_MIN}
                                            max={FETAL_HEART_RATE_MAX}
                                            placeholder="60–240"
                                            value={form.fetal_heart_rate}
                                            onChange={(e) =>
                                                setForm((prev) => ({ ...prev, fetal_heart_rate: e.target.value }))
                                            }
                                        />
                                    </div>
                                    <div className="space-y-2">
                                        <Label htmlFor={`anc-pres-${pregnancyId}`}>Presentation</Label>
                                        <Input
                                            id={`anc-pres-${pregnancyId}`}
                                            maxLength={100}
                                            placeholder="e.g. Cephalic"
                                            value={form.presentation}
                                            onChange={(e) =>
                                                setForm((prev) => ({ ...prev, presentation: e.target.value }))
                                            }
                                        />
                                    </div>
                                    <div className="space-y-2 md:col-span-2">
                                        <Label htmlFor={`anc-urine-${pregnancyId}`}>Urine Protein</Label>
                                        <Input
                                            id={`anc-urine-${pregnancyId}`}
                                            maxLength={50}
                                            placeholder="e.g. Nil, Trace, 1+"
                                            value={form.urine_protein}
                                            onChange={(e) =>
                                                setForm((prev) => ({ ...prev, urine_protein: e.target.value }))
                                            }
                                        />
                                    </div>
                                    <div className="space-y-2 md:col-span-2">
                                        <Label htmlFor={`anc-notes-${pregnancyId}`}>Clinical Notes</Label>
                                        <Textarea
                                            id={`anc-notes-${pregnancyId}`}
                                            maxLength={2000}
                                            placeholder="Observations, fetal movement, counseling..."
                                            value={form.notes}
                                            onChange={(e) =>
                                                setForm((prev) => ({ ...prev, notes: e.target.value }))
                                            }
                                        />
                                    </div>
                                </div>
                                <DialogFooter>
                                    <Button type="submit" disabled={isSaving} className="w-full sm:w-auto">
                                        {isSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                                        Save ANC Visit
                                    </Button>
                                </DialogFooter>
                            </form>
                        </DialogContent>
                    </Dialog>
                )}
            </div>

            {isExpanded && (
                <div className="space-y-3">
                    {isLoading ? (
                        <div className="flex items-center justify-center gap-2 py-4 text-xs text-muted-foreground">
                            <Loader2 className="h-4 w-4 animate-spin" />
                            <span>Loading antenatal visits...</span>
                        </div>
                    ) : loadError ? (
                        <div
                            role="alert"
                            className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive"
                        >
                            <div className="flex items-center gap-2">
                                <AlertTriangle className="h-4 w-4 shrink-0" />
                                <span>{loadError}</span>
                            </div>
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-7 w-full sm:w-auto"
                                onClick={() => void loadVisits()}
                            >
                                <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                                Retry
                            </Button>
                        </div>
                    ) : visits.length === 0 ? (
                        <p className="text-xs text-muted-foreground py-3 px-2">
                            No antenatal visits recorded yet.
                        </p>
                    ) : (
                        <div className="overflow-x-auto rounded-md border">
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead className="whitespace-nowrap">Date</TableHead>
                                        <TableHead className="whitespace-nowrap">GA (wks)</TableHead>
                                        <TableHead className="whitespace-nowrap">Weight (kg)</TableHead>
                                        <TableHead className="whitespace-nowrap">BP</TableHead>
                                        <TableHead className="whitespace-nowrap">FH (cm)</TableHead>
                                        <TableHead className="whitespace-nowrap">FHR (bpm)</TableHead>
                                        <TableHead className="whitespace-nowrap">Presentation</TableHead>
                                        <TableHead className="whitespace-nowrap">Urine Protein</TableHead>
                                        <TableHead className="whitespace-nowrap">Next Visit</TableHead>
                                        <TableHead>Notes</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {visits.map((visit) => (
                                        <TableRow key={visit.id}>
                                            <TableCell className="whitespace-nowrap font-medium text-xs">
                                                {formatVisitDate(visit.visit_date)}
                                            </TableCell>
                                            <TableCell className="whitespace-nowrap text-xs">
                                                {visit.gestational_weeks ?? "—"}
                                            </TableCell>
                                            <TableCell className="whitespace-nowrap text-xs">
                                                {visit.weight_kg ?? "—"}
                                            </TableCell>
                                            <TableCell className="whitespace-nowrap text-xs">
                                                {visit.bp || "—"}
                                            </TableCell>
                                            <TableCell className="whitespace-nowrap text-xs">
                                                {visit.fundal_height_cm ?? "—"}
                                            </TableCell>
                                            <TableCell className="whitespace-nowrap text-xs">
                                                {visit.fetal_heart_rate ?? "—"}
                                            </TableCell>
                                            <TableCell className="whitespace-nowrap text-xs">
                                                {visit.presentation || "—"}
                                            </TableCell>
                                            <TableCell className="whitespace-nowrap text-xs">
                                                {visit.urine_protein || "—"}
                                            </TableCell>
                                            <TableCell className="whitespace-nowrap text-xs">
                                                {formatVisitDate(visit.next_visit_date)}
                                            </TableCell>
                                            <TableCell className="min-w-[160px] max-w-[260px] text-xs text-muted-foreground whitespace-pre-wrap break-words">
                                                {visit.notes || "—"}
                                            </TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        </div>
                    )}
                </div>
            )}
        </div>
    )
}
