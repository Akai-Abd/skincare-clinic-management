import { createClient } from "@/lib/supabase/server"
import { getActiveClinicContext } from "@/lib/auth/clinic-context"
import { notFound, redirect } from "next/navigation"
import { InvoicePrintTemplate } from "@/components/billing/InvoicePrintTemplate"

interface PageProps {
    params: Promise<{
        id: string
    }>
}

export default async function PrintInvoicePage({ params }: PageProps) {
    const [supabase, ctx, { id }] = await Promise.all([
        createClient(),
        getActiveClinicContext(),
        params,
    ])
    if (!ctx) redirect('/onboarding')
    if (!ctx.permissions.has('billing:read')) {
        return (
            <div className="p-6">
                <h1 className="text-2xl font-bold">Invoice</h1>
                <p className="text-sm text-muted-foreground mt-2">
                    Your role does not have permission to view invoices.
                </p>
            </div>
        )
    }
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
        notFound()
    }

    const { data: invoice, error } = await supabase
        .from('invoices')
        .select(`
            *,
            patient:patients!patient_id (*),
            doctor:doctors!doctor_id (*),
            items:invoice_items (*)
        `)
        .eq('id', id)
        .eq('clinic_id', ctx.clinicId)
        .single()

    if (error || !invoice) {
        notFound()
    }

    const { patient, doctor, items } = invoice

    return (
        <InvoicePrintTemplate
            invoice={invoice}
            patient={patient}
            doctor={doctor}
            items={items}
        />
    )
}
