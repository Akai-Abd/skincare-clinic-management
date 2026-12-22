'use server'

import { revalidatePath } from "next/cache"
import { requireClinicContext } from "@/lib/auth/clinic-context"

export async function getLogsForPatient(patientId: string) {
    const guard = await requireClinicContext('patients:read')
    if (!guard.ok) return []

    const { data, error } = await guard.supabase
        .from('communication_logs')
        .select('*')
        .eq('clinic_id', guard.ctx.clinicId)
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
    const guard = await requireClinicContext('patients:write')
    if (!guard.ok) return { error: guard.error }

    const { data: created, error } = await guard.supabase
        .from('communication_logs')
        .insert({
            clinic_id: guard.ctx.clinicId,
            patient_id: data.patient_id,
            doctor_id: guard.ctx.isProvider ? guard.ctx.userId : null,
            type: data.type,
            note: data.note,
            log_date: data.log_date || new Date().toISOString(),
        })
        .select()
        .single()

    if (error) {
        console.error('Error creating communication log:', error)
        return { error: 'Failed to create communication log' }
    }

    revalidatePath(`/patients/${data.patient_id}`)
    return { success: true, data: created }
}

export async function deleteLog(id: string, patientId: string) {
    const guard = await requireClinicContext('clinic:manage')
    if (!guard.ok) return { error: guard.error }

    const { data: deleted, error } = await guard.supabase
        .from('communication_logs')
        .delete()
        .eq('id', id)
        .eq('clinic_id', guard.ctx.clinicId)
        .select('id')
        .maybeSingle()

    if (error) {
        console.error('Error deleting communication log:', error)
        return { error: 'Failed to delete communication log' }
    }
    if (!deleted) {
        return { error: 'Communication log not found' }
    }

    revalidatePath(`/patients/${patientId}`)
    return { success: true }
}
