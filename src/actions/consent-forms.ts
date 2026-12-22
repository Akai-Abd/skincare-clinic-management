'use server'

import { createClient, getAuthUser } from "@/lib/supabase/server"
import { revalidatePath } from "next/cache"
import { z } from "zod"

const createConsentSchema = z.object({
    patient_id: z.string().uuid(),
    treatment_id: z.string().uuid().optional(),
    form_type: z.enum(['general', 'treatment', 'photography', 'anesthesia']),
    title: z.string().trim().min(1).max(200),
    content: z.string().max(20000).optional(),
    expires_at: z.string().optional(),
})

const signConsentSchema = z.object({
    signature_data: z
        .string()
        .min(1)
        .max(500_000)
        .refine(val => val.startsWith('data:image/png;base64,') || val.startsWith('data:image/jpeg;base64,'), {
            message: 'Signature must be a PNG or JPEG data URL',
        }),
    signed_by_name: z.string().trim().min(1).max(150),
})

const statusSchema = z.enum(['pending', 'signed', 'declined', 'expired'])

export async function getConsentForms(filters?: {
    status?: string
    form_type?: string
    search?: string
    patient_id?: string
}) {
    const [supabase, user] = await Promise.all([createClient(), getAuthUser()])
    if (!user) return []

    let query = supabase
        .from('consent_forms')
        .select('*, patients(full_name, patient_code, profile_photo_url), treatments(treatment_name)')
        .eq('doctor_id', user.id)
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
    const [supabase, user] = await Promise.all([createClient(), getAuthUser()])
    if (!user) return null

    const { data, error } = await supabase
        .from('consent_forms')
        .select('*, patients(full_name, patient_code, phone, email, profile_photo_url), treatments(treatment_name)')
        .eq('id', id)
        .eq('doctor_id', user.id)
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
    const [supabase, user] = await Promise.all([createClient(), getAuthUser()])
    if (!user) return { error: 'Not authenticated' }

    const parsed = createConsentSchema.safeParse(data)
    if (!parsed.success) {
        return { error: parsed.error.issues[0]?.message || 'Invalid consent form data' }
    }

    const { data: form, error } = await supabase
        .from('consent_forms')
        .insert({
            doctor_id: user.id,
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
        return { error: error.message }
    }

    revalidatePath('/consent-forms')
    revalidatePath(`/patients/${parsed.data.patient_id}`)
    return { success: true, data: form }
}

export async function signConsentForm(id: string, data: {
    signature_data: string
    signed_by_name: string
}) {
    const [supabase, user] = await Promise.all([createClient(), getAuthUser()])
    if (!user) return { error: 'Not authenticated' }

    const parsed = signConsentSchema.safeParse(data)
    if (!parsed.success) {
        return { error: parsed.error.issues[0]?.message || 'Invalid signature data' }
    }

    const { data: updated, error } = await supabase
        .from('consent_forms')
        .update({
            status: 'signed',
            signed_at: new Date().toISOString(),
            signature_data: parsed.data.signature_data,
            signed_by_name: parsed.data.signed_by_name,
        })
        .eq('id', id)
        .eq('doctor_id', user.id)
        .eq('status', 'pending')
        .select('id')
        .maybeSingle()

    if (error) {
        return { error: error.message }
    }
    if (!updated) {
        return { error: 'Consent form is not pending or not found' }
    }

    revalidatePath('/consent-forms')
    revalidatePath(`/consent-forms/${id}`)
    return { success: true }
}

export async function updateConsentFormStatus(id: string, status: string) {
    const [supabase, user] = await Promise.all([createClient(), getAuthUser()])
    if (!user) return { error: 'Not authenticated' }

    const parsedStatus = statusSchema.safeParse(status)
    if (!parsedStatus.success) {
        return { error: 'Invalid consent form status' }
    }

    const { error } = await supabase
        .from('consent_forms')
        .update({ status: parsedStatus.data })
        .eq('id', id)
        .eq('doctor_id', user.id)

    if (error) {
        return { error: error.message }
    }

    revalidatePath('/consent-forms')
    revalidatePath(`/consent-forms/${id}`)
    return { success: true }
}

export async function deleteConsentForm(id: string) {
    const [supabase, user] = await Promise.all([createClient(), getAuthUser()])
    if (!user) return { error: 'Not authenticated' }

    const { error } = await supabase
        .from('consent_forms')
        .delete()
        .eq('id', id)
        .eq('doctor_id', user.id)

    if (error) {
        return { error: error.message }
    }

    revalidatePath('/consent-forms')
    return { success: true }
}
