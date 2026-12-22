import { createClient } from "@/lib/supabase/server"
import { getActiveClinicContext } from "@/lib/auth/clinic-context"
import { notFound, redirect } from "next/navigation"
import { MedicineEditForm } from "./medicine-edit-form"

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

interface PageProps {
    params: Promise<{
        id: string
    }>
}

export default async function EditMedicinePage({ params }: PageProps) {
    const [supabase, ctx, { id }] = await Promise.all([
        createClient(),
        getActiveClinicContext(),
        params,
    ])
    if (!ctx) redirect('/onboarding')
    if (!ctx.permissions.has('inventory:write')) {
        return (
            <div className="p-6">
                <h1 className="text-2xl font-bold">Edit Medicine</h1>
                <p className="text-sm text-muted-foreground mt-2">
                    Your role does not have permission to edit medicine inventory.
                </p>
            </div>
        )
    }
    if (!UUID_RE.test(id)) notFound()

    const { data: medicine, error } = await supabase
        .from('medicine_catalog')
        .select('*')
        .eq('id', id)
        .eq('clinic_id', ctx.clinicId)
        .maybeSingle()

    if (error || !medicine) {
        notFound()
    }

    return <MedicineEditForm medicine={medicine} />
}
