import type { Metadata } from "next"
import { createClient } from "@/lib/supabase/server"

export const metadata: Metadata = { title: "Patients" }
import { Button } from "@/components/ui/button"
import { Plus, FileDown } from "lucide-react"
import Link from "next/link"
import { PatientsTable } from "@/components/patients/PatientsTable"
import { Patient } from "@/types"

export default async function PatientsPage() {
    const supabase = await createClient()

    const { data: patients, error } = await supabase
        .from('patients')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(50)

    const typedPatients = (patients as unknown as Patient[]) || []

    return (
        <div className="space-y-6">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div>
                    <h1 className="text-3xl font-bold tracking-tight">Patients</h1>
                    <p className="text-muted-foreground">Manage your patient records and history.</p>
                </div>
                <div className="flex items-center gap-2">
                    <Button variant="outline" size="sm">
                        <FileDown className="mr-2 h-4 w-4" />
                        Export
                    </Button>
                    <Button asChild size="sm">
                        <Link href="/patients/new">
                            <Plus className="mr-2 h-4 w-4" />
                            Add Patient
                        </Link>
                    </Button>
                </div>
            </div>



            <PatientsTable patients={typedPatients} />
        </div>
    )
}
