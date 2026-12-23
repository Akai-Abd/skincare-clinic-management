"use client"

import { useEffect, useState } from "react"
import { createPortal } from "react-dom"
import { useRouter } from "next/navigation"
import { format, isValid, parseISO } from "date-fns"
import { toast } from "sonner"
import {
    AlertTriangle,
    Baby,
    FileBadge2,
    Loader2,
    Plus,
    Printer,
    RefreshCw,
    Send,
    ShieldCheck,
    Stethoscope,
    Syringe,
} from "lucide-react"
import {
    createReferral,
    getPatientClinicalRecords,
    issueMedicalCertificate,
    saveDentalChartEntry,
    saveImmunization,
    savePregnancy,
    updateReferralStatus,
    type DentalChartRecord,
    type ImmunizationRecord,
    type MedicalCertificateRecord,
    type PregnancyRecord,
    type ReferralRecord,
} from "@/actions/clinical"
import { calculatePregnancyDates } from "@/lib/clinical/safety"
import { AncVisitsPanel } from "@/components/patients/AncVisitsPanel"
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
    DialogTrigger,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"

export interface PatientClinicalRecordsData {
    dentalChart: DentalChartRecord[]
    immunizations: ImmunizationRecord[]
    pregnancies: PregnancyRecord[]
    certificates: MedicalCertificateRecord[]
    referrals: ReferralRecord[]
}

interface PatientClinicalRecordsProps {
    patientId: string
    patientName: string
    permissions: string[]
    initialData: PatientClinicalRecordsData
    initialError?: string
}

type DentalStatus = DentalChartRecord["status"]
type ImmunizationStatus = ImmunizationRecord["status"]
type CertificateType = MedicalCertificateRecord["certificate_type"]
type ReferralStatus = ReferralRecord["status"]
type ReferralUrgency = ReferralRecord["urgency"]
type ReferralDirection = ReferralRecord["direction"]

const CERTIFICATE_TYPE_LABELS: Record<CertificateType, string> = {
    sick_leave: "Sick Leave",
    fitness: "Medical Fitness",
    immunization: "Immunization",
    discharge_summary: "Discharge Summary",
    attendance: "Attendance",
    custom: "Custom",
}

const REFERRAL_STATUS_TRANSITIONS: Record<ReferralStatus, readonly ReferralStatus[]> = {
    draft: ["sent", "cancelled"],
    sent: ["accepted", "completed", "cancelled"],
    accepted: ["completed", "cancelled"],
    completed: [],
    cancelled: [],
}

const REFERRAL_ACTION_LABELS: Record<ReferralStatus, string> = {
    draft: "Draft",
    sent: "Mark Sent",
    accepted: "Accept",
    completed: "Complete",
    cancelled: "Cancel",
}

const STATUS_BADGE_CLASSES: Record<string, string> = {
    existing: "bg-slate-500/10 text-slate-600 dark:text-slate-300 border-slate-500/20",
    planned: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20",
    in_progress: "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20",
    completed: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20",
    scheduled: "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20",
    administered: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20",
    deferred: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20",
    declined: "bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/20",
    ongoing: "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20",
    live_birth: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20",
    draft: "bg-slate-500/10 text-slate-600 dark:text-slate-300 border-slate-500/20",
    sent: "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20",
    accepted: "bg-teal-500/10 text-teal-600 dark:text-teal-400 border-teal-500/20",
    cancelled: "bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/20",
    urgent: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20",
    emergency: "bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/20",
    routine: "bg-slate-500/10 text-slate-600 dark:text-slate-300 border-slate-500/20",
}

function formatClinicalDate(value: string | null | undefined, withTime = false): string {
    if (!value) return "—"
    const parsed = /^\d{4}-\d{2}-\d{2}$/.test(value) ? parseISO(`${value}T00:00:00`) : parseISO(value)
    if (!isValid(parsed)) return value
    return format(parsed, withTime ? "dd MMM yyyy, hh:mm a" : "dd MMM yyyy")
}

function formatLabel(value: string): string {
    return value.replace(/_/g, " ")
}

const DEFAULT_DENTAL_FORM = {
    tooth_number: "",
    surfaces: "",
    condition: "",
    status: "planned" as DentalStatus,
    notes: "",
}

const DEFAULT_IMMUNIZATION_FORM = {
    vaccine_name: "",
    dose_number: "1",
    due_date: "",
    given_date: "",
    status: "administered" as ImmunizationStatus,
    batch_number: "",
}

const DEFAULT_PREGNANCY_FORM = {
    lmp_date: "",
    gravidity: "1",
    parity: "0",
    abortions: "0",
    living: "0",
    high_risk: false,
}

const DEFAULT_CERTIFICATE_FORM = {
    certificate_type: "sick_leave" as CertificateType,
    title: "",
    body: "",
    valid_from: "",
    valid_until: "",
}

const DEFAULT_REFERRAL_FORM = {
    direction: "outgoing" as ReferralDirection,
    target_specialty: "",
    target_doctor_or_facility: "",
    urgency: "routine" as ReferralUrgency,
    status: "sent" as "draft" | "sent",
    reason: "",
    clinical_summary: "",
}

function CertificateDocument({
    certificate,
    patientName,
}: {
    certificate: MedicalCertificateRecord
    patientName: string
}) {
    return (
        <div className="rounded-lg border p-6 space-y-5 bg-background text-foreground print:rounded-none print:border-0 print:p-0 print:bg-white print:text-black">
            <div className="border-b pb-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="space-y-1">
                    <p className="text-xs uppercase tracking-wider text-muted-foreground print:text-neutral-600">
                        {CERTIFICATE_TYPE_LABELS[certificate.certificate_type] ??
                            formatLabel(certificate.certificate_type)}
                    </p>
                    <h2 className="text-xl font-bold break-words">{certificate.title}</h2>
                    <p className="text-sm text-muted-foreground print:text-neutral-700">
                        Patient: <span className="font-medium text-foreground print:text-black">{patientName}</span>
                    </p>
                </div>
                <div className="text-xs text-muted-foreground print:text-neutral-700 sm:text-right space-y-1">
                    <p>Issued: {formatClinicalDate(certificate.issued_at, true)}</p>
                    {(certificate.valid_from || certificate.valid_until) && (
                        <p>
                            Valid: {formatClinicalDate(certificate.valid_from)} –{" "}
                            {formatClinicalDate(certificate.valid_until)}
                        </p>
                    )}
                </div>
            </div>

            <p className="text-sm leading-relaxed whitespace-pre-wrap break-words">
                {certificate.body}
            </p>

            <div className="border-t pt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs break-inside-avoid">
                <div className="flex items-center gap-1.5 text-muted-foreground print:text-neutral-700">
                    <ShieldCheck className="h-4 w-4 shrink-0" />
                    <span>Verification Code</span>
                </div>
                <code className="rounded bg-muted px-2.5 py-1 font-mono text-xs break-all print:bg-neutral-100 print:text-black">
                    {certificate.verification_code}
                </code>
            </div>
        </div>
    )
}

