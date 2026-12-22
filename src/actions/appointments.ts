'use server'

import { createClient, getAuthUser } from "@/lib/supabase/server"
import { formatISTDate } from "@/lib/utils"
import { revalidatePath } from "next/cache"
import { z } from "zod"

const createAppointmentSchema = z.object({
    patient_id: z.string().uuid(),
    appointment_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    appointment_time: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
    duration: z.coerce.number().int().min(5).max(480).optional(),
    type: z.string().min(1).max(100).optional(),
    notes: z.string().max(2000).optional(),
})

const updateAppointmentSchema = z.object({
    appointment_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    appointment_time: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/).optional(),
    duration: z.coerce.number().int().min(5).max(480).optional(),
    status: z.enum(['scheduled', 'completed', 'cancelled', 'no-show']).optional(),
    notes: z.string().max(2000).optional(),
    type: z.string().min(1).max(100).optional(),
})

export async function getAppointments(start: Date, end: Date) {
    const [supabase, user] = await Promise.all([createClient(), getAuthUser()])
    if (!user) return []

    const { data, error } = await supabase
        .from('appointments')
        .select(`
            id,
            patient_id,
            doctor_id,
            appointment_date,
            appointment_time,
            duration,
            type,
            status,
            notes,
            patient:patients!patient_id (full_name)
        `)
        .eq('doctor_id', user.id)
        .gte('appointment_date', formatISTDate(start))
        .lte('appointment_date', formatISTDate(end))

    if (error) {
        console.error('Error fetching appointments:', error)
        return []
    }

    return data
}

interface CreateAppointmentData {
    patient_id: string
    appointment_date: string
    appointment_time: string
    duration?: number
    type?: string
    notes?: string
}

export async function createAppointment(data: CreateAppointmentData) {
    const [supabase, user] = await Promise.all([createClient(), getAuthUser()])
    if (!user) return { error: 'Not authenticated' }

    const parsed = createAppointmentSchema.safeParse(data)
    if (!parsed.success) {
        return { error: parsed.error.issues[0]?.message || 'Invalid appointment data' }
    }

    const { error } = await supabase
        .from('appointments')
        .insert({
            patient_id: parsed.data.patient_id,
            doctor_id: user.id,
            appointment_date: parsed.data.appointment_date,
            appointment_time: parsed.data.appointment_time,
            duration: parsed.data.duration ?? 30,
            type: parsed.data.type,
            status: 'scheduled',
            notes: parsed.data.notes,
        })

    if (error) {
        return { error: error.message }
    }

    revalidatePath('/appointments')
    revalidatePath('/dashboard')
    revalidatePath(`/patients/${parsed.data.patient_id}`)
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
    const [supabase, user] = await Promise.all([createClient(), getAuthUser()])
    if (!user) return { error: 'Not authenticated' }

    const parsed = updateAppointmentSchema.safeParse(data)
    if (!parsed.success) {
        return { error: parsed.error.issues[0]?.message || 'Invalid appointment data' }
    }

    const { error } = await supabase
        .from('appointments')
        .update(parsed.data)
        .eq('id', id)
        .eq('doctor_id', user.id)

    if (error) {
        return { error: error.message }
    }

    revalidatePath('/appointments')
    revalidatePath('/dashboard')
    return { success: true }
}

export async function deleteAppointment(id: string) {
    const [supabase, user] = await Promise.all([createClient(), getAuthUser()])
    if (!user) return { error: 'Not authenticated' }

    const { error } = await supabase
        .from('appointments')
        .delete()
        .eq('id', id)
        .eq('doctor_id', user.id)

    if (error) {
        return { error: error.message }
    }

    revalidatePath('/appointments')
    revalidatePath('/dashboard')
    return { success: true }
}
