import { createClient } from "@/lib/supabase/server"
import { notFound } from "next/navigation"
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
    const supabase = await createClient()
    const { id } = await params

    const { data: treatment, error } = await supabase
        .from('treatments')
        .select(`
            *,
            patient:patients(*),
            doctor:doctors(*)
        `)
        .eq('id', id)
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

    return (
        <div className="space-y-6">
            <div className="flex items-center gap-4">
                <Button variant="ghost" size="icon" asChild>
                    <Link href={`/patients/${treatment.patient_id}`}>
                        <ArrowLeft className="h-4 w-4" />
                    </Link>
                </Button>
                <div>
                    <h1 className="text-3xl font-bold tracking-tight">{treatment.treatment_name}</h1>
                    <div className="flex items-center gap-2 text-muted-foreground text-sm mt-1">
                        <Calendar className="h-4 w-4" />
                        <span>{format(new Date(treatment.treatment_date), "dd MMM yyyy")}</span>
                        <span className="mx-2">•</span>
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
                        <div className="grid grid-cols-2 gap-4 text-sm">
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
                        <div className="grid grid-cols-2 gap-4">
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
                    initialBeforePhotos={Array.isArray(treatment.before_photos) ? treatment.before_photos : []}
                    initialAfterPhotos={Array.isArray(treatment.after_photos) ? treatment.after_photos : []}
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
