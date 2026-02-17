import { createClient } from "@/lib/supabase/server"
import { notFound } from "next/navigation"
import { InvoicePrintTemplate } from "@/components/billing/InvoicePrintTemplate"

interface PageProps {
    params: Promise<{
        id: string
    }>
}

export default async function PrintInvoicePage({ params }: PageProps) {
    const supabase = await createClient()
    const { id } = await params

    const { data: invoice, error } = await supabase
        .from('invoices')
        .select(`
            *,
            patient:patients!patient_id (*),
            doctor:doctors!doctor_id (*),
            items:invoice_items (*)
        `)
        .eq('id', id)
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
