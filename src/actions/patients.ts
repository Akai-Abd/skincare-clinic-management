'use server'

import crypto from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireClinicWriteContext } from '@/lib/auth/clinic-context'
import { logAuditEvent } from '@/lib/audit'
import { extractStoragePath, isSafeStoragePath } from '@/lib/storage-urls'
import { logActionError } from '@/lib/observability/action-log'

const savePatientSchema = z.object({
    id: z.string().uuid().optional(),
    full_name: z.string().trim().min(1, 'Full name is required').max(200),
    phone: z.string().trim().min(5, 'Phone number is required').max(40),
    email: z.string().trim().email('Invalid email address').optional().nullable().or(z.literal('')),
    date_of_birth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid date of birth').optional().nullable().or(z.literal('')),
    age: z.number().int().min(0).max(150).optional().nullable(),
    gender: z.enum(['Male', 'Female', 'Other']),
    address_street: z.string().max(300).optional(),
    address_city: z.string().max(150).optional(),
    skin_type: z.string().max(100).optional(),
    medical_history: z.string().max(5000).optional(),
    allergies: z.array(z.string().trim().max(200)).max(100).optional(),
    profile_photo_url: z.string().max(500).optional().nullable(),
})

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
    const guard = await requireClinicWriteContext('patients:write')
    if (!guard.ok) {
        return { success: false, error: guard.error }
    }

    const parsed = savePatientSchema.safeParse(input)
    if (!parsed.success) {
        return { success: false, error: parsed.error.issues[0]?.message || 'Invalid patient details' }
    }

    const data = parsed.data

    if (data.profile_photo_url) {
        const allowedPrefixes = [guard.ctx.clinicId, guard.ctx.userId]
        const extracted = extractStoragePath(data.profile_photo_url, 'patient-photos')
        const isValid = extracted ? allowedPrefixes.some(p => isSafeStoragePath(extracted, p)) : false
        if (!isValid) {
            return { success: false, error: 'Invalid profile photo path' }
        }
    }

    if (data.id) {
        let previousPhotoUrl: string | null = null
        if (input.profile_photo_url !== undefined) {
            const { data: existing } = await guard.supabase
                .from('patients')
                .select('profile_photo_url')
                .eq('id', data.id)
                .eq('clinic_id', guard.ctx.clinicId)
                .maybeSingle()
            previousPhotoUrl = existing?.profile_photo_url ?? null
        }

        const updatePayload: Record<string, unknown> = {
            full_name: data.full_name,
            phone: data.phone,
            gender: data.gender,
            updated_at: new Date().toISOString(),
        }
        if (input.email !== undefined) updatePayload.email = data.email || null
        if (input.date_of_birth !== undefined) updatePayload.date_of_birth = data.date_of_birth || null
        if (input.age !== undefined) updatePayload.age = data.age ?? null
        if (input.address_street !== undefined) updatePayload.address_street = data.address_street || null
        if (input.address_city !== undefined) updatePayload.address_city = data.address_city || null
        if (input.skin_type !== undefined) updatePayload.skin_type = data.skin_type || null
        if (input.medical_history !== undefined) updatePayload.medical_history = data.medical_history || null
        if (input.allergies !== undefined) updatePayload.allergies = data.allergies ?? []
        if (input.profile_photo_url !== undefined) updatePayload.profile_photo_url = data.profile_photo_url || null

        const { data: updated, error } = await guard.supabase
            .from('patients')
            .update(updatePayload)
            .eq('id', data.id)
            .eq('clinic_id', guard.ctx.clinicId)
            .select('id')
            .maybeSingle()

        if (error) {
            logActionError('patient_update_failed', error)
            return { success: false, error: 'Failed to update patient record' }
        }
        if (!updated) {
            return { success: false, error: 'Patient not found' }
        }
        if (input.profile_photo_url !== undefined && previousPhotoUrl) {
            const allowedPrefixes = [guard.ctx.clinicId, guard.ctx.userId]
            const oldPath = extractStoragePath(previousPhotoUrl, 'patient-photos')
            const newPath = data.profile_photo_url
                ? extractStoragePath(data.profile_photo_url, 'patient-photos')
                : null
            if (oldPath && oldPath !== newPath && allowedPrefixes.some(p => isSafeStoragePath(oldPath, p))) {
                const { error: removeError } = await guard.supabase.storage
                    .from('patient-photos')
                    .remove([oldPath])
                if (removeError) {
                    logActionError('patient_replaced_photo_remove_failed', removeError)
                }
            }
        }
        await logAuditEvent(guard.supabase, {
            clinicId: guard.ctx.clinicId,
            actorUserId: guard.ctx.userId,
            action: 'update',
            resourceType: 'patient',
            resourceId: data.id,
        })
    } else {
        const patientCode = `PT-${crypto.randomUUID().split('-')[0].toUpperCase()}`
        const { data: created, error } = await guard.supabase
            .from('patients')
            .insert({
                clinic_id: guard.ctx.clinicId,
                doctor_id: guard.ctx.isProvider ? guard.ctx.userId : null,
                patient_code: patientCode,
                full_name: data.full_name,
                phone: data.phone,
                email: data.email || null,
                date_of_birth: data.date_of_birth || null,
                age: data.age ?? null,
                gender: data.gender,
                address_street: data.address_street || null,
                address_city: data.address_city || null,
                skin_type: data.skin_type || null,
                medical_history: data.medical_history || null,
                allergies: data.allergies || [],
                profile_photo_url: data.profile_photo_url || null,
                updated_at: new Date().toISOString(),
            })
            .select('id')
            .single()

        if (error) {
            logActionError('patient_create_failed', error)
            return { success: false, error: 'Failed to create patient record' }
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
    const guard = await requireClinicWriteContext('patients:delete')
    if (!guard.ok) {
        return { success: false, error: guard.error }
    }

    const parsedId = z.string().uuid().safeParse(id)
    if (!parsedId.success) {
        return { success: false, error: 'Invalid patient ID' }
    }

    const { data: deleted, error } = await guard.supabase
        .from('patients')
        .delete()
        .eq('id', parsedId.data)
        .eq('clinic_id', guard.ctx.clinicId)
        .select('id, profile_photo_url')
        .maybeSingle()

    if (error) {
        logActionError('patient_delete_failed', error)
        return { success: false, error: 'Failed to delete patient record' }
    }
    if (!deleted) {
        return { success: false, error: 'Patient not found' }
    }

    if (deleted.profile_photo_url) {
        const allowedPrefixes = [guard.ctx.clinicId, guard.ctx.userId]
        const oldPath = extractStoragePath(deleted.profile_photo_url, 'patient-photos')
        if (oldPath && allowedPrefixes.some(p => isSafeStoragePath(oldPath, p))) {
            const { error: removeError } = await guard.supabase.storage
                .from('patient-photos')
                .remove([oldPath])
            if (removeError) {
                logActionError('patient_deleted_photo_remove_failed', removeError)
            }
        }
    }

    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'delete',
        resourceType: 'patient',
        resourceId: parsedId.data,
    })

    revalidatePath('/patients')
    revalidatePath('/dashboard')
    return { success: true }
}
