import { createClient } from "@/lib/supabase/server"
import { notFound } from "next/navigation"
import { PatientForm } from "@/components/patients/PatientForm"
import { Button } from "@/components/ui/button"
import { ArrowLeft } from "lucide-react"
import Link from 'next/link'
import { Patient } from "@/types"

interface PageProps {
    params: Promise<{
        id: string
    }>
}

export default async function EditPatientPage({ params }: PageProps) {
    const supabase = await createClient()
    const { id } = await params

    const { data: patient, error } = await supabase
        .from('patients')
        .select('*')
        .eq('id', id)
        .single()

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
                    <h1 className="text-3xl font-bold tracking-tight">Edit Patient</h1>
                    <p className="text-muted-foreground">Update patient information.</p>
                </div>
            </div>

            <PatientForm initialData={patient as Patient} />
        </div>
    )
}
