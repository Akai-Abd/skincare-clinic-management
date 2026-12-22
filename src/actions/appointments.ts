'use server'

import { formatDateInTimeZone } from '@/lib/utils'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireClinicContext } from '@/lib/auth/clinic-context'
import { findOverlappingAppointment } from '@/lib/clinical/safety'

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

    // Prevent double-booking the same doctor on the same date
    const { data: sameDay } = await guard.supabase
        .from('appointments')
        .select('id, appointment_time, duration, status')
        .eq('clinic_id', guard.ctx.clinicId)
        .eq('doctor_id', assignedDoctorId)
        .eq('appointment_date', parsed.data.appointment_date)

    const conflict = findOverlappingAppointment(
        sameDay ?? [],
        parsed.data.appointment_time,
        duration
    )
    if (conflict) {
        return {
            error: `Time slot overlaps with an existing appointment at ${conflict.appointment_time.slice(0, 5)}`,
        }
    }

    const nextToken = (sameDay?.length ?? 0) + 1

    const { error } = await guard.supabase.from('appointments').insert({
        clinic_id: guard.ctx.clinicId,
        patient_id: parsed.data.patient_id,
        doctor_id: assignedDoctorId,
        appointment_date: parsed.data.appointment_date,
        appointment_time: parsed.data.appointment_time,
        duration,
        type: parsed.data.type,
        status: 'scheduled',
        notes: parsed.data.notes,
        token_number: nextToken,
        is_telehealth: parsed.data.is_telehealth ?? false,
        room_label: parsed.data.room_label || null,
    })

    if (error) {
        return { error: error.message }
    }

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
            .eq('id', id)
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

            const conflict = findOverlappingAppointment(sameDay ?? [], targetTime, targetDur, id)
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
        .eq('id', id)
        .eq('clinic_id', guard.ctx.clinicId)

    if (error) {
        return { error: error.message }
    }

    revalidatePath('/appointments')
    revalidatePath('/queue')
    revalidatePath('/dashboard')
    return { success: true }
}

export async function deleteAppointment(id: string) {
    const guard = await requireClinicContext('appointments:write')
    if (!guard.ok) return { error: guard.error }

    const { error } = await guard.supabase
        .from('appointments')
        .delete()
        .eq('id', id)
        .eq('clinic_id', guard.ctx.clinicId)

    if (error) {
        return { error: error.message }
    }

    revalidatePath('/appointments')
    revalidatePath('/queue')
    revalidatePath('/dashboard')
    return { success: true }
}
