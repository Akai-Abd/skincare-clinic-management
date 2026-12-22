import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getActiveClinicContext } from '@/lib/auth/clinic-context'
import { EncounterWorkspaceClient } from '@/components/encounters/EncounterWorkspaceClient'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'

export const metadata: Metadata = { title: 'Encounter Details' }

export default async function EncounterDetailPage({
    params,
}: {
    params: Promise<{ id: string }>
}) {
    const ctx = await getActiveClinicContext()
    if (!ctx) return redirect('/login')

    const { id } = await params
    const supabase = await createClient()

    const [{ data: encounter }, { data: patients }, { data: addenda }] = await Promise.all([
        supabase
            .from('encounters')
            .select('*')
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
    ])

    if (!encounter) notFound()

    return (
        <div className="space-y-6">
            <EncounterWorkspaceClient
                patients={patients ?? []}
                enabledSpecialties={ctx.specialtyKeys}
                canViewConfidential={ctx.permissions.has('encounters:confidential')}
                canSign={ctx.permissions.has('encounters:sign')}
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
                    confidential_notes: ctx.permissions.has('encounters:confidential')
                        ? encounter.confidential_notes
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
