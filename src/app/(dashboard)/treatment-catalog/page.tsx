import type { Metadata } from "next"
import { createClient } from "@/lib/supabase/server"

export const metadata: Metadata = { title: "Treatment Catalog" }
import { Button } from "@/components/ui/button"
import Link from "next/link"
import { Plus } from "lucide-react"
import { TreatmentCatalogTable } from "@/components/treatment-catalog/TreatmentCatalogTable"
import { TreatmentCatalogItem } from "@/types"

export default async function TreatmentCatalogPage() {
    const supabase = await createClient()

    const { data: items } = await supabase
        .from('treatment_catalog')
        .select('*')
        .order('name', { ascending: true })
        .limit(100)

    const typedItems = (items as unknown as TreatmentCatalogItem[]) || []

    return (
        <div className="flex flex-col gap-6 p-6">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div>
                    <h1 className="text-3xl font-bold tracking-tight">Treatment Catalog</h1>
                    <p className="text-muted-foreground">Define reusable treatment types with default pricing.</p>
                </div>
                <Button asChild>
                    <Link href="/treatment-catalog/new">
                        <Plus className="mr-2 h-4 w-4" /> Add Treatment
                    </Link>
                </Button>
            </div>

            <TreatmentCatalogTable items={typedItems} />
        </div>
    )
}
