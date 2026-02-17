import { createClient } from "@/lib/supabase/server"
import { notFound } from "next/navigation"
import { MedicineEditForm } from "./medicine-edit-form"

interface PageProps {
    params: Promise<{
        id: string
    }>
}

export default async function EditMedicinePage({ params }: PageProps) {
    const supabase = await createClient()
    const { id } = await params

    const { data: medicine, error } = await supabase
        .from('medicine_catalog')
        .select('*')
        .eq('id', id)
        .single()

    if (error || !medicine) {
        notFound()
    }

    return <MedicineEditForm medicine={medicine} />
}
