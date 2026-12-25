'use server'

import { revalidatePath } from "next/cache"
import { z } from "zod"
import { requireClinicWriteContext } from "@/lib/auth/clinic-context"
import { logActionError } from "@/lib/observability/action-log"

const uuidSchema = z.string().uuid()
const createLogSchema = z.object({
    patient_id: uuidSchema,
    type: z.enum(['call', 'whatsapp', 'email', 'sms']),
    note: z.string().trim().min(1, 'Note is required').max(4000, 'Note is too long'),
    log_date: z.string().datetime({ offset: true }).optional(),
})

interface CreateLogData {
    patient_id: string
    type: string
    note: string
    log_date?: string
}

export async function createLog(data: CreateLogData) {
    const guard = await requireClinicWriteContext('patients:write')
    if (!guard.ok) return { error: guard.error }

    const parsed = createLogSchema.safeParse(data)
    if (!parsed.success) {
        return { error: parsed.error.issues[0]?.message || 'Invalid communication log data' }
    }

    const { data: created, error } = await guard.supabase
        .from('communication_logs')
        .insert({
            clinic_id: guard.ctx.clinicId,
            patient_id: parsed.data.patient_id,
            doctor_id: guard.ctx.isProvider ? guard.ctx.userId : null,
            type: parsed.data.type,
            note: parsed.data.note,
            log_date: parsed.data.log_date || new Date().toISOString(),
        })
        .select()
        .single()

    if (error) {
        logActionError('communication_log_create_failed', error)
        return { error: 'Failed to create communication log' }
    }

    revalidatePath(`/patients/${parsed.data.patient_id}`)
    return { success: true, data: created }
}

export async function deleteLog(id: string, patientId: string) {
    const guard = await requireClinicWriteContext('clinic:manage')
    if (!guard.ok) return { error: guard.error }
    if (!uuidSchema.safeParse(id).success) return { error: 'Invalid communication log ID' }
    if (!uuidSchema.safeParse(patientId).success) return { error: 'Invalid patient ID' }

    const { data: deleted, error } = await guard.supabase
        .from('communication_logs')
        .delete()
        .eq('id', id)
        .eq('clinic_id', guard.ctx.clinicId)
        .select('id')
        .maybeSingle()

    if (error) {
        logActionError('communication_log_delete_failed', error)
        return { error: 'Failed to delete communication log' }
    }
    if (!deleted) {
        return { error: 'Communication log not found' }
    }

    revalidatePath(`/patients/${patientId}`)
    return { success: true }
}
