'use server'

import { revalidatePath } from "next/cache"
import { z } from "zod"
import { requireClinicContext } from "@/lib/auth/clinic-context"
import {
    buildConsentSignaturePath,
    CONSENT_SIGNATURES_BUCKET,
    isSupportedSignatureDataUrl,
    MAX_SIGNATURE_DATA_URL_LENGTH,
    parseSignatureDataUrl,
} from "@/lib/signature-storage"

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

export async function getConsentForms(filters?: {
    status?: string
    form_type?: string
    search?: string
    patient_id?: string
}) {
    const guard = await requireClinicContext('consents:read')
    if (!guard.ok) return []

    let query = guard.supabase
        .from('consent_forms')
        .select('*, patients(full_name, patient_code, profile_photo_url), treatments(treatment_name)')
        .eq('clinic_id', guard.ctx.clinicId)
        .order('created_at', { ascending: false })

    if (filters?.status && filters.status !== 'all') {
        query = query.eq('status', filters.status)
    }
    if (filters?.form_type && filters.form_type !== 'all') {
        query = query.eq('form_type', filters.form_type)
    }
    if (filters?.patient_id) {
        query = query.eq('patient_id', filters.patient_id)
    }
    if (filters?.search) {
        query = query.ilike('title', `%${filters.search}%`)
    }

    const { data, error } = await query

    if (error) {
        console.error('Error fetching consent forms:', error)
        return []
    }

    return data
}

export async function getConsentForm(id: string) {
    const guard = await requireClinicContext('consents:read')
    if (!guard.ok) return null

    const { data, error } = await guard.supabase
        .from('consent_forms')
        .select('*, patients(full_name, patient_code, phone, email, profile_photo_url), treatments(treatment_name)')
        .eq('id', id)
        .eq('clinic_id', guard.ctx.clinicId)
        .single()

    if (error) {
        console.error('Error fetching consent form:', error)
        return null
    }

    return data
}

export async function createConsentForm(data: {
    patient_id: string
    treatment_id?: string
    form_type: string
    title: string
    content?: string
    expires_at?: string
}) {
    const guard = await requireClinicContext('consents:write')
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
        console.error('Error creating consent form:', error)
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
    const guard = await requireClinicContext('consents:write')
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
        console.error('Error uploading consent signature:', uploadError)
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
        console.error('Error signing consent form:', error)
        return { error: 'Failed to sign consent form' }
    }
    if (!updated) {
        return { error: 'Consent form is not pending or not found' }
    }

    revalidatePath('/consent-forms')
    revalidatePath(`/consent-forms/${parsedId.data}`)
    return { success: true }
}

export async function updateConsentFormStatus(id: string, status: string) {
    const guard = await requireClinicContext('consents:write')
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
        console.error('Error updating consent form status:', error)
        return { error: 'Failed to update consent form status' }
    }
    if (!updated) {
        return { error: 'Consent form not found or already signed (immutable)' }
    }

    revalidatePath('/consent-forms')
    revalidatePath(`/consent-forms/${parsedId.data}`)
    return { success: true }
}

export async function deleteConsentForm(id: string) {
    const guard = await requireClinicContext('clinic:manage')
    if (!guard.ok) return { error: guard.error }

    const parsedId = z.string().uuid().safeParse(id)
    if (!parsedId.success) return { error: 'Invalid consent form ID' }

    const { data: deleted, error } = await guard.supabase
        .from('consent_forms')
        .delete()
        .eq('id', parsedId.data)
        .eq('clinic_id', guard.ctx.clinicId)
        .neq('status', 'signed')
        .select('id')
        .maybeSingle()

    if (error) {
        console.error('Error deleting consent form:', error)
        return { error: 'Failed to delete consent form' }
    }
    if (!deleted) {
        return { error: 'Consent form not found or already signed (immutable)' }
    }

    revalidatePath('/consent-forms')
    return { success: true }
}
