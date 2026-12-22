import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { createClient } from "@/lib/supabase/server"
import { getActiveClinicContext } from "@/lib/auth/clinic-context"
import { Button } from "@/components/ui/button"
import Link from "next/link"
import { Plus } from "lucide-react"
import { PrescriptionTemplatesTable } from "@/components/prescription-templates/PrescriptionTemplatesTable"
import { PrescriptionTemplate } from "@/types"

export const metadata: Metadata = { title: "Prescription Templates" }

export default async function PrescriptionTemplatesPage() {
    const [supabase, ctx] = await Promise.all([createClient(), getActiveClinicContext()])
    if (!ctx) redirect('/onboarding')
    if (!ctx.permissions.has('templates:manage')) {
        return (
            <div className="p-6">
                <h1 className="text-2xl font-bold">Prescription Templates</h1>
                <p className="text-sm text-muted-foreground mt-2">
                    Your role does not have permission to manage prescription templates.
                </p>
            </div>
        )
    }

    const { data: templates } = await supabase
        .from('prescription_templates')
        .select('*')
        .eq('clinic_id', ctx.clinicId)
        .order('created_at', { ascending: false })
        .limit(100)

    const typedTemplates = (templates as unknown as PrescriptionTemplate[]) || []

    return (
        <div className="flex flex-col gap-5 sm:gap-6">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                <div className="min-w-0">
                    <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Prescription Templates</h1>
                    <p className="text-sm text-muted-foreground">Save and reuse common prescription templates.</p>
                </div>
                <Button asChild className="w-full sm:w-auto">
                    <Link href="/prescription-templates/new">
                        <Plus className="mr-2 h-4 w-4" /> New Template
                    </Link>
                </Button>
            </div>

            <PrescriptionTemplatesTable templates={typedTemplates} />
        </div>
    )
}
