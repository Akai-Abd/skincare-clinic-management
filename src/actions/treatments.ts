'use server'

import { revalidatePath } from "next/cache"
import { z } from "zod"
import { requireClinicWriteContext } from "@/lib/auth/clinic-context"
import { extractStoragePath, isSafeStoragePath } from "@/lib/storage-urls"
import { logAuditEvent } from "@/lib/audit"
import { logActionError } from "@/lib/observability/action-log"

const createTreatmentSchema = z.object({
    patient_id: z.string().uuid(),
    treatment_date: z.string().min(1),
    treatment_name: z.string().trim().min(2).max(200),
    skin_concern: z.string().max(200).optional(),
    cost: z.number().finite().min(0).nullable().optional(),
    current_session: z.number().int().min(1).default(1),
    total_sessions: z.number().int().min(1).default(1),
    doctor_notes: z.string().max(5000).optional(),
    before_photos: z.array(z.string()).default([]),
})

export async function createTreatment(raw: z.infer<typeof createTreatmentSchema>) {
    const guard = await requireClinicWriteContext('treatments:write')
    if (!guard.ok) return { success: false, error: guard.error }

    const parsed = createTreatmentSchema.safeParse(raw)
    if (!parsed.success) {
        return { success: false, error: parsed.error.issues[0]?.message || 'Invalid treatment data' }
    }

    const prefixes = [guard.ctx.clinicId, guard.ctx.userId]
    const safePhotos = parsed.data.before_photos.filter(p => {
        const extracted = extractStoragePath(p, 'treatment-photos')
        return extracted ? prefixes.some(prefix => isSafeStoragePath(extracted, prefix)) : false
    })

    const { data: created, error } = await guard.supabase
        .from('treatments')
        .insert({
            clinic_id: guard.ctx.clinicId,
            doctor_id: guard.ctx.isProvider ? guard.ctx.userId : null,
            patient_id: parsed.data.patient_id,
            treatment_date: parsed.data.treatment_date,
            treatment_name: parsed.data.treatment_name,
            skin_concern: parsed.data.skin_concern || null,
            cost: parsed.data.cost ?? null,
            current_session: parsed.data.current_session,
            total_sessions: parsed.data.total_sessions,
            doctor_notes: parsed.data.doctor_notes || null,
            status: 'Planned',
            before_photos: safePhotos,
        })
        .select('id')
        .single()

    if (error || !created) {
        if (error) logActionError('treatment_create_failed', error)
        return { success: false, error: 'Failed to save treatment' }
    }

    revalidatePath('/treatments')
    revalidatePath(`/patients/${parsed.data.patient_id}`)
    return { success: true, id: created.id }
}

export async function addTreatmentPhotos(
    treatmentId: string,
    type: 'before' | 'after',
    photoPathsOrUrls: string[]
) {
    const guard = await requireClinicWriteContext('treatments:write')
    if (!guard.ok) return { success: false, error: guard.error }

    const prefixes = [guard.ctx.clinicId, guard.ctx.userId]
    const validPhotos = photoPathsOrUrls.filter(entry => {
        if (typeof entry !== 'string') return false
        const path = extractStoragePath(entry, 'treatment-photos')
        return path ? prefixes.some(prefix => isSafeStoragePath(path, prefix)) : false
    })

    if (validPhotos.length === 0) {
        return { success: false, error: 'No valid photo paths provided' }
    }

    const column = type === 'before' ? 'before_photos' : 'after_photos'

    const { data: treatment, error: fetchError } = await guard.supabase
        .from('treatments')
        .select('before_photos, after_photos')
        .eq('id', treatmentId)
        .eq('clinic_id', guard.ctx.clinicId)
        .single()

    if (fetchError || !treatment) {
        return { success: false, error: 'Treatment not found' }
    }

    const record = treatment as Record<string, unknown>
    const existing = Array.isArray(record[column]) ? (record[column] as string[]) : []
    const merged = Array.from(new Set([...existing, ...validPhotos]))

    const { error: updateError } = await guard.supabase
        .from('treatments')
        .update({ [column]: merged })
        .eq('id', treatmentId)
        .eq('clinic_id', guard.ctx.clinicId)

    if (updateError) {
        logActionError('treatment_photos_update_failed', updateError)
        return { success: false, error: 'Failed to update treatment photos' }
    }

    revalidatePath(`/treatments/${treatmentId}`)
    revalidatePath('/results')
    return { success: true, photos: merged }
}

export async function deleteTreatment(id: string) {
    const guard = await requireClinicWriteContext('clinic:manage')
    if (!guard.ok) return { success: false, error: guard.error }

    const parsedId = z.string().uuid().safeParse(id)
    if (!parsedId.success) {
        return { success: false, error: 'Invalid treatment ID' }
    }

    const { data: deleted, error } = await guard.supabase
        .from('treatments')
        .delete()
        .eq('id', parsedId.data)
        .eq('clinic_id', guard.ctx.clinicId)
        .select('id, patient_id')
        .maybeSingle()

    if (error) {
        logActionError('treatment_delete_failed', error)
        return { success: false, error: 'Failed to delete treatment' }
    }
    if (!deleted) {
        return { success: false, error: 'Treatment not found or delete denied' }
    }

    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'delete',
        resourceType: 'treatment',
        resourceId: parsedId.data,
    })

    revalidatePath('/treatments')
    if (deleted.patient_id) {
        revalidatePath(`/patients/${deleted.patient_id}`)
    }
    return { success: true }
}
