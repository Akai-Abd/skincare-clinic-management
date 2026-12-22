import type { Metadata } from "next"
import { createClient } from "@/lib/supabase/server"

export const metadata: Metadata = { title: "Consent Forms" }
import { ConsentFormsTable } from "@/components/consent-forms/ConsentFormsTable"
import { ShieldCheck } from "lucide-react"

export default async function ConsentFormsPage() {
    const supabase = await createClient()

    const { data: forms, error } = await supabase
        .from('consent_forms')
        .select('*, patients(full_name, patient_code, profile_photo_url), treatments(treatment_name)')
        .order('created_at', { ascending: false })
        .limit(100)

    if (error) {
        console.error('Error fetching consent forms:', error)
    }

    return (
        <div className="space-y-6">
            <div className="flex items-center gap-3">
                <ShieldCheck className="h-7 w-7 text-teal-400" />
                <h1 className="text-3xl font-bold tracking-tight bg-gradient-to-r from-teal-400 to-blue-500 bg-clip-text text-transparent">
                    Consent Forms
                </h1>
            </div>
            {error ? (
                <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
                    Failed to load consent forms. Please refresh or check database logs.
                </div>
            ) : (
                <ConsentFormsTable forms={forms || []} />
            )}
        </div>
    )
}
