import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { createClient } from "@/lib/supabase/server"
import { getActiveClinicContext } from "@/lib/auth/clinic-context"
import { AppointmentsClient } from "@/components/appointments/AppointmentsClient"
import { Appointment } from "@/types"
import { formatDateInTimeZone } from "@/lib/utils"
import { subMonths } from "date-fns"

export const metadata: Metadata = { title: "Appointments" }

export default async function AppointmentsPage() {
    const [supabase, ctx] = await Promise.all([createClient(), getActiveClinicContext()])
    if (!ctx) redirect('/onboarding')
    if (!ctx.permissions.has('appointments:read')) {
        return (
            <div className="p-6">
                <h1 className="text-2xl font-bold">Appointments</h1>
                <p className="text-sm text-muted-foreground mt-2">
                    Your role does not have permission to view appointments.
                </p>
            </div>
        )
    }

    const fromDate = formatDateInTimeZone(subMonths(new Date(), 1), ctx.clinic.timezone)

    // Fetch active schedule: 1 month back through upcoming appointments scoped to active clinic
    const { data: appointments } = await supabase
        .from('appointments')
        .select('*, patients(full_name, patient_code, phone)')
        .eq('clinic_id', ctx.clinicId)
        .gte('appointment_date', fromDate)
        .order('appointment_date', { ascending: true })
        .limit(300)

    return <AppointmentsClient appointments={(appointments as unknown as Appointment[]) || []} />
}
