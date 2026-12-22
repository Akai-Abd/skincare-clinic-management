import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { createClient } from "@/lib/supabase/server"
import { getActiveClinicContext } from "@/lib/auth/clinic-context"
import { extractStoragePath, getSignedAssetUrls } from "@/lib/storage-urls"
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

    const [supabase, ctx] = await Promise.all([createClient(), getActiveClinicContext()])
    if (!ctx) redirect('/onboarding')
    if (!ctx.permissions.has('patients:read')) {
        return (
            <div className="p-6">
                <h1 className="text-2xl font-bold">Patients</h1>
                <p className="text-sm text-muted-foreground mt-2">
                    Your role does not have permission to view patient records.
                </p>
            </div>
        )
    }

    let query = supabase
        .from('patients')
        .select('*', { count: 'exact' })
        .eq('clinic_id', ctx.clinicId)
        .order('created_at', { ascending: false })

    if (searchQuery) {
        const safeQ = searchQuery.replace(/[,%()]/g, '')
        if (safeQ) {
            query = query.or(`full_name.ilike.%${safeQ}%,patient_code.ilike.%${safeQ}%,phone.ilike.%${safeQ}%`)
        }
    }

    const { data: patients, count } = await query.range(from, to)

    const rawPatients = (patients as unknown as Patient[]) || []
    const prefixes = [ctx.clinicId, ctx.userId]
    const photoPaths = rawPatients
        .map(p => (p.profile_photo_url ? extractStoragePath(p.profile_photo_url, 'patient-photos') : null))
        .filter((p): p is string => Boolean(p))
    const signedMap = await getSignedAssetUrls(supabase, 'patient-photos', photoPaths, prefixes, 300)
    const typedPatients = rawPatients.map(p => {
        if (!p.profile_photo_url) return p
        const path = extractStoragePath(p.profile_photo_url, 'patient-photos')
        return { ...p, profile_photo_url: path ? (signedMap.get(path) ?? undefined) : undefined }
    })

    return (
        <div className="space-y-6">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div>
                    <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Patients</h1>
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
