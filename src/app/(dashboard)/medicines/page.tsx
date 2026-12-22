import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { createClient } from "@/lib/supabase/server"
import { getActiveClinicContext } from "@/lib/auth/clinic-context"
import { Button } from "@/components/ui/button"
import Link from "next/link"
import { Plus } from "lucide-react"
import { MedicinesTable } from "@/components/medicines/MedicinesTable"
import { Medicine } from "@/types"

export const metadata: Metadata = { title: "Medicines" }

export default async function MedicinesPage() {
    const [supabase, ctx] = await Promise.all([createClient(), getActiveClinicContext()])
    if (!ctx) redirect('/onboarding')
    if (!ctx.permissions.has('inventory:read')) {
        return (
            <div className="p-6">
                <h1 className="text-2xl font-bold">Medicines</h1>
                <p className="text-sm text-muted-foreground mt-2">
                    Your role does not have permission to view medicine inventory.
                </p>
            </div>
        )
    }

    const { data: medicines } = await supabase
        .from('medicine_catalog')
        .select('*')
        .eq('clinic_id', ctx.clinicId)
        .order('name', { ascending: true })
        .limit(100)

    const typedMedicines = (medicines as unknown as Medicine[]) || []

    return (
        <div className="flex flex-col gap-5 sm:gap-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                    <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Medicines</h1>
                    <p className="text-sm text-muted-foreground">Manage hospital inventory and catalogue.</p>
                </div>
                {ctx.permissions.has('inventory:write') && (
                    <Button asChild className="w-full sm:w-auto">
                        <Link href="/medicines/new">
                            <Plus className="mr-2 h-4 w-4" /> Add Medicine
                        </Link>
                    </Button>
                )}
            </div>

            <MedicinesTable medicines={typedMedicines} />
        </div>
    )
}
