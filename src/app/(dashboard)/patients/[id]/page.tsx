import { createClient } from "@/lib/supabase/server"
import { getActiveClinicContext } from "@/lib/auth/clinic-context"
import { extractStoragePath, getSignedAssetUrls } from "@/lib/storage-urls"
import { notFound, redirect } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Calendar, Phone, Mail, MapPin, ArrowLeft } from "lucide-react"
import Link from "next/link"
import { format } from "date-fns"
import { PatientProfileActions } from "@/components/patients/PatientProfileActions"
import { PatientTreatmentsList } from "@/components/patients/PatientTreatmentsList"
import { PatientPrescriptionsList } from "@/components/patients/PatientPrescriptionsList"
import { PatientAppointmentsList } from "@/components/patients/PatientAppointmentsList"
import { PatientCommunicationLog } from "@/components/patients/PatientCommunicationLog"
import { PatientConsentForms } from "@/components/patients/PatientConsentForms"
import { PatientClinicalRecords } from "@/components/patients/PatientClinicalRecords"
import { getPatientClinicalRecords } from "@/actions/clinical"

interface PageProps {
    params: Promise<{
        id: string
    }>
}

function HistoryCapNotice({ count }: { count: number }) {
    if (count !== 100) return null
    return (
        <p className="mt-3 text-xs text-muted-foreground">
            Showing latest 100 records
        </p>
    )
}

