import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getActiveClinicContext } from '@/lib/auth/clinic-context'
import { EncounterWorkspaceClient } from '@/components/encounters/EncounterWorkspaceClient'
import { CUSTOM_FORM_LIMIT, type CustomFormDefinitionRecord } from '@/lib/forms/custom-form-schema'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'

export const metadata: Metadata = { title: 'Encounter Details' }

export default async function EncounterDetailPage({
    params,
}: {
    params: Promise<{ id: string }>
}) {
    const ctx = await getActiveClinicContext()
    if (!ctx) return redirect('/onboarding')
    if (!ctx.permissions.has('encounters:read')) {
        return (
            <div className="p-6">
                <h1 className="text-2xl font-bold">Clinical Encounter</h1>
                <p className="text-sm text-muted-foreground mt-2">
                    Your role does not have permission to view clinical encounters.
                </p>
            </div>
        )
    }

    const { id } = await params
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
        notFound()
    }
    const supabase = await createClient()

    const [{ data: encounter }, { data: patients }, { data: addenda }, confidentialResult, customFormsRes] = await Promise.all([
        supabase
            .from('encounters')
            .select('id, clinic_id, patient_id, doctor_id, appointment_id, location_id, specialty_key, visit_type, encounter_date, chief_complaint, history_of_present_illness, subjective, objective, assessment, plan, specialty_data, status, signed_at, signed_by, follow_up_date, follow_up_instructions, created_by, created_at, updated_at')
            .eq('id', id)
            .eq('clinic_id', ctx.clinicId)
            .maybeSingle(),
        supabase
            .from('patients')
            .select('id, full_name, patient_code')
            .eq('clinic_id', ctx.clinicId)
            .order('full_name')
            .limit(200),
        supabase
            .from('encounter_addenda')
            .select('id, note, created_at')
            .eq('encounter_id', id)
            .eq('clinic_id', ctx.clinicId)
            .order('created_at', { ascending: false }),
        ctx.permissions.has('encounters:confidential')
            ? supabase.rpc('get_encounter_confidential_notes', { p_encounter_id: id })
            : Promise.resolve({ data: null, error: null }),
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
        console.error(JSON.stringify({ level: 'error', event: 'encounter_detail_custom_forms_fetch_failed', code: customFormsRes.error.code ?? null }))
    }

    const confidentialLoadFailed = ctx.permissions.has('encounters:confidential') && Boolean(confidentialResult.error)
    if (confidentialLoadFailed) {
        console.error('Error loading confidential encounter notes:', confidentialResult.error)
    }
    const confidentialNotes = confidentialResult.data

    if (!encounter) notFound()

    const patientList = [...(patients ?? [])]
    if (encounter.patient_id && !patientList.some(p => p.id === encounter.patient_id)) {
        const { data: missingPatient } = await supabase
            .from('patients')
            .select('id, full_name, patient_code')
            .eq('id', encounter.patient_id)
            .eq('clinic_id', ctx.clinicId)
            .maybeSingle()
        if (missingPatient) {
            patientList.unshift(missingPatient)
        }
    }

    return (
        <div className="space-y-6">
            <EncounterWorkspaceClient
                patients={patientList}
                enabledSpecialties={ctx.specialtyKeys}
                customForms={(customFormsRes.data ?? []) as CustomFormDefinitionRecord[]}
                customFormsLoadError={customFormsLoadError}
                canViewConfidential={ctx.permissions.has('encounters:confidential')}
                confidentialLoadFailed={confidentialLoadFailed}
                canSign={ctx.permissions.has('encounters:sign')}
                canWrite={ctx.permissions.has('encounters:write')}
                existingEncounter={{
                    id: encounter.id,
                    patient_id: encounter.patient_id,
                    specialty_key: encounter.specialty_key,
                    visit_type: encounter.visit_type,
                    chief_complaint: encounter.chief_complaint,
                    subjective: encounter.subjective,
                    objective: encounter.objective,
                    assessment: encounter.assessment,
                    plan: encounter.plan,
                    confidential_notes: ctx.permissions.has('encounters:confidential') && !confidentialLoadFailed
                        ? (typeof confidentialNotes === 'string' ? confidentialNotes : null)
                        : null,
                    specialty_data: (encounter.specialty_data as Record<string, unknown>) || {},
                    status: encounter.status,
                    follow_up_date: encounter.follow_up_date,
                    follow_up_instructions: encounter.follow_up_instructions,
                }}
            />

            {addenda && addenda.length > 0 && (
                <Card className="max-w-5xl">
                    <CardHeader>
                        <CardTitle className="text-base">Signed Addenda History</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-2">
                        {addenda.map(a => (
                            <div key={a.id} className="p-3 rounded-lg border text-sm">
                                <p>{a.note}</p>
                                <p className="text-xs text-muted-foreground mt-1">
                                    {new Date(a.created_at).toLocaleString(ctx.clinic.locale, {
                                        timeZone: ctx.clinic.timezone,
                                    })}
                                </p>
                            </div>
                        ))}
                    </CardContent>
                </Card>
            )}
        </div>
    )
}
