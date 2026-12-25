'use server'

import { revalidatePath } from "next/cache"
import { requireClinicWriteContext } from "@/lib/auth/clinic-context"
import { logActionError } from "@/lib/observability/action-log"
import { extractStoragePath, isSafeStoragePath } from "@/lib/storage-urls"

export async function deleteTreatmentPhoto(treatmentId: string, photoUrl: string, type: 'before' | 'after') {
    const guard = await requireClinicWriteContext('treatments:write')
    if (!guard.ok) {
        return { success: false, error: guard.error }
    }

    try {
        const column = type === 'before' ? 'before_photos' : 'after_photos'

        const { data: treatment, error: fetchError } = await guard.supabase
            .from('treatments')
            .select('before_photos, after_photos')
            .eq('id', treatmentId)
            .eq('clinic_id', guard.ctx.clinicId)
            .single()

        if (fetchError || !treatment) {
            throw new Error('Treatment not found')
        }

        const record = treatment as Record<string, unknown>
        const currentPhotos = ((record[column] as string[]) || [])
        if (!currentPhotos.includes(photoUrl)) {
            return { success: false, error: 'Photo not found on this treatment' }
        }
        const updatedPhotos = currentPhotos.filter((url: string) => url !== photoUrl)

        const { error: updateError } = await guard.supabase
            .from('treatments')
            .update({ [column]: updatedPhotos })
            .eq('id', treatmentId)
            .eq('clinic_id', guard.ctx.clinicId)

        if (updateError) {
            throw new Error('Failed to update treatment record')
        }

        const prefixes = [guard.ctx.clinicId, guard.ctx.userId]
        const storagePath = extractStoragePath(photoUrl, 'treatment-photos')
        if (storagePath && prefixes.some(p => isSafeStoragePath(storagePath, p))) {
            const { error: removeError } = await guard.supabase.storage
                .from('treatment-photos')
                .remove([storagePath])
            if (removeError) {
                logActionError('treatment_photo_remove_failed', removeError)
            }
        }

        revalidatePath('/results')
        revalidatePath(`/treatments/${treatmentId}`)
        return { success: true }

    } catch (error: unknown) {
        logActionError('treatment_photo_delete_failed', error)
        const msg = error instanceof Error ? error.message : 'Failed to delete photo'
        return { success: false, error: msg }
    }
}
