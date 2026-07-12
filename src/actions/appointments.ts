'use server'

import { createClient } from "@/lib/supabase/server"
import { revalidatePath } from "next/cache"

export async function getAppointments(start: Date, end: Date) {
    const supabase = await createClient()

    const { data, error } = await supabase
        .from('appointments')
        .select(`
            id,
            patient_id,
            doctor_id,
            appointment_date,
            appointment_time, /* May need concatenation with date for the calendar lib */
            duration,
            type,
            status,
            notes,
            patient:patients!patient_id (full_name)
        `)
        .gte('appointment_date', start.toISOString().split('T')[0])
        .lte('appointment_date', end.toISOString().split('T')[0])

    if (error) {
        console.error('Error fetching appointments:', error)
        return []
    }

    return data
}

interface CreateAppointmentData {
    patient_id: string
    doctor_id?: string
    appointment_date: string
    appointment_time: string
    duration?: number
    type?: string
    notes?: string
}

export async function createAppointment(data: CreateAppointmentData) {
    const supabase = await createClient()

    const { error } = await supabase
        .from('appointments')
        .insert({
            patient_id: data.patient_id,
            doctor_id: data.doctor_id || (await supabase.auth.getUser()).data.user?.id,
            appointment_date: data.appointment_date, // YYYY-MM-DD
            appointment_time: data.appointment_time, // HH:MM
            duration: data.duration,
            type: data.type,
            status: 'scheduled',
            notes: data.notes
        })

    if (error) {
        return { error: error.message }
    }

    revalidatePath('/appointments')
    return { success: true }
}

interface UpdateAppointmentData {
    appointment_date?: string
    appointment_time?: string
    duration?: number
    status?: string
    notes?: string
    type?: string
}

export async function updateAppointment(id: string, data: UpdateAppointmentData) {
    const supabase = await createClient()

    const { error } = await supabase
        .from('appointments')
        .update({
            appointment_date: data.appointment_date,
            appointment_time: data.appointment_time,
            duration: data.duration,
            status: data.status,
            notes: data.notes,
            type: data.type
        })
        .eq('id', id)

    if (error) {
        return { error: error.message }
    }

    revalidatePath('/appointments')
    return { success: true }
}

export async function deleteAppointment(id: string) {
    const supabase = await createClient()

    const { error } = await supabase
        .from('appointments')
        .delete()
        .eq('id', id)

    if (error) {
        return { error: error.message }
    }

    revalidatePath('/appointments')
    return { success: true }
}
