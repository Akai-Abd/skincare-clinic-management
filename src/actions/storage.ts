'use server'

import { createClient } from "@/lib/supabase/server"

export async function uploadClinicLogo(formData: FormData) {
    const supabase = await createClient()
    const file = formData.get('file') as File

    if (!file) {
        return { error: 'No file uploaded' }
    }

    const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif']
    if (!ALLOWED_TYPES.includes(file.type)) {
        return { error: 'Invalid file type. Only JPEG, PNG, WebP, and GIF are allowed.' }
    }

    const MAX_SIZE = 5 * 1024 * 1024 // 5MB
    if (file.size > MAX_SIZE) {
        return { error: 'File too large. Maximum size is 5MB.' }
    }

    const fileExt = file.name.split('.').pop()
    const fileName = `clinic-logo-${Date.now()}.${fileExt}`
    const { error: uploadError } = await supabase.storage
        .from('clinic-assets')
        .upload(fileName, file, {
            upsert: true
        })

    if (uploadError) {
        return { error: uploadError.message }
    }

    const { data: { publicUrl } } = supabase.storage
        .from('clinic-assets')
        .getPublicUrl(fileName)

    return { publicUrl }
}
