import { createClient } from "@/lib/supabase/server"
import { getActiveClinicContext } from "@/lib/auth/clinic-context"
import { notFound, redirect } from "next/navigation"
import { PatientForm } from "@/components/patients/PatientForm"
import { Button } from "@/components/ui/button"
import { ArrowLeft } from "lucide-react"
import Link from 'next/link'
import { Patient } from "@/types"

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

interface PageProps {
    params: Promise<{
        id: string
    }>
}

export default async function EditPatientPage({ params }: PageProps) {
    const [supabase, ctx, { id }] = await Promise.all([
        createClient(),
        getActiveClinicContext(),
        params,
    ])
    if (!ctx) redirect('/onboarding')
    if (!ctx.permissions.has('patients:write')) {
        return (
            <div className="p-6">
                <h1 className="text-2xl font-bold">Edit Patient</h1>
                <p className="text-sm text-muted-foreground mt-2">
                    Your role does not have permission to edit patient records.
                </p>
            </div>
        )
    }
    if (!UUID_RE.test(id)) notFound()

    const { data: patient, error } = await supabase
        .from('patients')
        .select('*')
        .eq('id', id)
        .eq('clinic_id', ctx.clinicId)
        .maybeSingle()

    if (error || !patient) {
        notFound()
    }

    return (
        <div className="space-y-6 max-w-2xl mx-auto">
            <div className="flex items-center gap-4">
                <Button variant="ghost" size="icon" asChild>
                    <Link href={`/patients/${id}`}><ArrowLeft className="h-4 w-4" /></Link>
                </Button>
                <div>
                    <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Edit Patient</h1>
                    <p className="text-muted-foreground">Update patient information.</p>
                </div>
            </div>

            <PatientForm initialData={patient as Patient} />
        </div>
    )
}
