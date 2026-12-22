import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { createClient } from "@/lib/supabase/server"
import { getActiveClinicContext } from "@/lib/auth/clinic-context"
import { Button } from "@/components/ui/button"
import Link from "next/link"
import { Plus } from "lucide-react"
import { TreatmentCatalogTable } from "@/components/treatment-catalog/TreatmentCatalogTable"
import { TreatmentCatalogItem } from "@/types"

export const metadata: Metadata = { title: "Treatment Catalog" }

export default async function TreatmentCatalogPage() {
    const [supabase, ctx] = await Promise.all([createClient(), getActiveClinicContext()])
    if (!ctx) redirect('/onboarding')
    if (!ctx.permissions.has('catalog:manage')) {
        return (
            <div className="p-6">
                <h1 className="text-2xl font-bold">Treatment Catalog</h1>
                <p className="text-sm text-muted-foreground mt-2">
                    Your role does not have permission to manage the service catalog.
                </p>
            </div>
        )
    }

    const { data: items } = await supabase
        .from('treatment_catalog')
        .select('*')
        .eq('clinic_id', ctx.clinicId)
        .order('name', { ascending: true })
        .limit(100)

    const typedItems = (items as unknown as TreatmentCatalogItem[]) || []

    return (
        <div className="flex flex-col gap-5 sm:gap-6">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                <div className="min-w-0">
                    <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Treatment Catalog</h1>
                    <p className="text-sm text-muted-foreground">Define reusable treatment types with default pricing.</p>
                </div>
                <Button asChild className="w-full sm:w-auto">
                    <Link href="/treatment-catalog/new">
                        <Plus className="mr-2 h-4 w-4" /> Add Treatment
                    </Link>
                </Button>
            </div>

            <TreatmentCatalogTable items={typedItems} />
        </div>
    )
}
