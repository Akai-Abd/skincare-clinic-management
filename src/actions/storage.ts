'use server'

import { requireClinicContext } from "@/lib/auth/clinic-context"

const MIME_TO_EXT: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/gif': 'gif',
}

export async function uploadClinicLogo(formData: FormData) {
    const guard = await requireClinicContext('clinic:manage')
    if (!guard.ok) {
        return { error: guard.error }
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

    const filePath = `${guard.ctx.userId}/clinic-logo-${crypto.randomUUID()}.${fileExt}`
    const { error: uploadError } = await guard.supabase.storage
        .from('clinic-assets')
        .upload(filePath, file, {
            contentType: file.type,
            upsert: false,
        })

    if (uploadError) {
        console.error('Error uploading hospital logo:', uploadError)
        return { error: 'Failed to upload hospital logo' }
    }

    const { data: { publicUrl } } = guard.supabase.storage
        .from('clinic-assets')
        .getPublicUrl(filePath)

    return { publicUrl }
}
