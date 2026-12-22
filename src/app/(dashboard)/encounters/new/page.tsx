import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getActiveClinicContext } from '@/lib/auth/clinic-context'
import { EncounterWorkspaceClient } from '@/components/encounters/EncounterWorkspaceClient'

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
    const [{ data: patients }, { data: initialPatient }] = await Promise.all([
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
    ])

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
            canViewConfidential={ctx.permissions.has('encounters:confidential')}
            canSign={ctx.permissions.has('encounters:sign')}
            canWrite={ctx.permissions.has('encounters:write')}
        />
    )
}
