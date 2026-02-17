import { createClient } from "@/lib/supabase/server"
import { notFound, redirect } from "next/navigation"
import { PrescriptionForm } from "@/components/prescriptions/PrescriptionForm"
import { ArrowLeft } from "lucide-react"
import { Button } from "@/components/ui/button"
import Link from "next/link"

interface PageProps {
    searchParams: Promise<{
        patientId?: string
        appointmentId?: string
    }>
}

export default async function NewPrescriptionPage({ searchParams }: PageProps) {
    const supabase = await createClient()
    const { patientId, appointmentId } = await searchParams

    if (!patientId) {
        redirect('/patients')
    }

    const { data: patient } = await supabase
        .from('patients')
        .select('full_name, patient_code')
        .eq('id', patientId)
        .single()

    if (!patient) {
        notFound()
    }

    return (
        <div className="max-w-4xl mx-auto p-6 space-y-6">
            <div className="flex items-center gap-4">
                <Button variant="ghost" size="icon" asChild>
                    <Link href={`/patients/${patientId}`}><ArrowLeft className="h-4 w-4" /></Link>
                </Button>
                <div>
                    <h1 className="text-3xl font-bold tracking-tight">New Prescription</h1>
                    <p className="text-muted-foreground">
                        For <span className="font-medium text-foreground">{patient.full_name}</span> ({patient.patient_code})
                    </p>
                </div>
            </div>

            <PrescriptionForm patientId={patientId} appointmentId={appointmentId} />
        </div>
    )
}
