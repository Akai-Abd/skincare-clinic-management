'use server'

import { formatDateInTimeZone } from '@/lib/utils'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireClinicContext } from '@/lib/auth/clinic-context'
import { findOverlappingAppointment } from '@/lib/clinical/safety'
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

    // Check slot overlap if date, time, or duration changes
    if (parsed.data.appointment_date || parsed.data.appointment_time || parsed.data.duration) {
        const { data: current } = await guard.supabase
            .from('appointments')
            .select('doctor_id, appointment_date, appointment_time, duration')
            .eq('id', parsedId.data)
            .eq('clinic_id', guard.ctx.clinicId)
            .maybeSingle()

        if (current) {
            const targetDate = parsed.data.appointment_date || current.appointment_date
            const targetTime = parsed.data.appointment_time || current.appointment_time
            const targetDur = parsed.data.duration ?? current.duration ?? 30

            const { data: sameDay } = await guard.supabase
                .from('appointments')
                .select('id, appointment_time, duration, status')
                .eq('clinic_id', guard.ctx.clinicId)
                .eq('doctor_id', current.doctor_id)
                .eq('appointment_date', targetDate)

            const conflict = findOverlappingAppointment(sameDay ?? [], targetTime, targetDur, parsedId.data)
            if (conflict) {
                return {
                    error: `Time slot overlaps with an existing appointment at ${conflict.appointment_time.slice(0, 5)}`,
                }
            }
        }
    }

    const { error } = await guard.supabase
        .from('appointments')
        .update(updates)
        .eq('id', parsedId.data)
        .eq('clinic_id', guard.ctx.clinicId)

    if (error) {
        console.error('Error updating appointment:', error)
        return { error: 'Failed to update appointment' }
    }

    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'update',
        resourceType: 'appointment',
        resourceId: id,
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

    const { error } = await guard.supabase
        .from('appointments')
        .delete()
        .eq('id', parsedId.data)
        .eq('clinic_id', guard.ctx.clinicId)

    if (error) {
        console.error('Error deleting appointment:', error)
        return { error: 'Failed to delete appointment' }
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
