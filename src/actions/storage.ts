'use server'

import { createClient, getAuthUser } from "@/lib/supabase/server"

const MIME_TO_EXT: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/gif': 'gif',
}

export async function uploadClinicLogo(formData: FormData) {
    const [supabase, user] = await Promise.all([
        createClient(),
        getAuthUser(),
    ])

    if (!user) {
        return { error: 'Not authenticated' }
    }

    const file = formData.get('file')
    if (!(file instanceof File) || file.size === 0) {
        return { error: 'No file uploaded' }
    }

    const fileExt = MIME_TO_EXT[file.type]
    if (!fileExt) {
        return { error: 'Invalid file type. Only JPEG, PNG, WebP, and GIF are allowed.' }
    }

    const MAX_SIZE = 5 * 1024 * 1024 // 5MB
    if (file.size > MAX_SIZE) {
        return { error: 'File too large. Maximum size is 5MB.' }
    }

    const filePath = `${user.id}/clinic-logo-${crypto.randomUUID()}.${fileExt}`
    const { error: uploadError } = await supabase.storage
        .from('clinic-assets')
        .upload(filePath, file, {
            contentType: file.type,
            upsert: false,
        })

    if (uploadError) {
        return { error: uploadError.message }
    }

    const { data: { publicUrl } } = supabase.storage
        .from('clinic-assets')
        .getPublicUrl(filePath)

    return { publicUrl }
}
