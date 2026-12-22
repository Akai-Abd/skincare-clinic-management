import { createClient } from "@/lib/supabase/server"
import { getActiveClinicContext } from "@/lib/auth/clinic-context"
import { extractStoragePath, getSignedAssetUrls } from "@/lib/storage-urls"
import { notFound, redirect } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { ArrowLeft, Calendar, User, FileText } from "lucide-react"
import Link from "next/link"
import { format } from "date-fns"
import { TreatmentMedicines } from "@/components/treatments/TreatmentMedicines"
import { TreatmentPhotos } from "@/components/treatments/TreatmentPhotos"
import { TreatmentMedicine } from "@/types"

interface PageProps {
    params: Promise<{
        id: string
    }>
}

export default async function TreatmentPage({ params }: PageProps) {
    const [supabase, ctx, { id }] = await Promise.all([
        createClient(),
        getActiveClinicContext(),
        params,
    ])
    if (!ctx) redirect('/onboarding')
    if (!ctx.permissions.has('treatments:read')) {
        return (
            <div className="p-6">
                <h1 className="text-2xl font-bold">Treatment Details</h1>
                <p className="text-sm text-muted-foreground mt-2">
                    Your role does not have permission to view treatments or procedures.
                </p>
            </div>
        )
    }
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
        notFound()
    }

    const { data: treatment, error } = await supabase
        .from('treatments')
        .select(`
            *,
            patient:patients(*),
            doctor:doctors(*)
        `)
        .eq('id', id)
        .eq('clinic_id', ctx.clinicId)
        .single()

    if (error || !treatment) {
        notFound()
    }

    const { data: medicines } = await supabase
        .from('treatment_medicines')
        .select('*')
        .eq('treatment_id', id)
        .order('created_at', { ascending: true })

    const typedMedicines = (medicines as unknown as TreatmentMedicine[]) || []

    const rawBefore = Array.isArray(treatment.before_photos) ? (treatment.before_photos as string[]) : []
    const rawAfter = Array.isArray(treatment.after_photos) ? (treatment.after_photos as string[]) : []
    const allPaths = [...rawBefore, ...rawAfter]
        .map(entry => extractStoragePath(entry, 'treatment-photos'))
        .filter((p): p is string => Boolean(p))
    const signedMap = await getSignedAssetUrls(
        supabase,
        'treatment-photos',
        allPaths,
        [ctx.clinicId, ctx.userId],
        300
    )
    const toPhotoItems = (entries: string[]) =>
        entries.map(raw => {
            const path = extractStoragePath(raw, 'treatment-photos')
            return { path: raw, url: path ? (signedMap.get(path) ?? '') : '' }
        })

    return (
        <div className="space-y-6">
            <div className="flex items-start gap-3">
                <Button variant="ghost" size="icon" asChild className="shrink-0 mt-0.5">
                    <Link href={`/patients/${treatment.patient_id}`}>
                        <ArrowLeft className="h-4 w-4" />
                    </Link>
                </Button>
                <div className="min-w-0">
                    <h1 className="text-2xl sm:text-3xl font-bold tracking-tight break-words">{treatment.treatment_name}</h1>
                    <div className="flex flex-wrap items-center gap-2 text-muted-foreground text-xs sm:text-sm mt-1">
                        <span className="inline-flex items-center gap-1.5">
                            <Calendar className="h-4 w-4 shrink-0" />
                            <span>{format(new Date(treatment.treatment_date), "dd MMM yyyy")}</span>
                        </span>
                        <span className="hidden sm:inline">•</span>
                        <Badge variant={treatment.status === 'Completed' ? 'default' : 'secondary'}>
                            {treatment.status}
                        </Badge>
                    </div>
                </div>
            </div>

            <div className="grid gap-6 md:grid-cols-2">
                <Card>
                    <CardHeader>
                        <CardTitle className="flex items-center gap-2">
                            <User className="h-5 w-5" />
                            Patient Details
                        </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-4">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4 text-sm">
                            <div>
                                <span className="font-semibold block text-muted-foreground">Name</span>
                                {treatment.patient?.full_name}
                            </div>
                            <div>
                                <span className="font-semibold block text-muted-foreground">Patient ID</span>
                                {treatment.patient?.patient_code}
                            </div>
                            <div>
                                <span className="font-semibold block text-muted-foreground">Age / Gender</span>
                                {treatment.patient?.age} / {treatment.patient?.gender}
                            </div>
                            <div>
                                <span className="font-semibold block text-muted-foreground">Phone</span>
                                {treatment.patient?.phone}
                            </div>
                        </div>
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader>
                        <CardTitle className="flex items-center gap-2">
                            <FileText className="h-5 w-5" />
                            Treatment Specifics
                        </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-4 text-sm">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                            <div>
                                <span className="font-semibold block text-muted-foreground">Type</span>
                                {treatment.treatment_type || "--"}
                            </div>
                            <div>
                                <span className="font-semibold block text-muted-foreground">Cost</span>
                                {treatment.cost ? `₹${treatment.cost}` : "--"}
                            </div>
                            <div>
                                <span className="font-semibold block text-muted-foreground">Session</span>
                                {treatment.current_session} / {treatment.total_sessions}
                            </div>
                            <div>
                                <span className="font-semibold block text-muted-foreground">Next Appointment</span>
                                {treatment.next_appointment_date ? format(new Date(treatment.next_appointment_date), "dd MMM yyyy") : "--"}
                            </div>
                        </div>
                    </CardContent>
                </Card>

                <Card className="md:col-span-2">
                    <CardHeader>
                        <CardTitle>Clinical Notes</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-6 text-sm">
                        <div>
                            <span className="font-semibold block text-muted-foreground mb-1">Skin Concern</span>
                            <p>{treatment.skin_concern || "No concerns recorded."}</p>
                        </div>
                        <div>
                            <span className="font-semibold block text-muted-foreground mb-1">Description</span>
                            <p>{treatment.description || "No description provided."}</p>
                        </div>
                        {treatment.doctor_notes && (
                            <div>
                                <span className="font-semibold block text-muted-foreground mb-1">Doctor&apos;s Internal Notes</span>
                                <p className="italic text-muted-foreground">{treatment.doctor_notes}</p>
                            </div>
                        )}
                    </CardContent>
                </Card>

                <TreatmentPhotos
                    treatmentId={id}
                    initialBeforePhotos={toPhotoItems(rawBefore)}
                    initialAfterPhotos={toPhotoItems(rawAfter)}
                />

                <TreatmentMedicines
                    treatmentId={id}
                    patientId={treatment.patient_id}
                    medicines={typedMedicines}
                />
            </div>
        </div>
    )
}
