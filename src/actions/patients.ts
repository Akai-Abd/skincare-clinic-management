'use server'

import { revalidatePath } from 'next/cache'
import { requireClinicContext } from '@/lib/auth/clinic-context'
import { logAuditEvent } from '@/lib/audit'

export interface SavePatientInput {
    id?: string
    full_name: string
    phone: string
    email?: string | null
    date_of_birth?: string | null
    age?: number | null
    gender: string
    address_street?: string
    address_city?: string
    skin_type?: string
    medical_history?: string
    allergies?: string[]
    profile_photo_url?: string | null
}

export async function savePatient(input: SavePatientInput) {
    const guard = await requireClinicContext('patients:write')
    if (!guard.ok) {
        return { success: false, error: guard.error }
    }

    const payload = {
        clinic_id: guard.ctx.clinicId,
        doctor_id: guard.ctx.userId,
        full_name: input.full_name,
        phone: input.phone,
        email: input.email || null,
        date_of_birth: input.date_of_birth || null,
        age: input.age ?? null,
        gender: input.gender,
        address_street: input.address_street || null,
        address_city: input.address_city || null,
        skin_type: input.skin_type || null,
        medical_history: input.medical_history || null,
        allergies: input.allergies || [],
        profile_photo_url: input.profile_photo_url || null,
        updated_at: new Date().toISOString(),
    }

    if (input.id) {
        const { error } = await guard.supabase
            .from('patients')
            .update(payload)
            .eq('id', input.id)
            .eq('clinic_id', guard.ctx.clinicId)

        if (error) {
            console.error('Error updating patient:', error)
            return { success: false, error: error.message }
        }
        await logAuditEvent(guard.supabase, {
            clinicId: guard.ctx.clinicId,
            actorUserId: guard.ctx.userId,
            action: 'update',
            resourceType: 'patient',
            resourceId: input.id,
        })
    } else {
        const patientCode = `PT-${crypto.randomUUID().split('-')[0].toUpperCase()}`
        const { data: created, error } = await guard.supabase
            .from('patients')
            .insert({
                ...payload,
                patient_code: patientCode,
            })
            .select('id')
            .single()

        if (error) {
            console.error('Error creating patient:', error)
            return { success: false, error: error.message }
        }
        await logAuditEvent(guard.supabase, {
            clinicId: guard.ctx.clinicId,
            actorUserId: guard.ctx.userId,
            action: 'create',
            resourceType: 'patient',
            resourceId: created?.id ?? null,
        })
    }

    revalidatePath('/patients')
    revalidatePath('/dashboard')
    return { success: true }
}

export async function deletePatient(id: string) {
    const guard = await requireClinicContext('patients:delete')
    if (!guard.ok) {
        return { success: false, error: guard.error }
    }

    const { error } = await guard.supabase
        .from('patients')
        .delete()
        .eq('id', id)
        .eq('clinic_id', guard.ctx.clinicId)

    if (error) {
        console.error('Error deleting patient:', error)
        return { success: false, error: error.message }
    }

    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'delete',
        resourceType: 'patient',
        resourceId: id,
    })

    revalidatePath('/patients')
    revalidatePath('/dashboard')
    return { success: true }
}
