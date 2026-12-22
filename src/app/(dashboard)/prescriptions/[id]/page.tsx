import { createClient } from "@/lib/supabase/server"
import { getActiveClinicContext } from "@/lib/auth/clinic-context"
import { notFound, redirect } from "next/navigation"
import { PrescriptionPrintTemplate } from "@/components/prescriptions/PrescriptionPrintTemplate"

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

interface PageProps {
    params: Promise<{
        id: string
    }>
}

export default async function PrescriptionPage({ params }: PageProps) {
    const [supabase, ctx, { id }] = await Promise.all([
        createClient(),
        getActiveClinicContext(),
        params,
    ])
    if (!ctx) redirect('/onboarding')
    if (!ctx.permissions.has('prescriptions:read')) {
        return (
            <div className="p-6">
                <h1 className="text-2xl font-bold">Prescription</h1>
                <p className="text-sm text-muted-foreground mt-2">
                    Your role does not have permission to view prescriptions.
                </p>
            </div>
        )
    }
    if (!UUID_RE.test(id)) notFound()

    const { data: prescription, error } = await supabase
        .from('prescriptions')
        .select(`
            *,
            patient:patients(*),
            doctor:doctors(*)
        `)
        .eq('id', id)
        .eq('clinic_id', ctx.clinicId)
        .maybeSingle()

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
