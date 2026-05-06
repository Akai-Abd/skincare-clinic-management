import { createClient } from "@/lib/supabase/server"
import { notFound } from "next/navigation"
import { ConsentFormViewer } from "@/components/consent-forms/ConsentFormViewer"
import { Button } from "@/components/ui/button"
import { ArrowLeft } from "lucide-react"
import Link from "next/link"

interface PageProps {
    params: Promise<{
        id: string
    }>
}

export default async function ConsentFormDetailPage({ params }: PageProps) {
    const supabase = await createClient()
    const { id } = await params

    const { data: form, error } = await supabase
        .from('consent_forms')
        .select('*, patients(full_name, patient_code, phone, email, profile_photo_url), treatments(treatment_name)')
        .eq('id', id)
        .single()

    if (error || !form) {
        notFound()
    }

    return (
        <div className="space-y-6">
            <div className="flex items-center gap-4">
                <Button variant="ghost" size="icon" asChild>
                    <Link href="/consent-forms"><ArrowLeft className="h-4 w-4" /></Link>
                </Button>
                <h1 className="text-3xl font-bold tracking-tight bg-gradient-to-r from-teal-400 to-blue-500 bg-clip-text text-transparent">
                    Consent Form
                </h1>
            </div>
            <ConsentFormViewer form={form} />
        </div>
    )
}
