import { createClient } from "@/lib/supabase/server"
import { notFound } from "next/navigation"
import { PrescriptionPrintTemplate } from "@/components/prescriptions/PrescriptionPrintTemplate"

interface PageProps {
    params: Promise<{
        id: string
    }>
}

export default async function PrescriptionPage({ params }: PageProps) {
    const supabase = await createClient()
    const { id } = await params

    const { data: prescription, error } = await supabase
        .from('prescriptions')
        .select(`
            *,
            patient:patients(*),
            doctor:doctors(*)
        `)
        .eq('id', id)
        .single()

    if (error || !prescription) {
        notFound()
    }

    const { data: items } = await supabase
        .from('prescription_items')
        .select('*')
        .eq('prescription_id', id)

    return (
        <PrescriptionPrintTemplate
            prescription={prescription}
            patient={prescription.patient}
            doctor={prescription.doctor}
            items={items || []}
        />
    )
}
