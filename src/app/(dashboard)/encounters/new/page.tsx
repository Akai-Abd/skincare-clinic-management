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
    if (!ctx) return redirect('/login')

    const params = await searchParams
    const supabase = await createClient()
    const { data: patients } = await supabase
        .from('patients')
        .select('id, full_name, patient_code')
        .eq('clinic_id', ctx.clinicId)
        .order('full_name')
        .limit(200)

    return (
        <EncounterWorkspaceClient
            patients={patients ?? []}
            initialPatientId={params.patientId}
            initialAppointmentId={params.appointmentId}
            enabledSpecialties={ctx.specialtyKeys}
            canViewConfidential={ctx.permissions.has('encounters:confidential')}
            canSign={ctx.permissions.has('encounters:sign')}
        />
    )
}
