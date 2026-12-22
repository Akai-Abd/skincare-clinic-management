import { createClient } from "@/lib/supabase/server"
import { getActiveClinicContext } from "@/lib/auth/clinic-context"
import { notFound, redirect } from "next/navigation"
import { PrescriptionForm } from "@/components/prescriptions/PrescriptionForm"
import { ArrowLeft } from "lucide-react"
import { Button } from "@/components/ui/button"
import Link from "next/link"

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

interface PageProps {
    searchParams: Promise<{
        patientId?: string
        appointmentId?: string
    }>
}

export default async function NewPrescriptionPage({ searchParams }: PageProps) {
    const [supabase, ctx, { patientId, appointmentId }] = await Promise.all([
        createClient(),
        getActiveClinicContext(),
        searchParams,
    ])
    if (!ctx) redirect('/onboarding')
    if (!ctx.permissions.has('prescriptions:issue')) {
        return (
            <div className="p-6">
                <h1 className="text-2xl font-bold">New Prescription</h1>
                <p className="text-sm text-muted-foreground mt-2">
                    Your role does not have permission to issue prescriptions.
                </p>
            </div>
        )
    }

    if (!patientId) {
        redirect('/patients')
    }
    if (!UUID_RE.test(patientId)) {
        notFound()
    }

    const { data: patient } = await supabase
        .from('patients')
        .select('full_name, patient_code')
        .eq('id', patientId)
        .eq('clinic_id', ctx.clinicId)
        .maybeSingle()

    if (!patient) {
        notFound()
    }

    const safeAppointmentId = appointmentId && UUID_RE.test(appointmentId) ? appointmentId : undefined

    return (
        <div className="max-w-4xl mx-auto space-y-6">
            <div className="flex items-center gap-4">
                <Button variant="ghost" size="icon" asChild>
                    <Link href={`/patients/${patientId}`}><ArrowLeft className="h-4 w-4" /></Link>
                </Button>
                <div>
                    <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">New Prescription</h1>
                    <p className="text-muted-foreground">
                        For <span className="font-medium text-foreground">{patient.full_name}</span> ({patient.patient_code})
                    </p>
                </div>
            </div>

            <PrescriptionForm patientId={patientId} appointmentId={safeAppointmentId} />
        </div>
    )
}
