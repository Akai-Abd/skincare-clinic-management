'use server'

import { createClient } from "@/lib/supabase/server"
import { revalidatePath } from "next/cache"

export async function deleteTreatmentPhoto(treatmentId: string, photoUrl: string, type: 'before' | 'after') {
    const supabase = await createClient()

    try {
        // 1. Fetch current treatment (only before_photos exists in DB)
        const { data: treatment, error: fetchError } = await supabase
            .from('treatments')
            .select('before_photos')
            .eq('id', treatmentId)
            .single()

        if (fetchError || !treatment) {
            console.error('deleteTreatmentPhoto: fetch error', fetchError)
            throw new Error('Treatment not found')
        }

        // 2. Filter out the photo from before_photos
        const updatedPhotos = (treatment.before_photos || []).filter((url: string) => url !== photoUrl)

        // 3. Update database
        const { error: updateError } = await supabase
            .from('treatments')
            .update({ before_photos: updatedPhotos })
            .eq('id', treatmentId)

        if (updateError) {
            console.error('deleteTreatmentPhoto: update error', updateError)
            throw new Error('Failed to update treatment record')
        }

        // 4. Delete from Supabase Storage
        // The photoUrl is a full public URL like:
        // https://xxx.supabase.co/storage/v1/object/public/treatment-photos/userId/filename.jpg
        // We need to extract: userId/filename.jpg
        const marker = '/treatment-photos/'
        const markerIndex = photoUrl.indexOf(marker)
        if (markerIndex !== -1) {
            const storagePath = decodeURIComponent(photoUrl.substring(markerIndex + marker.length))
            console.log('deleteTreatmentPhoto: deleting from storage:', storagePath)

            const { data: storageData, error: storageError } = await supabase.storage
                .from('treatment-photos')
                .remove([storagePath])

            if (storageError) {
                console.error('deleteTreatmentPhoto: storage delete error:', storageError)
            } else {
                console.log('deleteTreatmentPhoto: storage delete success:', storageData)
            }
        } else {
            console.log('deleteTreatmentPhoto: no storage path found in URL, skipping storage delete')
        }

        // 5. Revalidate
        revalidatePath('/results')
        return { success: true }

    } catch (error: any) {
        console.error('deleteTreatmentPhoto error:', error)
        return { success: false, error: error.message || 'Failed to delete photo' }
    }
}