export default async function PatientProfilePage({ params }: PageProps) {
    const [supabase, ctx, { id }] = await Promise.all([
        createClient(),
        getActiveClinicContext(),
        params,
    ])
    if (!ctx) redirect('/onboarding')
    if (!ctx.permissions.has('patients:read')) {
        return (
            <div className="p-6">
                <h1 className="text-2xl font-bold">Patient Profile</h1>
                <p className="text-sm text-muted-foreground mt-2">
                    Your role does not have permission to view patient records.
                </p>
            </div>
        )
    }
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
        notFound()
    }

    const canReadClinical = ctx.permissions.has('encounters:read')
    const [
        { data: patient, error: patientError },
        { data: appointments },
        { data: treatments },
        { data: prescriptions },
        { data: communicationLogs },
        { data: consentForms },
        clinicalResult,
    ] = await Promise.all([
        supabase.from('patients').select('*').eq('id', id).eq('clinic_id', ctx.clinicId).single(),
        supabase.from('appointments').select('*').eq('patient_id', id).eq('clinic_id', ctx.clinicId).order('appointment_date', { ascending: false }).limit(100),
        supabase.from('treatments').select('*').eq('patient_id', id).eq('clinic_id', ctx.clinicId).order('treatment_date', { ascending: false }).limit(100),
        supabase.from('prescriptions').select('*').eq('patient_id', id).eq('clinic_id', ctx.clinicId).order('created_at', { ascending: false }).limit(100),
        supabase.from('communication_logs').select('*').eq('patient_id', id).eq('clinic_id', ctx.clinicId).order('log_date', { ascending: false }).limit(100),
        supabase.from('consent_forms').select('*').eq('patient_id', id).eq('clinic_id', ctx.clinicId).order('created_at', { ascending: false }).limit(100),
        canReadClinical ? getPatientClinicalRecords(id) : Promise.resolve(null),
    ])

    if (patientError || !patient) {
        notFound()
    }

    let signedPhotoUrl: string | undefined
    if (patient.profile_photo_url) {
        const photoPath = extractStoragePath(patient.profile_photo_url, 'patient-photos')
        if (photoPath) {
            const signedMap = await getSignedAssetUrls(
                supabase,
                'patient-photos',
                [photoPath],
                [ctx.clinicId, ctx.userId],
                300
            )
            signedPhotoUrl = signedMap.get(photoPath) ?? undefined
        }
    }



    return (
        <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4">
                <div className="flex items-start sm:items-center gap-3 flex-1 min-w-0">
                    <Button variant="ghost" size="icon" asChild className="shrink-0">
                        <Link href="/patients"><ArrowLeft className="h-4 w-4" /></Link>
                    </Button>
                    <div className="min-w-0 flex-1">
                        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight break-words">{patient.full_name}</h1>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-muted-foreground text-xs sm:text-sm">
                            <span>{patient.patient_code}</span>
                            <span>•</span>
                            <span>{patient.gender}</span>
                            <span>•</span>
                            <span>{patient.age} years</span>
                        </div>
                    </div>
                </div>
                <PatientProfileActions patientId={id} patientName={patient.full_name} />
            </div>

            <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
                <div className="space-y-6 min-w-0">
                    <Card>
                        <CardContent className="pt-6 text-center">
                            <Avatar className="w-32 h-32 mx-auto mb-4 border-4 border-background shadow-sm">
                                <AvatarImage src={signedPhotoUrl} />
                                <AvatarFallback className="text-4xl">{patient.full_name?.substring(0, 2).toUpperCase()}</AvatarFallback>
                            </Avatar>
                            <Badge variant={patient.status === 'Active' ? 'default' : 'secondary'} className="mb-4">
                                {patient.status}
                            </Badge>

                            <div className="space-y-3 text-left">
                                <div className="flex items-center gap-3 text-sm">
                                    <Phone className="h-4 w-4 text-muted-foreground" />
                                    <span>{patient.phone}</span>
                                </div>
                                {patient.email && (
                                    <div className="flex items-center gap-3 text-sm">
                                        <Mail className="h-4 w-4 text-muted-foreground" />
                                        <span>{patient.email}</span>
                                    </div>
                                )}
                                {patient.date_of_birth && (
                                    <div className="flex items-center gap-3 text-sm">
                                        <Calendar className="h-4 w-4 text-muted-foreground" />
                                        <span>{format(new Date(patient.date_of_birth), "dd MMM yyyy")}</span>
                                    </div>
                                )}
                                {patient.address_city && (
                                    <div className="flex items-center gap-3 text-sm">
                                        <MapPin className="h-4 w-4 text-muted-foreground" />
                                        <span>{patient.address_street}, {patient.address_city}</span>
                                    </div>
                                )}
                            </div>
                        </CardContent>
                    </Card>

                    <Card>
                        <CardHeader>
                            <CardTitle className="text-sm">Medical Highlights</CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-4 text-sm">
                            <div>
                                <span className="font-medium block text-muted-foreground">Skin Type</span>
                                {patient.skin_type || "--"}
                            </div>
                            <div>
                                <span className="font-medium block text-muted-foreground">Allergies</span>
                                {(() => {
                                    const list = Array.isArray(patient.allergies)
                                        ? patient.allergies
                                        : typeof patient.allergies === 'string' && patient.allergies.trim()
                                            ? patient.allergies.split(',').map((s: string) => s.trim()).filter(Boolean)
                                            : []
                                    return list.length > 0 ? (
                                        <div className="flex flex-wrap gap-1 mt-1">
                                            {list.map((allergy: string, i: number) => (
                                                <Badge key={i} variant="destructive" className="text-xs font-normal">{allergy}</Badge>
                                            ))}
                                        </div>
                                    ) : "--"
                                })()}
                            </div>
                            <div>
                                <span className="font-medium block text-muted-foreground">Medical History</span>
                                {patient.medical_history || "--"}
                            </div>
                        </CardContent>
                    </Card>
                </div>

                <div className="space-y-6 min-w-0">
                    <Tabs defaultValue="overview">
                        <TabsList>
                            <TabsTrigger value="overview">Overview</TabsTrigger>
                            <TabsTrigger value="treatments">Treatments</TabsTrigger>
                            <TabsTrigger value="medicines">Medicines</TabsTrigger>
                            <TabsTrigger value="appointments">Appointments</TabsTrigger>
                            <TabsTrigger value="communications">Communications</TabsTrigger>
                            <TabsTrigger value="consent">Consent</TabsTrigger>
                            {canReadClinical && (
                                <TabsTrigger value="clinical">Clinical Records</TabsTrigger>
                            )}
                        </TabsList>
                        <TabsContent value="overview" className="space-y-4">
                            <Card>
                                <CardHeader>
                                    <CardTitle>Recent Activity</CardTitle>
                                </CardHeader>
                                <CardContent>
                                    {(() => {
                                        const activities = [
                                            ...(appointments || []).map(a => ({ type: 'Appointment', date: a.appointment_date, details: a.type, status: a.status })),
                                            ...(treatments || []).map(t => ({ type: 'Treatment', date: t.treatment_date, details: t.treatment_name, status: t.status })),
                                            ...(prescriptions || []).map(p => ({ type: 'Prescription', date: p.created_at, details: 'Medicines Prescribed', status: 'Completed' }))
                                        ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()).slice(0, 5)

                                        if (activities.length === 0) {
                                            return <p className="text-muted-foreground text-sm">No recent activity.</p>
                                        }

                                        return (
                                            <div className="space-y-4">
                                                {activities.map((activity, i) => (
                                                    <div key={i} className="flex items-center justify-between border-b pb-4 last:border-0 last:pb-0">
                                                        <div>
                                                            <div className="font-medium">{activity.type}: {activity.details}</div>
                                                            <div className="text-sm text-muted-foreground">{format(new Date(activity.date), "dd MMM yyyy")}</div>
                                                        </div>
                                                        <Badge variant="outline">{activity.status}</Badge>
                                                    </div>
                                                ))}
                                            </div>
                                        )
                                    })()}
                                </CardContent>
                            </Card>
                        </TabsContent>
                        <TabsContent value="treatments">
                            <Card>
                                <CardHeader>
                                    <CardTitle>Treatment History</CardTitle>
                                    <CardDescription>All treatments performed for this patient.</CardDescription>
                                </CardHeader>
                                <CardContent>
                                    <PatientTreatmentsList treatments={treatments || []} />
                                    <HistoryCapNotice count={treatments?.length ?? 0} />
                                </CardContent>
                            </Card>
                        </TabsContent>
                        <TabsContent value="medicines">
                            <Card>
                                <CardHeader>
                                    <CardTitle>Prescriptions</CardTitle>
                                </CardHeader>
                                <CardContent>
                                    <PatientPrescriptionsList prescriptions={prescriptions || []} />
                                    <HistoryCapNotice count={prescriptions?.length ?? 0} />
                                </CardContent>
                            </Card>
                        </TabsContent>
                        <TabsContent value="appointments">
                            <Card>
                                <CardHeader>
                                    <CardTitle>Appointments</CardTitle>
                                </CardHeader>
                                <CardContent>
                                    <PatientAppointmentsList appointments={appointments || []} />
                                    <HistoryCapNotice count={appointments?.length ?? 0} />
                                </CardContent>
                            </Card>
                        </TabsContent>
                        <TabsContent value="communications">
                            <Card>
                                <CardHeader>
                                    <CardTitle>Communication History</CardTitle>
                                    <CardDescription>Calls, WhatsApp messages, emails, and SMS logs.</CardDescription>
                                </CardHeader>
                                <CardContent>
                                    <PatientCommunicationLog patientId={id} logs={communicationLogs || []} />
                                    <HistoryCapNotice count={communicationLogs?.length ?? 0} />
                                </CardContent>
                            </Card>
                        </TabsContent>
                        <TabsContent value="consent">
                            <Card>
                                <CardHeader>
                                    <CardTitle>Consent Forms</CardTitle>
                                    <CardDescription>Consent forms for this patient.</CardDescription>
                                </CardHeader>
                                <CardContent>
                                    <PatientConsentForms consentForms={consentForms || []} patientId={id} />
                                    <HistoryCapNotice count={consentForms?.length ?? 0} />
                                </CardContent>
                            </Card>
                        </TabsContent>
                        {canReadClinical && (
                            <TabsContent value="clinical">
                                <PatientClinicalRecords
                                    patientId={id}
                                    patientName={patient.full_name}
                                    permissions={Array.from(ctx.permissions)}
                                    initialData={
                                        clinicalResult && clinicalResult.success
                                            ? {
                                                  dentalChart: clinicalResult.dentalChart,
                                                  immunizations: clinicalResult.immunizations,
                                                  pregnancies: clinicalResult.pregnancies,
                                                  certificates: clinicalResult.certificates,
                                                  referrals: clinicalResult.referrals,
                                              }
                                            : {
                                                  dentalChart: [],
                                                  immunizations: [],
                                                  pregnancies: [],
                                                  certificates: [],
                                                  referrals: [],
                                              }
                                    }
                                    initialError={
                                        clinicalResult && !clinicalResult.success
                                            ? clinicalResult.error
                                            : undefined
                                    }
                                />
                            </TabsContent>
                        )}
                    </Tabs>
                </div>
            </div>
        </div>
    )
}
