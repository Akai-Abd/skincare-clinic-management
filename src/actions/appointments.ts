'use server'

import { formatDateInTimeZone } from '@/lib/utils'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireClinicContext } from '@/lib/auth/clinic-context'
import { logAuditEvent } from '@/lib/audit'

const APPOINTMENT_STATUSES = [
    'scheduled',
    'checked_in',
    'in_waiting',
    'in_consultation',
    'completed',
    'cancelled',
    'no-show',
] as const

const createAppointmentSchema = z.object({
    patient_id: z.string().uuid(),
    appointment_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    appointment_time: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
    duration: z.coerce.number().int().min(5).max(480).optional(),
    type: z.string().min(1).max(100).optional(),
    notes: z.string().max(2000).optional(),
    doctor_id: z.string().uuid().optional(),
    is_telehealth: z.boolean().optional(),
    room_label: z.string().max(50).optional(),
})

const updateAppointmentSchema = z.object({
    appointment_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    appointment_time: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/).optional(),
    duration: z.coerce.number().int().min(5).max(480).optional(),
    status: z.enum(APPOINTMENT_STATUSES).optional(),
    notes: z.string().max(2000).optional(),
    type: z.string().min(1).max(100).optional(),
    room_label: z.string().max(50).optional(),
    cancellation_reason: z.string().max(500).optional(),
})

export async function getAppointments(start: Date, end: Date) {
    const guard = await requireClinicContext('appointments:read')
    if (!guard.ok) return []

    const tz = guard.ctx.clinic.timezone
    const { data, error } = await guard.supabase
        .from('appointments')
        .select(
            `
            id,
            clinic_id,
            patient_id,
            doctor_id,
            appointment_date,
            appointment_time,
            duration,
            type,
            status,
            notes,
            token_number,
            room_label,
            is_telehealth,
            patient:patients!patient_id (full_name)
        `
        )
        .eq('clinic_id', guard.ctx.clinicId)
        .gte('appointment_date', formatDateInTimeZone(start, tz))
        .lte('appointment_date', formatDateInTimeZone(end, tz))

    if (error) {
        console.error('Error fetching appointments:', error)
        return []
    }

    return data
}

export async function createAppointment(data: z.input<typeof createAppointmentSchema>) {
    const guard = await requireClinicContext('appointments:write')
    if (!guard.ok) return { error: guard.error }

    const parsed = createAppointmentSchema.safeParse(data)
    if (!parsed.success) {
        return { error: parsed.error.issues[0]?.message || 'Invalid appointment data' }
    }

    const assignedDoctorId = parsed.data.doctor_id || guard.ctx.userId
    const duration = parsed.data.duration ?? 30

    const { data: rpcRes, error } = await guard.supabase.rpc('create_appointment_atomic', {
        p_clinic_id: guard.ctx.clinicId,
        p_patient_id: parsed.data.patient_id,
        p_doctor_id: assignedDoctorId,
        p_date: parsed.data.appointment_date,
        p_time: parsed.data.appointment_time,
        p_duration: duration,
        p_type: parsed.data.type ?? null,
        p_notes: parsed.data.notes ?? null,
        p_is_telehealth: parsed.data.is_telehealth ?? false,
        p_room_label: parsed.data.room_label || null,
    })

    if (error) {
        console.error('Error creating appointment:', error)
        return { error: 'Failed to create appointment' }
    }
    const result = rpcRes as { success?: boolean; error?: string; appointment_id?: string; id?: string } | null
    if (!result?.success) {
        return { error: result?.error || 'Could not create appointment' }
    }

    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'create',
        resourceType: 'appointment',
        resourceId: result.appointment_id ?? result.id ?? null,
    })

    revalidatePath('/appointments')
    revalidatePath('/queue')
    revalidatePath('/dashboard')
    revalidatePath(`/patients/${parsed.data.patient_id}`)
    return { success: true }
}

export async function updateAppointment(
    id: string,
    data: z.input<typeof updateAppointmentSchema>
) {
    const guard = await requireClinicContext('appointments:write')
    if (!guard.ok) return { error: guard.error }

    const parsedId = z.string().uuid().safeParse(id)
    if (!parsedId.success) return { error: 'Invalid appointment ID' }

    const parsed = updateAppointmentSchema.safeParse(data)
    if (!parsed.success) {
        return { error: parsed.error.issues[0]?.message || 'Invalid appointment data' }
    }

    const updates: Record<string, unknown> = { ...parsed.data }
    if (parsed.data.status === 'checked_in') updates.checked_in_at = new Date().toISOString()
    if (parsed.data.status === 'in_consultation') updates.started_at = new Date().toISOString()
    if (parsed.data.status === 'completed') updates.completed_at = new Date().toISOString()

    const { data: rpcRes, error: rpcError } = await guard.supabase.rpc('reschedule_appointment_atomic', {
        p_clinic_id: guard.ctx.clinicId,
        p_appointment_id: parsedId.data,
        p_date: parsed.data.appointment_date ?? null,
        p_time: parsed.data.appointment_time ?? null,
        p_duration: parsed.data.duration ?? null,
        p_updates: updates,
    })

    const result = rpcRes as { success?: boolean; error?: string } | null
    if (rpcError || !result?.success) {
        if (rpcError) {
            console.error('Error updating appointment:', rpcError)
        }
        return { error: result?.error || 'Failed to update appointment' }
    }

    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'update',
        resourceType: 'appointment',
        resourceId: parsedId.data,
        metadata: parsed.data.status ? { status: parsed.data.status } : undefined,
    })

    revalidatePath('/appointments')
    revalidatePath('/queue')
    revalidatePath('/dashboard')
    return { success: true }
}

export async function deleteAppointment(id: string) {
    const guard = await requireClinicContext('clinic:manage')
    if (!guard.ok) return { error: guard.error }

    const parsedId = z.string().uuid().safeParse(id)
    if (!parsedId.success) return { error: 'Invalid appointment ID' }

    const { data: deleted, error } = await guard.supabase
        .from('appointments')
        .delete()
        .eq('id', parsedId.data)
        .eq('clinic_id', guard.ctx.clinicId)
        .select('id')
        .maybeSingle()

    if (error) {
        console.error('Error deleting appointment:', error)
        return { error: 'Failed to delete appointment' }
    }
    if (!deleted) {
        return { error: 'Appointment not found or already deleted' }
    }

    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'delete',
        resourceType: 'appointment',
        resourceId: parsedId.data,
    })

    revalidatePath('/appointments')
    revalidatePath('/queue')
    revalidatePath('/dashboard')
    return { success: true }
}
