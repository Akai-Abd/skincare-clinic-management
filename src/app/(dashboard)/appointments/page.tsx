import type { Metadata } from "next"
import { createClient } from "@/lib/supabase/server"
import { AppointmentsClient } from "@/components/appointments/AppointmentsClient"
import { Appointment } from "@/types"
import { formatISTDate } from "@/lib/utils"
import { subMonths } from "date-fns"

export const metadata: Metadata = { title: "Appointments" }

export default async function AppointmentsPage() {
    const supabase = await createClient()
    const fromDate = formatISTDate(subMonths(new Date(), 1))

    // Fetch active schedule: 1 month back through upcoming appointments with patient contact
    const { data: appointments } = await supabase
        .from('appointments')
        .select('*, patients(full_name, patient_code, phone)')
        .gte('appointment_date', fromDate)
        .order('appointment_date', { ascending: true })
        .limit(300)

    return <AppointmentsClient appointments={(appointments as unknown as Appointment[]) || []} />
}
