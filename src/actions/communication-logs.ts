'use server'

import { createClient, getAuthUser } from "@/lib/supabase/server"
import { revalidatePath } from "next/cache"

export async function getLogsForPatient(patientId: string) {
    const supabase = await createClient()
    const { data, error } = await supabase
        .from('communication_logs')
        .select('*')
        .eq('patient_id', patientId)
        .order('log_date', { ascending: false })

    if (error) {
        console.error('Error fetching communication logs:', error)
        return []
    }
    return data
}

interface CreateLogData {
    patient_id: string
    type: string
    note: string
    log_date?: string
}

export async function createLog(data: CreateLogData) {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { error: 'Not authenticated' }

    const { error } = await supabase
        .from('communication_logs')
        .insert({
            patient_id: data.patient_id,
            doctor_id: user.id,
            type: data.type,
            note: data.note,
            log_date: data.log_date || new Date().toISOString(),
        })

    if (error) return { error: error.message }

    revalidatePath(`/patients/${data.patient_id}`)
    return { success: true }
}

export async function deleteLog(id: string, patientId: string) {
    const [supabase, user] = await Promise.all([createClient(), getAuthUser()])
    if (!user) return { error: 'Not authenticated' }

    const { error } = await supabase
        .from('communication_logs')
        .delete()
        .eq('id', id)
        .eq('doctor_id', user.id)

    if (error) return { error: error.message }

    revalidatePath(`/patients/${patientId}`)
    return { success: true }
}
