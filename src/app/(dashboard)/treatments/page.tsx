import type { Metadata } from "next"
import { createClient } from "@/lib/supabase/server"

export const metadata: Metadata = { title: "Treatments" }
import { Button } from "@/components/ui/button"
import { Plus, FileDown } from "lucide-react"
import Link from "next/link"
import { TreatmentsTable } from "@/components/treatments/TreatmentsTable"

import { TreatmentWithPatient } from "@/types"

export default async function TreatmentsPage() {
    const supabase = await createClient()

    const { data: treatments, error } = await supabase
        .from('treatments')
        .select(`
      *,
      patients (
        full_name,
        patient_code
      )
    `)
        .order('treatment_date', { ascending: false })
        .limit(100)

    const typedTreatments = (treatments as unknown as TreatmentWithPatient[]) || []

    return (
        <div className="space-y-6">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div>
                    <h1 className="text-3xl font-bold tracking-tight">Treatments</h1>
                    <p className="text-muted-foreground">Manage all patient treatments and procedures.</p>
                </div>
                <div className="flex items-center gap-2">
                    <Button variant="outline" size="sm">
                        <FileDown className="mr-2 h-4 w-4" />
                        Export
                    </Button>
                    <Button asChild size="sm">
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
