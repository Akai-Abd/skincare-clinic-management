'use server'

import { createClient, getAuthUser } from "@/lib/supabase/server"
import { revalidatePath } from "next/cache"

export async function deleteTreatmentPhoto(treatmentId: string, photoUrl: string, type: 'before' | 'after') {
    const [supabase, user] = await Promise.all([
        createClient(),
        getAuthUser(),
    ])

    if (!user) {
        return { success: false, error: 'Not authenticated' }
    }

    try {
        const column = type === 'before' ? 'before_photos' : 'after_photos'

        // 1. Fetch current treatment scoped to the authenticated doctor
        const { data: treatment, error: fetchError } = await supabase
            .from('treatments')
            .select('before_photos, after_photos')
            .eq('id', treatmentId)
            .eq('doctor_id', user.id)
            .single()

        if (fetchError || !treatment) {
            throw new Error('Treatment not found')
        }

        // 2. Ensure the photo actually belongs to this treatment before deleting anything
        const record = treatment as Record<string, unknown>
        const currentPhotos = ((record[column] as string[]) || [])
        if (!currentPhotos.includes(photoUrl)) {
            return { success: false, error: 'Photo not found on this treatment' }
        }
        const updatedPhotos = currentPhotos.filter((url: string) => url !== photoUrl)

        // 3. Update database
        const { error: updateError } = await supabase
            .from('treatments')
            .update({ [column]: updatedPhotos })
            .eq('id', treatmentId)
            .eq('doctor_id', user.id)

        if (updateError) {
            throw new Error('Failed to update treatment record')
        }

        // 4. Delete from Supabase Storage only if path is inside the current user's folder
        const marker = '/treatment-photos/'
        const markerIndex = photoUrl.indexOf(marker)
        if (markerIndex !== -1) {
            const rawPath = photoUrl.substring(markerIndex + marker.length).split('?')[0]
            const storagePath = decodeURIComponent(rawPath)
            if (storagePath.startsWith(`${user.id}/`) && !storagePath.includes('..')) {
                const { error: removeError } = await supabase.storage
                    .from('treatment-photos')
                    .remove([storagePath])
                if (removeError) {
                    console.error('Failed to remove photo from storage:', removeError)
                }
            }
        }

        // 5. Revalidate
        revalidatePath('/results')
        revalidatePath(`/treatments/${treatmentId}`)
        return { success: true }

    } catch (error: unknown) {
        console.error('deleteTreatmentPhoto error:', error)
        const msg = error instanceof Error ? error.message : 'Failed to delete photo'
        return { success: false, error: msg }
    }
}
