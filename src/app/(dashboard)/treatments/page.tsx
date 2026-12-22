import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { createClient } from "@/lib/supabase/server"
import { getActiveClinicContext } from "@/lib/auth/clinic-context"

export const metadata: Metadata = { title: "Treatments" }
import { Button } from "@/components/ui/button"
import { Plus } from "lucide-react"
import Link from "next/link"
import { TreatmentsTable } from "@/components/treatments/TreatmentsTable"

import { TreatmentWithPatient } from "@/types"

export default async function TreatmentsPage() {
    const [supabase, ctx] = await Promise.all([createClient(), getActiveClinicContext()])
    if (!ctx) redirect('/onboarding')
    if (!ctx.permissions.has('treatments:read')) {
        return (
            <div className="p-6">
                <h1 className="text-2xl font-bold">Treatments</h1>
                <p className="text-sm text-muted-foreground mt-2">
                    Your role does not have permission to view treatments or procedures.
                </p>
            </div>
        )
    }

    const { data: treatments } = await supabase
        .from('treatments')
        .select(`
      *,
      patients (
        full_name,
        patient_code
      )
    `)
        .eq('clinic_id', ctx.clinicId)
        .order('treatment_date', { ascending: false })
        .limit(100)

    const typedTreatments = (treatments as unknown as TreatmentWithPatient[]) || []

    return (
        <div className="space-y-6">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                <div className="min-w-0">
                    <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Treatments</h1>
                    <p className="text-sm text-muted-foreground">Manage all patient treatments and procedures.</p>
                </div>
                <div className="flex items-center gap-2">
                    <Button asChild size="sm" className="w-full sm:w-auto">
                        <Link href="/treatments/new">
                            <Plus className="mr-2 h-4 w-4" />
                            New Treatment
                        </Link>
                    </Button>
                </div>
            </div>

            <TreatmentsTable treatments={typedTreatments} />
        </div>
    )
}
