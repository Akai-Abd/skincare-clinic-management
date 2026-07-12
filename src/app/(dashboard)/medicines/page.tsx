import type { Metadata } from "next"
import { createClient } from "@/lib/supabase/server"

export const metadata: Metadata = { title: "Medicines" }
import { Button } from "@/components/ui/button"
import Link from "next/link"
import { Plus } from "lucide-react"
import { MedicinesTable } from "@/components/medicines/MedicinesTable"

import { Medicine } from "@/types"

export default async function MedicinesPage() {
    const supabase = await createClient()

    const { data: medicines } = await supabase
        .from('medicine_catalog')
        .select('*')
        .order('name', { ascending: true })
        .limit(100)

    const typedMedicines = (medicines as unknown as Medicine[]) || []

    return (
        <div className="flex flex-col gap-6 p-6">
            <div className="flex items-center justify-between">
                <div>
                    <h1 className="text-3xl font-bold tracking-tight">Medicines</h1>
                    <p className="text-muted-foreground">Manage clinic inventory and catalogue.</p>
                </div>
                <Button asChild>
                    <Link href="/medicines/new">
                        <Plus className="mr-2 h-4 w-4" /> Add Medicine
                    </Link>
                </Button>
            </div>


            <MedicinesTable medicines={typedMedicines} />
        </div>
    )
}
