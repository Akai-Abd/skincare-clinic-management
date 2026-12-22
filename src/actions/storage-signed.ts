'use server'

import { requireClinicContext } from '@/lib/auth/clinic-context'
import { extractStoragePath, getSignedAssetUrls, isSafeStoragePath } from '@/lib/storage-urls'

/** Returns a short-lived signed URL for a private patient photo scoped to the active clinic or doctor. */
export async function getSignedPatientPhotoUrl(pathOrUrl: string | null | undefined): Promise<string | null> {
    if (!pathOrUrl) return null
    const guard = await requireClinicContext('patients:read')
    if (!guard.ok) return null

    const path = extractStoragePath(pathOrUrl, 'patient-photos')
    if (!path) return null

    const prefixes = [guard.ctx.clinicId, guard.ctx.userId]
    if (!prefixes.some(p => isSafeStoragePath(path, p))) return null

    const map = await getSignedAssetUrls(guard.supabase, 'patient-photos', [path], prefixes, 300)
    return map.get(path) ?? null
}

/** Uploads a patient photo into the private clinic-scoped folder and returns `{ path, signedUrl }`. */
export async function uploadPrivatePatientPhoto(formData: FormData): Promise<{
    success: boolean
    path?: string
    signedUrl?: string
    error?: string
}> {
    const guard = await requireClinicContext('patients:write')
    if (!guard.ok) return { success: false, error: guard.error }

    const file = formData.get('file')
    if (!(file instanceof File)) return { success: false, error: 'No image file provided' }

    const mimeToExt: Record<string, string> = {
        'image/jpeg': 'jpg',
        'image/png': 'png',
        'image/webp': 'webp',
        'image/gif': 'gif',
    }
    const ext = mimeToExt[file.type]
    if (!ext) return { success: false, error: 'Only JPEG, PNG, WebP, and GIF images are allowed' }
    if (file.size <= 0 || file.size > 5 * 1024 * 1024) {
        return { success: false, error: 'Image must be less than 5MB' }
    }

    const patientHint = String(formData.get('patientId') || '').replace(/[^a-zA-Z0-9-]/g, '')
    const filePath = `${guard.ctx.clinicId}/${patientHint || crypto.randomUUID()}.${ext}`

    const { error: uploadError } = await guard.supabase.storage
        .from('patient-photos')
        .upload(filePath, file, { contentType: file.type, upsert: true })

    if (uploadError) return { success: false, error: uploadError.message }

    const signed = await getSignedAssetUrls(
        guard.supabase,
        'patient-photos',
        [filePath],
        [guard.ctx.clinicId],
        300
    )

    return {
        success: true,
        path: filePath,
        signedUrl: signed.get(filePath),
    }
}
