'use server'

import { revalidatePath } from "next/cache"
import { z } from "zod"
import { requireClinicWriteContext } from "@/lib/auth/clinic-context"
import { getAdminServiceSupabaseClient } from "@/lib/auth/require-platform-admin"
import {
    buildConsentSignaturePath,
    CONSENT_SIGNATURES_BUCKET,
    isSupportedSignatureDataUrl,
    MAX_SIGNATURE_DATA_URL_LENGTH,
    parseSignatureDataUrl,
} from "@/lib/signature-storage"
import { logActionError } from "@/lib/observability/action-log"

const createConsentSchema = z.object({
    patient_id: z.string().uuid(),
    treatment_id: z.string().uuid().optional(),
    form_type: z.string().trim().min(1).max(100),
    title: z.string().trim().min(1).max(200),
    content: z.string().max(20000).optional(),
    expires_at: z.string().optional(),
})

const signConsentSchema = z.object({
    signature_data: z
        .string()
        .min(1)
        .max(MAX_SIGNATURE_DATA_URL_LENGTH)
        .refine(isSupportedSignatureDataUrl, {
            message: 'Signature must be a PNG, JPEG, or WebP data URL',
        }),
    signed_by_name: z.string().trim().min(1).max(150),
})

const statusSchema = z.enum(['pending', 'declined', 'expired'])

async function cleanupOrphanedConsentSignature(storagePath: string): Promise<void> {
    try {
        const serviceClient = getAdminServiceSupabaseClient()
        if (!serviceClient) {
            logActionError('consent_signature_cleanup_missing_service_role', {
                code: 'MISSING_SERVICE_ROLE_KEY',
            })
            return
        }
        const { error: removeError } = await serviceClient.storage
            .from(CONSENT_SIGNATURES_BUCKET)
            .remove([storagePath])
        if (removeError) {
            logActionError('consent_signature_cleanup_failed', removeError)
        }
    } catch (cleanupError) {
        logActionError('consent_signature_cleanup_exception', cleanupError)
    }
}

export async function createConsentForm(data: {
    patient_id: string
    treatment_id?: string
    form_type: string
    title: string
    content?: string
    expires_at?: string
}) {
    const guard = await requireClinicWriteContext('consents:write')
    if (!guard.ok) return { error: guard.error }

    const parsed = createConsentSchema.safeParse(data)
    if (!parsed.success) {
        return { error: parsed.error.issues[0]?.message || 'Invalid consent form data' }
    }

    const { data: form, error } = await guard.supabase
        .from('consent_forms')
        .insert({
            clinic_id: guard.ctx.clinicId,
            doctor_id: guard.ctx.isProvider ? guard.ctx.userId : null,
            patient_id: parsed.data.patient_id,
            treatment_id: parsed.data.treatment_id || null,
            form_type: parsed.data.form_type,
            title: parsed.data.title,
            content: parsed.data.content || '',
            status: 'pending',
            expires_at: parsed.data.expires_at || null,
        })
        .select()
        .single()

    if (error) {
        logActionError('consent_form_create_failed', error)
        return { error: 'Failed to create consent form' }
    }

    revalidatePath('/consent-forms')
    revalidatePath(`/patients/${parsed.data.patient_id}`)
    return { success: true, data: form }
}

export async function signConsentForm(id: string, data: {
    signature_data: string
    signed_by_name: string
}) {
    const guard = await requireClinicWriteContext('consents:write')
    if (!guard.ok) return { error: guard.error }

    const parsedId = z.string().uuid().safeParse(id)
    if (!parsedId.success) return { error: 'Invalid consent form ID' }

    const parsed = signConsentSchema.safeParse(data)
    if (!parsed.success) {
        return { error: parsed.error.issues[0]?.message || 'Invalid signature data' }
    }

    const parsedImage = parseSignatureDataUrl(parsed.data.signature_data)
    if (!parsedImage.ok) {
        return { error: parsedImage.error }
    }

    const { data: existing } = await guard.supabase
        .from('consent_forms')
        .select('id, status')
        .eq('id', parsedId.data)
        .eq('clinic_id', guard.ctx.clinicId)
        .maybeSingle()

    if (!existing || existing.status !== 'pending') {
        return { error: 'Consent form is not pending or not found' }
    }

    const storagePath = buildConsentSignaturePath(
        guard.ctx.clinicId,
        parsedId.data,
        parsedImage.ext
    )

    const { error: uploadError } = await guard.supabase.storage
        .from(CONSENT_SIGNATURES_BUCKET)
        .upload(storagePath, parsedImage.bytes, {
            contentType: parsedImage.contentType,
            upsert: false,
        })

    if (uploadError) {
        logActionError('consent_signature_upload_failed', uploadError)
        return { error: 'Failed to store consent signature' }
    }

    const { data: updated, error } = await guard.supabase
        .from('consent_forms')
        .update({
            status: 'signed',
            signed_at: new Date().toISOString(),
            signature_storage_path: storagePath,
            signature_data: null,
            signed_by_name: parsed.data.signed_by_name,
        })
        .eq('id', parsedId.data)
        .eq('clinic_id', guard.ctx.clinicId)
        .eq('status', 'pending')
        .select('id')
        .maybeSingle()

    if (error) {
        logActionError('consent_form_sign_failed', error)
        await cleanupOrphanedConsentSignature(storagePath)
        return { error: 'Failed to sign consent form' }
    }
    if (!updated) {
        await cleanupOrphanedConsentSignature(storagePath)
        return { error: 'Consent form is not pending or not found' }
    }

    revalidatePath('/consent-forms')
    revalidatePath(`/consent-forms/${parsedId.data}`)
    return { success: true }
}

export async function updateConsentFormStatus(id: string, status: string) {
    const guard = await requireClinicWriteContext('consents:write')
    if (!guard.ok) return { error: guard.error }

    const parsedId = z.string().uuid().safeParse(id)
    if (!parsedId.success) return { error: 'Invalid consent form ID' }

    const parsedStatus = statusSchema.safeParse(status)
    if (!parsedStatus.success) {
        return { error: 'Invalid consent form status' }
    }

    const { data: updated, error } = await guard.supabase
        .from('consent_forms')
        .update({ status: parsedStatus.data })
        .eq('id', parsedId.data)
        .eq('clinic_id', guard.ctx.clinicId)
        .neq('status', 'signed')
        .select('id')
        .maybeSingle()

    if (error) {
        logActionError('consent_form_status_update_failed', error)
        return { error: 'Failed to update consent form status' }
    }
    if (!updated) {
        return { error: 'Consent form not found or already signed (immutable)' }
    }

    revalidatePath('/consent-forms')
    revalidatePath(`/consent-forms/${parsedId.data}`)
    return { success: true }
}
