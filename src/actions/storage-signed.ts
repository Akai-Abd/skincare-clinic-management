'use server'

import { z } from 'zod'
import { requireClinicContext, requireClinicWriteContext } from '@/lib/auth/clinic-context'
import { logAuditEvent } from '@/lib/audit'
import { extractStoragePath, getSignedAssetUrls, isSafeStoragePath, validateUploadFile } from '@/lib/storage-urls'
import { logActionError } from '@/lib/observability/action-log'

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
    const guard = await requireClinicWriteContext('patients:write')
    if (!guard.ok) return { success: false, error: guard.error }

    const file = formData.get('file')
    if (!(file instanceof File)) return { success: false, error: 'No image file provided' }

    const check = validateUploadFile(file, { maxBytes: 1 * 1024 * 1024 })
    if (!check.ok) return { success: false, error: check.error }

    const rawPatientId = String(formData.get('patientId') || '').trim()
    let verifiedPatientId: string | null = null
    if (rawPatientId) {
        const parsedPatientId = z.string().uuid().safeParse(rawPatientId)
        if (!parsedPatientId.success) {
            return { success: false, error: 'Invalid patient ID' }
        }
        const { data: patient } = await guard.supabase
            .from('patients')
            .select('id')
            .eq('id', parsedPatientId.data)
            .eq('clinic_id', guard.ctx.clinicId)
            .maybeSingle()
        if (!patient) {
            return { success: false, error: 'Patient not found in active hospital' }
        }
        verifiedPatientId = patient.id
    }

    const filePath = `${guard.ctx.clinicId}/${verifiedPatientId ? `${verifiedPatientId}-${crypto.randomUUID()}` : crypto.randomUUID()}.${check.ext}`

    const { error: uploadError } = await guard.supabase.storage
        .from('patient-photos')
        .upload(filePath, file, { contentType: file.type, upsert: false })

    if (uploadError) {
        logActionError('patient_photo_upload_failed', uploadError)
        return { success: false, error: 'Failed to upload patient photo' }
    }

    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'create',
        resourceType: 'patient_photo',
        resourceId: verifiedPatientId,
        metadata: { bucket: 'patient-photos' },
    })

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

/** Uploads a treatment photo into the private clinic-scoped folder and returns `{ path, signedUrl }`. */
export async function uploadPrivateTreatmentPhoto(formData: FormData): Promise<{
    success: boolean
    path?: string
    signedUrl?: string
    error?: string
}> {
    const guard = await requireClinicWriteContext('treatments:write')
    if (!guard.ok) return { success: false, error: guard.error }

    const file = formData.get('file')
    if (!(file instanceof File)) return { success: false, error: 'No image file provided' }

    const check = validateUploadFile(file, { maxBytes: 2 * 1024 * 1024 })
    if (!check.ok) return { success: false, error: check.error }

    const filePath = `${guard.ctx.clinicId}/${crypto.randomUUID()}.${check.ext}`

    const { error: uploadError } = await guard.supabase.storage
        .from('treatment-photos')
        .upload(filePath, file, { contentType: file.type, upsert: false })

    if (uploadError) {
        logActionError('treatment_photo_upload_failed', uploadError)
        return { success: false, error: 'Failed to upload treatment photo' }
    }

    await logAuditEvent(guard.supabase, {
        clinicId: guard.ctx.clinicId,
        actorUserId: guard.ctx.userId,
        action: 'create',
        resourceType: 'treatment_photo',
        metadata: { bucket: 'treatment-photos' },
    })

    const signed = await getSignedAssetUrls(
        guard.supabase,
        'treatment-photos',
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
