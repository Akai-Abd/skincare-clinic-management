import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getActiveClinicContext } from '@/lib/auth/clinic-context'
import { EncounterWorkspaceClient } from '@/components/encounters/EncounterWorkspaceClient'
import { CUSTOM_FORM_LIMIT, type CustomFormDefinitionRecord } from '@/lib/forms/custom-form-schema'

export const metadata: Metadata = { title: 'New Encounter' }

export default async function NewEncounterPage({
    searchParams,
}: {
    searchParams: Promise<{ patientId?: string; appointmentId?: string }>
}) {
    const ctx = await getActiveClinicContext()
    if (!ctx) return redirect('/onboarding')
    if (!ctx.permissions.has('encounters:write')) {
        return (
            <div className="p-6">
                <h1 className="text-2xl font-bold">New Clinical Encounter</h1>
                <p className="text-sm text-muted-foreground mt-2">
                    Your role does not have permission to create clinical encounters.
                </p>
            </div>
        )
    }

    const params = await searchParams
    const supabase = await createClient()
    const [{ data: patients }, { data: initialPatient }, customFormsRes] = await Promise.all([
        supabase
            .from('patients')
            .select('id, full_name, patient_code')
            .eq('clinic_id', ctx.clinicId)
            .order('full_name')
            .limit(200),
        params.patientId &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(params.patientId)
            ? supabase
                  .from('patients')
                  .select('id, full_name, patient_code')
                  .eq('id', params.patientId)
                  .eq('clinic_id', ctx.clinicId)
                  .maybeSingle()
            : Promise.resolve({ data: null }),
        supabase
            .from('custom_form_definitions')
            .select('id, clinic_id, specialty_key, scope, title, fields, is_active, created_at, updated_at')
            .eq('clinic_id', ctx.clinicId)
            .eq('scope', 'encounter')
            .eq('is_active', true)
            .order('specialty_key', { ascending: true })
            .order('title', { ascending: true })
            .limit(CUSTOM_FORM_LIMIT),
    ])

    const customFormsLoadError = customFormsRes.error ? 'Failed to load custom hospital forms.' : null
    if (customFormsRes.error) {
        console.error(JSON.stringify({ level: 'error', event: 'encounter_new_custom_forms_fetch_failed', code: customFormsRes.error.code ?? null }))
    }

    const patientList = [...(patients ?? [])]
    if (initialPatient && !patientList.some(p => p.id === initialPatient.id)) {
        patientList.unshift(initialPatient)
    }

    return (
        <EncounterWorkspaceClient
            patients={patientList}
            initialPatientId={initialPatient?.id}
            initialAppointmentId={params.appointmentId}
            enabledSpecialties={ctx.specialtyKeys}
            customForms={(customFormsRes.data ?? []) as CustomFormDefinitionRecord[]}
            customFormsLoadError={customFormsLoadError}
            canViewConfidential={ctx.permissions.has('encounters:confidential')}
            canSign={ctx.permissions.has('encounters:sign')}
            canWrite={ctx.permissions.has('encounters:write')}
        />
    )
}
