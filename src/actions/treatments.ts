'use server'

import { createClient, getAuthUser } from "@/lib/supabase/server"
import { revalidatePath } from "next/cache"

export async function addTreatmentPhotos(
    treatmentId: string,
    type: 'before' | 'after',
    photoUrls: string[]
) {
    const [supabase, user] = await Promise.all([createClient(), getAuthUser()])
    if (!user) return { success: false, error: 'Not authenticated' }

    const validUrls = photoUrls.filter(url => {
        if (typeof url !== 'string' || !url.startsWith('https://')) return false
        return url.includes(`/treatment-photos/${user.id}/`)
    })

    if (validUrls.length === 0) {
        return { success: false, error: 'No valid photo URLs provided' }
    }

    const column = type === 'before' ? 'before_photos' : 'after_photos'

    const { data: treatment, error: fetchError } = await supabase
        .from('treatments')
        .select('before_photos, after_photos')
        .eq('id', treatmentId)
        .eq('doctor_id', user.id)
        .single()

    if (fetchError || !treatment) {
        return { success: false, error: 'Treatment not found' }
    }

    const record = treatment as Record<string, unknown>
    const existing = Array.isArray(record[column]) ? (record[column] as string[]) : []
    const merged = Array.from(new Set([...existing, ...validUrls]))

    const { error: updateError } = await supabase
        .from('treatments')
        .update({ [column]: merged })
        .eq('id', treatmentId)
        .eq('doctor_id', user.id)

    if (updateError) {
        return { success: false, error: updateError.message }
    }

    revalidatePath(`/treatments/${treatmentId}`)
    revalidatePath('/results')
    return { success: true, photos: merged }
}
