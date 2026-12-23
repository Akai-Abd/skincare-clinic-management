import { createClient } from "@/lib/supabase/server"
import { getActiveClinicContext } from "@/lib/auth/clinic-context"
import { extractStoragePath, getSignedAssetUrls } from "@/lib/storage-urls"
import { notFound, redirect } from "next/navigation"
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
    const [supabase, ctx, { id }] = await Promise.all([
        createClient(),
        getActiveClinicContext(),
        params,
    ])
    if (!ctx) redirect('/onboarding')
    if (!ctx.permissions.has('consents:read')) {
        return (
            <div className="p-6">
                <h1 className="text-2xl font-bold">Consent Form</h1>
                <p className="text-sm text-muted-foreground mt-2">
                    Your role does not have permission to view consent forms.
                </p>
            </div>
        )
    }
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
        notFound()
    }

    const { data: form, error } = await supabase
        .from('consent_forms')
        .select('*, patients(full_name, patient_code, phone, email, profile_photo_url), treatments(treatment_name)')
        .eq('id', id)
        .eq('clinic_id', ctx.clinicId)
        .maybeSingle()

    if (error || !form) {
        notFound()
    }

    const patient = form.patients as { profile_photo_url?: string | null } | null
    let signedPatientPhoto: string | undefined
    if (patient?.profile_photo_url) {
        const path = extractStoragePath(patient.profile_photo_url, 'patient-photos')
        if (path) {
            const signedMap = await getSignedAssetUrls(
                supabase,
                'patient-photos',
                [path],
                [ctx.clinicId, ctx.userId],
                300
            )
            signedPatientPhoto = signedMap.get(path)
        }
    }

    let signedSignatureUrl: string | undefined
    if (form.signature_storage_path) {
        const sigPath = extractStoragePath(form.signature_storage_path, 'consent-signatures')
        if (sigPath) {
            const sigMap = await getSignedAssetUrls(
                supabase,
                'consent-signatures',
                [sigPath],
                [ctx.clinicId],
                300
            )
            signedSignatureUrl = sigMap.get(sigPath)
        }
    }

    const hydratedForm = {
        ...form,
        signature_url: signedSignatureUrl ?? null,
        ...(patient
            ? {
                  patients: {
                      ...patient,
                      profile_photo_url: signedPatientPhoto,
                  },
              }
            : {}),
    }

    return (
        <div className="space-y-6">
            <div className="flex items-center gap-4">
                <Button variant="ghost" size="icon" asChild>
                    <Link href="/consent-forms"><ArrowLeft className="h-4 w-4" /></Link>
                </Button>
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight bg-gradient-to-r from-teal-400 to-blue-500 bg-clip-text text-transparent">
                    Consent Form
                </h1>
            </div>
            <ConsentFormViewer form={hydratedForm} />
        </div>
    )
}
