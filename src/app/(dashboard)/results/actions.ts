'use server'

import { createClient } from "@/lib/supabase/server"
import { revalidatePath } from "next/cache"

export async function deleteTreatmentPhoto(treatmentId: string, photoUrl: string, type: 'before' | 'after') {
    const supabase = await createClient()

    try {
        const column = type === 'before' ? 'before_photos' : 'after_photos'

        // 1. Fetch current treatment
        const { data: treatment, error: fetchError } = await supabase
            .from('treatments')
            .select('before_photos, after_photos')
            .eq('id', treatmentId)
            .single()

        if (fetchError || !treatment) {
            throw new Error('Treatment not found')
        }

        // 2. Filter out the photo from the correct column
        const record = treatment as Record<string, unknown>
        const currentPhotos = ((record[column] as string[]) || [])
        const updatedPhotos = currentPhotos.filter((url: string) => url !== photoUrl)

        // 3. Update database
        const { error: updateError } = await supabase
            .from('treatments')
            .update({ [column]: updatedPhotos })
            .eq('id', treatmentId)

        if (updateError) {
            throw new Error('Failed to update treatment record')
        }

        // 4. Delete from Supabase Storage
        // Extract storage path from full public URL:
        // https://xxx.supabase.co/storage/v1/object/public/treatment-photos/userId/filename.jpg
        // -> userId/filename.jpg
        const marker = '/treatment-photos/'
        const markerIndex = photoUrl.indexOf(marker)
        if (markerIndex !== -1) {
            const storagePath = decodeURIComponent(photoUrl.substring(markerIndex + marker.length))
            await supabase.storage
                .from('treatment-photos')
                .remove([storagePath])
        }

        // 5. Revalidate
        revalidatePath('/results')
        return { success: true }

    } catch (error: unknown) {
        console.error('deleteTreatmentPhoto error:', error)
        const msg = error instanceof Error ? error.message : 'Failed to delete photo'
        return { success: false, error: msg }
    }
}
