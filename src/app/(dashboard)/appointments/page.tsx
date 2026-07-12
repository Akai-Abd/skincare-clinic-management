import type { Metadata } from "next"
import { createClient } from "@/lib/supabase/server"

export const metadata: Metadata = { title: "Appointments" }
import { AppointmentsClient } from "@/components/appointments/AppointmentsClient"

import { Appointment } from "@/types"

export default async function AppointmentsPage() {
    const supabase = await createClient()

    // Fetch appointments (mock safe)
    const { data: appointments } = await supabase
        .from('appointments')
        .select('*, patients(full_name, patient_code)')
        .order('appointment_date', { ascending: true })
        .limit(100)

    return <AppointmentsClient appointments={(appointments as unknown as Appointment[]) || []} />
}
