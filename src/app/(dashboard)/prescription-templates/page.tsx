import type { Metadata } from "next"
import { createClient } from "@/lib/supabase/server"

export const metadata: Metadata = { title: "Prescription Templates" }
import { Button } from "@/components/ui/button"
import Link from "next/link"
import { Plus } from "lucide-react"
import { PrescriptionTemplatesTable } from "@/components/prescription-templates/PrescriptionTemplatesTable"
import { PrescriptionTemplate } from "@/types"

export default async function PrescriptionTemplatesPage() {
    const supabase = await createClient()

    const { data: templates } = await supabase
        .from('prescription_templates')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(100)

    const typedTemplates = (templates as unknown as PrescriptionTemplate[]) || []

    return (
        <div className="flex flex-col gap-6 p-6">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div>
                    <h1 className="text-3xl font-bold tracking-tight">Prescription Templates</h1>
                    <p className="text-muted-foreground">Save and reuse common prescription templates.</p>
                </div>
                <Button asChild>
                    <Link href="/prescription-templates/new">
                        <Plus className="mr-2 h-4 w-4" /> New Template
                    </Link>
                </Button>
            </div>

            <PrescriptionTemplatesTable templates={typedTemplates} />
        </div>
    )
}
