import type { Metadata } from "next"
import { createClient } from "@/lib/supabase/server"
import { Button } from "@/components/ui/button"
import { Plus } from "lucide-react"
import Link from "next/link"
import { PatientsTable } from "@/components/patients/PatientsTable"
import { Patient } from "@/types"

export const metadata: Metadata = { title: "Patients" }

export default async function PatientsPage({
    searchParams,
}: {
    searchParams?: Promise<{ page?: string; q?: string }>
}) {
    const params = await searchParams
    const parsedPage = Number.parseInt(params?.page || '1', 10)
    const page = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1
    const searchQuery = (params?.q || '').trim()
    const pageSize = 50
    const from = (page - 1) * pageSize
    const to = from + pageSize - 1

    const supabase = await createClient()

    let query = supabase
        .from('patients')
        .select('*', { count: 'exact' })
        .order('created_at', { ascending: false })

    if (searchQuery) {
        const safeQ = searchQuery.replace(/[,%()]/g, '')
        if (safeQ) {
            query = query.or(`full_name.ilike.%${safeQ}%,patient_code.ilike.%${safeQ}%,phone.ilike.%${safeQ}%`)
        }
    }

    const { data: patients, count } = await query.range(from, to)

    const typedPatients = (patients as unknown as Patient[]) || []

    return (
        <div className="space-y-6">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div>
                    <h1 className="text-3xl font-bold tracking-tight">Patients</h1>
                    <p className="text-muted-foreground">Manage your patient records and history.</p>
                </div>
                <div className="flex items-center gap-2">
                    <Button asChild size="sm">
                        <Link href="/patients/new">
                            <Plus className="mr-2 h-4 w-4" />
                            Add Patient
                        </Link>
                    </Button>
                </div>
            </div>

            <PatientsTable
                patients={typedPatients}
                totalCount={count || typedPatients.length}
                page={page}
                pageSize={pageSize}
            />
        </div>
    )
}