export function PatientClinicalRecords({
    patientId,
    patientName,
    permissions,
    initialData,
    initialError,
}: PatientClinicalRecordsProps) {
    const router = useRouter()
    const permissionSet = new Set(permissions)
    const canWriteEncounters = permissionSet.has("encounters:write")
    const canWriteVitals = permissionSet.has("vitals:write")
    const canSignEncounters = permissionSet.has("encounters:sign")

    const [records, setRecords] = useState<PatientClinicalRecordsData>(initialData)
    const [loadError, setLoadError] = useState<string | null>(initialError ?? null)
    const [isRefreshing, setIsRefreshing] = useState(false)

    const [dentalOpen, setDentalOpen] = useState(false)
    const [dentalSaving, setDentalSaving] = useState(false)
    const [dentalForm, setDentalForm] = useState(DEFAULT_DENTAL_FORM)

    const [immunizationOpen, setImmunizationOpen] = useState(false)
    const [immunizationSaving, setImmunizationSaving] = useState(false)
    const [immunizationForm, setImmunizationForm] = useState(DEFAULT_IMMUNIZATION_FORM)

    const [pregnancyOpen, setPregnancyOpen] = useState(false)
    const [pregnancySaving, setPregnancySaving] = useState(false)
    const [pregnancyForm, setPregnancyForm] = useState(DEFAULT_PREGNANCY_FORM)

    const [certificateOpen, setCertificateOpen] = useState(false)
    const [certificateSaving, setCertificateSaving] = useState(false)
    const [certificateForm, setCertificateForm] = useState(DEFAULT_CERTIFICATE_FORM)
    const [printingCertificate, setPrintingCertificate] = useState<MedicalCertificateRecord | null>(null)

    const [referralOpen, setReferralOpen] = useState(false)
    const [referralSaving, setReferralSaving] = useState(false)
    const [referralForm, setReferralForm] = useState(DEFAULT_REFERRAL_FORM)
    const [updatingReferralId, setUpdatingReferralId] = useState<string | null>(null)

    useEffect(() => {
        if (!printingCertificate) return
        document.body.dataset.printingCertificate = "true"
        return () => {
            delete document.body.dataset.printingCertificate
        }
    }, [printingCertificate])

    async function refreshRecords(): Promise<PatientClinicalRecordsData | null> {
        setIsRefreshing(true)
        try {
            const res = await getPatientClinicalRecords(patientId)
            if (!res.success) {
                setLoadError(res.error)
                toast.error(res.error)
                return null
            }
            const next: PatientClinicalRecordsData = {
                dentalChart: res.dentalChart,
                immunizations: res.immunizations,
                pregnancies: res.pregnancies,
                certificates: res.certificates,
                referrals: res.referrals,
            }
            setRecords(next)
            setLoadError(null)
            router.refresh()
            return next
        } catch {
            toast.error("Failed to refresh clinical records")
            return null
        } finally {
            setIsRefreshing(false)
        }
    }

    async function handleSaveDental(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault()
        const toothNumber = dentalForm.tooth_number.trim()
        if (!/^[1-8][1-8]$/.test(toothNumber)) {
            toast.error("Enter a valid FDI tooth number (11–88)")
            return
        }
        const condition = dentalForm.condition.trim()
        if (!condition) {
            toast.error("Condition is required")
            return
        }
        const surfaces = dentalForm.surfaces
            .split(",")
            .map((part) => part.trim())
            .filter(Boolean)
            .slice(0, 6)

        setDentalSaving(true)
        try {
            const res = await saveDentalChartEntry({
                patient_id: patientId,
                tooth_number: toothNumber,
                surfaces,
                condition,
                status: dentalForm.status,
                notes: dentalForm.notes.trim() || undefined,
            })
            if (!res.success) {
                toast.error(res.error || "Failed to save dental entry")
                return
            }
            toast.success("Dental chart entry saved")
            setDentalForm(DEFAULT_DENTAL_FORM)
            setDentalOpen(false)
            await refreshRecords()
        } catch {
            toast.error("Failed to save dental entry")
        } finally {
            setDentalSaving(false)
        }
    }

    async function handleSaveImmunization(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault()
        const vaccineName = immunizationForm.vaccine_name.trim()
        if (!vaccineName) {
            toast.error("Vaccine name is required")
            return
        }
        setImmunizationSaving(true)
        try {
            const res = await saveImmunization({
                patient_id: patientId,
                vaccine_name: vaccineName,
                dose_number: Number(immunizationForm.dose_number),
                due_date: immunizationForm.due_date || undefined,
                given_date: immunizationForm.given_date || undefined,
                status: immunizationForm.status,
                batch_number: immunizationForm.batch_number.trim() || undefined,
            })
            if (!res.success) {
                toast.error(res.error || "Failed to save immunization")
                return
            }
            toast.success("Immunization record saved")
            setImmunizationForm(DEFAULT_IMMUNIZATION_FORM)
            setImmunizationOpen(false)
            await refreshRecords()
        } catch {
            toast.error("Failed to save immunization")
        } finally {
            setImmunizationSaving(false)
        }
    }

    async function handleSavePregnancy(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (!pregnancyForm.lmp_date) {
            toast.error("LMP date is required")
            return
        }
        setPregnancySaving(true)
        try {
            const res = await savePregnancy({
                patient_id: patientId,
                lmp_date: pregnancyForm.lmp_date,
                gravidity: Number(pregnancyForm.gravidity),
                parity: Number(pregnancyForm.parity),
                abortions: Number(pregnancyForm.abortions),
                living: Number(pregnancyForm.living),
                high_risk: pregnancyForm.high_risk,
            })
            if (!res.success) {
                toast.error(res.error || "Failed to save pregnancy record")
                return
            }
            toast.success(
                "edd" in res && res.edd
                    ? `Pregnancy recorded (EDD: ${formatClinicalDate(res.edd)})`
                    : "Pregnancy recorded"
            )
            setPregnancyForm(DEFAULT_PREGNANCY_FORM)
            setPregnancyOpen(false)
            await refreshRecords()
        } catch {
            toast.error("Failed to save pregnancy record")
        } finally {
            setPregnancySaving(false)
        }
    }

    async function handleIssueCertificate(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault()
        const title = certificateForm.title.trim()
        const body = certificateForm.body.trim()
        if (title.length < 2 || body.length < 10) {
            toast.error("Enter a title and certificate body (at least 10 characters)")
            return
        }
        setCertificateSaving(true)
        try {
            const res = await issueMedicalCertificate({
                patient_id: patientId,
                certificate_type: certificateForm.certificate_type,
                title,
                body,
                valid_from: certificateForm.valid_from || undefined,
                valid_until: certificateForm.valid_until || undefined,
            })
            if (!res.success) {
                toast.error(res.error || "Failed to issue certificate")
                return
            }
            const issuedId = "id" in res ? String(res.id) : undefined
            const verificationCode = "verification_code" in res ? String(res.verification_code) : undefined
            toast.success(
                verificationCode
                    ? `Certificate issued (${verificationCode})`
                    : "Medical certificate issued"
            )
            setCertificateForm(DEFAULT_CERTIFICATE_FORM)
            setCertificateOpen(false)
            const refreshed = await refreshRecords()
            if (refreshed && issuedId) {
                const created = refreshed.certificates.find((item) => item.id === issuedId)
                if (created) setPrintingCertificate(created)
            }
        } catch {
            toast.error("Failed to issue certificate")
        } finally {
            setCertificateSaving(false)
        }
    }

    async function handleCreateReferral(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault()
        const targetSpecialty = referralForm.target_specialty.trim()
        const targetDoctor = referralForm.target_doctor_or_facility.trim()
        const reason = referralForm.reason.trim()
        if (targetSpecialty.length < 2 || targetDoctor.length < 2 || reason.length < 3) {
            toast.error("Fill in target specialty, doctor/facility, and reason")
            return
        }
        setReferralSaving(true)
        try {
            const res = await createReferral({
                patient_id: patientId,
                direction: referralForm.direction,
                target_specialty: targetSpecialty,
                target_doctor_or_facility: targetDoctor,
                urgency: referralForm.urgency,
                status: referralForm.status,
                reason,
                clinical_summary: referralForm.clinical_summary.trim() || null,
            })
            if (!res.success) {
                toast.error(res.error || "Failed to create referral")
                return
            }
            toast.success("Referral saved")
            setReferralForm(DEFAULT_REFERRAL_FORM)
            setReferralOpen(false)
            await refreshRecords()
        } catch {
            toast.error("Failed to create referral")
        } finally {
            setReferralSaving(false)
        }
    }

    async function handleReferralStatusChange(referralId: string, nextStatus: ReferralStatus) {
        setUpdatingReferralId(referralId)
        try {
            const res = await updateReferralStatus(referralId, nextStatus)
            if (!res.success) {
                toast.error(res.error || "Failed to update referral status")
                return
            }
            toast.success(`Referral marked as ${formatLabel(nextStatus)}`)
            await refreshRecords()
        } catch {
            toast.error("Failed to update referral status")
        } finally {
            setUpdatingReferralId(null)
        }
    }

    return (
        <div className="space-y-4">
            {loadError && (
                <Card className="border-destructive/40 bg-destructive/5">
                    <CardContent className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-6">
                        <div className="flex items-center gap-2 text-sm text-destructive">
                            <AlertTriangle className="h-4 w-4 shrink-0" />
                            <span>{loadError}</span>
                        </div>
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => void refreshRecords()}
                            disabled={isRefreshing}
                        >
                            {isRefreshing ? (
                                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                            ) : (
                                <RefreshCw className="mr-2 h-4 w-4" />
                            )}
                            Retry
                        </Button>
                    </CardContent>
                </Card>
            )}

            <Tabs defaultValue="dental" className="space-y-4">
                <TabsList className="w-full justify-start sm:justify-start overflow-x-auto">
                    <TabsTrigger value="dental">
                        <Stethoscope className="h-4 w-4" />
                        Dental ({records.dentalChart.length})
                    </TabsTrigger>
                    <TabsTrigger value="immunizations">
                        <Syringe className="h-4 w-4" />
                        Immunizations ({records.immunizations.length})
                    </TabsTrigger>
                    <TabsTrigger value="pregnancies">
                        <Baby className="h-4 w-4" />
                        Pregnancies ({records.pregnancies.length})
                    </TabsTrigger>
                    <TabsTrigger value="certificates">
                        <FileBadge2 className="h-4 w-4" />
                        Certificates ({records.certificates.length})
                    </TabsTrigger>
                    <TabsTrigger value="referrals">
                        <Send className="h-4 w-4" />
                        Referrals ({records.referrals.length})
                    </TabsTrigger>
                </TabsList>

                <TabsContent value="dental">
                    <Card>
                        <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div>
                                <CardTitle>Dental Chart</CardTitle>
                                <CardDescription>FDI tooth numbering, affected surfaces, and treatment status.</CardDescription>
                            </div>
                            {canWriteEncounters && (
                                <Dialog open={dentalOpen} onOpenChange={setDentalOpen}>
                                    <DialogTrigger asChild>
                                        <Button size="sm" className="w-full sm:w-auto">
                                            <Plus className="mr-2 h-4 w-4" />
                                            Add Dental Entry
                                        </Button>
                                    </DialogTrigger>
                                    <DialogContent className="sm:max-w-xl">
                                        <DialogHeader>
                                            <DialogTitle>Add Dental Chart Entry</DialogTitle>
                                            <DialogDescription>Record an FDI tooth finding or planned procedure for {patientName}.</DialogDescription>
                                        </DialogHeader>
                                        <form onSubmit={handleSaveDental} className="space-y-4 pt-2">
                                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                                <div className="space-y-2">
                                                    <Label htmlFor="dental-tooth">Tooth Number (FDI)</Label>
                                                    <Input
                                                        id="dental-tooth"
                                                        placeholder="e.g. 16"
                                                        maxLength={2}
                                                        required
                                                        value={dentalForm.tooth_number}
                                                        onChange={(e) =>
                                                            setDentalForm((prev) => ({ ...prev, tooth_number: e.target.value }))
                                                        }
                                                    />
                                                </div>
                                                <div className="space-y-2">
                                                    <Label htmlFor="dental-status">Status</Label>
                                                    <Select
                                                        value={dentalForm.status}
                                                        onValueChange={(value) =>
                                                            setDentalForm((prev) => ({ ...prev, status: value as DentalStatus }))
                                                        }
                                                    >
                                                        <SelectTrigger id="dental-status" className="w-full">
                                                            <SelectValue />
                                                        </SelectTrigger>
                                                        <SelectContent>
                                                            <SelectItem value="existing">Existing</SelectItem>
                                                            <SelectItem value="planned">Planned</SelectItem>
                                                            <SelectItem value="in_progress">In Progress</SelectItem>
                                                            <SelectItem value="completed">Completed</SelectItem>
                                                        </SelectContent>
                                                    </Select>
                                                </div>
                                                <div className="space-y-2">
                                                    <Label htmlFor="dental-condition">Condition</Label>
                                                    <Input
                                                        id="dental-condition"
                                                        placeholder="e.g. Caries, Crown, Restoration"
                                                        maxLength={100}
                                                        required
                                                        value={dentalForm.condition}
                                                        onChange={(e) =>
                                                            setDentalForm((prev) => ({ ...prev, condition: e.target.value }))
                                                        }
                                                    />
                                                </div>
                                                <div className="space-y-2">
                                                    <Label htmlFor="dental-surfaces">Surfaces (comma-separated)</Label>
                                                    <Input
                                                        id="dental-surfaces"
                                                        placeholder="e.g. M, O, D"
                                                        value={dentalForm.surfaces}
                                                        onChange={(e) =>
                                                            setDentalForm((prev) => ({ ...prev, surfaces: e.target.value }))
                                                        }
                                                    />
                                                </div>
                                                <div className="space-y-2 md:col-span-2">
                                                    <Label htmlFor="dental-notes">Notes</Label>
                                                    <Textarea
                                                        id="dental-notes"
                                                        placeholder="Additional findings or treatment notes"
                                                        maxLength={1000}
                                                        value={dentalForm.notes}
                                                        onChange={(e) =>
                                                            setDentalForm((prev) => ({ ...prev, notes: e.target.value }))
                                                        }
                                                    />
                                                </div>
                                            </div>
                                            <DialogFooter>
                                                <Button type="submit" disabled={dentalSaving} className="w-full sm:w-auto">
                                                    {dentalSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                                                    Save Entry
                                                </Button>
                                            </DialogFooter>
                                        </form>
                                    </DialogContent>
                                </Dialog>
                            )}
                        </CardHeader>
                        <CardContent>
                            {records.dentalChart.length === 0 ? (
                                <p className="text-center text-sm text-muted-foreground py-8">No dental chart entries recorded yet.</p>
                            ) : (
                                <div className="space-y-3">
                                    {records.dentalChart.map((entry) => (
                                        <div key={entry.id} className="rounded-lg border p-4 space-y-2 min-w-0">
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <Badge variant="outline" className="font-mono">
                                                        Tooth #{entry.tooth_number}
                                                    </Badge>
                                                    <span className="font-medium text-sm">{entry.condition}</span>
                                                </div>
                                                <Badge
                                                    variant="outline"
                                                    className={`capitalize ${STATUS_BADGE_CLASSES[entry.status] ?? ""}`}
                                                >
                                                    {formatLabel(entry.status)}
                                                </Badge>
                                            </div>
                                            {entry.surfaces.length > 0 && (
                                                <div className="flex flex-wrap gap-1.5">
                                                    {entry.surfaces.map((surface, index) => (
                                                        <Badge key={`${entry.id}-surface-${index}`} variant="secondary" className="text-xs">
                                                            {surface}
                                                        </Badge>
                                                    ))}
                                                </div>
                                            )}
                                            {entry.notes && (
                                                <p className="text-sm text-muted-foreground whitespace-pre-wrap break-words">{entry.notes}</p>
                                            )}
                                            <p className="text-xs text-muted-foreground">
                                                Updated {formatClinicalDate(entry.updated_at, true)}
                                            </p>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </CardContent>
                    </Card>
                </TabsContent>

                <TabsContent value="immunizations">
                    <Card>
                        <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div>
                                <CardTitle>Immunizations</CardTitle>
                                <CardDescription>Vaccine history, scheduled doses, and batch records.</CardDescription>
                            </div>
                            {canWriteVitals && (
                                <Dialog open={immunizationOpen} onOpenChange={setImmunizationOpen}>
                                    <DialogTrigger asChild>
                                        <Button size="sm" className="w-full sm:w-auto">
                                            <Plus className="mr-2 h-4 w-4" />
                                            Record Immunization
                                        </Button>
                                    </DialogTrigger>
                                    <DialogContent className="sm:max-w-xl">
                                        <DialogHeader>
                                            <DialogTitle>Record Immunization</DialogTitle>
                                            <DialogDescription>Add a scheduled or administered vaccine dose for {patientName}.</DialogDescription>
                                        </DialogHeader>
                                        <form onSubmit={handleSaveImmunization} className="space-y-4 pt-2">
                                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                                <div className="space-y-2">
                                                    <Label htmlFor="imm-vaccine">Vaccine Name</Label>
                                                    <Input
                                                        id="imm-vaccine"
                                                        placeholder="e.g. Tdap, Hepatitis B"
                                                        maxLength={150}
                                                        required
                                                        value={immunizationForm.vaccine_name}
                                                        onChange={(e) =>
                                                            setImmunizationForm((prev) => ({ ...prev, vaccine_name: e.target.value }))
                                                        }
                                                    />
                                                </div>
                                                <div className="space-y-2">
                                                    <Label htmlFor="imm-dose">Dose Number</Label>
                                                    <Input
                                                        id="imm-dose"
                                                        type="number"
                                                        min={1}
                                                        max={20}
                                                        required
                                                        value={immunizationForm.dose_number}
                                                        onChange={(e) =>
                                                            setImmunizationForm((prev) => ({ ...prev, dose_number: e.target.value }))
                                                        }
                                                    />
                                                </div>
                                                <div className="space-y-2">
                                                    <Label htmlFor="imm-status">Status</Label>
                                                    <Select
                                                        value={immunizationForm.status}
                                                        onValueChange={(value) =>
                                                            setImmunizationForm((prev) => ({
                                                                ...prev,
                                                                status: value as ImmunizationStatus,
                                                            }))
                                                        }
                                                    >
                                                        <SelectTrigger id="imm-status" className="w-full">
                                                            <SelectValue />
                                                        </SelectTrigger>
                                                        <SelectContent>
                                                            <SelectItem value="scheduled">Scheduled</SelectItem>
                                                            <SelectItem value="administered">Administered</SelectItem>
                                                            <SelectItem value="deferred">Deferred</SelectItem>
                                                            <SelectItem value="declined">Declined</SelectItem>
                                                        </SelectContent>
                                                    </Select>
                                                </div>
                                                <div className="space-y-2">
                                                    <Label htmlFor="imm-batch">Batch Number</Label>
                                                    <Input
                                                        id="imm-batch"
                                                        placeholder="Optional lot/batch"
                                                        maxLength={80}
                                                        value={immunizationForm.batch_number}
                                                        onChange={(e) =>
                                                            setImmunizationForm((prev) => ({ ...prev, batch_number: e.target.value }))
                                                        }
                                                    />
                                                </div>
                                                <div className="space-y-2">
                                                    <Label htmlFor="imm-due">Due Date</Label>
                                                    <Input
                                                        id="imm-due"
                                                        type="date"
                                                        value={immunizationForm.due_date}
                                                        onChange={(e) =>
                                                            setImmunizationForm((prev) => ({ ...prev, due_date: e.target.value }))
                                                        }
                                                    />
                                                </div>
                                                <div className="space-y-2">
                                                    <Label htmlFor="imm-given">Given Date</Label>
                                                    <Input
                                                        id="imm-given"
                                                        type="date"
                                                        value={immunizationForm.given_date}
                                                        onChange={(e) =>
                                                            setImmunizationForm((prev) => ({ ...prev, given_date: e.target.value }))
                                                        }
                                                    />
                                                </div>
                                            </div>
                                            <DialogFooter>
                                                <Button type="submit" disabled={immunizationSaving} className="w-full sm:w-auto">
                                                    {immunizationSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                                                    Save Immunization
                                                </Button>
                                            </DialogFooter>
                                        </form>
                                    </DialogContent>
                                </Dialog>
                            )}
                        </CardHeader>
                        <CardContent>
                            {records.immunizations.length === 0 ? (
                                <p className="text-center text-sm text-muted-foreground py-8">No immunization records yet.</p>
                            ) : (
                                <div className="space-y-3">
                                    {records.immunizations.map((item) => (
                                        <div key={item.id} className="rounded-lg border p-4 space-y-2 min-w-0">
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <span className="font-medium text-sm">{item.vaccine_name}</span>
                                                    <Badge variant="secondary" className="text-xs">
                                                        Dose {item.dose_number}
                                                    </Badge>
                                                </div>
                                                <Badge
                                                    variant="outline"
                                                    className={`capitalize ${STATUS_BADGE_CLASSES[item.status] ?? ""}`}
                                                >
                                                    {formatLabel(item.status)}
                                                </Badge>
                                            </div>
                                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs text-muted-foreground">
                                                <span>Due: {formatClinicalDate(item.due_date)}</span>
                                                <span>Given: {formatClinicalDate(item.given_date)}</span>
                                                <span>Batch: {item.batch_number || "—"}</span>
                                            </div>
                                            {item.notes && (
                                                <p className="text-sm text-muted-foreground whitespace-pre-wrap break-words">{item.notes}</p>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            )}
                        </CardContent>
                    </Card>
                </TabsContent>

                <TabsContent value="pregnancies">
                    <Card>
                        <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div>
                                <CardTitle>Pregnancies</CardTitle>
                                <CardDescription>Obstetric history, LMP/EDD tracking, and risk status.</CardDescription>
                            </div>
                            {canWriteEncounters && (
                                <Dialog open={pregnancyOpen} onOpenChange={setPregnancyOpen}>
                                    <DialogTrigger asChild>
                                        <Button size="sm" className="w-full sm:w-auto">
                                            <Plus className="mr-2 h-4 w-4" />
                                            Record Pregnancy
                                        </Button>
                                    </DialogTrigger>
                                    <DialogContent className="sm:max-w-xl">
                                        <DialogHeader>
                                            <DialogTitle>Record Pregnancy</DialogTitle>
                                            <DialogDescription>EDD is calculated automatically using Naegele&apos;s rule (LMP + 280 days).</DialogDescription>
                                        </DialogHeader>
                                        <form onSubmit={handleSavePregnancy} className="space-y-4 pt-2">
                                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                                <div className="space-y-2 md:col-span-2">
                                                    <Label htmlFor="preg-lmp">Last Menstrual Period (LMP)</Label>
                                                    <Input
                                                        id="preg-lmp"
                                                        type="date"
                                                        required
                                                        value={pregnancyForm.lmp_date}
                                                        onChange={(e) =>
                                                            setPregnancyForm((prev) => ({ ...prev, lmp_date: e.target.value }))
                                                        }
                                                    />
                                                </div>
                                                <div className="space-y-2">
                                                    <Label htmlFor="preg-g">Gravidity (G)</Label>
                                                    <Input
                                                        id="preg-g"
                                                        type="number"
                                                        min={1}
                                                        max={30}
                                                        required
                                                        value={pregnancyForm.gravidity}
                                                        onChange={(e) =>
                                                            setPregnancyForm((prev) => ({ ...prev, gravidity: e.target.value }))
                                                        }
                                                    />
                                                </div>
                                                <div className="space-y-2">
                                                    <Label htmlFor="preg-p">Parity (P)</Label>
                                                    <Input
                                                        id="preg-p"
                                                        type="number"
                                                        min={0}
                                                        max={30}
                                                        required
                                                        value={pregnancyForm.parity}
                                                        onChange={(e) =>
                                                            setPregnancyForm((prev) => ({ ...prev, parity: e.target.value }))
                                                        }
                                                    />
                                                </div>
                                                <div className="space-y-2">
                                                    <Label htmlFor="preg-a">Abortions (A)</Label>
                                                    <Input
                                                        id="preg-a"
                                                        type="number"
                                                        min={0}
                                                        max={30}
                                                        value={pregnancyForm.abortions}
                                                        onChange={(e) =>
                                                            setPregnancyForm((prev) => ({ ...prev, abortions: e.target.value }))
                                                        }
                                                    />
                                                </div>
                                                <div className="space-y-2">
                                                    <Label htmlFor="preg-l">Living (L)</Label>
                                                    <Input
                                                        id="preg-l"
                                                        type="number"
                                                        min={0}
                                                        max={30}
                                                        value={pregnancyForm.living}
                                                        onChange={(e) =>
                                                            setPregnancyForm((prev) => ({ ...prev, living: e.target.value }))
                                                        }
                                                    />
                                                </div>
                                                <div className="flex items-center justify-between rounded-lg border p-3 md:col-span-2">
                                                    <div className="space-y-0.5">
                                                        <Label htmlFor="preg-high-risk">High-Risk Pregnancy</Label>
                                                        <p className="text-xs text-muted-foreground">Flag for closer antenatal monitoring.</p>
                                                    </div>
                                                    <Switch
                                                        id="preg-high-risk"
                                                        checked={pregnancyForm.high_risk}
                                                        onCheckedChange={(checked) =>
                                                            setPregnancyForm((prev) => ({ ...prev, high_risk: checked }))
                                                        }
                                                    />
                                                </div>
                                            </div>
                                            <DialogFooter>
                                                <Button type="submit" disabled={pregnancySaving} className="w-full sm:w-auto">
                                                    {pregnancySaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                                                    Save Pregnancy
                                                </Button>
                                            </DialogFooter>
                                        </form>
                                    </DialogContent>
                                </Dialog>
                            )}
                        </CardHeader>
                        <CardContent>
                            {records.pregnancies.length === 0 ? (
                                <p className="text-center text-sm text-muted-foreground py-8">No pregnancy records yet.</p>
                            ) : (
                                <div className="space-y-4">
                                    {records.pregnancies.map((pregnancy) => {
                                        const calc =
                                            pregnancy.outcome === "ongoing"
                                                ? calculatePregnancyDates(pregnancy.lmp_date)
                                                : null
                                        return (
                                            <Card key={pregnancy.id} className="border-muted">
                                                <CardHeader className="pb-3">
                                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                                        <CardTitle className="text-base font-semibold">
                                                            G{pregnancy.gravidity} P{pregnancy.parity} A{pregnancy.abortions} L{pregnancy.living}
                                                        </CardTitle>
                                                        <div className="flex flex-wrap items-center gap-2">
                                                            {pregnancy.high_risk && (
                                                                <Badge variant="destructive" className="text-xs">
                                                                    High Risk
                                                                </Badge>
                                                            )}
                                                            <Badge
                                                                variant="outline"
                                                                className={`capitalize ${STATUS_BADGE_CLASSES[pregnancy.outcome ?? "ongoing"] ?? ""}`}
                                                            >
                                                                {formatLabel(pregnancy.outcome ?? "ongoing")}
                                                            </Badge>
                                                        </div>
                                                    </div>
                                                </CardHeader>
                                                <CardContent className="space-y-3">
                                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-sm">
                                                        <div>
                                                            <span className="text-muted-foreground">LMP: </span>
                                                            <span className="font-medium">{formatClinicalDate(pregnancy.lmp_date)}</span>
                                                        </div>
                                                        <div>
                                                            <span className="text-muted-foreground">EDD: </span>
                                                            <span className="font-medium">{formatClinicalDate(pregnancy.edd_date ?? calc?.edd)}</span>
                                                        </div>
                                                        {calc && (
                                                            <div className="md:col-span-2 text-xs text-muted-foreground">
                                                                Gestational age: {calc.gestationalWeeks}w {calc.gestationalDays}d · Trimester {calc.trimester}
                                                            </div>
                                                        )}
                                                    </div>
                                                    {pregnancy.risk_factors.length > 0 && (
                                                        <div className="flex flex-wrap gap-1.5">
                                                            {pregnancy.risk_factors.map((factor, index) => (
                                                                <Badge key={`${pregnancy.id}-risk-${index}`} variant="secondary" className="text-xs">
                                                                    {factor}
                                                                </Badge>
                                                            ))}
                                                        </div>
                                                    )}
                                                    {pregnancy.notes && (
                                                        <p className="text-sm text-muted-foreground whitespace-pre-wrap break-words">
                                                            {pregnancy.notes}
                                                        </p>
                                                    )}
                                                    <AncVisitsPanel
                                                        pregnancyId={pregnancy.id}
                                                        patientId={patientId}
                                                        canWriteEncounters={canWriteEncounters}
                                                    />
                                                </CardContent>
                                            </Card>
                                        )
                                    })}
                                </div>
                            )}
                        </CardContent>
                    </Card>
                </TabsContent>

                <TabsContent value="certificates">
                    <Card>
                        <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div>
                                <CardTitle>Medical Certificates</CardTitle>
                                <CardDescription>Signed sick-leave, fitness, attendance, and custom certificates with verification codes.</CardDescription>
                            </div>
                            {canSignEncounters && (
                                <Dialog open={certificateOpen} onOpenChange={setCertificateOpen}>
                                    <DialogTrigger asChild>
                                        <Button size="sm" className="w-full sm:w-auto">
                                            <Plus className="mr-2 h-4 w-4" />
                                            Issue Certificate
                                        </Button>
                                    </DialogTrigger>
                                    <DialogContent className="sm:max-w-xl">
                                        <DialogHeader>
                                            <DialogTitle>Issue Medical Certificate</DialogTitle>
                                            <DialogDescription>A unique verification code will be generated for {patientName}.</DialogDescription>
                                        </DialogHeader>
                                        <form onSubmit={handleIssueCertificate} className="space-y-4 pt-2">
                                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                                <div className="space-y-2">
                                                    <Label htmlFor="cert-type">Certificate Type</Label>
                                                    <Select
                                                        value={certificateForm.certificate_type}
                                                        onValueChange={(value) =>
                                                            setCertificateForm((prev) => ({
                                                                ...prev,
                                                                certificate_type: value as CertificateType,
                                                            }))
                                                        }
                                                    >
                                                        <SelectTrigger id="cert-type" className="w-full">
                                                            <SelectValue />
                                                        </SelectTrigger>
                                                        <SelectContent>
                                                            {Object.entries(CERTIFICATE_TYPE_LABELS).map(([key, label]) => (
                                                                <SelectItem key={key} value={key}>
                                                                    {label}
                                                                </SelectItem>
                                                            ))}
                                                        </SelectContent>
                                                    </Select>
                                                </div>
                                                <div className="space-y-2">
                                                    <Label htmlFor="cert-title">Title</Label>
                                                    <Input
                                                        id="cert-title"
                                                        placeholder="e.g. Medical Leave Certificate"
                                                        maxLength={200}
                                                        required
                                                        value={certificateForm.title}
                                                        onChange={(e) =>
                                                            setCertificateForm((prev) => ({ ...prev, title: e.target.value }))
                                                        }
                                                    />
                                                </div>
                                                <div className="space-y-2">
                                                    <Label htmlFor="cert-from">Valid From</Label>
                                                    <Input
                                                        id="cert-from"
                                                        type="date"
                                                        value={certificateForm.valid_from}
                                                        onChange={(e) =>
                                                            setCertificateForm((prev) => ({ ...prev, valid_from: e.target.value }))
                                                        }
                                                    />
                                                </div>
                                                <div className="space-y-2">
                                                    <Label htmlFor="cert-until">Valid Until</Label>
                                                    <Input
                                                        id="cert-until"
                                                        type="date"
                                                        value={certificateForm.valid_until}
                                                        onChange={(e) =>
                                                            setCertificateForm((prev) => ({ ...prev, valid_until: e.target.value }))
                                                        }
                                                    />
                                                </div>
                                                <div className="space-y-2 md:col-span-2">
                                                    <Label htmlFor="cert-body">Certificate Body</Label>
                                                    <Textarea
                                                        id="cert-body"
                                                        className="min-h-32"
                                                        placeholder="Write the official medical statement..."
                                                        maxLength={10000}
                                                        required
                                                        value={certificateForm.body}
                                                        onChange={(e) =>
                                                            setCertificateForm((prev) => ({ ...prev, body: e.target.value }))
                                                        }
                                                    />
                                                </div>
                                            </div>
                                            <DialogFooter>
                                                <Button type="submit" disabled={certificateSaving} className="w-full sm:w-auto">
                                                    {certificateSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                                                    Issue &amp; Sign
                                                </Button>
                                            </DialogFooter>
                                        </form>
                                    </DialogContent>
                                </Dialog>
                            )}
                        </CardHeader>
                        <CardContent>
                            {records.certificates.length === 0 ? (
                                <p className="text-center text-sm text-muted-foreground py-8">No medical certificates issued yet.</p>
                            ) : (
                                <div className="space-y-3">
                                    {records.certificates.map((cert) => (
                                        <div key={cert.id} className="rounded-lg border p-4 space-y-2 min-w-0">
                                            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                                                <div className="space-y-1 min-w-0">
                                                    <div className="flex flex-wrap items-center gap-2">
                                                        <span className="font-medium text-sm break-words">{cert.title}</span>
                                                        <Badge variant="outline" className="text-xs">
                                                            {CERTIFICATE_TYPE_LABELS[cert.certificate_type] ?? formatLabel(cert.certificate_type)}
                                                        </Badge>
                                                    </div>
                                                    <p className="text-xs font-mono text-muted-foreground break-all">
                                                        {cert.verification_code}
                                                    </p>
                                                </div>
                                                <Button
                                                    type="button"
                                                    variant="outline"
                                                    size="sm"
                                                    className="w-full sm:w-auto shrink-0"
                                                    onClick={() => setPrintingCertificate(cert)}
                                                >
                                                    <Printer className="mr-2 h-4 w-4" />
                                                    View / Print
                                                </Button>
                                            </div>
                                            <p className="text-sm text-muted-foreground line-clamp-2 whitespace-pre-wrap break-words">
                                                {cert.body}
                                            </p>
                                            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                                                <span>Issued: {formatClinicalDate(cert.issued_at, true)}</span>
                                                {(cert.valid_from || cert.valid_until) && (
                                                    <span>
                                                        Valid: {formatClinicalDate(cert.valid_from)} – {formatClinicalDate(cert.valid_until)}
                                                    </span>
                                                )}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </CardContent>
                    </Card>
                </TabsContent>

                <TabsContent value="referrals">
                    <Card>
                        <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div>
                                <CardTitle>Referrals</CardTitle>
                                <CardDescription>Outgoing and incoming specialist referrals and lifecycle tracking.</CardDescription>
                            </div>
                            {canSignEncounters && (
                                <Dialog open={referralOpen} onOpenChange={setReferralOpen}>
                                    <DialogTrigger asChild>
                                        <Button size="sm" className="w-full sm:w-auto">
                                            <Plus className="mr-2 h-4 w-4" />
                                            New Referral
                                        </Button>
                                    </DialogTrigger>
                                    <DialogContent className="sm:max-w-xl">
                                        <DialogHeader>
                                            <DialogTitle>Create Specialist Referral</DialogTitle>
                                            <DialogDescription>Record an outgoing or incoming referral for {patientName}.</DialogDescription>
                                        </DialogHeader>
                                        <form onSubmit={handleCreateReferral} className="space-y-4 pt-2">
                                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                                <div className="space-y-2">
                                                    <Label htmlFor="ref-direction">Direction</Label>
                                                    <Select
                                                        value={referralForm.direction}
                                                        onValueChange={(value) =>
                                                            setReferralForm((prev) => ({
                                                                ...prev,
                                                                direction: value as ReferralDirection,
                                                            }))
                                                        }
                                                    >
                                                        <SelectTrigger id="ref-direction" className="w-full">
                                                            <SelectValue />
                                                        </SelectTrigger>
                                                        <SelectContent>
                                                            <SelectItem value="outgoing">Outgoing</SelectItem>
                                                            <SelectItem value="incoming">Incoming</SelectItem>
                                                        </SelectContent>
                                                    </Select>
                                                </div>
                                                <div className="space-y-2">
                                                    <Label htmlFor="ref-urgency">Urgency</Label>
                                                    <Select
                                                        value={referralForm.urgency}
                                                        onValueChange={(value) =>
                                                            setReferralForm((prev) => ({
                                                                ...prev,
                                                                urgency: value as ReferralUrgency,
                                                            }))
                                                        }
                                                    >
                                                        <SelectTrigger id="ref-urgency" className="w-full">
                                                            <SelectValue />
                                                        </SelectTrigger>
                                                        <SelectContent>
                                                            <SelectItem value="routine">Routine</SelectItem>
                                                            <SelectItem value="urgent">Urgent</SelectItem>
                                                            <SelectItem value="emergency">Emergency</SelectItem>
                                                        </SelectContent>
                                                    </Select>
                                                </div>
                                                <div className="space-y-2">
                                                    <Label htmlFor="ref-specialty">Target Specialty</Label>
                                                    <Input
                                                        id="ref-specialty"
                                                        placeholder="e.g. Cardiology"
                                                        maxLength={120}
                                                        required
                                                        value={referralForm.target_specialty}
                                                        onChange={(e) =>
                                                            setReferralForm((prev) => ({ ...prev, target_specialty: e.target.value }))
                                                        }
                                                    />
                                                </div>
                                                <div className="space-y-2">
                                                    <Label htmlFor="ref-target">Doctor or Facility</Label>
                                                    <Input
                                                        id="ref-target"
                                                        placeholder="e.g. Dr. Mehta / City Heart Center"
                                                        maxLength={200}
                                                        required
                                                        value={referralForm.target_doctor_or_facility}
                                                        onChange={(e) =>
                                                            setReferralForm((prev) => ({
                                                                ...prev,
                                                                target_doctor_or_facility: e.target.value,
                                                            }))
                                                        }
                                                    />
                                                </div>
                                                <div className="space-y-2 md:col-span-2">
                                                    <Label htmlFor="ref-status">Initial Status</Label>
                                                    <Select
                                                        value={referralForm.status}
                                                        onValueChange={(value) =>
                                                            setReferralForm((prev) => ({
                                                                ...prev,
                                                                status: value as "draft" | "sent",
                                                            }))
                                                        }
                                                    >
                                                        <SelectTrigger id="ref-status" className="w-full">
                                                            <SelectValue />
                                                        </SelectTrigger>
                                                        <SelectContent>
                                                            <SelectItem value="sent">Sent</SelectItem>
                                                            <SelectItem value="draft">Draft</SelectItem>
                                                        </SelectContent>
                                                    </Select>
                                                </div>
                                                <div className="space-y-2 md:col-span-2">
                                                    <Label htmlFor="ref-reason">Reason for Referral</Label>
                                                    <Textarea
                                                        id="ref-reason"
                                                        placeholder="Describe the reason for this referral..."
                                                        maxLength={2000}
                                                        required
                                                        value={referralForm.reason}
                                                        onChange={(e) =>
                                                            setReferralForm((prev) => ({ ...prev, reason: e.target.value }))
                                                        }
                                                    />
                                                </div>
                                                <div className="space-y-2 md:col-span-2">
                                                    <Label htmlFor="ref-summary">Clinical Summary (optional)</Label>
                                                    <Textarea
                                                        id="ref-summary"
                                                        placeholder="Relevant history, findings, and investigations..."
                                                        maxLength={5000}
                                                        value={referralForm.clinical_summary}
                                                        onChange={(e) =>
                                                            setReferralForm((prev) => ({ ...prev, clinical_summary: e.target.value }))
                                                        }
                                                    />
                                                </div>
                                            </div>
                                            <DialogFooter>
                                                <Button type="submit" disabled={referralSaving} className="w-full sm:w-auto">
                                                    {referralSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                                                    Create Referral
                                                </Button>
                                            </DialogFooter>
                                        </form>
                                    </DialogContent>
                                </Dialog>
                            )}
                        </CardHeader>
                        <CardContent>
                            {records.referrals.length === 0 ? (
                                <p className="text-center text-sm text-muted-foreground py-8">No referrals recorded yet.</p>
                            ) : (
                                <div className="space-y-3">
                                    {records.referrals.map((referral) => {
                                        const nextStatuses = REFERRAL_STATUS_TRANSITIONS[referral.status] ?? []
                                        return (
                                            <div key={referral.id} className="rounded-lg border p-4 space-y-3 min-w-0">
                                                <div className="flex flex-wrap items-start justify-between gap-2">
                                                    <div className="space-y-1 min-w-0">
                                                        <p className="font-medium text-sm break-words">
                                                            {referral.target_specialty} — {referral.target_doctor_or_facility}
                                                        </p>
                                                        <p className="text-xs text-muted-foreground">
                                                            {formatClinicalDate(referral.created_at, true)}
                                                        </p>
                                                    </div>
                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                        <Badge variant="outline" className="capitalize text-xs">
                                                            {referral.direction}
                                                        </Badge>
                                                        <Badge
                                                            variant="outline"
                                                            className={`capitalize text-xs ${STATUS_BADGE_CLASSES[referral.urgency] ?? ""}`}
                                                        >
                                                            {referral.urgency}
                                                        </Badge>
                                                        <Badge
                                                            variant="outline"
                                                            className={`capitalize text-xs ${STATUS_BADGE_CLASSES[referral.status] ?? ""}`}
                                                        >
                                                            {referral.status}
                                                        </Badge>
                                                    </div>
                                                </div>
                                                <p className="text-sm whitespace-pre-wrap break-words">{referral.reason}</p>
                                                {referral.clinical_summary && (
                                                    <p className="text-xs text-muted-foreground whitespace-pre-wrap break-words">
                                                        {referral.clinical_summary}
                                                    </p>
                                                )}
                                                {canSignEncounters && nextStatuses.length > 0 && (
                                                    <div className="flex flex-wrap gap-2 pt-1">
                                                        {nextStatuses.map((statusOption) => (
                                                            <Button
                                                                key={`${referral.id}-${statusOption}`}
                                                                type="button"
                                                                variant={statusOption === "cancelled" ? "outline" : "secondary"}
                                                                size="sm"
                                                                disabled={updatingReferralId === referral.id}
                                                                onClick={() => void handleReferralStatusChange(referral.id, statusOption)}
                                                            >
                                                                {updatingReferralId === referral.id && (
                                                                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                                                                )}
                                                                {REFERRAL_ACTION_LABELS[statusOption]}
                                                            </Button>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                        )
                                    })}
                                </div>
                            )}
                        </CardContent>
                    </Card>
                </TabsContent>
            </Tabs>

            <Dialog
                open={printingCertificate !== null}
                onOpenChange={(open) => {
                    if (!open) setPrintingCertificate(null)
                }}
            >
                <DialogContent showCloseButton={false} className="sm:max-w-2xl print:hidden">
                    {printingCertificate && (
                        <div className="space-y-6">
                            <DialogHeader className="print:hidden flex flex-row items-center justify-between gap-2 space-y-0">
                                <div>
                                    <DialogTitle>Medical Certificate Preview</DialogTitle>
                                    <DialogDescription>Print or save this verified certificate as a PDF.</DialogDescription>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                    <Button type="button" size="sm" onClick={() => window.print()}>
                                        <Printer className="mr-2 h-4 w-4" />
                                        Print
                                    </Button>
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        onClick={() => setPrintingCertificate(null)}
                                    >
                                        Close
                                    </Button>
                                </div>
                            </DialogHeader>

                            <CertificateDocument certificate={printingCertificate} patientName={patientName} />
                        </div>
                    )}
                </DialogContent>
            </Dialog>

            {typeof document !== "undefined" &&
                printingCertificate &&
                createPortal(
                    <div
                        data-slot="printable-certificate"
                        className="hidden print:block bg-white text-black p-8"
                    >
                        <CertificateDocument certificate={printingCertificate} patientName={patientName} />
                    </div>,
                    document.body
                )}
        </div>
    )
}
